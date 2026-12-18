import { AIR, BLOCK } from '../config/blocks';
import { itemDef } from '../config/items';
import { MAX_CROP_STAGE, parseEntityKey, type BlockEntities } from './block-entities';
import type { IBlockSink, IBlockSource } from './contracts';
import type { ItemStack } from './inventory';

/**
 * Farming (#7): tilling, planting, growth, harvest and farmland hydration.
 *
 * Pure domain over the block source/sink ports plus the block-entity
 * sidecar (crop stage 0..MAX_CROP_STAGE lives there; the voxel grid only
 * holds the crop block id). No inventory mutation: callers consume the
 * seed / grant the drops, this module only decides and mutates voxels.
 *
 * Coordinate conventions (integration, read this):
 * - till/canTill address the SOIL block itself (grass/dirt -> farmland).
 * - plant/canPlant address the FARMLAND block; the crop occupies y + 1.
 * - tickCrop/harvest/cropStage address the CROP block itself.
 * - tickFarmland/isFarmlandHydrated address the FARMLAND block.
 *
 * Randomness is always injected (`rng: () => number` in [0, 1)) so growth
 * and drops are deterministic in tests and save-reproducible in game when
 * seeded from the world RNG. Omitted rng uses a fixed mid roll.
 */

export type CropKind = 'wheat' | 'carrot' | 'potato';

/** Crop block id per kind (foundation registry: 32/33/34). */
export const CROP_BLOCK: Readonly<Record<CropKind, number>> = Object.freeze({
  wheat: BLOCK.wheatCrop,
  carrot: BLOCK.carrotCrop,
  potato: BLOCK.potatoCrop,
});

/** Item planted (and returned by an immature harvest) per kind. */
export const CROP_SEED_ITEM: Readonly<Record<CropKind, string>> = Object.freeze({
  wheat: 'wheat-seeds',
  carrot: 'carrot',
  potato: 'potato',
});

/** Horizontal radius (blocks) in which water hydrates farmland / speeds crops. */
export const HYDRATION_RADIUS = 4;
/** Per-tick growth probability when no water is in hydration range. */
export const GROWTH_CHANCE_DRY = 0.08;
/** Per-tick growth probability with water in hydration range (~3x dry). */
export const GROWTH_CHANCE_WET = 0.25;
/** Per-tick probability dry, empty farmland reverts to dirt. */
export const FARMLAND_REVERT_CHANCE = 0.1;
/** Wheat-seed drop probability when breaking a grass block. */
export const GRASS_SEED_CHANCE = 0.12;
/** Wheat-seed drop probability when breaking a flower. */
export const FLOWER_SEED_CHANCE = 0.3;

export type RngFn = () => number;
const midRoll: RngFn = () => 0.25;

export type FarmingWorld = IBlockSource & IBlockSink;

export function cropKindForBlock(blockId: number): CropKind | null {
  if (blockId === BLOCK.wheatCrop) return 'wheat';
  if (blockId === BLOCK.carrotCrop) return 'carrot';
  if (blockId === BLOCK.potatoCrop) return 'potato';
  return null;
}

export function isCropBlock(blockId: number): boolean {
  return cropKindForBlock(blockId) !== null;
}

/** Seed item id -> crop kind, or null for non-seed items. */
export function cropKindForSeedItem(itemId: string | null | undefined): CropKind | null {
  if (itemId === CROP_SEED_ITEM.wheat) return 'wheat';
  if (itemId === CROP_SEED_ITEM.carrot) return 'carrot';
  if (itemId === CROP_SEED_ITEM.potato) return 'potato';
  return null;
}

export function isHoe(itemId: string | null | undefined): boolean {
  return itemId !== null && itemId !== undefined && itemDef(itemId)?.tool === 'hoe';
}

/** Grass and dirt can be tilled; farmland/mud/sand/stone cannot. */
export function isTillable(blockId: number): boolean {
  return blockId === BLOCK.grass || blockId === BLOCK.dirt;
}

/**
 * Tillable right now: hoe in hand, grass/dirt target, and clear air above
 * (a block or crop sitting on the soil blocks the hoe).
 */
export function canTill(
  world: IBlockSource,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  if (!isHoe(heldItemId) || !world.inBounds(x, y, z) || !world.inBounds(x, y + 1, z)) return false;
  return isTillable(world.get(x, y, z)) && world.get(x, y + 1, z) === AIR;
}

/** Till grass/dirt into farmland. Returns false (no mutation) if not allowed. */
export function till(
  world: FarmingWorld,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  if (!canTill(world, x, y, z, heldItemId)) return false;
  world.set(x, y, z, BLOCK.farmland);
  return true;
}

/**
 * Plantable right now: seed item in hand, farmland at (x, y, z), clear air
 * in the crop cell above it.
 */
export function canPlant(
  world: IBlockSource,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  if (cropKindForSeedItem(heldItemId) === null) return false;
  if (!world.inBounds(x, y, z) || !world.inBounds(x, y + 1, z)) return false;
  return world.get(x, y, z) === BLOCK.farmland && world.get(x, y + 1, z) === AIR;
}

/**
 * Plant a seed on the farmland at (x, y, z): crop block at y + 1 with a
 * stage-0 crop entity. Caller consumes one seed on success.
 */
export function plant(
  world: FarmingWorld,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  const kind = cropKindForSeedItem(heldItemId);
  if (kind === null || !canPlant(world, x, y, z, heldItemId)) return false;
  world.set(x, y + 1, z, CROP_BLOCK[kind]);
  entities.set(x, y + 1, z, { kind: 'crop', stage: 0 });
  return true;
}

/** Current growth stage of the crop at (x, y, z); 0 when no entity exists. */
export function cropStage(entities: BlockEntities, x: number, y: number, z: number): number {
  const state = entities.get(x, y, z);
  if (state?.kind !== 'crop') return 0;
  return Math.max(0, Math.min(MAX_CROP_STAGE, Math.floor(state.stage)));
}

export function isMature(stage: number): boolean {
  return stage >= MAX_CROP_STAGE;
}

/**
 * Water within HYDRATION_RADIUS horizontally of the farmland at (x, y, z),
 * at farmland level or one block above it (vanilla-style hydration).
 */
export function isFarmlandHydrated(world: IBlockSource, x: number, y: number, z: number): boolean {
  for (let dx = -HYDRATION_RADIUS; dx <= HYDRATION_RADIUS; dx++) {
    for (let dz = -HYDRATION_RADIUS; dz <= HYDRATION_RADIUS; dz++) {
      if (world.get(x + dx, y, z + dz) === BLOCK.water) return true;
      if (world.get(x + dx, y + 1, z + dz) === BLOCK.water) return true;
    }
  }
  return false;
}

/** Per-tick growth probability for a crop given its hydration. */
export function growthChance(hydrated: boolean): number {
  return hydrated ? GROWTH_CHANCE_WET : GROWTH_CHANCE_DRY;
}

/**
 * One growth tick for the crop at (x, y, z). Advances the stage by one with
 * probability growthChance(hydrated), where hydration is judged at the
 * farmland below. Mature crops and non-crop blocks never change. A crop
 * whose farmland was removed still grows (slowly); support checks belong
 * to the break/placement logic. Returns true when the stage advanced.
 */
export function tickCrop(
  world: IBlockSource,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  rng: RngFn = midRoll,
): boolean {
  if (!isCropBlock(world.get(x, y, z))) return false;
  const stage = cropStage(entities, x, y, z);
  if (isMature(stage)) return false;
  const hydrated = isFarmlandHydrated(world, x, y - 1, z);
  if (rng() >= growthChance(hydrated)) return false;
  entities.set(x, y, z, { kind: 'crop', stage: stage + 1 });
  return true;
}

export interface CropTickSummary {
  /** Crops whose stage advanced this tick. */
  readonly grown: number;
  /** Crops already mature (untouched). */
  readonly mature: number;
  /** Stale crop entities removed because the block is no longer a crop. */
  readonly cleaned: number;
}

/**
 * Tick every crop entity in the sidecar (the integration loop calls this
 * on its farm timer). Stale entities — crop block broken/replaced without
 * clearing the sidecar — are cleaned up instead of growing ghosts.
 */
export function tickAllCrops(world: IBlockSource, entities: BlockEntities, rng: RngFn = midRoll): CropTickSummary {
  const positions: { x: number; y: number; z: number }[] = [];
  for (const [key, state] of entities.entries()) {
    if (state.kind !== 'crop') continue;
    const pos = parseEntityKey(key);
    if (pos) positions.push(pos);
  }
  let grown = 0;
  let mature = 0;
  let cleaned = 0;
  for (const { x, y, z } of positions) {
    if (!isCropBlock(world.get(x, y, z))) {
      entities.delete(x, y, z);
      cleaned++;
    } else if (isMature(cropStage(entities, x, y, z))) {
      mature++;
    } else if (tickCrop(world, entities, x, y, z, rng)) {
      grown++;
    }
  }
  return { grown, mature, cleaned };
}

/**
 * Drops for harvesting a crop block at a stage, without mutating anything:
 * - mature wheat: 1 wheat + 1-2 wheat-seeds (replant + profit)
 * - mature carrot/potato: 2-4 of the vegetable
 * - stage 2 (nearly mature): seed back; carrot/potato yield 1
 * - stage 0-1: seed back only, so an early break is never a total loss
 * Non-crop blocks drop nothing here (their registry drop applies instead).
 */
export function harvestDrops(blockId: number, stage: number, rng: RngFn = midRoll): ItemStack[] {
  const kind = cropKindForBlock(blockId);
  if (kind === null) return [];
  const s = Math.max(0, Math.min(MAX_CROP_STAGE, Math.floor(stage)));
  // Immature (incl. stage 2): just the seed/vegetable back.
  if (!isMature(s)) return [{ itemId: CROP_SEED_ITEM[kind], count: 1 }];
  if (kind === 'wheat') {
    return [
      { itemId: 'wheat', count: 1 },
      { itemId: 'wheat-seeds', count: rng() < 0.5 ? 2 : 1 },
    ];
  }
  return [{ itemId: CROP_SEED_ITEM[kind], count: 2 + Math.floor(rng() * 3) }];
}

/**
 * Harvest the crop at (x, y, z): returns its drops, clears the block and
 * its entity, leaves the farmland ready to replant. Null when not a crop.
 */
export function harvest(
  world: FarmingWorld,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  rng: RngFn = midRoll,
): ItemStack[] | null {
  const blockId = world.get(x, y, z);
  if (!isCropBlock(blockId)) return null;
  const drops = harvestDrops(blockId, cropStage(entities, x, y, z), rng);
  world.set(x, y, z, AIR);
  entities.delete(x, y, z);
  return drops;
}

export type FarmlandTickResult = 'not-farmland' | 'hydrated' | 'cropped' | 'dry' | 'reverted';

/**
 * One farmland tick at (x, y, z). Hydrated farmland and farmland with a
 * crop on it never revert. Dry, empty farmland reverts to dirt with
 * probability FARMLAND_REVERT_CHANCE per tick, so a freshly tilled dry
 * plot survives long enough to plant but abandoned plots heal over.
 */
export function tickFarmland(
  world: FarmingWorld,
  x: number,
  y: number,
  z: number,
  rng: RngFn = midRoll,
): FarmlandTickResult {
  if (world.get(x, y, z) !== BLOCK.farmland) return 'not-farmland';
  if (isCropBlock(world.get(x, y + 1, z))) return 'cropped';
  if (isFarmlandHydrated(world, x, y, z)) return 'hydrated';
  if (rng() >= FARMLAND_REVERT_CHANCE) return 'dry';
  world.set(x, y, z, BLOCK.dirt);
  return 'reverted';
}

/**
 * Bonus wheat-seed drop when breaking grass/flowers — the bootstrap path
 * to the first seeds before any crop exists. Null when the roll misses or
 * the block never drops seeds. (The block's normal registry drop, if any,
 * is separate; integration grants both.)
 */
export function seedDropForBreak(blockId: number, rng: RngFn = midRoll): ItemStack | null {
  const chance = blockId === BLOCK.grass ? GRASS_SEED_CHANCE : blockId === BLOCK.flower ? FLOWER_SEED_CHANCE : 0;
  if (chance === 0 || rng() >= chance) return null;
  return { itemId: 'wheat-seeds', count: 1 };
}
