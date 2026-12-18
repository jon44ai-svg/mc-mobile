import * as THREE from 'three/webgpu';

import { ATLAS_COLS, ATLAS_ROWS, TILE_INDEX, TILE_NAMES, TILE_PX, tileUvRect } from './mesher-kernel';
import type { TileName, TileUvRect } from './mesher-kernel';

export { ATLAS_COLS, ATLAS_ROWS, TILE_INDEX, TILE_NAMES, TILE_PX, tileUvRect };
export type { TileName, TileUvRect };

/**
 * Procedural 16x16px-tile texture atlas. Pixel generation is pure and
 * deterministic (seeded hash noise, no Math.random, no DOM), so the
 * same atlas comes out in tests, workers and every browser. The Three
 * texture is a DataTexture with rows flipped to match the kernel's UV
 * convention (v=1 = image top) without relying on flipY, which the
 * WebGPU backend does not honour for data textures.
 */

export const ATLAS_WIDTH = ATLAS_COLS * TILE_PX;
export const ATLAS_HEIGHT = ATLAS_ROWS * TILE_PX;

type Rgba = readonly [number, number, number, number];
type Painter = (px: number, py: number, noise: (salt: number) => number) => Rgba;

const rgb = (hex: number, alpha = 255): Rgba => [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff, alpha];

/** Scale brightness by `f` (keeps alpha). */
const shade = (c: Rgba, f: number): Rgba => [
  Math.min(255, Math.round(c[0] * f)),
  Math.min(255, Math.round(c[1] * f)),
  Math.min(255, Math.round(c[2] * f)),
  c[3],
];

const pick = (palette: readonly Rgba[], n: number): Rgba =>
  palette[Math.min(palette.length - 1, Math.floor(n * palette.length))] ?? palette[0] ?? [255, 0, 255, 255];

/** Base colour with per-pixel brightness jitter in [1-amt, 1+amt]. */
const noisy =
  (base: Rgba, amt: number): Painter =>
  (_px, _py, noise) =>
    shade(base, 1 - amt + noise(1) * amt * 2);

const dirtPainter: Painter = (px, py, noise) => {
  const base = noisy(rgb(0x8a5f3c), 0.16)(px, py, noise);
  return noise(7) > 0.92 ? shade(base, 0.72) : base;
};

const stonePainter: Painter = (px, py, noise) => {
  const base = noisy(rgb(0x8d8d8d), 0.1)(px, py, noise);
  // Faint horizontal strata / cracks.
  return py % 5 === 4 && noise(3) > 0.35 ? shade(base, 0.82) : base;
};

const orePainter =
  (gem: number): Painter =>
  (px, py, noise) => {
    // Deterministic 2x2-ish clusters at fixed spots, stone elsewhere.
    const clusters: readonly (readonly [number, number])[] = [
      [3, 4],
      [10, 2],
      [6, 10],
      [12, 12],
      [2, 13],
    ];
    for (const [cx, cy] of clusters) {
      const d = Math.abs(px - cx) + Math.abs(py - cy);
      if (d === 0 || (d === 1 && noise(11) > 0.45)) return shade(rgb(gem), 0.85 + noise(12) * 0.4);
    }
    return stonePainter(px, py, noise);
  };

const PAINTERS: Readonly<Record<TileName, Painter>> = {
  grass_top: (px, py, noise) => {
    const base = noisy(rgb(0x71b84e), 0.14)(px, py, noise);
    return noise(5) > 0.9 ? shade(base, 1.18) : noise(6) > 0.93 ? shade(base, 0.78) : base;
  },
  grass_side: (px, py, noise) => {
    // Dirt with a jagged grass fringe hanging from the top edge.
    const fringe = 3 + Math.floor(noise(21 + px) * 3);
    if (py < fringe) return shade(rgb(0x5da344), 0.88 + noise(2) * 0.28);
    if (py === fringe && noise(22) > 0.5) return shade(rgb(0x5da344), 0.8);
    return dirtPainter(px, py, noise);
  },
  dirt: dirtPainter,
  stone: stonePainter,
  planks: (px, py, noise) => {
    if (py % 4 === 3) return rgb(0x7d5f36); // board seam
    const board = Math.floor(py / 4);
    const joint = (board * 7 + 5) % 16;
    if (px === joint) return rgb(0x8a6a3e); // butt joint
    return shade(rgb(0xb28a50), 0.9 + noise(4) * 0.18 + (py % 4 === 0 ? 0.06 : 0));
  },
  sand: (px, py, noise) => {
    const base = noisy(rgb(0xe3d69b), 0.07)(px, py, noise);
    return noise(8) > 0.94 ? shade(base, 0.88) : base;
  },
  log_top: (px, py, noise) => {
    const ring = Math.max(Math.abs(px - 7.5), Math.abs(py - 7.5));
    if (ring > 7) return shade(rgb(0x6b4f2a), 0.9 + noise(2) * 0.2); // bark edge
    return shade(rgb(Math.floor(ring) % 2 === 0 ? 0xc4a468 : 0xa9874f), 0.94 + noise(3) * 0.12);
  },
  log_side: (px, py, noise) => {
    const stripe = px % 4 === 0 ? 0.68 : px % 4 === 2 ? 1.08 : 0.92;
    return shade(rgb(0x6b4f2a), stripe * (0.9 + noise(4 + py) * 0.2));
  },
  leaves: (_px, _py, noise) => {
    if (noise(31) < 0.16) return [0, 0, 0, 0]; // cutout holes
    return pick([rgb(0x2c5c21), rgb(0x356b27), rgb(0x3f7d2e), rgb(0x4c9140)], noise(32));
  },
  cobble: (px, py, noise) => {
    // Rounded stones on an offset grid with dark mortar.
    const row = Math.floor(py / 5);
    const cx = (px + (row % 2) * 3) % 6;
    const cy = py % 5;
    if (cx === 0 || cy === 0) return shade(rgb(0x4f4f4f), 0.9 + noise(2) * 0.2);
    const edge = cx === 1 || cy === 1 ? 1.12 : cx === 5 || cy === 4 ? 0.78 : 1;
    return shade(rgb(0x7d7d7d), edge * (0.9 + noise(3) * 0.18));
  },
  brick: (px, py, noise) => {
    const row = Math.floor(py / 4);
    if (py % 4 === 3) return rgb(0xb8a89c); // mortar
    const joint = (px + (row % 2) * 4) % 8;
    if (joint === 7) return rgb(0xb8a89c);
    return shade(rgb(0x9c4a36), 0.88 + noise(4) * 0.24);
  },
  snow: (px, py, noise) => {
    const base = noisy(rgb(0xf2f7f7), 0.035)(px, py, noise);
    return noise(9) > 0.95 ? rgb(0xdcecf2) : base;
  },
  glass: (px, py, noise) => {
    const border = px === 0 || py === 0 || px === 15 || py === 15;
    if (border) return rgb(0xdff4f7, 235);
    // Diagonal shine streak.
    if (px - py === 4 || px - py === 5) return rgb(0xffffff, 90);
    return rgb(0xc4e8ec, 28 + Math.floor(noise(2) * 14));
  },
  water: (px, py, noise) => {
    const wave = (py + Math.floor(Math.sin((px / 16) * Math.PI * 2) * 1.5)) % 6 === 0;
    const base = shade(rgb(0x2f6fd6, 195), 0.92 + noise(3) * 0.16);
    return wave ? shade(base, 1.22) : base;
  },
  gravel: (_px, _py, noise) =>
    pick([rgb(0x7a716c), rgb(0x8a817c), rgb(0x6a615c), rgb(0x9c8a76), rgb(0x5c5652)], noise(41)),
  coal_ore: orePainter(0x2b2b2b),
  iron_ore: orePainter(0xd8af93),
  gold_ore: orePainter(0xf2d24b),
  diamond_ore: orePainter(0x5fe8e0),
  flower: (px, py, noise) => {
    // Transparent background; stem + leaves below, petals up top.
    if (py >= 8 && px >= 7 && px <= 8) return shade(rgb(0x3f7d2e), 0.9 + noise(2) * 0.2);
    if ((py === 11 && px >= 4 && px <= 6) || (py === 12 && px >= 9 && px <= 11)) return rgb(0x4c9140);
    const dx = px - 7.5;
    const dy = py - 4;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1.8) return rgb(0xffd94f); // centre
    if (d < 4.2 && noise(51) > 0.18) return shade(rgb(0xe84f6f), 0.9 + noise(52) * 0.25); // petals
    return [0, 0, 0, 0];
  },
  torch: (px, py, noise) => {
    if (py >= 6 && px >= 7 && px <= 8) return shade(rgb(0x8a5a38), 0.85 + noise(2) * 0.3); // stick
    const dx = px - 7.5;
    const dy = py - 3.5;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1.6) return rgb(0xfff3b0);
    if (d < 3) return shade(rgb(0xffc84f), 0.92 + noise(3) * 0.2);
    if (d < 4.2 && noise(61) > 0.4) return rgb(0xf08a2e);
    return [0, 0, 0, 0];
  },
  bedrock: (px, py, noise) => {
    // High-contrast blotches: coarse cells, fine noise inside.
    const cell = noise(71 + Math.floor(px / 4) * 17 + Math.floor(py / 4) * 131);
    return shade(rgb(cell > 0.5 ? 0x4a4a4a : 0x232323), 0.85 + noise(72) * 0.3);
  },
  sandstone_top: (px, py, noise) => {
    const border = px === 0 || py === 0 || px === 15 || py === 15;
    return shade(rgb(border ? 0xcdbc84 : 0xe0d2a0), 0.96 + noise(2) * 0.08);
  },
  sandstone_side: (_px, py, noise) => {
    if (py < 2) return shade(rgb(0xe8dcb0), 0.96 + noise(2) * 0.08);
    if (py === 12) return rgb(0xbfae7c); // carved band
    return shade(rgb(0xd8c894), 0.94 + noise(3) * 0.1 + (py % 4 === 0 ? -0.05 : 0));
  },
  clay: (_px, py, noise) => shade(rgb(0x98a0b0), 0.95 + noise(2) * 0.09 + (py % 6 === 5 ? -0.06 : 0)),
  chest: (px, py, noise) => {
    const border = px < 2 || py < 2 || px > 13 || py > 13 || py === 7;
    return shade(rgb(border ? 0x6b4f2a : 0xa87f49), 0.9 + noise(2) * 0.2);
  },
  furnace: (px, py, noise) => {
    const mouth = px >= 5 && px <= 10 && py >= 8 && py <= 12;
    return shade(rgb(mouth ? 0x2b2b2b : 0x5c5c5c), 0.9 + noise(2) * 0.2);
  },
  door: (px, py, noise) => {
    const win = px >= 4 && px <= 11 && py >= 2 && py <= 6;
    return shade(rgb(win ? 0x3a2d1c : 0x8a6a3e), 0.9 + noise(2) * 0.2);
  },
  bed: (_px, py, noise) => shade(rgb(py < 5 ? 0xf2f2f2 : 0xc23b3b), 0.92 + noise(2) * 0.16),
  ladder: (px, py, noise) => {
    const rail = px === 3 || px === 12;
    const rung = py % 4 === 1 && px > 3 && px < 12;
    return rail || rung ? shade(rgb(0xa87f49), 0.9 + noise(2) * 0.2) : [0, 0, 0, 0];
  },
  crafting_table: (px, py, noise) => {
    const grid = px % 5 === 0 || py % 5 === 0;
    return shade(rgb(grid ? 0x6b4f2a : 0xb28a50), 0.9 + noise(2) * 0.2);
  },
  farmland: (_px, py, noise) => shade(rgb(py % 4 === 2 ? 0x45301e : 0x5c4028), 0.9 + noise(2) * 0.2),
  wheat: (px, py, noise) => {
    if (py >= 6 && (px === 7 || px === 8)) return shade(rgb(0xb89a3a), 0.9 + noise(2) * 0.2);
    if (py < 7 && Math.abs(px - 7.5) < 3) return shade(rgb(0xd8b84f), 0.9 + noise(3) * 0.2);
    return [0, 0, 0, 0];
  },
  carrot_crop: (px, py, noise) => {
    if (py >= 9 && px >= 6 && px <= 9) return shade(rgb(0xe07b2e), 0.9 + noise(2) * 0.2);
    if (py < 10 && Math.abs(px - 7.5) < 4) return shade(rgb(0x4c9140), 0.9 + noise(3) * 0.2);
    return [0, 0, 0, 0];
  },
  potato_crop: (px, py, noise) => {
    if (py >= 10 && px >= 6 && px <= 9) return shade(rgb(0xc8a86a), 0.9 + noise(2) * 0.2);
    if (py < 11 && Math.abs(px - 7.5) < 4) return shade(rgb(0x4c9140), 0.9 + noise(3) * 0.2);
    return [0, 0, 0, 0];
  },
  lava: (_px, _py, noise) => shade(rgb(noise(9) > 0.7 ? 0xffc84f : 0xf06a1e), 0.9 + noise(2) * 0.25),
  sign: (px, py, noise) => {
    const board = py >= 2 && py <= 9;
    const post = px >= 7 && px <= 8 && py > 9;
    return board || post ? shade(rgb(0xc8a86a), 0.9 + noise(2) * 0.2) : [0, 0, 0, 0];
  },
  mud: (_px, _py, noise) => shade(rgb(0x4f3d2e), 0.88 + noise(2) * 0.24),
  jungle_log: (px, py, noise) => shade(rgb(0x5c4a2a), (px % 4 === 0 ? 0.68 : 0.95) * (0.9 + noise(4 + py) * 0.2)),
  jungle_leaves: (_px, _py, noise) =>
    noise(31) < 0.14 ? [0, 0, 0, 0] : pick([rgb(0x1f5c24), rgb(0x276b2b), rgb(0x2e7d32)], noise(32)),
  acacia_log: (px, py, noise) => shade(rgb(0x7a6a5c), (px % 4 === 0 ? 0.7 : 0.98) * (0.9 + noise(4 + py) * 0.2)),
  acacia_leaves: (_px, _py, noise) =>
    noise(31) < 0.18 ? [0, 0, 0, 0] : pick([rgb(0x4c7a2a), rgb(0x5c8a32), rgb(0x6a9a3a)], noise(32)),
};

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
    const painter = PAINTERS[name];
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

/**
 * Three.js atlas texture: NearestFilter (crisp pixels, no mip bleeding),
 * sRGB. Rows are flipped on upload so kernel UVs (v=1 = image top) work
 * on both WebGPU and WebGL2 backends.
 */
export function createAtlasTexture(): THREE.DataTexture {
  const { data, width, height } = generateAtlasPixels();
  const flipped = new Uint8Array(width * height * 4);
  const rowBytes = width * 4;
  for (let row = 0; row < height; row++) {
    flipped.set(data.subarray(row * rowBytes, (row + 1) * rowBytes), (height - 1 - row) * rowBytes);
  }
  const texture = new THREE.DataTexture(flipped, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** UV rect by tile name (undefined for unknown names). */
export function tileUvByName(name: string): TileUvRect | undefined {
  const index = Object.hasOwn(TILE_INDEX, name) ? TILE_INDEX[name] : undefined;
  return index === undefined ? undefined : tileUvRect(index);
}

/**
 * HUD icon for a tile: a scaled-up PNG data URL, or null when there is
 * no DOM (tests/workers) or the tile is unknown. Callers cache the
 * result; generation is a 16x16 blit, cheap but not free per frame.
 */
export function getTileIconDataUrl(tileName: string, sizePx = 48): string | null {
  const index = Object.hasOwn(TILE_INDEX, tileName) ? TILE_INDEX[tileName] : undefined;
  if (index === undefined || typeof document === 'undefined') return null;
  const { data, width } = generateAtlasPixels();
  const src = document.createElement('canvas');
  src.width = TILE_PX;
  src.height = TILE_PX;
  const srcCtx = src.getContext('2d');
  const out = document.createElement('canvas');
  out.width = sizePx;
  out.height = sizePx;
  const outCtx = out.getContext('2d');
  if (!srcCtx || !outCtx) return null;
  const ox = (index % ATLAS_COLS) * TILE_PX;
  const oy = Math.floor(index / ATLAS_COLS) * TILE_PX;
  const tile = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);
  for (let py = 0; py < TILE_PX; py++) {
    const start = ((oy + py) * width + ox) * 4;
    tile.set(data.subarray(start, start + TILE_PX * 4), py * TILE_PX * 4);
  }
  srcCtx.putImageData(new ImageData(tile, TILE_PX, TILE_PX), 0, 0);
  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(src, 0, 0, sizePx, sizePx);
  return out.toDataURL('image/png');
}
