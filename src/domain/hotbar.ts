import { itemDef } from '../config/items';

/**
 * Hotbar assignment model (pure functions over item-id shortcuts).
 *
 * The hotbar is deliberately NOT the first row of the inventory (that
 * Minecraft layout would be a save-format + gameplay migration): each
 * slot is a shortcut to an item id, counts come from the inventory
 * aggregate (unlimited in creative). What this model guarantees instead
 * is Minecraft-like editing: an item occupies at most one slot, and
 * assigning an already-assigned item swaps the two slots rather than
 * duplicating the shortcut.
 */
export const HOTBAR_SIZE = 9;

export type HotbarAssignments = readonly (string | null)[];

function validSlot(hotbar: HotbarAssignments, slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < hotbar.length;
}

/**
 * Assign `itemId` to `slot`. If the item already lives in another slot,
 * the two slots swap contents (no duplicates, nothing silently lost).
 * Returns a new array, or the original when the request is invalid/no-op.
 */
export function assignHotbarItem(hotbar: HotbarAssignments, slot: number, itemId: string): HotbarAssignments {
  if (!validSlot(hotbar, slot) || !itemDef(itemId) || hotbar[slot] === itemId) return hotbar;
  const next = [...hotbar];
  const existing = next.indexOf(itemId);
  if (existing >= 0) next[existing] = next[slot] ?? null;
  next[slot] = itemId;
  return next;
}

/** Swap two hotbar slots (drag one slot onto another). */
export function swapHotbarSlots(hotbar: HotbarAssignments, a: number, b: number): HotbarAssignments {
  if (!validSlot(hotbar, a) || !validSlot(hotbar, b) || a === b) return hotbar;
  const next = [...hotbar];
  const tmp = next[a] ?? null;
  next[a] = next[b] ?? null;
  next[b] = tmp;
  return next;
}

/** Empty one hotbar slot (the item itself stays in the inventory). */
export function clearHotbarSlot(hotbar: HotbarAssignments, slot: number): HotbarAssignments {
  if (!validSlot(hotbar, slot) || hotbar[slot] === null) return hotbar;
  const next = [...hotbar];
  next[slot] = null;
  return next;
}
