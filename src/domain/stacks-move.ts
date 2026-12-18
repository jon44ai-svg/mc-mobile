import { itemDef } from '../config/items';
import { cleanupSlots, type ItemStack, type Slots } from './stacks';

/**
 * Move between slots: empty dest moves/splits, same item merges to
 * the limit, different item swaps only for a whole-stack move.
 */
export function moveSlotIn(slots: Slots, from: number, to: number, count?: number): boolean {
  cleanupSlots(slots);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return false;
  const source = slots[from];
  if (!source || from < 0 || to < 0 || from >= slots.length || to >= slots.length) return false;
  const amount = count ?? source.count;
  if (!Number.isInteger(amount) || amount <= 0 || amount > source.count) return false;
  const destination = slots[to] ?? null;
  const definition = itemDef(source.itemId);
  if (!definition) return false;
  if (destination === null) {
    if (amount === source.count) {
      slots[to] = source;
      slots[from] = null;
    } else {
      source.count -= amount;
      slots[to] = { itemId: source.itemId, count: amount };
    }
    return true;
  }
  if (destination.itemId === source.itemId) {
    const space = definition.stack - destination.count;
    if (space <= 0) return false;
    const moved = Math.min(space, amount);
    destination.count += moved;
    source.count -= moved;
    if (source.count <= 0) slots[from] = null;
    return true;
  }
  if (amount !== source.count) return false;
  slots[to] = source;
  slots[from] = destination;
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
