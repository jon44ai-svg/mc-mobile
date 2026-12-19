import { SALT, fbm2, saltedSeed } from './hash';
import {
  HEIGHT_OCTAVES,
  LAKE_OCTAVES,
  MOIST_OCTAVES,
  MOUNTAIN_OCTAVES,
  POOL_OCTAVES,
  RIDGE_OCTAVES,
  RIVER_OCTAVES,
  TEMP_OCTAVES,
  ALTITUDE_LAPSE_PER_BLOCK,
  DESERT_MAX_MOISTURE,
  DESERT_MIN_TEMP,
  FOREST_MIN_MOISTURE,
  JUNGLE_MIN_MOISTURE,
  JUNGLE_MIN_TEMP,
  ISLAND_OCEAN_FLOOR_BELOW_WATER_BLOCKS,
  LAKE_THRESHOLD,
  MOUNTAIN_HEIGHT_AMPLITUDE_BLOCKS,
  MOUNTAIN_RIDGE_HEIGHT_BLOCKS,
  MOUNTAIN_SURFACE_ABOVE_WATER_BLOCKS,
  NORMAL_HEIGHT_AMPLITUDE_BLOCKS,
  NORMAL_SURFACE_ABOVE_WATER_BLOCKS,
  RIVER_CORE_WIDTH,
  RIVER_HALF_WIDTH,
  SAVANNA_MAX_MOISTURE,
  SAVANNA_MIN_TEMP,
  SNOW_CAP_ABOVE_WATER_BLOCKS,
  SNOW_MAX_TEMP,
  SWAMP_MAX_TEMP,
  SWAMP_MIN_MOISTURE,
  SWAMP_MIN_TEMP,
  SWAMP_POOL_THRESHOLD,
} from './tuning';

/**
 * Shared height/biome kernel: the single implementation both the
 * bounded generator and chunk streaming call, so parity is by
 * construction. Pure in (seed, x, z, preset, waterLevel, cap);
 * island falloff additionally needs the footprint.
 * Determinism: integer hashing + float + - * / only.
 */

export type TerrainPreset = 'normal' | 'flat' | 'island' | 'mountains';
export type Biome = 'plains' | 'forest' | 'desert' | 'snow' | 'beach' | 'ocean' | 'jungle' | 'swamp' | 'savanna';

export interface Climate {
  temp: number;
  moist: number;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** `out` lets callers reuse a scratch object instead of allocating per column. */
export function climateAt(seed: number, x: number, z: number, out: Climate = { temp: 0, moist: 0 }): Climate {
  out.temp = fbm2(x, z, saltedSeed(seed, SALT.temp), TEMP_OCTAVES);
  out.moist = fbm2(x, z, saltedSeed(seed, SALT.moist), MOIST_OCTAVES);
  return out;
}

export const isSwampClimate = (temp: number, moist: number): boolean =>
  moist > SWAMP_MIN_MOISTURE && temp >= SWAMP_MIN_TEMP && temp <= SWAMP_MAX_TEMP;

export interface HeightParams {
  readonly seed: number;
  readonly preset: TerrainPreset;
  readonly waterLevel: number;
  readonly cap: number;
  /** Island footprint; absent = no falloff (chunk streaming). */
  readonly island?: { readonly sx: number; readonly sz: number };
}

function shapeWaterFeatures(p: HeightParams, x: number, z: number, baseH: number, climate?: Climate): number {
  const wl = p.waterLevel;
  let h = baseH;
  if (h <= wl + 8) {
    const c = climate ?? climateAt(p.seed, x, z);
    if (isSwampClimate(c.temp, c.moist)) {
      const pool = fbm2(x, z, saltedSeed(p.seed, SALT.lake + 7), POOL_OCTAVES);
      h = Math.min(h, pool > SWAMP_POOL_THRESHOLD ? wl - 1 : wl + 2);
    }
  }
  const lake = fbm2(x, z, saltedSeed(p.seed, SALT.lake), LAKE_OCTAVES);
  if (lake > LAKE_THRESHOLD && h > wl - 2) {
    const depth = clamp((lake - LAKE_THRESHOLD) / 0.08, 0, 1);
    const target = wl + 1 - Math.round(depth * 3);
    const strength = clamp((wl + 8 - h) / 4, 0, 1);
    if (strength > 0 && target < h) h = Math.round(h + (target - h) * strength);
  }
  if (h > wl + 1) {
    const r = fbm2(x, z, saltedSeed(p.seed, SALT.river), RIVER_OCTAVES);
    const d = Math.abs(r - 0.5);
    if (d < RIVER_HALF_WIDTH) {
      const t = clamp((RIVER_HALF_WIDTH - d) / RIVER_CORE_WIDTH, 0, 1);
      const smoothT = t * t * (3 - 2 * t);
      const desired = wl + 1 - 3 * smoothT;
      if (desired < h) h = Math.round(h + (desired - h) * smoothT);
    }
  }
  return h;
}

export function heightKernel(p: HeightParams, x: number, z: number, climate?: Climate): number {
  const wl = p.waterLevel;
  if (p.preset === 'flat') return clamp(wl + 1, 4, p.cap);
  const octaves = p.preset === 'mountains' ? MOUNTAIN_OCTAVES : HEIGHT_OCTAVES;
  const n = fbm2(x, z, saltedSeed(p.seed, SALT.height), octaves);
  let h: number;
  if (p.preset === 'mountains') {
    const r = fbm2(x, z, saltedSeed(p.seed, SALT.height + 16), RIDGE_OCTAVES);
    const ridge = 1 - Math.abs(2 * r - 1);
    h = Math.round(
      wl +
        MOUNTAIN_SURFACE_ABOVE_WATER_BLOCKS +
        (n - 0.5) * 2 * MOUNTAIN_HEIGHT_AMPLITUDE_BLOCKS +
        ridge * ridge * MOUNTAIN_RIDGE_HEIGHT_BLOCKS,
    );
  } else {
    h = Math.round(wl + NORMAL_SURFACE_ABOVE_WATER_BLOCKS + (n - 0.5) * 2 * NORMAL_HEIGHT_AMPLITUDE_BLOCKS);
  }
  if (p.preset === 'island' && p.island !== undefined) {
    const dx = (x - p.island.sx / 2) / (p.island.sx / 2);
    const dz = (z - p.island.sz / 2) / (p.island.sz / 2);
    const falloff = clamp(1.35 - 1.5 * (dx * dx + dz * dz), 0, 1);
    const floor = wl - ISLAND_OCEAN_FLOOR_BELOW_WATER_BLOCKS;
    return clamp(Math.floor(floor + (h + 1 - floor) * falloff), 3, p.cap);
  }
  return clamp(shapeWaterFeatures(p, x, z, h, climate), 3, p.cap);
}

export function biomeKernel(p: HeightParams, x: number, z: number, h: number, knownClimate?: Climate): Biome {
  const wl = p.waterLevel;
  if (p.preset === 'flat') return 'plains';
  if (h >= wl + SNOW_CAP_ABOVE_WATER_BLOCKS) return 'snow';
  const climate = knownClimate ?? climateAt(p.seed, x, z);
  const temp = climate.temp - Math.max(0, h - wl) * ALTITUDE_LAPSE_PER_BLOCK;
  const moist = climate.moist;
  // Swamp claims its pools (h down to wl-1), so it precedes beach/ocean.
  if (h >= wl - 2 && h <= wl + 6 && isSwampClimate(climate.temp, moist)) return 'swamp';
  if (h < wl) return 'ocean';
  if (h <= wl + 1) return 'beach';
  if (temp < SNOW_MAX_TEMP) return 'snow';
  if (temp > JUNGLE_MIN_TEMP && moist > JUNGLE_MIN_MOISTURE) return 'jungle';
  if (temp > DESERT_MIN_TEMP && moist < DESERT_MAX_MOISTURE) return 'desert';
  if (temp > SAVANNA_MIN_TEMP && moist < SAVANNA_MAX_MOISTURE) return 'savanna';
  if (moist > FOREST_MIN_MOISTURE) return 'forest';
  return 'plains';
}
