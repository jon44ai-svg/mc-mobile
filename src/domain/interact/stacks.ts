import { itemDef } from '../../config/items';
import type { ItemStack } from '../inventory';

export { moveStackBetween } from '../stacks-move';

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
