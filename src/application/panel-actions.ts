import { emitEvent, emitHud, grant } from './events';
import type { GameState } from './game-state';
import { closePanel } from './panel-rules';
import {
  clearCraftingGridSlot,
  craftFromGrid,
  equipArmorFromBag,
  furnaceQuickMove,
  placeCraftingGrid,
  quickTransferChest,
  saveSignText,
  unequipArmorToBag,
} from './panel-transfers';
import type { ArmorSlot } from './ports';

function panelChanged(state: GameState, ok: boolean): boolean {
  if (!ok) return false;
  state.save.markDirty();
  emitHud(state);
  return true;
}

export function openArmorPanelAction(state: GameState): void {
  state.panels.panel = { kind: 'armor', pos: null };
  emitHud(state);
}

export function closePanelAction(state: GameState): void {
  closePanel(state.panels, (itemId, count) => grant(state, itemId, count));
  state.save.markDirty();
  emitHud(state);
}

export function quickTransferChestAction(state: GameState, side: 'chest' | 'inventory', index: number): boolean {
  return panelChanged(state, quickTransferChest(state.panels, state.entities, state.bag.inventory, side, index));
}

export function furnaceQuickMoveAction(
  state: GameState,
  from: 'input' | 'fuel' | 'output' | 'inventory',
  inventoryIndex?: number,
): boolean {
  return panelChanged(state, furnaceQuickMove(state.panels, state.entities, state.bag.inventory, from, inventoryIndex));
}

export function placeCraftingGridAction(state: GameState, gridIndex: number, inventoryIndex: number): boolean {
  if (!placeCraftingGrid(state.panels, state.bag.inventory, gridIndex, inventoryIndex)) return false;
  emitHud(state);
  return true;
}

export function clearCraftingGridSlotAction(state: GameState, gridIndex: number): boolean {
  const ok = clearCraftingGridSlot(state.panels, (itemId, count) => grant(state, itemId, count), gridIndex);
  if (!ok) return false;
  emitHud(state);
  return true;
}

export function craftFromGridAction(state: GameState): boolean {
  const output = craftFromGrid(state.panels, (itemId, count) => grant(state, itemId, count));
  if (!output) return false;
  emitEvent(state, { type: 'crafted', itemId: output.itemId, count: output.count });
  emitHud(state);
  return true;
}

export function saveSignTextAction(state: GameState, text: string): boolean {
  return panelChanged(state, saveSignText(state.panels, state.entities, text));
}

export function equipArmorAction(state: GameState, inventoryIndex: number): boolean {
  const armor = equipArmorFromBag(state.bag.inventory, state.armor, inventoryIndex);
  if (!armor) return false;
  state.armor = armor;
  return panelChanged(state, true);
}

export function unequipArmorAction(state: GameState, slot: ArmorSlot): boolean {
  const armor = unequipArmorToBag(state.bag.inventory, state.armor, slot);
  if (!armor) return false;
  state.armor = armor;
  return panelChanged(state, true);
}
