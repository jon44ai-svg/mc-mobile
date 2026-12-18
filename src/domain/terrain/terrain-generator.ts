import { AIR, BLOCK } from '../../config/blocks';
import type { IBlockSink, IBlockSource, IWorldDimensions, IWorldGenerator } from '../contracts';
import { Rng } from '../rng';
import { SALT, Lattice3, fbm2, hash2, hash3, noise2, saltedSeed } from './hash';

/**
 * TerrainGenerator v2: deterministic procedural worldgen.
 *
 * Pipeline (each stage domain-separated by salt/stream, so tuning one
 * feature never reshuffles the others):
 *   heightmap (fbm value noise, preset shaping, swamp flattening, lake
 *   depressions, river-valley carve) -> climate/biome per column
 *   -> column fill (bedrock/stone/sub-surface/surface) -> lattice-3D caves
 *   -> depth-banded ore veins -> static water fill -> trees/flowers/rocks
 *   -> 1-2 ruined structures -> spawn clearing.
 *
 * Batch 1 (#19/#20): jungle/swamp/savanna biomes from the existing
 * temperature/moisture fields; rivers are the zero-crossing contour of a
 * dedicated noise field carved into the heightmap itself (so heightAt,
 * water fill, caves and spawn all agree), lakes are lowland depressions
 * of a second field. All shaping is a pure function of (x, z, seed) for
 * normal/mountains — no footprint dependence — so chunk streaming can
 * reuse it at any offset. Flat is unchanged; island keeps its ocean
 * falloff without river/lake carving.
 *
 * Pure domain: no Three/DOM. Generation builds a local voxel buffer, then
 * flushes through the IBlockSink contract inside world.transact() when the
 * sink offers it. Every voxel is written (air included), so regenerating
 * into a previously-built world is regen-safe: no stale blocks survive.
 *
 * Determinism is a save-format feature: integer hashing + float + - * /
 * only, no Math.random/Date/transcendentals. Same seed+preset+size always
 * produces identical bytes; bump GEN_VERSION if output ever changes.
 */

export const GEN_VERSION = 3; // v3: jungle/swamp/savanna biomes, rivers, lakes (v2: diamond floor + flat grove)

/** Guaranteed minimum diamond-ore blocks for a footprint (progression floor). */
export function minimumDiamondOre(sizeX: number, sizeZ: number): number {
  return Math.max(6, Math.ceil((sizeX * sizeZ) / 384));
}
export const DEFAULT_WATER_LEVEL = 11;

export type TerrainPreset = 'normal' | 'flat' | 'island' | 'mountains';
export type Biome = 'plains' | 'forest' | 'desert' | 'snow' | 'beach' | 'ocean' | 'jungle' | 'swamp' | 'savanna';

export interface TerrainOptions {
  readonly seed: number;
  readonly preset?: TerrainPreset;
  /** Topmost water y. Defaults to 11 (CONFIG.world.waterLevel). */
  readonly waterLevel?: number;
  /** World footprint hint for heightAt/biomeAt before generate() runs. */
  readonly size?: number;
}

export interface SpawnPoint {
  /** Feet position (block centres on x/z, standing on the surface block). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

interface Dims {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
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

const GROUND_BLOCKS: ReadonlySet<number> = new Set([
  BLOCK.grass,
  BLOCK.dirt,
  BLOCK.stone,
  BLOCK.sand,
  BLOCK.cobble,
  BLOCK.snow,
  BLOCK.gravel,
  BLOCK.sandstone,
  BLOCK.clay,
  BLOCK.mud,
]);

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export class TerrainGenerator implements IWorldGenerator {
  readonly seed: number;
  readonly preset: TerrainPreset;
  readonly waterLevel: number;
  readonly #sizeHint: number;
  #lastDims: Dims | null = null;

  /** Accepts the v2 options object, or a bare seed (v1 call sites). */
  constructor(seedOrOptions: number | TerrainOptions) {
    const options: TerrainOptions = typeof seedOrOptions === 'number' ? { seed: seedOrOptions } : seedOrOptions;
    this.seed = Number.isFinite(options.seed) ? options.seed | 0 : 0;
    this.preset =
      options.preset === 'flat' || options.preset === 'island' || options.preset === 'mountains'
        ? options.preset
        : 'normal';
    this.waterLevel = Number.isFinite(options.waterLevel)
      ? clamp(Math.floor(options.waterLevel as number), 1, 32)
      : DEFAULT_WATER_LEVEL;
    this.#sizeHint =
      Number.isFinite(options.size) && (options.size as number) > 0 ? Math.floor(options.size as number) : 48;
  }

  /** Bilinear value noise in [0, 1] (kept from v1 for callers/tests). */
  noise2(x: number, z: number): number {
    return noise2(x, z, this.seed);
  }

  /**
   * Surface height at a column (topmost terrain y, before trees/structures).
   * `maxY` is the world height (sy); sizeX/sizeZ default to the last
   * generated world, then the constructor size hint (island falloff needs
   * the footprint).
   */
  heightAt(x: number, z: number, maxY = 40, sizeX?: number, sizeZ?: number): number {
    const dims = this.#dimsFor(maxY, sizeX, sizeZ);
    return this.#height(x, z, dims);
  }

  /** Biome at a column (climate + height; beach/ocean derive from water). */
  biomeAt(x: number, z: number, maxY = 40, sizeX?: number, sizeZ?: number): Biome {
    const dims = this.#dimsFor(maxY, sizeX, sizeZ);
    return this.#biome(x, z, this.#height(x, z, dims));
  }

  /**
   * Safe spawn search over a generated world: spiral out from the centre
   * for the first dry column with ground surface, solid block below, two
   * blocks of headroom and gentle slope; relaxes slope, then dryness, then
   * falls back to the best available column. Never mutates the world.
   */
  spawnPoint(world: IBlockSource & IWorldDimensions): SpawnPoint {
    return findSpawn((x, y, z) => world.get(x, y, z), world, this.waterLevel);
  }

  generate(world: IBlockSink & IWorldDimensions): void {
    const dims: Dims = { sx: world.sx, sy: world.sy, sz: world.sz };
    this.#lastDims = dims;
    const { sx, sy, sz } = dims;
    const data = new Uint8Array(sx * sy * sz);
    const heights = new Int16Array(sx * sz);
    const biomes: Biome[] = Array.from({ length: sx * sz }, (): Biome => 'plains');
    const idx = (x: number, y: number, z: number): number => (y * sz + z) * sx + x;
    const inBounds = (x: number, y: number, z: number): boolean =>
      x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz;
    const get = (x: number, y: number, z: number): number => (inBounds(x, y, z) ? (data[idx(x, y, z)] ?? AIR) : AIR);
    const set = (x: number, y: number, z: number, id: number): void => {
      if (inBounds(x, y, z) && !(y === 0 && id !== BLOCK.bedrock)) data[idx(x, y, z)] = id;
    };

    this.#fillColumns(dims, heights, biomes, set);
    if (this.preset !== 'flat') this.#carveCaves(dims, heights, get, set);
    // Ores run for flat too: a flat survival world with no coal/iron/diamond
    // underground is a progression soft-lock, however clean the plot looks.
    this.#placeOres(dims, get, set);
    this.#fillWater(dims, heights, set);
    if (this.preset !== 'flat') {
      this.#decorate(dims, heights, biomes, get, set);
      this.#placeStructures(dims, heights, biomes, get, set);
      // Clear leaves/decor over the chosen spawn so the player never
      // materialises inside a canopy.
      const spawn = findSpawn(get, dims, this.waterLevel);
      const gx = Math.floor(spawn.x);
      const gz = Math.floor(spawn.z);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let y = spawn.y; y <= spawn.y + 1; y++) {
            // Never clear at/below a column's terrain height: a canopy
            // leaf can sit at a hillside neighbour's surface level, and
            // the surface block must survive (heightAt invariant).
            if (y <= (heights[(gz + dz) * sx + (gx + dx)] ?? 0)) continue;
            const id = get(gx + dx, y, gz + dz);
            if (
              id === BLOCK.leaves ||
              id === BLOCK.jungleLeaves ||
              id === BLOCK.acaciaLeaves ||
              id === BLOCK.flower ||
              id === BLOCK.torch
            )
              set(gx + dx, y, gz + dz, AIR);
          }
        }
      }
    } else {
      this.#flatStarterGrove(dims, heights, get, set);
    }
    this.#guaranteeDiamonds(dims, get, set);

    // Flush: reconcile every voxel (air included) so regen clears stale
    // blocks. When the sink is also a source, unchanged voxels are skipped
    // so onChange payloads carry only real diffs.
    const source = world as IBlockSink & IWorldDimensions & { get?: (x: number, y: number, z: number) => number };
    const flush = (): void => {
      for (let y = 0; y < sy; y++) {
        for (let z = 0; z < sz; z++) {
          for (let x = 0; x < sx; x++) {
            const id = data[idx(x, y, z)] ?? AIR;
            if (typeof source.get !== 'function' || source.get(x, y, z) !== id) world.set(x, y, z, id);
          }
        }
      }
    };
    const transactable = world as IBlockSink & IWorldDimensions & { transact?: (fn: () => void) => void };
    if (typeof transactable.transact === 'function') transactable.transact(flush);
    else flush();
  }

  // --- heightmap & biomes ---------------------------------------------------

  #dimsFor(maxY: number, sizeX?: number, sizeZ?: number): Dims {
    return {
      sx: sizeX ?? this.#lastDims?.sx ?? this.#sizeHint,
      sy: maxY,
      sz: sizeZ ?? this.#lastDims?.sz ?? this.#sizeHint,
    };
  }

  #height(x: number, z: number, dims: Dims, climate?: { temp: number; moist: number }): number {
    const wl = this.waterLevel;
    const cap = Math.max(4, dims.sy - 8);
    if (this.preset === 'flat') return clamp(wl + 1, 4, cap);

    const octaves = this.preset === 'mountains' ? MOUNTAIN_OCTAVES : HEIGHT_OCTAVES;
    const n = fbm2(x, z, saltedSeed(this.seed, SALT.height), octaves);
    let h: number;
    if (this.preset === 'mountains') {
      const r = fbm2(x, z, saltedSeed(this.seed, SALT.height + 16), [{ freq: 0.03, amp: 1 }]);
      const ridge = 1 - Math.abs(2 * r - 1);
      h = Math.round(wl + 1 + (n - 0.5) * 2 * 10 + ridge * ridge * 9);
    } else {
      h = Math.round(wl + 3 + (n - 0.5) * 2 * 8.5);
    }
    if (this.preset === 'island') {
      const dx = (x - dims.sx / 2) / (dims.sx / 2);
      const dz = (z - dims.sz / 2) / (dims.sz / 2);
      const falloff = clamp(1.35 - 1.5 * (dx * dx + dz * dz), 0, 1);
      const floor = wl - 5;
      h = Math.floor(floor + (h + 1 - floor) * falloff);
      return clamp(h, 3, cap);
    }
    h = this.#shapeWaterFeatures(x, z, h, climate);
    return clamp(h, 3, cap);
  }

  /** Raw climate fields in [0, 1]; #biome applies the altitude lapse. */
  #climate(x: number, z: number): { temp: number; moist: number } {
    return {
      temp: fbm2(x, z, saltedSeed(this.seed, SALT.temp), [
        { freq: 0.03, amp: 0.7 },
        { freq: 0.09, amp: 0.3 },
      ]),
      moist: fbm2(x, z, saltedSeed(this.seed, SALT.moist), [
        { freq: 0.04, amp: 0.7 },
        { freq: 0.11, amp: 0.3 },
      ]),
    };
  }

  /** Swamp-eligible climate (warm, very wet); shared by height + biome. */
  #isSwampClimate(temp: number, moist: number): boolean {
    return moist > 0.66 && temp >= 0.36 && temp <= 0.6;
  }

  /**
   * Water-feature height shaping for normal/mountains (never raises h):
   * swamp lowlands flatten to wl+2 with shallow pools at wl-1, lake blobs
   * depress lowland terrain below water level, and the river contour
   * carves a valley whose bed sits at wl-2 so the static fill leaves a
   * 2-deep channel with sand/clay banks (beach/ocean column fill).
   */
  #shapeWaterFeatures(x: number, z: number, baseH: number, climate?: { temp: number; moist: number }): number {
    const wl = this.waterLevel;
    let h = baseH;

    // Swamp: flatten wet lowlands; pool noise dips patches under water.
    if (h <= wl + 5) {
      const { temp, moist } = climate ?? this.#climate(x, z);
      if (this.#isSwampClimate(temp, moist)) {
        const pool = fbm2(x, z, saltedSeed(this.seed, SALT.lake + 7), [{ freq: 0.09, amp: 1 }]);
        h = Math.min(h, pool > 0.6 ? wl - 1 : wl + 2);
      }
    }

    // Lakes: smooth depressions, faded out as terrain rises so a blob on
    // a hillside shallows instead of cliff-cutting it.
    const lake = fbm2(x, z, saltedSeed(this.seed, SALT.lake), [{ freq: 0.045, amp: 1 }]);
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
      const r = fbm2(x, z, saltedSeed(this.seed, SALT.river), [{ freq: 0.04, amp: 1 }]);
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

  #biome(x: number, z: number, h: number, knownClimate?: { temp: number; moist: number }): Biome {
    const wl = this.waterLevel;
    if (this.preset === 'flat') return 'plains';
    if (h >= wl + 13) return 'snow'; // snow caps, whatever the climate
    const climate = knownClimate ?? this.#climate(x, z);
    const temp = climate.temp - Math.max(0, h - wl) * 0.014;
    const moist = climate.moist;
    // Swamp claims its pools too (h down to wl-1), so it precedes the
    // beach/ocean derivation; deep water stays ocean.
    if (h >= wl - 2 && h <= wl + 4 && this.#isSwampClimate(climate.temp, moist)) return 'swamp';
    if (h < wl) return 'ocean';
    if (h <= wl + 1) return 'beach';
    if (temp < 0.32) return 'snow';
    if (temp > 0.54 && moist > 0.6) return 'jungle'; // hot + very wet
    if (temp > 0.56 && moist < 0.5) return 'desert';
    if (temp > 0.5 && moist < 0.54) return 'savanna'; // warm, dry-ish
    if (moist > 0.54) return 'forest';
    return 'plains';
  }

  // --- pipeline stages ------------------------------------------------------

  #fillColumns(
    dims: Dims,
    heights: Int16Array,
    biomes: Biome[],
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const wl = this.waterLevel;
    for (let x = 0; x < dims.sx; x++) {
      for (let z = 0; z < dims.sz; z++) {
        // One climate sample per column feeds both height shaping and
        // biome selection (generation perf budget).
        const climate = this.preset === 'flat' ? undefined : this.#climate(x, z);
        const h = this.#height(x, z, dims, climate);
        const biome = this.#biome(x, z, h, climate);
        heights[z * dims.sx + x] = h;
        biomes[z * dims.sx + x] = biome;
        const rocky = h >= wl + 10 && biome !== 'snow' && biome !== 'desert';
        for (let y = 0; y <= h; y++) {
          let id: number = BLOCK.stone;
          if (y === 0) {
            id = BLOCK.bedrock;
          } else if (
            y === 1 &&
            this.preset !== 'flat' &&
            hash3(x >> 1, y, z >> 1, saltedSeed(this.seed, SALT.bedrock)) < 0.3
          ) {
            id = BLOCK.bedrock; // rough bedrock floor
          } else if (y === h) {
            id =
              biome === 'beach' || biome === 'ocean' || biome === 'desert'
                ? BLOCK.sand
                : biome === 'snow'
                  ? BLOCK.snow
                  : biome === 'swamp'
                    ? BLOCK.mud
                    : biome === 'savanna' && hash2(x, z, saltedSeed(this.seed, SALT.decor + 11)) < 0.35
                      ? BLOCK.sand // dry savanna patches in the grass
                      : rocky
                        ? hash2(x, z, saltedSeed(this.seed, SALT.gravel)) < 0.3
                          ? BLOCK.gravel
                          : BLOCK.stone
                        : BLOCK.grass;
          } else if (y >= h - 3) {
            // Sub-surface: beaches/water floors mix sand + clay (+ gravel),
            // desert is sand over sandstone, elsewhere dirt.
            const roll = hash3(x >> 1, y, z >> 1, saltedSeed(this.seed, SALT.decor + 7));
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
          set(x, y, z, id);
        }
      }
    }
  }

  #carveCaves(
    dims: Dims,
    heights: Int16Array,
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const caveA = new Lattice3(saltedSeed(this.seed, SALT.caveA), 6, dims.sx, dims.sy, dims.sz);
    // B sampled with y squashed (x1.6) for horizontal tunnel bias; lattice
    // is built taller so squashed samples stay in range.
    const caveB = new Lattice3(saltedSeed(this.seed, SALT.caveB), 3, dims.sx, dims.sy * 2, dims.sz);
    for (let x = 0; x < dims.sx; x++) {
      for (let z = 0; z < dims.sz; z++) {
        const h = heights[z * dims.sx + x] ?? 0;
        if (h <= this.waterLevel) continue; // never drain lakes/seas
        // y in [2, h-3]: never bedrock, never the surface block itself;
        // entrances form where a hillside exposes the cave.
        for (let y = 2; y <= h - 3; y++) {
          const fade = Math.min(0.07, (h - y) * 0.004); // widen with depth
          if (caveA.sample(x, y, z) > 0.66 - fade && caveB.sample(x, y * 1.6, z) > 0.63 - fade) {
            const id = get(x, y, z);
            if (id !== AIR && id !== BLOCK.bedrock) set(x, y, z, AIR);
          }
        }
      }
    }
  }

  #placeOres(
    dims: Dims,
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    // 2x2x2 cell rolls clump ores into veins; priority diamond>gold>iron>
    // coal. Depth bands make deep mining pay (diamond only near bedrock).
    const oreSeed = saltedSeed(this.seed, SALT.ore);
    const gravelSeed = saltedSeed(this.seed, SALT.gravel);
    // Roll once per 2x2x2 cell, then stamp the cell's stone voxels whose
    // y is inside the ore's depth band.
    for (let cy = 1; cy * 2 < dims.sy; cy++) {
      for (let cz = 0; cz * 2 < dims.sz; cz++) {
        for (let cx = 0; cx * 2 < dims.sx; cx++) {
          let id = 0;
          let maxY = dims.sy;
          if (hash3(cx, cy, cz, oreSeed + 4) < 0.0009) {
            id = BLOCK.diamondOre;
            maxY = 6;
          } else if (hash3(cx, cy, cz, oreSeed + 3) < 0.0018) {
            id = BLOCK.goldOre;
            maxY = 10;
          } else if (hash3(cx, cy, cz, oreSeed + 2) < 0.0045) {
            id = BLOCK.ironOre;
            maxY = 20;
          } else if (hash3(cx, cy, cz, oreSeed + 1) < 0.008) {
            id = BLOCK.coalOre;
          } else if (hash3(cx, cy, cz, gravelSeed) < 0.01) {
            id = BLOCK.gravel;
          }
          if (id === 0) continue;
          for (let y = cy * 2; y <= Math.min(cy * 2 + 1, maxY); y++) {
            for (let z = cz * 2; z <= Math.min(cz * 2 + 1, dims.sz - 1); z++) {
              for (let x = cx * 2; x <= Math.min(cx * 2 + 1, dims.sx - 1); x++) {
                if (get(x, y, z) === BLOCK.stone) set(x, y, z, id);
              }
            }
          }
        }
      }
    }
  }

  /**
   * Diamond progression floor. Natural veins are Poisson-ish: ~25% of
   * 48x48 worlds rolled zero diamond ore, making the diamond tier
   * unreachable through no fault of the player. Top up deterministically
   * (own RNG stream, stone-only, same y<=6 depth band) to
   * minimumDiamondOre(); worlds already above the floor are untouched.
   */
  #guaranteeDiamonds(
    dims: Dims,
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const minimum = minimumDiamondOre(dims.sx, dims.sz);
    let count = 0;
    for (let y = 1; y <= 6; y++)
      for (let z = 0; z < dims.sz; z++)
        for (let x = 0; x < dims.sx; x++) if (get(x, y, z) === BLOCK.diamondOre) count++;
    if (count >= minimum) return;
    const rng = new Rng(this.seed).stream('diamond-guarantee');
    const cluster = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ] as const;
    for (let attempt = 0; attempt < 600 && count < minimum; attempt++) {
      const x = rng.int(1, Math.max(1, dims.sx - 3));
      const z = rng.int(1, Math.max(1, dims.sz - 3));
      const y = rng.int(2, 5);
      for (const [dx, dy, dz] of cluster) {
        if (count >= minimum) break;
        if (get(x + dx, y + dy, z + dz) === BLOCK.stone) {
          set(x + dx, y + dy, z + dz, BLOCK.diamondOre);
          count++;
        }
      }
    }
    // Deterministic fallback scan: the guarantee is absolute wherever
    // deep stone exists (all shipped presets/sizes), never best-effort.
    for (let y = 2; y <= 6 && count < minimum; y++) {
      for (let z = 0; z < dims.sz && count < minimum; z++) {
        for (let x = 0; x < dims.sx && count < minimum; x++) {
          if (get(x, y, z) === BLOCK.stone) {
            set(x, y, z, BLOCK.diamondOre);
            count++;
          }
        }
      }
    }
  }

  /**
   * Flat-preset starter resources. Flat used to be grass/dirt/stone only:
   * no wood (no planks/sticks/tools), no leaves (no apples), no ores — a
   * survival soft-lock. A small deterministic grove away from spawn plus
   * sparse flowers keeps the plot readable while making wood/food/tool
   * progression possible; underground ores + the diamond floor do the rest.
   * Passive mobs already spawn on flat grass for meat/eggs.
   */
  #flatStarterGrove(
    dims: Dims,
    heights: Int16Array,
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const cx = Math.floor(dims.sx / 2);
    const cz = Math.floor(dims.sz / 2);
    const offsets = [
      [-10, -8],
      [-7, -11],
      [9, -9],
      [11, 7],
      [-11, 9],
      [8, 11],
    ] as const;
    for (const [dx, dz] of offsets) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 3 || z < 3 || x >= dims.sx - 3 || z >= dims.sz - 3) continue;
      const h = heights[z * dims.sx + x] ?? this.waterLevel + 1;
      this.#tree(x, h, z, 'oak', dims, get, set);
    }
    const decorSeed = saltedSeed(this.seed, SALT.decor);
    for (let x = 1; x < dims.sx - 1; x++) {
      for (let z = 1; z < dims.sz - 1; z++) {
        if (Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2) continue; // spawn clearing
        const h = heights[z * dims.sx + x] ?? this.waterLevel + 1;
        if (get(x, h, z) === BLOCK.grass && get(x, h + 1, z) === AIR && hash2(x, z, decorSeed) < 0.012) {
          set(x, h + 1, z, BLOCK.flower);
        }
      }
    }
  }

  #fillWater(dims: Dims, heights: Int16Array, set: (x: number, y: number, z: number, id: number) => void): void {
    // Static water: fill basins to waterLevel, no flow simulation.
    const top = Math.min(this.waterLevel, dims.sy - 1);
    for (let x = 0; x < dims.sx; x++) {
      for (let z = 0; z < dims.sz; z++) {
        const h = heights[z * dims.sx + x] ?? 0;
        for (let y = h + 1; y <= top; y++) set(x, y, z, BLOCK.water);
      }
    }
  }

  #decorate(
    dims: Dims,
    heights: Int16Array,
    biomes: Biome[],
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const treeSeed = saltedSeed(this.seed, SALT.tree);
    const cx = dims.sx / 2;
    const cz = dims.sz / 2;
    // Jittered 4x4 grid: guaranteed spacing, order-independent placement.
    for (let cellX = 0; cellX * 4 < dims.sx; cellX++) {
      for (let cellZ = 0; cellZ * 4 < dims.sz; cellZ++) {
        const x = cellX * 4 + Math.floor(hash2(cellX, cellZ, treeSeed) * 4);
        const z = cellZ * 4 + Math.floor(hash2(cellX, cellZ, treeSeed + 1) * 4);
        if (x < 3 || z < 3 || x >= dims.sx - 3 || z >= dims.sz - 3) continue;
        const biome = biomes[z * dims.sx + x] ?? 'plains';
        const density =
          biome === 'jungle'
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
        if (density === 0 || hash2(x, z, treeSeed + 2) >= density) continue;
        const h = heights[z * dims.sx + x] ?? 0;
        const surface = get(x, h, z);
        const surfaceOk =
          surface === BLOCK.grass ||
          surface === BLOCK.snow ||
          (biome === 'swamp' && surface === BLOCK.mud) ||
          (biome === 'savanna' && surface === BLOCK.sand);
        if (h <= this.waterLevel + 1 || !surfaceOk) continue;
        const dx = x - cx;
        const dz = z - cz;
        if (dx * dx + dz * dz < 25) continue; // spawn clearing
        const maxSlope = biome === 'jungle' ? 2 : 1; // jungle climbs hillsides
        let slopeOk = true;
        for (const [nx, nz] of [
          [x + 1, z],
          [x - 1, z],
          [x, z + 1],
          [x, z - 1],
        ] as const) {
          if (Math.abs((heights[nz * dims.sx + nx] ?? h) - h) > maxSlope) slopeOk = false;
        }
        if (!slopeOk) continue;
        const kind =
          biome === 'jungle'
            ? 'jungle'
            : biome === 'savanna'
              ? 'acacia'
              : biome === 'swamp'
                ? 'swamp'
                : biome === 'snow'
                  ? 'pine'
                  : 'oak';
        this.#tree(x, h, z, kind, dims, get, set);
      }
    }

    // Flowers and rocks: per-column hash at low density. Swamp pools get
    // lily-ish flowers floating on the water surface instead.
    const decorSeed = saltedSeed(this.seed, SALT.decor);
    for (let x = 0; x < dims.sx; x++) {
      for (let z = 0; z < dims.sz; z++) {
        const h = heights[z * dims.sx + x] ?? 0;
        const biome = biomes[z * dims.sx + x] ?? 'plains';
        if (biome === 'swamp' && h === this.waterLevel - 1 && get(x, this.waterLevel + 1, z) === AIR) {
          // Lily/reed flower floating just above the pool surface; the
          // water cell itself stays water (fill invariant).
          if (hash2(x, z, decorSeed + 3) < 0.1) set(x, this.waterLevel + 1, z, BLOCK.flower);
          continue;
        }
        if (h <= this.waterLevel || get(x, h + 1, z) !== AIR) continue;
        const surface = get(x, h, z);
        const roll = hash2(x, z, decorSeed);
        const flowerChance =
          biome === 'jungle' ? 0.06 : biome === 'forest' ? 0.02 : biome === 'savanna' ? 0.015 : 0.035;
        if ((surface === BLOCK.grass || surface === BLOCK.mud) && roll < flowerChance) {
          set(x, h + 1, z, BLOCK.flower);
        } else if (surface === BLOCK.sand && biome === 'desert' && roll < 0.008) {
          set(x, h + 1, z, BLOCK.sandstone); // desert boulder
        } else if ((surface === BLOCK.grass || surface === BLOCK.snow) && hash2(x, z, decorSeed + 1) < 0.004) {
          set(x, h + 1, z, BLOCK.cobble); // surface rock
        }
      }
    }
  }

  #tree(
    x: number,
    h: number,
    z: number,
    kind: 'oak' | 'pine' | 'jungle' | 'acacia' | 'swamp',
    dims: Dims,
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const roll = hash2(x, z, saltedSeed(this.seed, SALT.tree + 3));
    // Jungle towers (7-10), acacia mid-height under a flat top, swamp
    // oaks low and droopy, pine/oak unchanged from v2.
    const trunk =
      kind === 'jungle'
        ? 7 + Math.floor(roll * 4)
        : kind === 'acacia'
          ? 5 + Math.floor(roll * 2)
          : kind === 'pine'
            ? 6 + Math.floor(roll * 3)
            : 4 + Math.floor(roll * 3);
    const top = h + trunk;
    if (top + 2 >= dims.sy) return;
    const logId = kind === 'jungle' ? BLOCK.jungleLog : kind === 'acacia' ? BLOCK.acaciaLog : BLOCK.log;
    const leafId = kind === 'jungle' ? BLOCK.jungleLeaves : kind === 'acacia' ? BLOCK.acaciaLeaves : BLOCK.leaves;
    // Canopy first (air only), trunk overwrites the centre column.
    const layers: readonly (readonly [number, number])[] =
      kind === 'pine'
        ? [
            [top - 4, 2],
            [top - 3, 1],
            [top - 2, 2],
            [top - 1, 1],
            [top, 1],
            [top + 1, 0],
          ]
        : kind === 'jungle'
          ? [
              [top - 2, 3],
              [top - 1, 2],
              [top, 2],
              [top + 1, 1],
            ]
          : kind === 'acacia'
            ? [
                [top, 3],
                [top + 1, 2],
              ]
            : kind === 'swamp'
              ? [
                  [top - 2, 2],
                  [top - 1, 2],
                  [top, 1],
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
          const corner = Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 0;
          if (corner && hash3(x + dx, y, z + dz, saltedSeed(this.seed, SALT.tree + 4)) < 0.6) continue;
          // Flat acacia/jungle crowns keep their rim: only round the
          // outermost ring's corners harder via the same hash.
          if (get(x + dx, y, z + dz) === AIR) set(x + dx, y, z + dz, leafId);
        }
      }
    }
    for (let y = h + 1; y <= top; y++) set(x, y, z, logId);
    if (kind === 'acacia') {
      // One diagonal branch log under the crown, direction from the roll.
      const bx = roll < 0.5 ? 1 : -1;
      if (get(x + bx, top - 1, z) === AIR || get(x + bx, top - 1, z) === leafId) set(x + bx, top - 1, z, logId);
    }
  }

  #placeStructures(
    dims: Dims,
    heights: Int16Array,
    biomes: Biome[],
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    const count = dims.sx >= 64 ? 2 : 1;
    const rng = new Rng(this.seed).stream('structures');
    const placed: { x: number; z: number }[] = [];
    const types = ['hut', 'tower', 'well'] as const;
    let firstType = rng.int(0, 2);
    for (let i = 0; i < count; i++) {
      const site = this.#findStructureSite(dims, heights, rng, placed);
      if (!site) continue;
      placed.push(site);
      const type = types[(firstType + i) % 3] ?? 'hut';
      firstType = (firstType + 1) % 3;
      this.#stampStructure(type, site.x, site.z, dims, heights, biomes, get, set);
    }
  }

  #findStructureSite(
    dims: Dims,
    heights: Int16Array,
    rng: Rng,
    placed: readonly { x: number; z: number }[],
  ): { x: number; z: number } | null {
    const margin = 6;
    const acceptable = (x: number, z: number): boolean => {
      if (x < margin || z < margin || x >= dims.sx - margin || z >= dims.sz - margin) return false;
      const dx = x - dims.sx / 2;
      const dz = z - dims.sz / 2;
      if (dx * dx + dz * dz < 100) return false; // keep spawn area clear
      for (const p of placed) {
        const px = x - p.x;
        const pz = z - p.z;
        if (px * px + pz * pz < 256) return false;
      }
      let lo = Infinity;
      let hi = -Infinity;
      for (let fx = x - 2; fx <= x + 2; fx++) {
        for (let fz = z - 2; fz <= z + 2; fz++) {
          const h = heights[fz * dims.sx + fx] ?? 0;
          if (h <= this.waterLevel) return false; // dry land only
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      }
      return hi - lo <= 2;
    };
    for (let attempt = 0; attempt < 300; attempt++) {
      const x = rng.int(margin, dims.sx - margin - 1);
      const z = rng.int(margin, dims.sz - margin - 1);
      if (acceptable(x, z)) return { x, z };
    }
    // Deterministic fallback scan: highest dry column away from spawn.
    let best: { x: number; z: number } | null = null;
    let bestH = -Infinity;
    for (let x = margin; x < dims.sx - margin; x += 2) {
      for (let z = margin; z < dims.sz - margin; z += 2) {
        const h = heights[z * dims.sx + x] ?? 0;
        if (h > this.waterLevel && h > bestH && acceptable(x, z)) {
          best = { x, z };
          bestH = h;
        }
      }
    }
    if (best) return best;
    // Pathological seed (nearly all water): highest column overall.
    let fx = Math.floor(dims.sx / 2);
    let fz = Math.floor(dims.sz / 2);
    bestH = -Infinity;
    for (let x = margin; x < dims.sx - margin; x++) {
      for (let z = margin; z < dims.sz - margin; z++) {
        const h = heights[z * dims.sx + x] ?? 0;
        if (h > bestH) {
          bestH = h;
          fx = x;
          fz = z;
        }
      }
    }
    return dims.sx > margin * 2 ? { x: fx, z: fz } : null;
  }

  #stampStructure(
    type: 'hut' | 'tower' | 'well',
    cx: number,
    cz: number,
    dims: Dims,
    heights: Int16Array,
    biomes: Biome[],
    get: (x: number, y: number, z: number) => number,
    set: (x: number, y: number, z: number, id: number) => void,
  ): void {
    // Ground = highest footprint column: flattening then only fills a
    // skirt under the structure, never cuts a column below its terrain
    // height (which would leave AIR at heightAt, breaking the surface
    // invariant river/lake reshaping exposed).
    let ground = this.waterLevel + 1;
    for (let x = cx - 2; x <= cx + 2; x++) {
      for (let z = cz - 2; z <= cz + 2; z++) {
        ground = Math.max(ground, heights[z * dims.sx + x] ?? ground);
      }
    }
    const biome = biomes[cz * dims.sx + cx] ?? 'plains';
    const groundBlock =
      biome === 'desert' || biome === 'beach'
        ? BLOCK.sand
        : biome === 'snow'
          ? BLOCK.snow
          : biome === 'swamp'
            ? BLOCK.mud
            : BLOCK.grass;
    // Flatten the 5x5 footprint (fill/cut) and clear trees/cave mouths above.
    for (let x = cx - 2; x <= cx + 2; x++) {
      for (let z = cz - 2; z <= cz + 2; z++) {
        for (let y = ground + 1; y <= Math.min(dims.sy - 1, ground + 10); y++) set(x, y, z, AIR);
        for (let y = 1; y <= ground; y++) {
          if (y === ground) set(x, y, z, groundBlock);
          else if (get(x, y, z) === AIR || get(x, y, z) === BLOCK.water) {
            set(x, y, z, y >= ground - 3 ? BLOCK.dirt : BLOCK.stone);
          }
        }
      }
    }
    const g = ground;
    const perimeter = (y: number, id: number, skip?: (x: number, z: number) => boolean): void => {
      for (let x = cx - 2; x <= cx + 2; x++) {
        for (let z = cz - 2; z <= cz + 2; z++) {
          if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) !== 2) continue;
          if (skip?.(x, z)) continue;
          set(x, y, z, id);
        }
      }
    };
    const slab = (y: number, id: number): void => {
      for (let x = cx - 2; x <= cx + 2; x++) for (let z = cz - 2; z <= cz + 2; z++) set(x, y, z, id);
    };
    const ruined = (x: number, y: number, z: number, p: number): boolean =>
      hash3(x, y, z, saltedSeed(this.seed, SALT.struct)) < p;

    if (type === 'hut') {
      slab(g, BLOCK.planks);
      for (const [x, z] of [
        [cx - 2, cz - 2],
        [cx + 2, cz - 2],
        [cx - 2, cz + 2],
        [cx + 2, cz + 2],
      ] as const) {
        for (let y = g + 1; y <= g + 3; y++) set(x, y, z, BLOCK.log);
      }
      for (let y = g + 1; y <= g + 2; y++) {
        perimeter(y, BLOCK.planks, (x, z) => {
          if (x === cx && z === cz + 2) return true; // door
          if (y === g + 2 && z === cz && Math.abs(x - cx) === 2) return true; // windows
          if (Math.abs(x - cx) === 2 && Math.abs(z - cz) === 2) return true; // log corners
          return ruined(x, y, z, 0.15);
        });
      }
      slab(g + 4, BLOCK.planks);
      for (let x = cx - 2; x <= cx + 2; x++) set(x, g + 5, cz, BLOCK.planks);
      set(cx - 1, g + 1, cz - 1, BLOCK.torch);
      set(cx + 1, g + 1, cz - 1, BLOCK.ironOre); // loot block to mine
      set(cx + 1, g + 1, cz + 1, BLOCK.cobble);
    } else if (type === 'tower') {
      slab(g, BLOCK.cobble);
      for (let y = g + 1; y <= g + 6; y++) {
        perimeter(y, BLOCK.cobble, (x, z) => {
          if (x === cx && z === cz + 2 && y <= g + 2) return true; // door
          if (y === g + 4 && z === cz && Math.abs(x - cx) === 2) return true; // slits
          return y >= g + 5 && ruined(x, y, z, 0.25); // broken top
        });
      }
      perimeter(g + 7, BLOCK.brick, (x, z) => (x + z) % 2 === 0 || ruined(x, g + 7, z, 0.3));
      set(cx - 1, g + 1, cz - 1, BLOCK.torch);
      set(cx + 1, g + 1, cz - 1, BLOCK.goldOre);
      set(cx + 1, g + 1, cz + 1, BLOCK.ironOre);
    } else {
      // Well: cobble ring, water heart, log posts, plank roof.
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (let z = cz - 1; z <= cz + 1; z++) {
          set(x, g - 1, z, BLOCK.cobble);
          set(x, g, z, BLOCK.water);
        }
      }
      perimeter(g + 1, BLOCK.cobble);
      for (const [x, z] of [
        [cx - 2, cz - 2],
        [cx + 2, cz - 2],
        [cx - 2, cz + 2],
        [cx + 2, cz + 2],
      ] as const) {
        for (let y = g + 2; y <= g + 3; y++) set(x, y, z, BLOCK.log);
      }
      slab(g + 4, BLOCK.planks);
      set(cx - 2, g + 2, cz, BLOCK.torch);
    }
  }
}

/** Standalone safe-spawn search (same rules as TerrainGenerator.spawnPoint). */
export function findSpawnPoint(world: IBlockSource & IWorldDimensions, waterLevel = DEFAULT_WATER_LEVEL): SpawnPoint {
  return findSpawn((x, y, z) => world.get(x, y, z), world, waterLevel);
}

function findSpawn(get: (x: number, y: number, z: number) => number, dims: Dims, waterLevel: number): SpawnPoint {
  const { sx, sy, sz } = dims;
  const surfY = new Int16Array(sx * sz).fill(-1);
  const surfId = new Uint8Array(sx * sz);
  for (let x = 0; x < sx; x++) {
    for (let z = 0; z < sz; z++) {
      for (let y = sy - 1; y >= 0; y--) {
        const id = get(x, y, z);
        if (id !== AIR && id !== BLOCK.water) {
          surfY[z * sx + x] = y;
          surfId[z * sx + x] = id;
          break;
        }
      }
    }
  }
  const candidates: { x: number; z: number; d: number }[] = [];
  for (let x = 0; x < sx; x++) {
    for (let z = 0; z < sz; z++) {
      const dx = x - sx / 2;
      const dz = z - sz / 2;
      candidates.push({ x, z, d: dx * dx + dz * dz });
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);

  const headroom = (x: number, y: number, z: number): boolean =>
    [y + 1, y + 2].every((yy) => {
      const id = get(x, yy, z);
      return id === AIR || id === BLOCK.flower;
    });
  const slope = (x: number, z: number, y: number): number => {
    let worst = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= sx || nz >= sz) continue;
        worst = Math.max(worst, Math.abs((surfY[nz * sx + nx] ?? y) - y));
      }
    }
    return worst;
  };

  // Tiers relax one rule at a time; the last is any column with headroom.
  const tiers: readonly ((x: number, z: number, y: number, id: number) => boolean)[] = [
    (x, z, y, id) => y > waterLevel && GROUND_BLOCKS.has(id) && headroom(x, y, z) && slope(x, z, y) <= 2,
    (x, z, y, id) => y > waterLevel && GROUND_BLOCKS.has(id) && headroom(x, y, z) && slope(x, z, y) <= 4,
    (x, z, y, id) => y >= waterLevel && GROUND_BLOCKS.has(id) && headroom(x, y, z),
    (x, z, y) => y >= 1 && headroom(x, y, z),
  ];
  for (const tier of tiers) {
    for (const { x, z } of candidates) {
      const y = surfY[z * sx + x] ?? -1;
      const id = surfId[z * sx + x] ?? AIR;
      if (y >= 1 && tier(x, z, y, id)) {
        // Solid below the surface block (not a cave mouth / floating leaf).
        if (get(x, y - 1, z) === AIR || get(x, y - 1, z) === BLOCK.water) continue;
        return { x: x + 0.5, y: y + 1, z: z + 0.5, yaw: 0.7 };
      }
    }
  }
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const cy = Math.max(1, surfY[cz * sx + cx] ?? 1);
  return { x: cx + 0.5, y: cy + 1, z: cz + 0.5, yaw: 0.7 };
}
