import { itemDef } from '../config/items';
import { swapSlots } from './stacks';

/**
 * Hotbar shortcuts (item ids, not stacks): an item occupies at most
 * one slot; assigning an assigned item swaps slots, never duplicates.
 */
export { HOTBAR_SIZE } from '../config/config';
export type HotbarAssignments = readonly (string | null)[];

const isValidSlot = (hotbar: HotbarAssignments, slot: number): boolean =>
  Number.isInteger(slot) && slot >= 0 && slot < hotbar.length;

export function assignHotbarItem(hotbar: HotbarAssignments, slot: number, itemId: string): HotbarAssignments {
  if (!isValidSlot(hotbar, slot) || !itemDef(itemId) || hotbar[slot] === itemId) return hotbar;
  const existing = hotbar.indexOf(itemId);
  const next = existing >= 0 ? swapSlots(hotbar, existing, slot) : [...hotbar];
  next[slot] = itemId;
  return next;
}

export function swapHotbarSlots(hotbar: HotbarAssignments, a: number, b: number): HotbarAssignments {
  if (!isValidSlot(hotbar, a) || !isValidSlot(hotbar, b) || a === b) return hotbar;
  return swapSlots(hotbar, a, b);
}

export function clearHotbarSlot(hotbar: HotbarAssignments, slot: number): HotbarAssignments {
  if (!isValidSlot(hotbar, slot) || hotbar[slot] === null) return hotbar;
  const next = [...hotbar];
  next[slot] = null;
  return next;
}
