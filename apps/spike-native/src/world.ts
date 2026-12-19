/**
 * Deterministic voxel world for v2: a 128-block-diameter render window
 * (the game's default renderDistance=128) generated with a 1-chunk
 * halo on every side, so window-edge faces cull against real terrain
 * like they do in the game, instead of showing a cliff of extra quads.
 *
 * Generated extent 160x32x160; the rendered window is the inner
 * 128x32x128 (offset 16,16). Height 32 vs the game's 96: v2 matches
 * surface render/mesh load, not caves/underground (see README).
 * Pure typed-array code: same generation in Hermes and bun tests.
 */

export const SECTION = 16;
export const WINDOW_BLOCKS = 128;
export const WINDOW_HEIGHT = 32;
export const HALO_BLOCKS = 16;
export const GEN_X = WINDOW_BLOCKS + HALO_BLOCKS * 2;
export const GEN_Y = WINDOW_HEIGHT;
export const GEN_Z = WINDOW_BLOCKS + HALO_BLOCKS * 2;
export const WATER_LEVEL = 14;
export const WORLD_SEED = 0x5eed1234;
/** Sections in the window: 8 x 2 x 8. */
export const SECTION_COUNT =
  (WINDOW_BLOCKS / SECTION) * (WINDOW_HEIGHT / SECTION) * (WINDOW_BLOCKS / SECTION);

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

export class VoxelWorld {
  readonly blocks = new Uint8Array(GEN_X * GEN_Y * GEN_Z);

  get(x: number, y: number, z: number): number {
    // Below the world is solid: no invisible bottom-face quads.
    if (y < 0) return BLOCK.stone;
    if (x < 0 || z < 0 || x >= GEN_X || y >= GEN_Y || z >= GEN_Z) {
      return BLOCK.air;
    }
    return this.blocks[(y * GEN_Z + z) * GEN_X + x] ?? BLOCK.air;
  }

  set(x: number, y: number, z: number, block: BlockId): void {
    if (x < 0 || y < 0 || z < 0 || x >= GEN_X || y >= GEN_Y || z >= GEN_Z) return;
    this.blocks[(y * GEN_Z + z) * GEN_X + x] = block;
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
  const hills =
    valueNoise(seed, x, z, 26) * 0.65 + valueNoise(seed ^ 0x9e37, x, z, 7) * 0.35;
  return Math.max(7, Math.min(23, Math.round(9 + hills * 13)));
}

function placeTree(world: VoxelWorld, x: number, groundY: number, z: number): void {
  const trunkTop = groundY + 4;
  if (trunkTop + 2 >= GEN_Y) return;
  for (let y = groundY + 1; y <= trunkTop; y++) world.set(x, y, z, BLOCK.planks);
  for (let dy = -1; dy <= 1; dy++) {
    const r = dy === 1 ? 1 : 2;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx === 0 && dz === 0 && dy < 1) continue;
        if (
          Math.abs(dx) === r &&
          Math.abs(dz) === r &&
          hash2(WORLD_SEED, x + dx * 7 + dy, z + dz * 7) < 0.6
        ) {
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

export function generateWorld(seed: number = WORLD_SEED): VoxelWorld {
  const world = new VoxelWorld();
  for (let z = 0; z < GEN_Z; z++) {
    for (let x = 0; x < GEN_X; x++) {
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
  for (let z = 3; z < GEN_Z - 3; z++) {
    for (let x = 3; x < GEN_X - 3; x++) {
      const h = terrainHeight(seed, x, z);
      if (h <= WATER_LEVEL + 1) continue;
      if (hash2(seed ^ 0x7ee5, x, z) > 0.01) continue;
      if (world.get(x, h, z) === BLOCK.grass) placeTree(world, x, h, z);
    }
  }
  return world;
}
