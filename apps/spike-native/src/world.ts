/**
 * Deterministic voxel world: 3x3 chunks of 16^3 blocks (48x16x48).
 * Pure typed-array code (no Three.js, no DOM) so the same generation
 * and meshing run in Hermes on device and in bun tests on desktop.
 */

import { TILE } from './tiles';
import type { TileId } from './tiles';

export const CHUNK = 16;
export const CHUNKS_X = 3;
export const CHUNKS_Z = 3;
export const WORLD_X = CHUNK * CHUNKS_X;
export const WORLD_Y = CHUNK;
export const WORLD_Z = CHUNK * CHUNKS_Z;
export const WATER_LEVEL = 6;
export const WORLD_SEED = 0x5eed1234;

export const BLOCK = {
  air: 0,
  grass: 1,
  dirt: 2,
  stone: 3,
  planks: 4,
  leaves: 5,
  water: 6,
  sand: 7,
} as const;
export type BlockId = (typeof BLOCK)[keyof typeof BLOCK];

/** Opaque blocks fully cull neighbour faces and occlude AO. */
export function isOpaque(block: number): boolean {
  return block !== BLOCK.air && block !== BLOCK.leaves && block !== BLOCK.water;
}

export function isTranslucent(block: number): boolean {
  return block === BLOCK.water;
}

interface BlockTiles {
  readonly top: TileId;
  readonly side: TileId;
  readonly bottom: TileId;
}

const BLOCK_TILES: Readonly<Record<number, BlockTiles>> = {
  [BLOCK.grass]: { top: TILE.grassTop, side: TILE.grassSide, bottom: TILE.dirt },
  [BLOCK.dirt]: { top: TILE.dirt, side: TILE.dirt, bottom: TILE.dirt },
  [BLOCK.stone]: { top: TILE.stone, side: TILE.stone, bottom: TILE.stone },
  [BLOCK.planks]: { top: TILE.planks, side: TILE.planks, bottom: TILE.planks },
  [BLOCK.leaves]: { top: TILE.leaves, side: TILE.leaves, bottom: TILE.leaves },
  [BLOCK.water]: { top: TILE.water, side: TILE.water, bottom: TILE.water },
  [BLOCK.sand]: { top: TILE.sand, side: TILE.sand, bottom: TILE.sand },
};

export function tileForFace(block: number, dirY: number): TileId {
  const tiles = BLOCK_TILES[block] ?? BLOCK_TILES[BLOCK.stone];
  if (tiles === undefined) return TILE.stone;
  return dirY > 0 ? tiles.top : dirY < 0 ? tiles.bottom : tiles.side;
}

export class VoxelWorld {
  readonly blocks = new Uint8Array(WORLD_X * WORLD_Y * WORLD_Z);

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= WORLD_X || y >= WORLD_Y || z >= WORLD_Z) {
      return BLOCK.air;
    }
    return this.blocks[(y * WORLD_Z + z) * WORLD_X + x] ?? BLOCK.air;
  }

  set(x: number, y: number, z: number, block: BlockId): void {
    if (x < 0 || y < 0 || z < 0 || x >= WORLD_X || y >= WORLD_Y || z >= WORLD_Z) return;
    this.blocks[(y * WORLD_Z + z) * WORLD_X + x] = block;
  }

  countNonAir(): number {
    let n = 0;
    for (const b of this.blocks) if (b !== BLOCK.air) n++;
    return n;
  }
}

/** Integer hash -> [0,1). Deterministic across Hermes/JSC/V8. */
export function hash2(seed: number, x: number, z: number): number {
  let h = seed ^ Math.imul(x + 1, 0x85ebca6b) ^ Math.imul(z + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

/** Smooth value noise: bilinear interpolation of hashed lattice points. */
function valueNoise(seed: number, x: number, z: number, scale: number): number {
  const gx = x / scale;
  const gz = z / scale;
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const fx = gx - x0;
  const fz = gz - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(seed, x0, z0);
  const b = hash2(seed, x0 + 1, z0);
  const c = hash2(seed, x0, z0 + 1);
  const d = hash2(seed, x0 + 1, z0 + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Terrain height (top solid block y, inclusive) for a column. */
export function terrainHeight(seed: number, x: number, z: number): number {
  const hills = valueNoise(seed, x, z, 14) * 0.7 + valueNoise(seed ^ 0x9e37, x, z, 5) * 0.3;
  // Bowl the edges down so water ponds inside the 3x3 area.
  const dx = (x - WORLD_X / 2) / (WORLD_X / 2);
  const dz = (z - WORLD_Z / 2) / (WORLD_Z / 2);
  const rim = Math.max(0, Math.sqrt(dx * dx + dz * dz) - 0.55) * 3;
  return Math.max(2, Math.min(12, Math.round(3 + hills * 8 - rim)));
}

function placeTree(world: VoxelWorld, x: number, groundY: number, z: number): void {
  const trunkTop = groundY + 4;
  if (trunkTop + 2 >= WORLD_Y) return;
  for (let y = groundY + 1; y <= trunkTop; y++) world.set(x, y, z, BLOCK.planks);
  for (let dy = -1; dy <= 1; dy++) {
    const r = dy === 1 ? 1 : 2;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx === 0 && dz === 0 && dy < 1) continue;
        if (Math.abs(dx) === r && Math.abs(dz) === r && hash2(WORLD_SEED, x + dx * 7 + dy, z + dz * 7) < 0.6) {
          continue;
        }
        if (world.get(x + dx, trunkTop + dy, z + dz) === BLOCK.air) {
          world.set(x + dx, trunkTop + dy, z + dz, BLOCK.leaves);
        }
      }
    }
  }
  world.set(x, trunkTop + 2, z, BLOCK.leaves);
}

/** A small planks platform on posts, so planks read at a glance. */
function placePlatform(world: VoxelWorld, cx: number, cz: number): void {
  const baseY = terrainHeight(WORLD_SEED, cx, cz);
  const deckY = Math.min(WORLD_Y - 3, baseY + 3);
  for (const [px, pz] of [
    [cx - 2, cz - 2],
    [cx + 2, cz - 2],
    [cx - 2, cz + 2],
    [cx + 2, cz + 2],
  ] as const) {
    for (let y = terrainHeight(WORLD_SEED, px, pz) + 1; y < deckY; y++) {
      world.set(px, y, pz, BLOCK.planks);
    }
  }
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) world.set(cx + dx, deckY, cz + dz, BLOCK.planks);
  }
}

export function generateWorld(seed: number = WORLD_SEED): VoxelWorld {
  const world = new VoxelWorld();
  for (let z = 0; z < WORLD_Z; z++) {
    for (let x = 0; x < WORLD_X; x++) {
      const h = terrainHeight(seed, x, z);
      for (let y = 0; y <= h; y++) {
        let block: BlockId = BLOCK.stone;
        if (y === h) block = h <= WATER_LEVEL ? BLOCK.sand : BLOCK.grass;
        else if (y >= h - 2) block = h <= WATER_LEVEL ? BLOCK.sand : BLOCK.dirt;
        world.set(x, y, z, block);
      }
      for (let y = h + 1; y <= WATER_LEVEL; y++) world.set(x, y, z, BLOCK.water);
    }
  }
  // Sparse deterministic trees on grass, away from chunk borders' clutter.
  for (let z = 3; z < WORLD_Z - 3; z++) {
    for (let x = 3; x < WORLD_X - 3; x++) {
      const h = terrainHeight(seed, x, z);
      if (h <= WATER_LEVEL + 1) continue;
      if (hash2(seed ^ 0x7ee5, x, z) > 0.012) continue;
      if (world.get(x, h, z) === BLOCK.grass) placeTree(world, x, h, z);
    }
  }
  placePlatform(world, WORLD_X - 8, 8);
  return world;
}
