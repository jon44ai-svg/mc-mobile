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
 * generating a chunk checks every origin whose canopy (radius 3) could reach
 * into it, stamping only the voxels that fall inside. Canopies are stamped
 * (air-only) before trunks, so the result is identical no matter which side
 * of a border a voxel is generated from.
 *
 * Batch 1 parity (#19/#20): height shaping and biome selection are the
 * bounded generator's, verbatim — same climate fields, salts and
 * thresholds — so for 'normal'/'mountains'/'flat', chunkHeightAt and
 * chunkBiomeAt agree with TerrainGenerator.heightAt/biomeAt at every world
 * column, and streaming contains jungle/swamp/savanna biomes, carved
 * rivers and lake depressions, not just the bounded world. Column fill,
 * tree species/shapes and decor mirror the bounded rules too. Note the
 * bounded river/swamp shaping can step more than 2 blocks between
 * adjacent columns (steep valley banks, swamp pool edges); that is a
 * property of the height function itself, identical at chunk seams and
 * in chunk interiors — there is no seam-specific discontinuity.
 *
 * Output is still NOT byte-identical to TerrainGenerator output: there is
 * no spawn clearing, no structures and no per-world diamond floor (a
 * floor cannot be guaranteed per chunk without reshuffling neighbours).
 * The 'island' preset is bounded-world-only (it needs a footprint); here
 * it falls back to 'normal'. Determinism rules match hash.ts: integer
 * hashing plus float + - * / only, so a seed reproduces byte-for-byte
 * anywhere.
 */

export const CHUNK_X = 16;
export const CHUNK_Y = 40;
export const CHUNK_Z = 16;
export const CHUNK_VOLUME = CHUNK_X * CHUNK_Y * CHUNK_Z;
export const CHUNK_WATER_LEVEL = 11;
/** Canopy radius of the largest tree (jungle/acacia); origins this far outside can reach in. */
export const TREE_CANOPY_RADIUS = 3;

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
// Hoisted octave tables (same values as the bounded generator's inline
// literals): per-column array/object literals were measurable GC churn
// at 256 columns + tree cells per chunk.
const TEMP_OCTAVES = [
  { freq: 0.03, amp: 0.7 },
  { freq: 0.09, amp: 0.3 },
] as const;
const MOIST_OCTAVES = [
  { freq: 0.04, amp: 0.7 },
  { freq: 0.11, amp: 0.3 },
] as const;
const RIDGE_OCTAVES = [{ freq: 0.03, amp: 1 }] as const;
const POOL_OCTAVES = [{ freq: 0.09, amp: 1 }] as const;
const LAKE_OCTAVES = [{ freq: 0.045, amp: 1 }] as const;
const RIVER_OCTAVES = [{ freq: 0.04, amp: 1 }] as const;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const normalisePreset = (preset: ChunkPreset): 'normal' | 'flat' | 'mountains' =>
  preset === 'flat' || preset === 'mountains' ? preset : 'normal';

interface Climate {
  temp: number;
  moist: number;
}

/**
 * Raw climate fields in [0, 1]; biome selection applies the altitude
 * lapse. `out` lets generation reuse one scratch object per chunk
 * instead of allocating per column (values are consumed synchronously).
 */
function climateAt(seed: number, x: number, z: number, out: Climate = { temp: 0, moist: 0 }): Climate {
  out.temp = fbm2(x, z, saltedSeed(seed, SALT.temp), TEMP_OCTAVES);
  out.moist = fbm2(x, z, saltedSeed(seed, SALT.moist), MOIST_OCTAVES);
  return out;
}

/** Swamp-eligible climate (warm, very wet); shared by height + biome. */
const isSwampClimate = (temp: number, moist: number): boolean => moist > 0.66 && temp >= 0.36 && temp <= 0.6;

/**
 * Water-feature height shaping, verbatim from TerrainGenerator (never
 * raises h): swamp lowlands flatten to wl+2 with shallow pools at wl-1,
 * lake blobs depress lowland terrain below water level, and the river
 * contour carves a valley whose bed sits at wl-2 so the static fill
 * leaves a 2-deep channel with sand/clay banks (beach/ocean column fill).
 */
function shapeWaterFeatures(seed: number, x: number, z: number, baseH: number, climate?: Climate): number {
  const wl = CHUNK_WATER_LEVEL;
  let h = baseH;

  // Swamp: flatten wet lowlands; pool noise dips patches under water.
  if (h <= wl + 5) {
    const { temp, moist } = climate ?? climateAt(seed, x, z);
    if (isSwampClimate(temp, moist)) {
      const pool = fbm2(x, z, saltedSeed(seed, SALT.lake + 7), POOL_OCTAVES);
      h = Math.min(h, pool > 0.6 ? wl - 1 : wl + 2);
    }
  }

  // Lakes: smooth depressions, faded out as terrain rises so a blob on
  // a hillside shallows instead of cliff-cutting it.
  const lake = fbm2(x, z, saltedSeed(seed, SALT.lake), LAKE_OCTAVES);
  if (lake > 0.75 && h > wl - 2) {
    const depth = clamp((lake - 0.75) / 0.08, 0, 1); // 0 at rim, 1 in core
    const target = wl + 1 - Math.round(depth * 3); // rim wl+1, core wl-2
    const strength = clamp((wl + 8 - h) / 4, 0, 1); // lowland only
    if (strength > 0 && target < h) h = Math.round(h + (target - h) * strength);
  }

  // Rivers: valley along the r = 0.5 contour. d is distance in field
  // units; the core (d <= 0.012, ~2-3 blocks wide) reaches the bed,
  // banks blend back to the surrounding height by d = 0.035.
  if (h > wl + 1) {
    const r = fbm2(x, z, saltedSeed(seed, SALT.river), RIVER_OCTAVES);
    const d = Math.abs(r - 0.5);
    if (d < 0.035) {
      const t = clamp((0.035 - d) / 0.023, 0, 1);
      const smoothT = t * t * (3 - 2 * t);
      const desired = wl + 1 - 3 * smoothT; // bank wl+1 -> bed wl-2
      if (desired < h) h = Math.round(h + (desired - h) * smoothT);
    }
  }
  return h;
}

/**
 * Surface height at a world column, optionally reusing a climate sample
 * (generation samples climate once per column for height + biome).
 * Identical to TerrainGenerator.heightAt for normal/mountains/flat.
 */
function heightAt(seed: number, x: number, z: number, preset: ChunkPreset, climate?: Climate): number {
  const wl = CHUNK_WATER_LEVEL;
  const cap = CHUNK_Y - 8;
  const kind = normalisePreset(preset);
  if (kind === 'flat') return clamp(wl + 1, 4, cap);
  const octaves = kind === 'mountains' ? MOUNTAIN_OCTAVES : HEIGHT_OCTAVES;
  const n = fbm2(x, z, saltedSeed(seed, SALT.height), octaves);
  let h: number;
  if (kind === 'mountains') {
    const r = fbm2(x, z, saltedSeed(seed, SALT.height + 16), RIDGE_OCTAVES);
    const ridge = 1 - Math.abs(2 * r - 1);
    h = Math.round(wl + 1 + (n - 0.5) * 2 * 10 + ridge * ridge * 9);
  } else {
    h = Math.round(wl + 3 + (n - 0.5) * 2 * 8.5);
  }
  h = shapeWaterFeatures(seed, x, z, h, climate);
  return clamp(h, 3, cap);
}

/** Surface height (topmost terrain y) at a world column. Pure in world coords. */
export function chunkHeightAt(seed: number, x: number, z: number, preset: ChunkPreset = 'normal'): number {
  return heightAt(seed | 0, x, z, preset);
}

/** Biome from height + climate, verbatim from TerrainGenerator. */
function biomeAt(seed: number, x: number, z: number, preset: ChunkPreset, h: number, climate?: Climate): Biome {
  const wl = CHUNK_WATER_LEVEL;
  if (normalisePreset(preset) === 'flat') return 'plains';
  if (h >= wl + 13) return 'snow'; // snow caps, whatever the climate
  const known = climate ?? climateAt(seed, x, z);
  const temp = known.temp - Math.max(0, h - wl) * 0.014;
  const moist = known.moist;
  // Swamp claims its pools too (h down to wl-1), so it precedes the
  // beach/ocean derivation; deep water stays ocean.
  if (h >= wl - 2 && h <= wl + 4 && isSwampClimate(known.temp, moist)) return 'swamp';
  if (h < wl) return 'ocean';
  if (h <= wl + 1) return 'beach';
  if (temp < 0.32) return 'snow';
  if (temp > 0.54 && moist > 0.6) return 'jungle'; // hot + very wet
  if (temp > 0.56 && moist < 0.5) return 'desert';
  if (temp > 0.5 && moist < 0.54) return 'savanna'; // warm, dry-ish
  if (moist > 0.54) return 'forest';
  return 'plains';
}

/** Biome at a world column (climate + height), identical to the bounded rules. */
export function chunkBiomeAt(
  seed: number,
  x: number,
  z: number,
  preset: ChunkPreset = 'normal',
  height?: number,
): Biome {
  const s = seed | 0;
  const h = height ?? heightAt(s, x, z, preset);
  return biomeAt(s, x, z, preset, h);
}

type TreeKind = 'oak' | 'pine' | 'jungle' | 'acacia' | 'swamp';

interface TreeOrigin {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly kind: TreeKind;
  readonly trunk: number;
  /** Acacia branch direction (+1/-1); 0 for other kinds. */
  readonly branchDx: number;
}

/** Canopy layers as [dy from trunk top, radius], verbatim from bounded #tree. */
const CANOPY_LAYERS: Readonly<Record<TreeKind, readonly (readonly [number, number])[]>> = {
  pine: [
    [-4, 2],
    [-3, 1],
    [-2, 2],
    [-1, 1],
    [0, 1],
    [1, 0],
  ],
  jungle: [
    [-2, 3],
    [-1, 2],
    [0, 2],
    [1, 1],
  ],
  acacia: [
    [0, 3],
    [1, 2],
  ],
  swamp: [
    [-2, 2],
    [-1, 2],
    [0, 1],
  ],
  oak: [
    [-2, 2],
    [-1, 2],
    [0, 1],
    [1, 1],
  ],
};

const treeLogId = (kind: TreeKind): number =>
  kind === 'jungle' ? BLOCK.jungleLog : kind === 'acacia' ? BLOCK.acaciaLog : BLOCK.log;
const treeLeafId = (kind: TreeKind): number =>
  kind === 'jungle' ? BLOCK.jungleLeaves : kind === 'acacia' ? BLOCK.acaciaLeaves : BLOCK.leaves;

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
  const climateScratch: Climate = { temp: 0, moist: 0 };
  const cellX0 = Math.floor((x0 - TREE_CANOPY_RADIUS) / 4);
  const cellX1 = Math.floor((x1 + TREE_CANOPY_RADIUS) / 4);
  const cellZ0 = Math.floor((z0 - TREE_CANOPY_RADIUS) / 4);
  const cellZ1 = Math.floor((z1 + TREE_CANOPY_RADIUS) / 4);
  for (let cellX = cellX0; cellX <= cellX1; cellX++) {
    for (let cellZ = cellZ0; cellZ <= cellZ1; cellZ++) {
      const x = cellX * 4 + Math.floor(hash2(cellX, cellZ, treeSeed) * 4);
      const z = cellZ * 4 + Math.floor(hash2(cellX, cellZ, treeSeed + 1) * 4);
      // Density roll first: above the densest biome's 0.85 (flat: 0.18)
      // no biome can accept a tree, so skip the climate/height sample.
      const densityRoll = hash2(x, z, treeSeed + 2);
      if (densityRoll >= (kind === 'flat' ? 0.18 : 0.85)) continue;
      // One climate sample feeds height shaping + biome (perf budget).
      const climate = kind === 'flat' ? undefined : climateAt(seed, x, z, climateScratch);
      const h = heightAt(seed, x, z, preset, climate);
      const biome = biomeAt(seed, x, z, preset, h, climate);
      // Densities verbatim from the bounded generator; flat streaming
      // worlds still need wood (no bounded starter grove).
      const density =
        kind === 'flat'
          ? 0.18
          : biome === 'jungle'
            ? 0.85
            : biome === 'forest'
              ? 0.55
              : biome === 'swamp'
                ? 0.3
                : biome === 'savanna'
                  ? 0.22
                  : biome === 'snow'
                    ? 0.22
                    : biome === 'plains'
                      ? 0.18
                      : 0;
      if (density === 0 || densityRoll >= density) continue;
      if (h <= CHUNK_WATER_LEVEL + 1) continue;
      // Surface must accept a tree, mirroring the column fill below:
      // grass/snow generally, mud in swamp, sand patches in savanna;
      // rocky heights (>= wl+10, non-snow, non-sand-patch) are
      // stone/gravel, matching the bounded generator's surface check.
      const savannaSand = biome === 'savanna' && hash2(x, z, saltedSeed(seed, SALT.decor + 11)) < 0.35;
      const surfaceOk = biome === 'snow' || biome === 'swamp' || savannaSand || h < CHUNK_WATER_LEVEL + 10;
      if (!surfaceOk) continue;
      const maxSlope = biome === 'jungle' ? 2 : 1; // jungle climbs hillsides
      let slopeOk = true;
      for (const [nx, nz] of [
        [x + 1, z],
        [x - 1, z],
        [x, z + 1],
        [x, z - 1],
      ] as const) {
        if (Math.abs(heightAt(seed, nx, nz, preset) - h) > maxSlope) slopeOk = false;
      }
      if (!slopeOk) continue;
      const treeKind: TreeKind =
        biome === 'jungle'
          ? 'jungle'
          : biome === 'savanna'
            ? 'acacia'
            : biome === 'swamp'
              ? 'swamp'
              : biome === 'snow'
                ? 'pine'
                : 'oak';
      const roll = hash2(x, z, saltedSeed(seed, SALT.tree + 3));
      // Jungle towers (7-10), acacia mid-height under a flat top, swamp
      // oaks low and droopy, pine/oak as before.
      const trunk =
        treeKind === 'jungle'
          ? 7 + Math.floor(roll * 4)
          : treeKind === 'acacia'
            ? 5 + Math.floor(roll * 2)
            : treeKind === 'pine'
              ? 6 + Math.floor(roll * 3)
              : 4 + Math.floor(roll * 3);
      if (h + trunk + 2 >= CHUNK_Y) continue;
      origins.push({
        x,
        z,
        groundY: h,
        kind: treeKind,
        trunk,
        branchDx: treeKind === 'acacia' ? (roll < 0.5 ? 1 : -1) : 0,
      });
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
  const climateScratch: Climate = { temp: 0, moist: 0 };
  for (let lx = 0; lx < CHUNK_X; lx++) {
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const x = x0 + lx;
      const z = z0 + lz;
      // One climate sample per column feeds height shaping + biome.
      const climate = kind === 'flat' ? undefined : climateAt(s, x, z, climateScratch);
      const h = heightAt(s, x, z, preset, climate);
      const biome = biomeAt(s, x, z, preset, h, climate);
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
                : biome === 'swamp'
                  ? BLOCK.mud
                  : biome === 'savanna' && hash2(x, z, saltedSeed(s, SALT.decor + 11)) < 0.35
                    ? BLOCK.sand // dry savanna patches in the grass
                    : rocky
                      ? hash2(x, z, saltedSeed(s, SALT.gravel)) < 0.3
                        ? BLOCK.gravel
                        : BLOCK.stone
                      : BLOCK.grass;
        } else if (y >= h - 3) {
          const roll = hash3(x >> 1, y, z >> 1, saltedSeed(s, SALT.decor + 7));
          if (biome === 'beach' || biome === 'ocean') {
            id = roll < 0.45 ? BLOCK.clay : roll < 0.85 ? BLOCK.sand : BLOCK.gravel;
          } else if (biome === 'swamp') {
            id = roll < 0.55 ? BLOCK.mud : BLOCK.dirt;
          } else if (biome === 'savanna') {
            id = roll < 0.3 ? BLOCK.sand : BLOCK.dirt;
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
  // then trunks, then acacia branches — border-consistent: a voxel is
  // only ever written by the chunk containing it, and every origin that
  // could stamp it is in `origins` (canopy radius 3 search margin).
  const origins = treeOriginsNear(s, preset, x0, z0, x0 + CHUNK_X - 1, z0 + CHUNK_Z - 1);
  for (const tree of origins) {
    const top = tree.groundY + tree.trunk;
    const layers = CANOPY_LAYERS[tree.kind];
    for (const [dy, radius] of layers) {
      const y = top + dy;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (dx === 0 && dz === 0 && y <= top) continue;
          const lx = tree.x + dx - x0;
          const lz = tree.z + dz - z0;
          if (lx < 0 || lx >= CHUNK_X || lz < 0 || lz >= CHUNK_Z) continue;
          const corner = Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 0;
          if (corner && hash3(tree.x + dx, y, tree.z + dz, saltedSeed(s, SALT.tree + 4)) < 0.6) continue;
          if (at(lx, y, lz) === AIR) put(lx, y, lz, treeLeafId(tree.kind));
        }
      }
    }
  }
  for (const tree of origins) {
    const lx = tree.x - x0;
    const lz = tree.z - z0;
    if (lx < 0 || lx >= CHUNK_X || lz < 0 || lz >= CHUNK_Z) continue;
    for (let y = tree.groundY + 1; y <= tree.groundY + tree.trunk; y++) put(lx, y, lz, treeLogId(tree.kind));
  }
  for (const tree of origins) {
    if (tree.kind !== 'acacia') continue;
    // One diagonal branch log under the crown, as bounded. The branch
    // voxel's own chunk evaluates the air/leaf condition, so the result
    // is the same from either side of a border.
    const top = tree.groundY + tree.trunk;
    const lx = tree.x + tree.branchDx - x0;
    const lz = tree.z - z0;
    if (lx < 0 || lx >= CHUNK_X || lz < 0 || lz >= CHUNK_Z) continue;
    const current = at(lx, top - 1, lz);
    if (current === AIR || current === BLOCK.acaciaLeaves) put(lx, top - 1, lz, BLOCK.acaciaLog);
  }

  // Flowers / surface rocks: per-column hash, inside this chunk only.
  // Swamp pools get lily-ish flowers floating on the water surface.
  const decorSeed = saltedSeed(s, SALT.decor);
  for (let lx = 0; lx < CHUNK_X; lx++) {
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const h = heights[lz * CHUNK_X + lx] ?? 0;
      const x = x0 + lx;
      const z = z0 + lz;
      const biome = biomes[lz * CHUNK_X + lx] ?? 'plains';
      if (biome === 'swamp' && h === wl - 1 && at(lx, wl + 1, lz) === AIR) {
        // Lily/reed flower just above the pool surface; the water cell
        // itself stays water (fill invariant).
        if (hash2(x, z, decorSeed + 3) < 0.1) put(lx, wl + 1, lz, BLOCK.flower);
        continue;
      }
      if (h <= wl || at(lx, h + 1, lz) !== AIR) continue;
      const surface = at(lx, h, lz);
      const roll = hash2(x, z, decorSeed);
      const flowerChance = biome === 'jungle' ? 0.06 : biome === 'forest' ? 0.02 : biome === 'savanna' ? 0.015 : 0.035;
      if ((surface === BLOCK.grass || surface === BLOCK.mud) && roll < flowerChance) {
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
