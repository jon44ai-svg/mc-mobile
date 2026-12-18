import { itemDef } from '../config/items';

export interface ItemStack {
  itemId: string;
  count: number;
  /** Remaining durability for tools; undefined = full/not applicable. */
  durability?: number;
}

/** Minecraft right-click pickup: the carried half rounds up (5 -> 3 + 2). */
export function halfStackCount(count: number): number {
  return Number.isFinite(count) && count > 0 ? Math.ceil(count / 2) : 0;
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
    for (const slot of this.slots) {
      if (slot?.itemId === itemId && Number.isFinite(slot.count)) total += Math.max(0, Math.floor(slot.count));
    }
    return total;
  }

  /**
   * Enforce the slot invariant in place: no zero/negative/non-finite or
   * unknown-item stacks, counts clamped to the stack limit, durability
   * only on tools. Returns true when anything changed. Called by
   * serialize() so HUD snapshots and saves never carry dead stacks.
   */
  cleanup(): boolean {
    let changed = false;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot) continue;
      const def = itemDef(slot.itemId);
      if (!def || !Number.isFinite(slot.count) || slot.count <= 0) {
        this.slots[i] = null;
        changed = true;
        continue;
      }
      const count = Math.min(def.stack, Math.floor(slot.count));
      if (count !== slot.count) {
        slot.count = count;
        changed = true;
      }
      if (slot.durability !== undefined) {
        if (!Number.isFinite(def.durability) || !Number.isFinite(slot.durability) || slot.durability <= 0) {
          if (Number.isFinite(def.durability) && Number.isFinite(slot.durability) && slot.durability <= 0) {
            this.slots[i] = null;
          } else {
            delete slot.durability;
          }
          changed = true;
        } else if (slot.durability > def.durability) {
          slot.durability = def.durability;
          changed = true;
        }
      }
    }
    return changed;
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

  /**
   * Tap/drag move between slots (Minecraft semantics):
   * - empty destination: move `count` (default: whole stack), splitting
   *   the source when partial;
   * - same item: merge up to the stack limit, remainder stays behind;
   * - different item: swap, but only for a whole-stack move (a partial
   *   stack has nowhere to put the displaced stack).
   * Returns true when the inventory changed. Durability rides along.
   */
  moveSlot(from: number, to: number, count?: number): boolean {
    this.cleanup();
    if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return false;
    const source = this.slots[from];
    if (!source || from < 0 || to < 0 || from >= this.capacity || to >= this.capacity) return false;
    const amount = count ?? source.count;
    if (!Number.isInteger(amount) || amount <= 0 || amount > source.count) return false;
    const dest = this.slots[to] ?? null;
    const def = itemDef(source.itemId);
    if (!def) return false;

    if (dest === null) {
      if (amount === source.count) {
        this.slots[to] = source;
        this.slots[from] = null;
      } else {
        source.count -= amount;
        this.slots[to] = { itemId: source.itemId, count: amount };
      }
      return true;
    }
    if (dest.itemId === source.itemId) {
      const space = def.stack - dest.count;
      if (space <= 0) return false;
      const moved = Math.min(space, amount);
      dest.count += moved;
      source.count -= moved;
      if (source.count <= 0) this.slots[from] = null;
      return true;
    }
    if (amount !== source.count) return false;
    this.slots[to] = source;
    this.slots[from] = dest;
    return true;
  }

  /**
   * Place items into one specific slot (creative palette drop): only an
   * empty slot or a same-item stack with room accepts them. Returns how
   * many were placed (0 = refused, nothing mutated).
   */
  insertAt(slotIndex: number, itemId: string, count: number): number {
    this.cleanup();
    const def = itemDef(itemId);
    if (!def || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= this.capacity) return 0;
    if (!Number.isInteger(count) || count <= 0) return 0;
    const dest = this.slots[slotIndex] ?? null;
    if (dest === null) {
      const placed = Math.min(def.stack, count);
      this.slots[slotIndex] = { itemId, count: placed };
      return placed;
    }
    if (dest.itemId !== itemId) return 0;
    const placed = Math.min(def.stack - dest.count, count);
    if (placed <= 0) return 0;
    dest.count += placed;
    return placed;
  }

  /**
   * Merge partial stacks of the same item and compact gaps to the front,
   * preserving first-occurrence order (the "tidy" button). Tools
   * (stack 1, distinct durability) never merge. True when changed.
   */
  tidy(): boolean {
    const before = JSON.stringify(this.serialize());
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot) continue;
      const def = itemDef(slot.itemId);
      if (!def || def.stack <= 1) continue;
      for (let j = i + 1; j < this.slots.length && slot.count < def.stack; j++) {
        const other = this.slots[j];
        if (other?.itemId !== slot.itemId) continue;
        const moved = Math.min(def.stack - slot.count, other.count);
        slot.count += moved;
        other.count -= moved;
        if (other.count <= 0) this.slots[j] = null;
      }
    }
    const kept = this.slots.filter((s): s is ItemStack => s !== null);
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = kept[i] ?? null;
    return JSON.stringify(this.serialize()) !== before;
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

  /**
   * How many times this recipe can be crafted right now, bounded by both
   * ingredients and output space (simulated on a clone; no mutation).
   */
  maxCraft(inputs: Readonly<Record<string, number>>, output: string, count: number): number {
    if (Object.keys(inputs).length === 0 || !itemDef(output)) return 0;
    let bound = Number.POSITIVE_INFINITY;
    for (const [id, need] of Object.entries(inputs)) {
      if (!itemDef(id) || !Number.isInteger(need) || need <= 0) return 0;
      bound = Math.min(bound, Math.floor(this.count(id) / need));
    }
    if (!Number.isFinite(bound) || bound <= 0) return 0;
    const sim = Inventory.deserialize(this.serialize(), this.#capacity);
    let done = 0;
    while (done < bound && sim.craft(inputs, output, count)) done++;
    return done;
  }

  /** Craft up to `times` (stops at the first failure); returns crafts done. */
  craftMany(inputs: Readonly<Record<string, number>>, output: string, count: number, times: number): number {
    if (!Number.isInteger(times) || times <= 0) return 0;
    let done = 0;
    while (done < times && this.craft(inputs, output, count)) done++;
    return done;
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
    this.cleanup();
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
