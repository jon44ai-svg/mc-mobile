import { AIR, BLOCK } from '../../config/blocks';
import { SALT, fbm2, hash2, hash3, noise3, saltedSeed } from './hash';
import type { Biome, TerrainPreset } from './terrain-generator';

/**
 * Deterministic per-chunk terrain generation for infinite streaming (#18).
 *
 * A chunk is a full-height 16x40x16 column. Every decision (height, biome,
 * caves, ores, trees, flowers) is a pure function of WORLD coordinates and
 * the seed — never of chunk-local coordinates — so adjacent chunks agree at
 * their shared border by construction, including at negative coordinates.
 * Trees are the one feature with a footprint larger than a column: origins
 * are decided on the same jittered 4x4 grid the bounded generator uses, and
 * generating a chunk checks every origin whose canopy (radius 2) could reach
 * into it, stamping only the voxels that fall inside. Canopies are stamped
 * (air-only) before trunks, so the result is identical no matter which side
 * of a border a voxel is generated from.
 *
 * Output is playable terrain in the bounded generator's style (bedrock
 * floor, stone/ore underground, caves, grass/sand/snow surface, water at
 * y=11, trees/flowers) but is NOT byte-identical to TerrainGenerator output:
 * there is no spawn clearing, no structures and no per-world diamond floor
 * (a floor cannot be guaranteed per chunk without reshuffling neighbours).
 * The 'island' preset is bounded-world-only (it needs a footprint); here it
 * falls back to 'normal'. Determinism rules match hash.ts: integer hashing
 * plus float + - * / only, so a seed reproduces byte-for-byte anywhere.
 */

export const CHUNK_X = 16;
export const CHUNK_Y = 40;
export const CHUNK_Z = 16;
export const CHUNK_VOLUME = CHUNK_X * CHUNK_Y * CHUNK_Z;
export const CHUNK_WATER_LEVEL = 11;
/** Canopy radius of the largest tree; origins this far outside can reach in. */
export const TREE_CANOPY_RADIUS = 2;

export type ChunkPreset = TerrainPreset;

/** Voxel index inside a chunk, same axis order as World.data. */
export function chunkIndex(lx: number, y: number, lz: number): number {
  return (y * CHUNK_Z + lz) * CHUNK_X + lx;
}

const HEIGHT_OCTAVES = [
  { freq: 0.035, amp: 0.55 },
  { freq: 0.09, amp: 0.3 },
  { freq: 0.22, amp: 0.15 },
] as const;
const MOUNTAIN_OCTAVES = [
  { freq: 0.022, amp: 0.5 },
  { freq: 0.06, amp: 0.3 },
  { freq: 0.16, amp: 0.2 },
] as const;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const normalisePreset = (preset: ChunkPreset): 'normal' | 'flat' | 'mountains' =>
  preset === 'flat' || preset === 'mountains' ? preset : 'normal';

/** Surface height (topmost terrain y) at a world column. Border-continuous. */
export function chunkHeightAt(seed: number, x: number, z: number, preset: ChunkPreset = 'normal'): number {
  const wl = CHUNK_WATER_LEVEL;
  const cap = CHUNK_Y - 8;
  const kind = normalisePreset(preset);
  if (kind === 'flat') return clamp(wl + 1, 4, cap);
  const octaves = kind === 'mountains' ? MOUNTAIN_OCTAVES : HEIGHT_OCTAVES;
  const n = fbm2(x, z, saltedSeed(seed | 0, SALT.height), octaves);
  let h: number;
  if (kind === 'mountains') {
    const r = fbm2(x, z, saltedSeed(seed | 0, SALT.height + 16), [{ freq: 0.03, amp: 1 }]);
    const ridge = 1 - Math.abs(2 * r - 1);
    h = Math.round(wl + 1 + (n - 0.5) * 2 * 10 + ridge * ridge * 9);
  } else {
    h = Math.round(wl + 3 + (n - 0.5) * 2 * 8.5);
  }
  return clamp(h, 3, cap);
}

/** Biome at a world column (climate + height), mirroring the bounded rules. */
export function chunkBiomeAt(
  seed: number,
  x: number,
  z: number,
  preset: ChunkPreset = 'normal',
  height?: number,
): Biome {
  const wl = CHUNK_WATER_LEVEL;
  if (normalisePreset(preset) === 'flat') return 'plains';
  const h = height ?? chunkHeightAt(seed, x, z, preset);
  if (h < wl) return 'ocean';
  if (h <= wl + 1) return 'beach';
  if (h >= wl + 13) return 'snow';
  const temp =
    fbm2(x, z, saltedSeed(seed | 0, SALT.temp), [
      { freq: 0.03, amp: 0.7 },
      { freq: 0.09, amp: 0.3 },
    ]) -
    Math.max(0, h - wl) * 0.014;
  const moist = fbm2(x, z, saltedSeed(seed | 0, SALT.moist), [
    { freq: 0.04, amp: 0.7 },
    { freq: 0.11, amp: 0.3 },
  ]);
  if (temp < 0.32) return 'snow';
  if (temp > 0.56 && moist < 0.5) return 'desert';
  if (moist > 0.54) return 'forest';
  return 'plains';
}

interface TreeOrigin {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly pine: boolean;
  readonly trunk: number;
}

/**
 * Tree origins on the jittered 4x4 world grid whose canopy could touch the
 * world rectangle [x0,x1]x[z0,z1]. Pure function of (seed, preset): the same
 * origin is found, with the same shape, from every chunk it touches.
 */
function treeOriginsNear(
  seed: number,
  preset: ChunkPreset,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): TreeOrigin[] {
  const kind = normalisePreset(preset);
  const treeSeed = saltedSeed(seed, SALT.tree);
  const origins: TreeOrigin[] = [];
  const cellX0 = Math.floor((x0 - TREE_CANOPY_RADIUS) / 4);
  const cellX1 = Math.floor((x1 + TREE_CANOPY_RADIUS) / 4);
  const cellZ0 = Math.floor((z0 - TREE_CANOPY_RADIUS) / 4);
  const cellZ1 = Math.floor((z1 + TREE_CANOPY_RADIUS) / 4);
  for (let cellX = cellX0; cellX <= cellX1; cellX++) {
    for (let cellZ = cellZ0; cellZ <= cellZ1; cellZ++) {
      const x = cellX * 4 + Math.floor(hash2(cellX, cellZ, treeSeed) * 4);
      const z = cellZ * 4 + Math.floor(hash2(cellX, cellZ, treeSeed + 1) * 4);
      const biome = chunkBiomeAt(seed, x, z, preset);
      // Flat streaming worlds still need wood (no bounded starter grove).
      const density =
        kind === 'flat' ? 0.18 : biome === 'forest' ? 0.55 : biome === 'plains' ? 0.18 : biome === 'snow' ? 0.22 : 0;
      if (density === 0 || hash2(x, z, treeSeed + 2) >= density) continue;
      const h = chunkHeightAt(seed, x, z, preset);
      if (h <= CHUNK_WATER_LEVEL + 1) continue;
      // Surface must be grass/snow: rocky heights (>= wl+10, non-snow) are
      // stone/gravel in the column fill, matching the bounded generator.
      if (biome !== 'snow' && h >= CHUNK_WATER_LEVEL + 10) continue;
      let slopeOk = true;
      for (const [nx, nz] of [
        [x + 1, z],
        [x - 1, z],
        [x, z + 1],
        [x, z - 1],
      ] as const) {
        if (Math.abs(chunkHeightAt(seed, nx, nz, preset) - h) > 1) slopeOk = false;
      }
      if (!slopeOk) continue;
      const pine = biome === 'snow';
      const roll = hash2(x, z, saltedSeed(seed, SALT.tree + 3));
      const trunk = pine ? 6 + Math.floor(roll * 3) : 4 + Math.floor(roll * 3);
      if (h + trunk + 2 >= CHUNK_Y) continue;
      origins.push({ x, z, groundY: h, pine, trunk });
    }
  }
  return origins;
}

/**
 * Generate one 16x40x16 chunk column. `cx`/`cz` are chunk coordinates
 * (world origin = cx*16, cz*16) and may be negative. Returns a fresh
 * Uint8Array indexed by chunkIndex(lx, y, lz).
 */
export function generateChunk(seed: number, cx: number, cz: number, preset: ChunkPreset = 'normal'): Uint8Array {
  const s = seed | 0;
  const kind = normalisePreset(preset);
  const wl = CHUNK_WATER_LEVEL;
  const x0 = cx * CHUNK_X;
  const z0 = cz * CHUNK_Z;
  const data = new Uint8Array(CHUNK_VOLUME);
  const heights = new Int16Array(CHUNK_X * CHUNK_Z);
  const biomes: Biome[] = Array.from({ length: CHUNK_X * CHUNK_Z }, (): Biome => 'plains');
  const at = (lx: number, y: number, lz: number): number => data[chunkIndex(lx, y, lz)] ?? AIR;
  const put = (lx: number, y: number, lz: number, id: number): void => {
    if (lx >= 0 && lx < CHUNK_X && y >= 0 && y < CHUNK_Y && lz >= 0 && lz < CHUNK_Z) {
      data[chunkIndex(lx, y, lz)] = id;
    }
  };

  // Column fill: bedrock / stone / sub-surface / surface, as bounded gen.
  for (let lx = 0; lx < CHUNK_X; lx++) {
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const x = x0 + lx;
      const z = z0 + lz;
      const h = chunkHeightAt(s, x, z, preset);
      const biome = chunkBiomeAt(s, x, z, preset, h);
      heights[lz * CHUNK_X + lx] = h;
      biomes[lz * CHUNK_X + lx] = biome;
      const rocky = h >= wl + 10 && biome !== 'snow' && biome !== 'desert';
      for (let y = 0; y <= h; y++) {
        let id: number = BLOCK.stone;
        if (y === 0) {
          id = BLOCK.bedrock;
        } else if (y === 1 && kind !== 'flat' && hash3(x >> 1, y, z >> 1, saltedSeed(s, SALT.bedrock)) < 0.3) {
          id = BLOCK.bedrock;
        } else if (y === h) {
          id =
            biome === 'beach' || biome === 'ocean' || biome === 'desert'
              ? BLOCK.sand
              : biome === 'snow'
                ? BLOCK.snow
                : rocky
                  ? hash2(x, z, saltedSeed(s, SALT.gravel)) < 0.3
                    ? BLOCK.gravel
                    : BLOCK.stone
                  : BLOCK.grass;
        } else if (y >= h - 3) {
          const roll = hash3(x >> 1, y, z >> 1, saltedSeed(s, SALT.decor + 7));
          if (biome === 'beach' || biome === 'ocean') {
            id = roll < 0.45 ? BLOCK.clay : roll < 0.85 ? BLOCK.sand : BLOCK.gravel;
          } else if (biome === 'desert') {
            id = y === h - 3 ? BLOCK.sandstone : BLOCK.sand;
          } else if (rocky) {
            id = BLOCK.stone;
          } else {
            id = y === h - 3 && roll < 0.08 ? BLOCK.gravel : BLOCK.dirt;
          }
        } else if (biome === 'desert' && y >= h - 5) {
          id = BLOCK.sandstone;
        }
        put(lx, y, lz, id);
      }
      // Static water fill to the water level.
      for (let y = h + 1; y <= wl; y++) put(lx, y, lz, BLOCK.water);
    }
  }

  // Caves: two world-space 3D value-noise fields (the bounded generator's
  // lattice is footprint-bound; sampling noise3 directly is the same field
  // family and is continuous across borders). Never under water, never the
  // surface or bedrock.
  if (kind !== 'flat') {
    const caveA = saltedSeed(s, SALT.caveA);
    const caveB = saltedSeed(s, SALT.caveB);
    for (let lx = 0; lx < CHUNK_X; lx++) {
      for (let lz = 0; lz < CHUNK_Z; lz++) {
        const h = heights[lz * CHUNK_X + lx] ?? 0;
        if (h <= wl) continue;
        const x = x0 + lx;
        const z = z0 + lz;
        for (let y = 2; y <= h - 3; y++) {
          const fade = Math.min(0.07, (h - y) * 0.004);
          if (
            noise3(x / 6, y / 6, z / 6, caveA) > 0.66 - fade &&
            noise3(x / 3, (y * 1.6) / 3, z / 3, caveB) > 0.63 - fade
          ) {
            const id = at(lx, y, lz);
            if (id !== AIR && id !== BLOCK.bedrock) put(lx, y, lz, AIR);
          }
        }
      }
    }
  }

  // Ores: 2x2x2 world-cell rolls (chunk origins are multiples of 16, so
  // cells never straddle a chunk border), same bands/priorities as bounded.
  const oreSeed = saltedSeed(s, SALT.ore);
  const gravelSeed = saltedSeed(s, SALT.gravel);
  for (let cy = 1; cy * 2 < CHUNK_Y; cy++) {
    for (let cellZ = 0; cellZ < CHUNK_Z / 2; cellZ++) {
      for (let cellX = 0; cellX < CHUNK_X / 2; cellX++) {
        const wcx = cx * (CHUNK_X / 2) + cellX;
        const wcz = cz * (CHUNK_Z / 2) + cellZ;
        let id = 0;
        let maxY = CHUNK_Y;
        if (hash3(wcx, cy, wcz, oreSeed + 4) < 0.0009) {
          id = BLOCK.diamondOre;
          maxY = 6;
        } else if (hash3(wcx, cy, wcz, oreSeed + 3) < 0.0018) {
          id = BLOCK.goldOre;
          maxY = 10;
        } else if (hash3(wcx, cy, wcz, oreSeed + 2) < 0.0045) {
          id = BLOCK.ironOre;
          maxY = 20;
        } else if (hash3(wcx, cy, wcz, oreSeed + 1) < 0.008) {
          id = BLOCK.coalOre;
        } else if (hash3(wcx, cy, wcz, gravelSeed) < 0.01) {
          id = BLOCK.gravel;
        }
        if (id === 0) continue;
        for (let y = cy * 2; y <= Math.min(cy * 2 + 1, maxY); y++) {
          for (let lz = cellZ * 2; lz <= cellZ * 2 + 1; lz++) {
            for (let lx = cellX * 2; lx <= cellX * 2 + 1; lx++) {
              if (at(lx, y, lz) === BLOCK.stone) put(lx, y, lz, id);
            }
          }
        }
      }
    }
  }

  // Trees: canopies (air-only) for every origin that can reach this chunk,
  // then trunks — order-independent and border-consistent.
  const origins = treeOriginsNear(s, preset, x0, z0, x0 + CHUNK_X - 1, z0 + CHUNK_Z - 1);
  for (const tree of origins) {
    const top = tree.groundY + tree.trunk;
    const layers: readonly (readonly [number, number])[] = tree.pine
      ? [
          [top - 4, 2],
          [top - 3, 1],
          [top - 2, 2],
          [top - 1, 1],
          [top, 1],
          [top + 1, 0],
        ]
      : [
          [top - 2, 2],
          [top - 1, 2],
          [top, 1],
          [top + 1, 1],
        ];
    for (const [y, radius] of layers) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (dx === 0 && dz === 0 && y <= top) continue;
          const lx = tree.x + dx - x0;
          const lz = tree.z + dz - z0;
          if (lx < 0 || lx >= CHUNK_X || lz < 0 || lz >= CHUNK_Z) continue;
          const corner = Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 0;
          if (corner && hash3(tree.x + dx, y, tree.z + dz, saltedSeed(s, SALT.tree + 4)) < 0.6) continue;
          if (at(lx, y, lz) === AIR) put(lx, y, lz, BLOCK.leaves);
        }
      }
    }
  }
  for (const tree of origins) {
    const lx = tree.x - x0;
    const lz = tree.z - z0;
    if (lx < 0 || lx >= CHUNK_X || lz < 0 || lz >= CHUNK_Z) continue;
    for (let y = tree.groundY + 1; y <= tree.groundY + tree.trunk; y++) put(lx, y, lz, BLOCK.log);
  }

  // Flowers / surface rocks: per-column hash, inside this chunk only.
  const decorSeed = saltedSeed(s, SALT.decor);
  for (let lx = 0; lx < CHUNK_X; lx++) {
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const h = heights[lz * CHUNK_X + lx] ?? 0;
      if (h <= wl || at(lx, h + 1, lz) !== AIR) continue;
      const x = x0 + lx;
      const z = z0 + lz;
      const biome = biomes[lz * CHUNK_X + lx] ?? 'plains';
      const surface = at(lx, h, lz);
      const roll = hash2(x, z, decorSeed);
      if (surface === BLOCK.grass && roll < (biome === 'forest' ? 0.02 : 0.035)) {
        put(lx, h + 1, lz, BLOCK.flower);
      } else if (surface === BLOCK.sand && biome === 'desert' && roll < 0.008) {
        put(lx, h + 1, lz, BLOCK.sandstone);
      } else if ((surface === BLOCK.grass || surface === BLOCK.snow) && hash2(x, z, decorSeed + 1) < 0.004) {
        put(lx, h + 1, lz, BLOCK.cobble);
      }
    }
  }

  return data;
}
