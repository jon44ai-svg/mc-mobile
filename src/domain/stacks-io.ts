import { itemDef } from '../config/items';
import { addToSlots, cleanupSlots, type ItemStack, type Slots } from './stacks';

export function serializeSlots(slots: Slots): readonly (ItemStack | null)[] {
  cleanupSlots(slots);
  return slots.map((s) => (s ? { ...s } : null));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function deserializeSlots(data: unknown, capacity: number): Slots {
  const slots: Slots = Array.from({ length: capacity }, () => null);
  if (!Array.isArray(data)) return slots;
  data.forEach((entry, i) => {
    if (!isRecord(entry)) return;
    const itemId = entry['itemId'];
    const rawCount = entry['count'];
    if (typeof itemId !== 'string' || typeof rawCount !== 'number' || !Number.isFinite(rawCount)) return;
    const definition = itemDef(itemId);
    if (!definition) return;
    const count = Math.min(definition.stack, Math.floor(rawCount));
    if (count <= 0) return;
    const rawDurability = entry['durability'];
    const durability =
      typeof rawDurability === 'number' && Number.isFinite(rawDurability) && Number.isFinite(definition.durability)
        ? Math.min(definition.durability, Math.max(1, Math.floor(rawDurability)))
        : undefined;
    if (i < capacity) slots[i] = { itemId, count, ...(durability !== undefined ? { durability } : {}) };
    else if (durability === undefined) addToSlots(slots, itemId, count);
  });
  return slots;
}
