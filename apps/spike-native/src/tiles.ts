/**
 * Procedural texture atlas (pure, deterministic, no DOM / no Three.js).
 *
 * 8 tiles of 16x16 px in a 4x2 atlas: grass top/side, dirt, stone,
 * planks, leaves, water, sand. Pixel painters are seeded hash noise,
 * mirroring the web game's atlas conventions: generated data is
 * row-major with row 0 = image top, and `tileUvRect` returns v1 as the
 * tile's top edge (the Three.js side flips rows on upload, see
 * scene.ts, because WebGPU data textures ignore flipY).
 */

export const TILE_PX = 16;
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 2;
export const ATLAS_WIDTH = ATLAS_COLS * TILE_PX;
export const ATLAS_HEIGHT = ATLAS_ROWS * TILE_PX;

export const TILE = {
  grassTop: 0,
  grassSide: 1,
  dirt: 2,
  stone: 3,
  planks: 4,
  leaves: 5,
  water: 6,
  sand: 7,
} as const;
export type TileId = (typeof TILE)[keyof typeof TILE];

export interface TileUvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

/** UV rect for a tile; v1 is the top edge of the tile image. */
export function tileUvRect(tile: TileId): TileUvRect {
  const col = tile % ATLAS_COLS;
  const row = Math.floor(tile / ATLAS_COLS);
  const v1 = 1 - row / ATLAS_ROWS;
  return { u0: col / ATLAS_COLS, v0: v1 - 1 / ATLAS_ROWS, u1: (col + 1) / ATLAS_COLS, v1 };
}

type Rgba = readonly [number, number, number, number];
type Painter = (px: number, py: number, noise: (salt: number) => number) => Rgba;

const rgb = (hex: number, alpha = 255): Rgba => [
  (hex >> 16) & 0xff,
  (hex >> 8) & 0xff,
  hex & 0xff,
  alpha,
];

const shade = (c: Rgba, f: number): Rgba => [
  Math.min(255, Math.round(c[0] * f)),
  Math.min(255, Math.round(c[1] * f)),
  Math.min(255, Math.round(c[2] * f)),
  c[3],
];

const noisy =
  (base: Rgba, amt: number): Painter =>
  (_px, _py, noise) =>
    shade(base, 1 - amt + noise(1) * amt * 2);

const dirtPainter: Painter = (px, py, noise) => {
  const base = noisy(rgb(0x8a5f3c), 0.16)(px, py, noise);
  return noise(7) > 0.92 ? shade(base, 0.72) : base;
};

const PAINTERS: Readonly<Record<TileId, Painter>> = {
  [TILE.grassTop]: (px, py, noise) => {
    const base = noisy(rgb(0x71b84e), 0.14)(px, py, noise);
    return noise(5) > 0.9 ? shade(base, 1.18) : noise(6) > 0.93 ? shade(base, 0.78) : base;
  },
  [TILE.grassSide]: (px, py, noise) => {
    const fringe = 3 + Math.floor(noise(21 + px) * 3);
    if (py < fringe) return shade(rgb(0x5da344), 0.88 + noise(2) * 0.28);
    if (py === fringe && noise(22) > 0.5) return shade(rgb(0x5da344), 0.8);
    return dirtPainter(px, py, noise);
  },
  [TILE.dirt]: dirtPainter,
  [TILE.stone]: (px, py, noise) => {
    const base = noisy(rgb(0x8d8d8d), 0.1)(px, py, noise);
    return py % 5 === 4 && noise(3) > 0.35 ? shade(base, 0.82) : base;
  },
  [TILE.planks]: (px, py, noise) => {
    if (py % 4 === 3) return rgb(0x7d5f36);
    const joint = (Math.floor(py / 4) * 7 + 5) % 16;
    if (px === joint) return rgb(0x8a6a3e);
    return shade(rgb(0xb28a50), 0.9 + noise(4) * 0.18 + (py % 4 === 0 ? 0.06 : 0));
  },
  [TILE.leaves]: (_px, _py, noise) => {
    if (noise(31) < 0.16) return [0, 0, 0, 0];
    const palette = [rgb(0x2c5c21), rgb(0x356b27), rgb(0x3f7d2e), rgb(0x4c9140)] as const;
    return palette[Math.min(3, Math.floor(noise(32) * 4))] ?? palette[0];
  },
  [TILE.water]: (px, py, noise) => {
    const wave = (py + Math.floor(Math.sin((px / 16) * Math.PI * 2) * 1.5)) % 6 === 0;
    const base = shade(rgb(0x2f6fd6, 190), 0.92 + noise(3) * 0.16);
    return wave ? shade(base, 1.22) : base;
  },
  [TILE.sand]: (px, py, noise) => {
    const base = noisy(rgb(0xe3d69b), 0.07)(px, py, noise);
    return noise(8) > 0.94 ? shade(base, 0.88) : base;
  },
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

export function generateAtlasPixels(): AtlasPixels {
  const data = new Uint8ClampedArray(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
  for (let tile = 0; tile < ATLAS_COLS * ATLAS_ROWS; tile++) {
    const painter = PAINTERS[tile as TileId];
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
  }
  return { data, width: ATLAS_WIDTH, height: ATLAS_HEIGHT };
}
