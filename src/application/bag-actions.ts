import { emitEvent, emitHud, logAction, syncViewModel } from './events';
import type { GameState } from './game-state';
import {
  assignHotbar,
  clearHotbar,
  craftMany,
  eatSelected,
  giveCreative,
  moveInventory,
  selectSlot,
  swapHotbar,
} from './player-actions';

/** Shell-facing actions: pure bag/panel rules + log/event/HUD effects. */

export function selectSlotAction(state: GameState, index: number): void {
  if (!selectSlot(state.bag, index)) return;
  logAction(state, 'select-slot', 'success', `slot ${index}`);
  state.actions.setCrack(null);
  syncViewModel(state);
  emitEvent(state, { type: 'ui-click' });
  emitHud(state);
}

function hotbarChanged(state: GameState): void {
  syncViewModel(state);
  state.save.markDirty();
  emitHud(state);
}

export function assignHotbarAction(state: GameState, slot: number, itemId: string): void {
  if (assignHotbar(state.bag, slot, itemId)) hotbarChanged(state);
}

export function swapHotbarAction(state: GameState, a: number, b: number): void {
  if (swapHotbar(state.bag, a, b)) hotbarChanged(state);
}

export function clearHotbarAction(state: GameState, slot: number): void {
  if (clearHotbar(state.bag, slot)) hotbarChanged(state);
}

export function moveInventoryAction(state: GameState, from: number, to: number, count?: number): boolean {
  if (!moveInventory(state.bag, from, to, count)) return false;
  state.save.markDirty();
  emitHud(state);
  return true;
}

export function tidyInventoryAction(state: GameState): void {
  if (!state.bag.inventory.tidy()) return;
  state.save.markDirty();
  emitHud(state);
}

export function giveCreativeAction(state: GameState, itemId: string, inventorySlot?: number): boolean {
  if (!giveCreative(state.bag, state.policy, itemId, inventorySlot)) return false;
  state.save.markDirty();
  emitHud(state);
  return true;
}

export function craftManyAction(state: GameState, recipeId: string, times: number): number {
  const outcome = craftMany(state.bag, state.policy, recipeId, times);
  switch (outcome.kind) {
    case 'unknown-recipe':
      logAction(state, 'craft', 'unknown-recipe', recipeId);
      return 0;
    case 'invalid-times':
      logAction(state, 'craft', 'blocked', `${recipeId} invalid-times`);
      return 0;
    case 'wrong-mode':
      logAction(state, 'craft', 'wrong-mode', recipeId);
      return 0;
    case 'missing-ingredients':
      logAction(state, 'craft', 'missing-ingredients', recipeId);
      return 0;
    case 'crafted':
      logAction(state, 'craft', 'success', recipeId);
      emitEvent(state, { type: 'crafted', itemId: outcome.output, count: outcome.count });
      state.save.markDirty();
      emitHud(state);
      return outcome.done;
  }
}

export function eatSelectedAction(state: GameState): boolean {
  const outcome = eatSelected(state.bag, state.policy, state.vitals);
  if (outcome.kind !== 'eaten') {
    logAction(state, 'eat', outcome.kind, outcome.kind === 'empty-hand' ? undefined : outcome.itemId);
    return false;
  }
  for (const event of state.objectives.addProgress('foodEaten')) emitEvent(state, event);
  logAction(state, 'eat', 'success', outcome.itemId);
  state.save.markDirty();
  emitHud(state);
  return true;
}
