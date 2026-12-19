import { BLOCK } from '../../config/blocks';
import { SALT, hash2, hash3, saltedSeed } from './hash';
import type { Biome, TerrainPreset } from './kernel-height';
import {
  COAL_ORE_CHANCE,
  DESERT_BOULDER_CHANCE,
  DIAMOND_MAX_HEIGHT_FRACTION,
  DIAMOND_ORE_CHANCE,
  FLOWER_CHANCE_DEFAULT,
  FLOWER_CHANCE_FOREST,
  FLOWER_CHANCE_JUNGLE,
  FLOWER_CHANCE_SAVANNA,
  GOLD_MAX_HEIGHT_FRACTION,
  GOLD_ORE_CHANCE,
  GRAVEL_POCKET_CHANCE,
  IRON_MAX_HEIGHT_FRACTION,
  IRON_ORE_CHANCE,
  ROCKY_ABOVE_WATER_BLOCKS,
  ROCKY_GRAVEL_CHANCE,
  ROUGH_BEDROCK_CHANCE,
  SAVANNA_SAND_PATCH_CHANCE,
  SURFACE_ROCK_CHANCE,
  SWAMP_LILY_CHANCE,
  oreMaxY,
} from './tuning';

export interface ColumnParams {
  readonly seed: number;
  readonly preset: TerrainPreset;
  readonly waterLevel: number;
}

function surfaceBlock(p: ColumnParams, x: number, z: number, h: number, biome: Biome): number {
  const rocky = h >= p.waterLevel + ROCKY_ABOVE_WATER_BLOCKS && biome !== 'snow' && biome !== 'desert';
  if (biome === 'beach' || biome === 'ocean' || biome === 'desert') return BLOCK.sand;
  if (biome === 'snow') return BLOCK.snow;
  if (biome === 'swamp') return BLOCK.mud;
  if (biome === 'savanna' && hash2(x, z, saltedSeed(p.seed, SALT.decor + 11)) < SAVANNA_SAND_PATCH_CHANCE)
    return BLOCK.sand;
  if (rocky) return hash2(x, z, saltedSeed(p.seed, SALT.gravel)) < ROCKY_GRAVEL_CHANCE ? BLOCK.gravel : BLOCK.stone;
  return BLOCK.grass;
}

function subSurfaceBlock(p: ColumnParams, x: number, y: number, z: number, h: number, biome: Biome): number {
  const rocky = h >= p.waterLevel + ROCKY_ABOVE_WATER_BLOCKS && biome !== 'snow' && biome !== 'desert';
  const roll = hash3(x >> 1, y, z >> 1, saltedSeed(p.seed, SALT.decor + 7));
  if (biome === 'beach' || biome === 'ocean') return roll < 0.45 ? BLOCK.clay : roll < 0.85 ? BLOCK.sand : BLOCK.gravel;
  if (biome === 'swamp') return roll < 0.55 ? BLOCK.mud : BLOCK.dirt;
  if (biome === 'savanna') return roll < 0.3 ? BLOCK.sand : BLOCK.dirt;
  if (biome === 'desert') return y === h - 3 ? BLOCK.sandstone : BLOCK.sand;
  if (rocky) return BLOCK.stone;
  return y === h - 3 && roll < 0.08 ? BLOCK.gravel : BLOCK.dirt;
}

/** Block id at (x,y,z) in a terrain column of height h (y <= h). */
export function columnBlockId(p: ColumnParams, x: number, y: number, z: number, h: number, biome: Biome): number {
  if (y === 0) return BLOCK.bedrock;
  if (
    y === 1 &&
    p.preset !== 'flat' &&
    hash3(x >> 1, y, z >> 1, saltedSeed(p.seed, SALT.bedrock)) < ROUGH_BEDROCK_CHANCE
  ) {
    return BLOCK.bedrock;
  }
  if (y === h) return surfaceBlock(p, x, z, h, biome);
  if (y >= h - 3) return subSurfaceBlock(p, x, y, z, h, biome);
  if (biome === 'desert' && y >= h - 5) return BLOCK.sandstone;
  return BLOCK.stone;
}

/**
 * Write one terrain column (bedrock..surface, then water to waterLevel)
 * into a strided voxel buffer: index = base + y * stride. The deep
 * stone run skips per-voxel kernel calls; edge rows (rough bedrock,
 * subsurface, surface, desert sandstone) go through columnBlockId, so
 * output is identical to filling voxel-by-voxel with it.
 */
export interface ColumnWrite {
  readonly data: Uint8Array;
  readonly base: number;
  readonly stride: number;
  readonly ceilingY: number;
  readonly params: ColumnParams;
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly biome: Biome;
}

export function writeColumn(write: ColumnWrite): void {
  const { data, base, stride, params, x, z, height: h, biome } = write;
  data[base] = BLOCK.bedrock;
  for (let y = 1; y <= h; y++) {
    const deepStone = y >= 2 && y <= h - 4 && !(biome === 'desert' && y >= h - 5);
    data[base + y * stride] = deepStone ? BLOCK.stone : columnBlockId(params, x, y, z, h, biome);
  }
  for (let y = h + 1; y <= Math.min(params.waterLevel, write.ceilingY); y++) data[base + y * stride] = BLOCK.water;
}

export interface OreCell {
  readonly id: number;
  readonly maxY: number;
}

/** 2x2x2-cell ore roll; priority diamond>gold>iron>coal>gravel, depth-banded. */
export function oreCell(seed: number, cx: number, cy: number, cz: number, sy: number): OreCell | null {
  const oreSeed = saltedSeed(seed, SALT.ore);
  if (hash3(cx, cy, cz, oreSeed + 4) < DIAMOND_ORE_CHANCE)
    return { id: BLOCK.diamondOre, maxY: oreMaxY(DIAMOND_MAX_HEIGHT_FRACTION, sy) };
  if (hash3(cx, cy, cz, oreSeed + 3) < GOLD_ORE_CHANCE)
    return { id: BLOCK.goldOre, maxY: oreMaxY(GOLD_MAX_HEIGHT_FRACTION, sy) };
  if (hash3(cx, cy, cz, oreSeed + 2) < IRON_ORE_CHANCE)
    return { id: BLOCK.ironOre, maxY: oreMaxY(IRON_MAX_HEIGHT_FRACTION, sy) };
  if (hash3(cx, cy, cz, oreSeed + 1) < COAL_ORE_CHANCE) return { id: BLOCK.coalOre, maxY: sy };
  if (hash3(cx, cy, cz, saltedSeed(seed, SALT.gravel)) < GRAVEL_POCKET_CHANCE) return { id: BLOCK.gravel, maxY: sy };
  return null;
}

/**
 * Surface decor block for a column (flower/rock), or 0 for none.
 * Caller checks headroom/water; swamp lily handled by caller too.
 */
export function decorBlockId(seed: number, x: number, z: number, biome: Biome, surface: number): number {
  const decorSeed = saltedSeed(seed, SALT.decor);
  const roll = hash2(x, z, decorSeed);
  const flowerChance =
    biome === 'jungle'
      ? FLOWER_CHANCE_JUNGLE
      : biome === 'forest'
        ? FLOWER_CHANCE_FOREST
        : biome === 'savanna'
          ? FLOWER_CHANCE_SAVANNA
          : FLOWER_CHANCE_DEFAULT;
  if ((surface === BLOCK.grass || surface === BLOCK.mud) && roll < flowerChance) return BLOCK.flower;
  if (surface === BLOCK.sand && biome === 'desert' && roll < DESERT_BOULDER_CHANCE) return BLOCK.sandstone;
  if ((surface === BLOCK.grass || surface === BLOCK.snow) && hash2(x, z, decorSeed + 1) < SURFACE_ROCK_CHANCE)
    return BLOCK.cobble;
  return 0;
}

export const swampLily = (seed: number, x: number, z: number): boolean =>
  hash2(x, z, saltedSeed(seed, SALT.decor) + 3) < SWAMP_LILY_CHANCE;
