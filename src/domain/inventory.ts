import { INVENTORY_CAPACITY } from '../config/config';
import { canCraftWith, craftIn, craftManyIn, maxCraftIn, type CraftInputs } from './inventory-craft';
import { addToSlots, cleanupSlots, countItem, removeFromSlots, type ItemStack, type Slots } from './stacks';
import { deserializeSlots, serializeSlots } from './stacks-io';
import { damageToolIn, insertAtSlot, moveStackBetween, tidySlots } from './stacks-move';

export { halfStackCount, type ItemStack } from './stacks';

export const DEFAULT_INVENTORY_CAPACITY = INVENTORY_CAPACITY;

/**
 * Finite-stack inventory. Mode policy (creative bypass) lives in the
 * application layer; this model always tells the truth about counts.
 * Thin facade over pure slot functions in stacks.ts.
 */
export class Inventory {
  readonly slots: Slots;

  constructor(capacity: number = DEFAULT_INVENTORY_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(`Inventory capacity must be a positive integer, got ${capacity}`);
    }
    this.slots = Array.from({ length: capacity }, () => null);
  }

  get capacity(): number {
    return this.slots.length;
  }
  count(itemId: string): number {
    return countItem(this.slots, itemId);
  }
  cleanup(): boolean {
    return cleanupSlots(this.slots);
  }
  has(itemId: string, count = 1): boolean {
    return countItem(this.slots, itemId) >= count;
  }
  add(itemId: string, count = 1): number {
    return addToSlots(this.slots, itemId, count);
  }
  remove(itemId: string, count = 1): boolean {
    return removeFromSlots(this.slots, itemId, count);
  }
  moveSlot(from: number, to: number, count?: number): boolean {
    this.cleanup();
    return moveStackBetween(this.slots, from, this.slots, to, count);
  }
  insertAt(slotIndex: number, itemId: string, count: number): number {
    return insertAtSlot(this.slots, slotIndex, itemId, count);
  }
  tidy(): boolean {
    return tidySlots(this.slots);
  }
  canCraft(inputs: CraftInputs): boolean {
    return canCraftWith(this.slots, inputs);
  }
  craft(inputs: CraftInputs, output: string, count: number): boolean {
    return craftIn(this.slots, inputs, output, count);
  }
  maxCraft(inputs: CraftInputs, output: string, count: number): number {
    return maxCraftIn(this.slots, inputs, output, count);
  }
  craftMany(inputs: CraftInputs, output: string, count: number, times: number): number {
    return craftManyIn(this.slots, inputs, output, count, times);
  }
  damageTool(slotIndex: number): boolean {
    return damageToolIn(this.slots, slotIndex);
  }
  serialize(): readonly (ItemStack | null)[] {
    return serializeSlots(this.slots);
  }

  static deserialize(data: unknown, capacity: number = DEFAULT_INVENTORY_CAPACITY): Inventory {
    const inventory = new Inventory(capacity);
    const slots = deserializeSlots(data, capacity);
    for (let i = 0; i < capacity; i++) inventory.slots[i] = slots[i] ?? null;
    return inventory;
  }
}
