import type { Inventory } from '../inventory';
import { moveStackBetween, quickMoveStack } from './stacks';
import type { ChestState } from './states';

/** Move/merge/swap one player slot with one chest slot. */
export function movePlayerToChest(
  inventory: Inventory,
  playerSlot: number,
  chest: ChestState,
  chestSlot: number,
  count?: number,
): boolean {
  return moveStackBetween(inventory.slots, playerSlot, chest.slots, chestSlot, count);
}

/** Move/merge/swap one chest slot with one player slot. */
export function moveChestToPlayer(
  chest: ChestState,
  chestSlot: number,
  inventory: Inventory,
  playerSlot: number,
  count?: number,
): boolean {
  return moveStackBetween(chest.slots, chestSlot, inventory.slots, playerSlot, count);
}

/** Quick-move (shift-click) a whole player stack into the chest. */
export function quickMovePlayerToChest(inventory: Inventory, playerSlot: number, chest: ChestState): boolean {
  return quickMoveStack(inventory.slots, playerSlot, chest.slots);
}

/** Quick-move (shift-click) a whole chest stack into the inventory. */
export function quickMoveChestToPlayer(chest: ChestState, chestSlot: number, inventory: Inventory): boolean {
  return quickMoveStack(chest.slots, chestSlot, inventory.slots);
}

/** Total items stored in a chest (UI badge / empty check). */
export function chestItemCount(chest: ChestState): number {
  let total = 0;
  for (const slot of chest.slots) {
    if (slot && Number.isFinite(slot.count)) total += Math.max(0, Math.floor(slot.count));
  }
  return total;
}
