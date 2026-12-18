/** Block-entity gameplay: chests, furnace, doors, beds, ladders, signs. Pure over handed-in state. */
export {
  chestItemCount,
  moveChestToPlayer,
  movePlayerToChest,
  quickMoveChestToPlayer,
  quickMovePlayerToChest,
} from './interact/chest';
export {
  canSmelt,
  FUEL_SECONDS,
  fuelSeconds,
  furnaceBurnFraction,
  furnaceProgressFraction,
  type FurnaceSlot,
  type FurnaceTickResult,
  isFuel,
  isFurnaceLit,
  moveFurnaceSlotToPlayer,
  movePlayerToFurnaceSlot,
  SMELT_SECONDS,
  SMELTING,
  smeltResult,
  tickFurnace,
} from './interact/furnace';
export { CLIMB_SPEED, type ClimbIntent, climbVelocity, isClimbing } from './interact/ladder';
export {
  isBlockSolidWithState,
  isOpenableBlock,
  isOpenableOpen,
  isOpenableSolid,
  OPENABLE_BLOCK_IDS,
  setOpenable,
  toggleOpenable,
} from './interact/openable';
export { getSignText, MAX_SIGN_LINES, sanitizeSignText, setSignText } from './interact/sign';
export { canSleep, DAWN_WAKE_TIME, type SleepContext, type SleepDecision, type SleepRefusal } from './interact/sleep';
export { onBlockBroken, spillForState } from './interact/spill';
export { moveStackBetween, quickMoveStack } from './interact/stacks';
export {
  type ChestState,
  DEFAULT_SIGN_TEXT,
  emptyChest,
  emptyFurnace,
  ensureChest,
  ensureFurnace,
  ensureOpenable,
  ensureSign,
  type FurnaceState,
  type OpenableState,
  type SignState,
} from './interact/states';
