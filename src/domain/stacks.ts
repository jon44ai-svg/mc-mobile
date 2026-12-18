import { itemDef } from '../config/items';

/**
 * Shared stack/slot logic for inventory and hotbar: pure functions
 * over a slots array (the single implementation of merge/split/swap
 * semantics; hotbar assignment reuses swapSlots).
 */

export interface ItemStack {
  itemId: string;
  count: number;
  durability?: number;
}

export type Slots = (ItemStack | null)[];

/** Minecraft right-click pickup: carried half rounds up (5 -> 3 + 2). */
export const halfStackCount = (count: number): number =>
  Number.isFinite(count) && count > 0 ? Math.ceil(count / 2) : 0;

export function swapSlots<T>(slots: readonly (T | null)[], a: number, b: number): (T | null)[] {
  const next = [...slots];
  const held = next[a] ?? null;
  next[a] = next[b] ?? null;
  next[b] = held;
  return next;
}

function cleanSlot(slots: Slots, index: number): boolean {
  const slot = slots[index];
  if (!slot) return false;
  const definition = itemDef(slot.itemId);
  if (!definition || !Number.isFinite(slot.count) || slot.count <= 0) {
    slots[index] = null;
    return true;
  }
  let changed = false;
  const count = Math.min(definition.stack, Math.floor(slot.count));
  if (count !== slot.count) {
    slot.count = count;
    changed = true;
  }
  if (slot.durability !== undefined) {
    const brokenTool =
      Number.isFinite(definition.durability) && Number.isFinite(slot.durability) && slot.durability <= 0;
    if (brokenTool) slots[index] = null;
    else if (!Number.isFinite(definition.durability) || !Number.isFinite(slot.durability)) delete slot.durability;
    else if (slot.durability > definition.durability) slot.durability = definition.durability;
    else return changed;
    changed = true;
  }
  return changed;
}

/** Enforce slot invariant: no dead/unknown/over-limit stacks. */
export function cleanupSlots(slots: Slots): boolean {
  let changed = false;
  for (let i = 0; i < slots.length; i++) changed = cleanSlot(slots, i) || changed;
  return changed;
}

export function countItem(slots: readonly (ItemStack | null)[], itemId: string): number {
  let total = 0;
  for (const slot of slots)
    if (slot?.itemId === itemId && Number.isFinite(slot.count)) total += Math.max(0, Math.floor(slot.count));
  return total;
}

/** Add items; returns how many did not fit. */
export function addToSlots(slots: Slots, itemId: string, count: number): number {
  const definition = itemDef(itemId);
  if (!definition || !Number.isInteger(count) || count <= 0) return count;
  let remaining = count;
  for (const slot of slots) {
    if (remaining <= 0) break;
    if (slot && slot.itemId === itemId && slot.count < definition.stack) {
      const take = Math.min(definition.stack - slot.count, remaining);
      slot.count += take;
      remaining -= take;
    }
  }
  for (let i = 0; i < slots.length && remaining > 0; i++) {
    if (slots[i] === null) {
      const take = Math.min(definition.stack, remaining);
      slots[i] = { itemId, count: take };
      remaining -= take;
    }
  }
  return remaining;
}

/** Remove items; false (no mutation) when insufficient. */
export function removeFromSlots(slots: Slots, itemId: string, count: number): boolean {
  if (!Number.isInteger(count) || count <= 0) return false;
  if (countItem(slots, itemId) < count) return false;
  let remaining = count;
  for (let i = slots.length - 1; i >= 0 && remaining > 0; i--) {
    const slot = slots[i];
    if (slot?.itemId !== itemId) continue;
    const take = Math.min(slot.count, remaining);
    slot.count -= take;
    remaining -= take;
    if (slot.count <= 0) slots[i] = null;
  }
  return true;
}
