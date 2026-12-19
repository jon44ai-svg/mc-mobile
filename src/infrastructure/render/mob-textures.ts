import * as THREE from 'three/webgpu';

import { MOB_TEXTURE_CONFIG } from '../../config/mob-textures';
import type { MobKind } from '../../domain/entities';
import { flipRowsForUpload, upscalePixelsNearest } from './atlas-padding';
import { FaceCanvas } from './mob-texture-paint';
import type { MobFace, PartPainter } from './mob-texture-paint';
import { BUNNY_PAINTERS } from './mob-textures-bunny';
import { CHICKEN_PAINTERS } from './mob-textures-chicken';
import { PIG_PAINTERS } from './mob-textures-pig';
import { SHEEP_PAINTERS } from './mob-textures-sheep';
import { SKELETON_PAINTERS } from './mob-textures-skeleton';
import { ZOMBIE_PAINTERS } from './mob-textures-zombie';

/**
 * Dedicated procedural mob atlas: one row per model part, one tile per
 * box face. Pure deterministic pixels (seeded hash noise, no DOM).
 * Edge-replicated padding + half-texel UV inset prevent face bleed.
 */

/** Textured parts per species; model specs reference these keys. */
export const MOB_PARTS = {
  pig: ['body', 'head', 'snout', 'ear', 'tail', 'leg'],
  sheep: ['wool', 'woolTop', 'face', 'cap', 'ear', 'leg'],
  bunny: ['body', 'head', 'ear', 'tail', 'nose', 'leg'],
  chicken: ['body', 'head', 'beak', 'comb', 'wattle', 'wing', 'tail', 'leg'],
  zombie: ['torso', 'head', 'hair', 'arm', 'leg'],
  skeleton: ['ribcage', 'skull', 'jaw', 'arm', 'leg'],
} as const satisfies Record<MobKind, readonly string[]>;

export type MobPartKeyOf<K extends MobKind> = `${K}.${(typeof MOB_PARTS)[K][number]}`;
export type MobPartKey = { [K in MobKind]: MobPartKeyOf<K> }[MobKind];

/** Face order matches THREE.BoxGeometry material groups. */
export const MOB_FACE_ORDER: readonly MobFace[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

const PAINTERS: Record<MobPartKey, PartPainter> = {
  ...PIG_PAINTERS,
  ...SHEEP_PAINTERS,
  ...BUNNY_PAINTERS,
  ...CHICKEN_PAINTERS,
  ...ZOMBIE_PAINTERS,
  ...SKELETON_PAINTERS,
};

function partKeysOf<K extends MobKind>(kind: K): MobPartKeyOf<K>[] {
  return MOB_PARTS[kind].map((part): MobPartKeyOf<K> => `${kind}.${part}`);
}

export const MOB_PART_KEYS: readonly MobPartKey[] = [
  ...partKeysOf('pig'),
  ...partKeysOf('sheep'),
  ...partKeysOf('bunny'),
  ...partKeysOf('chicken'),
  ...partKeysOf('zombie'),
  ...partKeysOf('skeleton'),
];

const FACE_PX = MOB_TEXTURE_CONFIG.facePx;
const PAD_PX = MOB_TEXTURE_CONFIG.padPx;
const CELL_PX = FACE_PX + PAD_PX * 2;

export const MOB_ATLAS_WIDTH = MOB_FACE_ORDER.length * CELL_PX;
export const MOB_ATLAS_HEIGHT = MOB_PART_KEYS.length * CELL_PX;

export interface MobAtlasPixels {
  /** RGBA, row-major, first row = top of the atlas image. */
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

function paintFace(partIndex: number, faceIndex: number, painter: PartPainter): FaceCanvas {
  const canvas = new FaceCanvas(partIndex * 16 + faceIndex);
  painter(MOB_FACE_ORDER[faceIndex] ?? 'pz', canvas);
  return canvas;
}

/** Blit one face tile, replicating edge pixels into the padding. */
function blitFace(atlas: Uint8ClampedArray, canvas: FaceCanvas, col: number, row: number): void {
  const originX = col * CELL_PX;
  const originY = row * CELL_PX;
  for (let y = 0; y < CELL_PX; y++) {
    const srcY = Math.min(FACE_PX - 1, Math.max(0, y - PAD_PX));
    for (let x = 0; x < CELL_PX; x++) {
      const srcX = Math.min(FACE_PX - 1, Math.max(0, x - PAD_PX));
      const src = (srcY * FACE_PX + srcX) * 4;
      const dst = ((originY + y) * MOB_ATLAS_WIDTH + originX + x) * 4;
      atlas[dst] = canvas.data[src] ?? 0;
      atlas[dst + 1] = canvas.data[src + 1] ?? 0;
      atlas[dst + 2] = canvas.data[src + 2] ?? 0;
      atlas[dst + 3] = 255;
    }
  }
}

/** Pure atlas generation (no DOM); safe in Node/workers, deterministic. */
export function generateMobAtlasPixels(): MobAtlasPixels {
  const data = new Uint8ClampedArray(MOB_ATLAS_WIDTH * MOB_ATLAS_HEIGHT * 4);
  MOB_PART_KEYS.forEach((key, row) => {
    MOB_FACE_ORDER.forEach((_face, col) => {
      blitFace(data, paintFace(row, col, PAINTERS[key]), col, row);
    });
  });
  return { data, width: MOB_ATLAS_WIDTH, height: MOB_ATLAS_HEIGHT };
}

export interface MobUvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

/** UV rect for one part face, half-texel inset; v1 = tile top. */
export function mobFaceUvRect(part: MobPartKey, face: MobFace): MobUvRect {
  const row = MOB_PART_KEYS.indexOf(part);
  const col = MOB_FACE_ORDER.indexOf(face);
  const x = col * CELL_PX + PAD_PX;
  const y = row * CELL_PX + PAD_PX;
  return {
    u0: (x + 0.5) / MOB_ATLAS_WIDTH,
    u1: (x + FACE_PX - 0.5) / MOB_ATLAS_WIDTH,
    v1: 1 - (y + 0.5) / MOB_ATLAS_HEIGHT,
    v0: 1 - (y + FACE_PX - 0.5) / MOB_ATLAS_HEIGHT,
  };
}

/** GPU upload upscale: doubles edge padding against mip face-bleed. */
const MOB_TEXEL_SCALE = 2;
/**
 * Mob atlas texture: nearest magnification (crisp faces), trilinear
 * mipmapped minification (nearest/no-mips point-sampled distant mobs
 * into sparkle). No anisotropy: WebGPU needs all-linear filters for
 * it (see texture-atlas.ts) and mobs rarely graze.
 */
export function createMobAtlasTexture(): THREE.DataTexture {
  const { data, width, height } = generateMobAtlasPixels();
  const upscaled = upscalePixelsNearest({ pixels: data, width, height }, MOB_TEXEL_SCALE);
  const gpuWidth = width * MOB_TEXEL_SCALE;
  const gpuHeight = height * MOB_TEXEL_SCALE;
  const flipped = flipRowsForUpload({ pixels: upscaled, width: gpuWidth, height: gpuHeight });
  const texture = new THREE.DataTexture(flipped, gpuWidth, gpuHeight, THREE.RGBAFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
