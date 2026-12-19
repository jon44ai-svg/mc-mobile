import * as THREE from 'three/webgpu';

import { tilePixelsToIconDataUrl } from './atlas-icon-dom';
import {
  ATLAS_COLS,
  ATLAS_GPU_TEXTURE_HEIGHT,
  ATLAS_GPU_TEXTURE_WIDTH,
  ATLAS_ROWS,
  ATLAS_TEXTURE_HEIGHT,
  ATLAS_TEXTURE_WIDTH,
  ATLAS_TEXEL_SCALE,
  TILE_PX,
} from './atlas-layout';
import { buildPaddedAtlasPixels, flipRowsForUpload, upscalePixelsNearest } from './atlas-padding';
import { TILE_INDEX, TILE_NAMES, tileUvRect } from './mesher-tiles';
import type { TileUvRect } from './mesher-tiles';
import { TILE_PAINTERS } from './tile-painters';

export { ATLAS_COLS, ATLAS_ROWS, TILE_INDEX, TILE_NAMES, TILE_PX, tileUvRect } from './mesher-tiles';
export type { TileName, TileUvRect } from './mesher-tiles';

/**
 * Procedural texture atlas. Pixel generation is pure/deterministic
 * (seeded hash noise, no DOM); rows are flipped on upload to match
 * kernel UVs (v=1 = image top) since WebGPU ignores flipY for data
 * textures. DOM canvas use is isolated in atlas-icon-dom.ts.
 */

export const ATLAS_WIDTH = ATLAS_COLS * TILE_PX;
export const ATLAS_HEIGHT = ATLAS_ROWS * TILE_PX;

/** Deterministic hash noise in [0,1): tile + pixel + salt. */
function hashNoise(tile: number, px: number, py: number, salt: number): number {
  let h = (tile + 1) * 0x9e3779b1;
  h ^= (px + 1) * 0x85ebca6b;
  h ^= (py + 1) * 0xc2b2ae35;
  h ^= (salt + 1) * 0x27d4eb2f;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

export interface AtlasPixels {
  /** RGBA, row-major, first row = top of the atlas image. */
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** Pure atlas generation (no DOM); safe in Node/workers. */
export function generateAtlasPixels(): AtlasPixels {
  const data = new Uint8ClampedArray(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
  TILE_NAMES.forEach((name, tile) => {
    const painter = TILE_PAINTERS[name];
    const ox = (tile % ATLAS_COLS) * TILE_PX;
    const oy = Math.floor(tile / ATLAS_COLS) * TILE_PX;
    for (let py = 0; py < TILE_PX; py++) {
      for (let px = 0; px < TILE_PX; px++) {
        const [r, g, b, a] = painter(px, py, (salt) => hashNoise(tile, px, py, salt));
        const o = ((oy + py) * ATLAS_WIDTH + ox + px) * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = a;
      }
    }
  });
  return { data, width: ATLAS_WIDTH, height: ATLAS_HEIGHT };
}

/** Generated once; atlas is immutable, icons/textures share pixels. */
let cachedPixels: AtlasPixels | null = null;
function atlasPixels(): AtlasPixels {
  cachedPixels ??= generateAtlasPixels();
  return cachedPixels;
}

/** Anisotropy for grazing-angle ground; three clamps to device caps. */
const ATLAS_ANISOTROPY = 8;

/**
 * Three.js atlas texture: trilinear mipmapped minification over the
 * gutter-padded atlas, uploaded texel-upscaled (ATLAS_TEXEL_SCALE)
 * so magnification can be Linear. That last part is load-bearing:
 * WebGPU forbids anisotropy unless mag/min/mipmap are all linear,
 * and three's WebGPU backend silently drops anisotropy otherwise —
 * with Nearest magnification the grazing-angle ground (most of a
 * portrait frame) got isotropic filtering and its mip bands crawled
 * and shimmered under camera motion despite anisotropy=8. The
 * upscale keeps pixels near-crisp up close (Linear ramp spans
 * 1/ATLAS_TEXEL_SCALE of a logical texel). Minifying with plain
 * NearestFilter and no mipmaps likewise made distant tiles sparkle.
 */
export function createAtlasTexture(): THREE.DataTexture {
  const padded = buildPaddedAtlasPixels(atlasPixels().data);
  const upscaled = upscalePixelsNearest(
    { pixels: padded, width: ATLAS_TEXTURE_WIDTH, height: ATLAS_TEXTURE_HEIGHT },
    ATLAS_TEXEL_SCALE,
  );
  const width = ATLAS_GPU_TEXTURE_WIDTH;
  const height = ATLAS_GPU_TEXTURE_HEIGHT;
  const flipped = flipRowsForUpload({ pixels: upscaled, width, height });
  const texture = new THREE.DataTexture(flipped, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = ATLAS_ANISOTROPY;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** UV rect by tile name (undefined for unknown names). */
export function tileUvByName(name: string): TileUvRect | undefined {
  const index = Object.hasOwn(TILE_INDEX, name) ? TILE_INDEX[name] : undefined;
  return index === undefined ? undefined : tileUvRect(index);
}

/** HUD icon data URL for a tile, or null without DOM / for unknown tiles. */
export function getTileIconDataUrl(tileName: string, sizePx = 48): string | null {
  const index = Object.hasOwn(TILE_INDEX, tileName) ? TILE_INDEX[tileName] : undefined;
  if (index === undefined) return null;
  const { data, width } = atlasPixels();
  const originX = (index % ATLAS_COLS) * TILE_PX;
  const originY = Math.floor(index / ATLAS_COLS) * TILE_PX;
  const tile = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);
  for (let py = 0; py < TILE_PX; py++) {
    const start = ((originY + py) * width + originX) * 4;
    tile.set(data.subarray(start, start + TILE_PX * 4), py * TILE_PX * 4);
  }
  return tilePixelsToIconDataUrl(tile, TILE_PX, sizePx);
}
