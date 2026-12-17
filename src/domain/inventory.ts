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
    if (!def || !Number.isInteger(count) || count <= 0) return count;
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
    if (!Number.isInteger(count) || count <= 0) return false;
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
    return Object.entries(inputs).every(
      ([id, n]) => Number.isInteger(n) && n > 0 && itemDef(id) !== undefined && this.has(id, n),
    );
  }

  /** Atomic craft transaction: inputs are only consumed if the full output fits. */
  craft(inputs: Readonly<Record<string, number>>, output: string, count: number): boolean {
    if (Object.keys(inputs).length === 0) return false;
    if (!itemDef(output) || !Number.isInteger(count) || count <= 0) return false;
    if (!this.canCraft(inputs)) return false;
    const snapshot = this.slots.map((s) => (s ? { ...s } : null));
    for (const [id, n] of Object.entries(inputs)) this.remove(id, n);
    if (this.add(output, count) > 0) {
      for (let i = 0; i < this.slots.length; i++) this.slots[i] = snapshot[i] ?? null;
      return false;
    }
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
    data.forEach((entry, i) => {
      if (entry && typeof entry === 'object') {
        const e = entry as Record<string, unknown>;
        const def = typeof e['itemId'] === 'string' ? itemDef(e['itemId']) : undefined;
        if (def && typeof e['itemId'] === 'string' && typeof e['count'] === 'number' && Number.isFinite(e['count'])) {
          const count = Math.min(def.stack, Math.floor(e['count']));
          if (count <= 0) return;
          const durability =
            typeof e['durability'] === 'number' && Number.isFinite(e['durability']) && Number.isFinite(def.durability)
              ? Math.min(def.durability, Math.max(1, Math.floor(e['durability'])))
              : undefined;
          if (i < capacity) {
            inv.slots[i] = {
              itemId: e['itemId'],
              count,
              ...(durability !== undefined ? { durability } : {}),
            };
          } else if (durability === undefined) {
            // Overflow stacks from larger/older saves merge into free
            // space instead of being silently truncated.
            inv.add(e['itemId'], count);
          }
        }
      }
    });
    return inv;
  }
}
