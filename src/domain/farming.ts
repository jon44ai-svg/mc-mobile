/** Farming: till/plant address soil (crop at y+1); tick/harvest address the crop. Randomness injected. */
export {
  canPlant,
  canTill,
  CROP_BLOCK,
  CROP_SEED_ITEM,
  type CropKind,
  cropKindForBlock,
  cropKindForSeedItem,
  type FarmingWorld,
  FARMLAND_REVERT_CHANCE,
  FLOWER_SEED_CHANCE,
  GRASS_SEED_CHANCE,
  GROWTH_CHANCE_DRY,
  GROWTH_CHANCE_WET,
  HYDRATION_RADIUS,
  isCropBlock,
  isHoe,
  isTillable,
  plant,
  type RngFn,
  till,
} from './farming/defs';
export {
  cropStage,
  type CropTickSummary,
  growthChance,
  isFarmlandHydrated,
  isMature,
  tickAllCrops,
  tickCrop,
} from './farming/growth';
export { type FarmlandTickResult, harvest, harvestDrops, seedDropForBreak, tickFarmland } from './farming/harvest';
