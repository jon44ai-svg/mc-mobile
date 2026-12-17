import { itemDef } from '../config/items';

export interface ItemStack {
  itemId: string;
  count: number;
  /** Remaining durability for tools; undefined = full/not applicable. */
  durability?: number;
}

/**
 * Finite-stack inventory (survival). Creative mode bypasses consumption in
 * the application layer; this model always tells the truth about counts.
 */
export class Inventory {
  readonly slots: (ItemStack | null)[];
  readonly #capacity: number;

  constructor(capacity = 36) {
    this.#capacity = capacity;
    this.slots = Array.from({ length: capacity }, () => null);
  }

  get capacity(): number {
    return this.#capacity;
  }

  count(itemId: string): number {
    let total = 0;
    for (const slot of this.slots) if (slot?.itemId === itemId) total += slot.count;
    return total;
  }

  has(itemId: string, count = 1): boolean {
    return this.count(itemId) >= count;
  }

  /** Add items; returns how many did not fit. */
  add(itemId: string, count = 1): number {
    const def = itemDef(itemId);
    if (!def || count <= 0) return count;
    let remaining = count;
    for (const slot of this.slots) {
      if (remaining <= 0) break;
      if (slot && slot.itemId === itemId && slot.count < def.stack) {
        const take = Math.min(def.stack - slot.count, remaining);
        slot.count += take;
        remaining -= take;
      }
    }
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      if (this.slots[i] === null) {
        const take = Math.min(def.stack, remaining);
        this.slots[i] = { itemId, count: take };
        remaining -= take;
      }
    }
    return remaining;
  }

  /** Remove items; false (and no mutation) when insufficient. */
  remove(itemId: string, count = 1): boolean {
    if (!this.has(itemId, count)) return false;
    let remaining = count;
    for (let i = this.slots.length - 1; i >= 0 && remaining > 0; i--) {
      const slot = this.slots[i];
      if (slot?.itemId !== itemId) continue;
      const take = Math.min(slot.count, remaining);
      slot.count -= take;
      remaining -= take;
      if (slot.count <= 0) this.slots[i] = null;
    }
    return true;
  }

  canCraft(inputs: Readonly<Record<string, number>>): boolean {
    return Object.entries(inputs).every(([id, n]) => this.has(id, n));
  }

  /** Atomic craft transaction. */
  craft(inputs: Readonly<Record<string, number>>, output: string, count: number): boolean {
    if (!this.canCraft(inputs)) return false;
    for (const [id, n] of Object.entries(inputs)) this.remove(id, n);
    this.add(output, count);
    return true;
  }

  /** Damage the tool in a slot; returns true when it broke. */
  damageTool(slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot) return false;
    const def = itemDef(slot.itemId);
    if (!def || !Number.isFinite(def.durability)) return false;
    slot.durability = (slot.durability ?? def.durability) - 1;
    if (slot.durability <= 0) {
      this.slots[slotIndex] = null;
      return true;
    }
    return false;
  }

  serialize(): readonly (ItemStack | null)[] {
    return this.slots.map((s) => (s ? { ...s } : null));
  }

  static deserialize(data: unknown, capacity = 36): Inventory {
    const inv = new Inventory(capacity);
    if (!Array.isArray(data)) return inv;
    data.slice(0, capacity).forEach((entry, i) => {
      if (entry && typeof entry === 'object') {
        const e = entry as Record<string, unknown>;
        if (
          typeof e['itemId'] === 'string' &&
          itemDef(e['itemId']) &&
          typeof e['count'] === 'number' &&
          e['count'] > 0
        ) {
          inv.slots[i] = {
            itemId: e['itemId'],
            count: Math.floor(e['count']),
            ...(typeof e['durability'] === 'number' ? { durability: e['durability'] } : {}),
          };
        }
      }
    });
    return inv;
  }
}
