import { itemDef } from '../config/items';
import { cleanupSlots, type ItemStack, type Slots } from './stacks';

/**
 * Move a stack between two slot arrays (player inventory <-> chest,
 * chest <-> chest, ...), empty destination takes `count` (default whole stack, splitting when
 * partial); same item merges up to the stack limit with the remainder
 * staying behind; different item swaps, whole-stack moves only.
 * Durability rides along on whole-stack moves. Returns true on change.
 * Moving within one array delegates to the same rules (from === to is
 * a no-op). Neither array is resized.
 */
export function moveStackBetween(
  fromSlots: (ItemStack | null)[],
  fromIndex: number,
  toSlots: (ItemStack | null)[],
  toIndex: number,
  count?: number,
): boolean {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return false;
  if (fromSlots === toSlots && fromIndex === toIndex) return false;
  if (fromIndex < 0 || fromIndex >= fromSlots.length) return false;
  if (toIndex < 0 || toIndex >= toSlots.length) return false;
  const source = fromSlots[fromIndex] ?? null;
  if (!source || !Number.isInteger(source.count) || source.count <= 0) return false;
  const def = itemDef(source.itemId);
  if (!def) return false;
  const amount = count ?? source.count;
  if (!Number.isInteger(amount) || amount <= 0 || amount > source.count) return false;
  const dest = toSlots[toIndex] ?? null;
  if (dest !== null && (!Number.isInteger(dest.count) || dest.count <= 0)) return false;
  // Durability rides only on whole-stack moves to an empty slot or a swap;
  // splitting/merging a worn stack would duplicate or erase wear.
  if (source.durability !== undefined && amount !== source.count) return false;
  if (
    dest !== null &&
    dest.itemId === source.itemId &&
    (source.durability !== undefined || dest.durability !== undefined)
  )
    return false;

  if (dest === null) {
    if (amount === source.count) {
      toSlots[toIndex] = source;
      fromSlots[fromIndex] = null;
    } else {
      source.count -= amount;
      toSlots[toIndex] = { itemId: source.itemId, count: amount };
    }
    return true;
  }
  if (dest.itemId === source.itemId) {
    const space = def.stack - dest.count;
    if (space <= 0) return false;
    const moved = Math.min(space, amount);
    dest.count += moved;
    source.count -= moved;
    if (source.count <= 0) fromSlots[fromIndex] = null;
    return true;
  }
  if (amount !== source.count) return false;
  toSlots[toIndex] = source;
  fromSlots[fromIndex] = dest;
  return true;
}

/** Place into one slot; returns placed count (0 = refused, no mutation). */
export function insertAtSlot(slots: Slots, slotIndex: number, itemId: string, count: number): number {
  cleanupSlots(slots);
  const definition = itemDef(itemId);
  if (!definition || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slots.length) return 0;
  if (!Number.isInteger(count) || count <= 0) return 0;
  const destination = slots[slotIndex] ?? null;
  if (destination === null) {
    const placed = Math.min(definition.stack, count);
    slots[slotIndex] = { itemId, count: placed };
    return placed;
  }
  if (destination.itemId !== itemId) return 0;
  const placed = Math.min(definition.stack - destination.count, count);
  if (placed <= 0) return 0;
  destination.count += placed;
  return placed;
}

/** Merge partial stacks, compact gaps front, preserve first-occurrence order. */
export function tidySlots(slots: Slots): boolean {
  const before = JSON.stringify(slots);
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (!slot) continue;
    const definition = itemDef(slot.itemId);
    if (!definition || definition.stack <= 1) continue;
    for (let j = i + 1; j < slots.length && slot.count < definition.stack; j++) {
      const other = slots[j];
      if (other?.itemId !== slot.itemId) continue;
      const moved = Math.min(definition.stack - slot.count, other.count);
      slot.count += moved;
      other.count -= moved;
      if (other.count <= 0) slots[j] = null;
    }
  }
  const kept = slots.filter((s): s is ItemStack => s !== null);
  for (let i = 0; i < slots.length; i++) slots[i] = kept[i] ?? null;
  return JSON.stringify(slots) !== before;
}

export function damageToolIn(slots: Slots, slotIndex: number): boolean {
  const slot = slots[slotIndex];
  if (!slot) return false;
  const definition = itemDef(slot.itemId);
  if (!definition || !Number.isFinite(definition.durability)) return false;
  slot.durability = (slot.durability ?? definition.durability) - 1;
  if (slot.durability <= 0) {
    slots[slotIndex] = null;
    return true;
  }
  return false;
}
