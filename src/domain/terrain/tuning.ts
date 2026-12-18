import { CHUNK_SIZE, WATER_LEVEL, WORLD_HEIGHT } from '../../config/config';

/**
 * Terrain tuning constants (domain-local; flag for config stream:
 * no config module owns worldgen tunables yet). Changing any value
 * changes generated worlds — bump GEN_VERSION with it.
 */

export const SWAMP_MIN_MOISTURE = 0.66;
export const SWAMP_MIN_TEMP = 0.36;
export const SWAMP_MAX_TEMP = 0.6;
export const SWAMP_POOL_THRESHOLD = 0.6;
export const LAKE_THRESHOLD = 0.75;
export const RIVER_HALF_WIDTH = 0.035;
export const RIVER_CORE_WIDTH = 0.023;
export const NORMAL_HEIGHT_AMPLITUDE_BLOCKS = 8.5;
export const MOUNTAIN_HEIGHT_AMPLITUDE_BLOCKS = 10;
export const MOUNTAIN_RIDGE_HEIGHT_BLOCKS = 9;
export const SNOW_CAP_ABOVE_WATER_BLOCKS = 13;
export const ALTITUDE_LAPSE_PER_BLOCK = 0.014;
export const SNOW_MAX_TEMP = 0.32;
export const JUNGLE_MIN_TEMP = 0.54;
export const JUNGLE_MIN_MOISTURE = 0.6;
export const DESERT_MIN_TEMP = 0.56;
export const DESERT_MAX_MOISTURE = 0.5;
export const SAVANNA_MIN_TEMP = 0.5;
export const SAVANNA_MAX_MOISTURE = 0.54;
export const FOREST_MIN_MOISTURE = 0.54;
export const ROCKY_ABOVE_WATER_BLOCKS = 10;
export const ROUGH_BEDROCK_CHANCE = 0.3;
export const SAVANNA_SAND_PATCH_CHANCE = 0.35;
export const ROCKY_GRAVEL_CHANCE = 0.3;
export const DIAMOND_ORE_CHANCE = 0.0009;
export const GOLD_ORE_CHANCE = 0.0018;
export const IRON_ORE_CHANCE = 0.0045;
export const COAL_ORE_CHANCE = 0.008;
export const GRAVEL_POCKET_CHANCE = 0.01;
export const DIAMOND_MAX_Y = 6;
export const GOLD_MAX_Y = 10;
export const IRON_MAX_Y = 20;
export const CAVE_A_THRESHOLD = 0.66;
export const CAVE_B_THRESHOLD = 0.63;
export const TREE_CELL_BLOCKS = 4;
export const FLOWER_CHANCE_JUNGLE = 0.06;
export const FLOWER_CHANCE_FOREST = 0.02;
export const FLOWER_CHANCE_SAVANNA = 0.015;
export const FLOWER_CHANCE_DEFAULT = 0.035;
export const DESERT_BOULDER_CHANCE = 0.008;
export const SURFACE_ROCK_CHANCE = 0.004;
export const SWAMP_LILY_CHANCE = 0.1;

export const HEIGHT_OCTAVES = [
  { freq: 0.035, amp: 0.55 },
  { freq: 0.09, amp: 0.3 },
  { freq: 0.22, amp: 0.15 },
] as const;
export const MOUNTAIN_OCTAVES = [
  { freq: 0.022, amp: 0.5 },
  { freq: 0.06, amp: 0.3 },
  { freq: 0.16, amp: 0.2 },
] as const;
export const TEMP_OCTAVES = [
  { freq: 0.03, amp: 0.7 },
  { freq: 0.09, amp: 0.3 },
] as const;
export const MOIST_OCTAVES = [
  { freq: 0.04, amp: 0.7 },
  { freq: 0.11, amp: 0.3 },
] as const;
export const RIDGE_OCTAVES = [{ freq: 0.03, amp: 1 }] as const;
export const POOL_OCTAVES = [{ freq: 0.09, amp: 1 }] as const;
export const LAKE_OCTAVES = [{ freq: 0.045, amp: 1 }] as const;
export const RIVER_OCTAVES = [{ freq: 0.04, amp: 1 }] as const;

export const CHUNK_X_BLOCKS = CHUNK_SIZE;
export const CHUNK_Y_BLOCKS = WORLD_HEIGHT;
export const CHUNK_Z_BLOCKS = CHUNK_SIZE;
export const CHUNK_WATER_LEVEL = WATER_LEVEL;
