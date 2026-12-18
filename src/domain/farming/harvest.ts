import { AIR, BLOCK } from '../../config/blocks';
import { MAX_CROP_STAGE, type BlockEntities } from '../block-entities';
import type { ItemStack } from '../inventory';
import {
  CROP_SEED_ITEM,
  FARMLAND_REVERT_CHANCE,
  FLOWER_SEED_CHANCE,
  GRASS_SEED_CHANCE,
  cropKindForBlock,
  isCropBlock,
  midRoll,
  rollUnit,
  type FarmingWorld,
  type RngFn,
} from './defs';
import { cropStage, isFarmlandHydrated, isMature } from './growth';

/** Harvest drops by stage: mature wheat 1 wheat + 1-2 seeds; mature carrot/potato 2-4; immature seed back. */
export function harvestDrops(blockId: number, stage: number, rng: RngFn = midRoll): ItemStack[] {
  const kind = cropKindForBlock(blockId);
  if (kind === null) return [];
  const clampedStage = Math.max(0, Math.min(MAX_CROP_STAGE, Math.floor(stage)));
  // Immature (incl. stage 2): just the seed/vegetable back.
  if (!isMature(clampedStage)) return [{ itemId: CROP_SEED_ITEM[kind], count: 1 }];
  if (kind === 'wheat') {
    return [
      { itemId: 'wheat', count: 1 },
      { itemId: 'wheat-seeds', count: rollUnit(rng) < 0.5 ? 2 : 1 },
    ];
  }
  return [{ itemId: CROP_SEED_ITEM[kind], count: 2 + Math.floor(rollUnit(rng) * 3) }];
}

/** /** */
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

/** /** */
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
  if (rollUnit(rng) >= FARMLAND_REVERT_CHANCE) return 'dry';
  world.set(x, y, z, BLOCK.dirt);
  return 'reverted';
}

/** /** */
export function seedDropForBreak(blockId: number, rng: RngFn = midRoll): ItemStack | null {
  const chance = blockId === BLOCK.grass ? GRASS_SEED_CHANCE : blockId === BLOCK.flower ? FLOWER_SEED_CHANCE : 0;
  if (chance === 0 || rollUnit(rng) >= chance) return null;
  return { itemId: 'wheat-seeds', count: 1 };
}
