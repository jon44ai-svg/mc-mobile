import { itemDef } from '../../config/items';
import type { ItemStack } from '../inventory';

/**
 * Move a stack between two slot arrays (player inventory <-> chest,
 * chest <-> chest, ...), with exactly Inventory.moveSlot semantics:
 * empty destination takes `count` (default whole stack, splitting when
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

/**
 * Shift-click style quick move: merge the source stack into matching
 * destination stacks first, then into empty slots, until it is gone or
 * the destination is full. Partial leftovers stay in the source slot.
 * Stacks carrying durability (tools, stack limit 1) only move whole
 * into an empty slot so durability is never duplicated or lost.
 */
export function quickMoveStack(
  fromSlots: (ItemStack | null)[],
  fromIndex: number,
  toSlots: (ItemStack | null)[],
): boolean {
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= fromSlots.length) return false;
  const source = fromSlots[fromIndex] ?? null;
  if (!source || !Number.isInteger(source.count) || source.count <= 0) return false;
  const def = itemDef(source.itemId);
  if (!def) return false;
  if (fromSlots === toSlots) return false;

  if (source.durability !== undefined || def.stack <= 1) {
    const empty = toSlots.findIndex((s) => s === null);
    if (empty < 0) return false;
    toSlots[empty] = source;
    fromSlots[fromIndex] = null;
    return true;
  }

  let changed = false;
  for (const dest of toSlots) {
    if (source.count <= 0) break;
    if (dest?.itemId !== source.itemId || dest.count >= def.stack) continue;
    const moved = Math.min(def.stack - dest.count, source.count);
    dest.count += moved;
    source.count -= moved;
    changed = true;
  }
  for (let i = 0; i < toSlots.length && source.count > 0; i++) {
    if (toSlots[i] !== null) continue;
    const moved = Math.min(def.stack, source.count);
    toSlots[i] = { itemId: source.itemId, count: moved };
    source.count -= moved;
    changed = true;
  }
  if (source.count <= 0) fromSlots[fromIndex] = null;
  return changed;
}
