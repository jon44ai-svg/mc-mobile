import { itemDef } from '../config/items';
import { addToSlots, countItem, removeFromSlots, type Slots } from './stacks';
import { deserializeSlots, serializeSlots } from './stacks-io';

export type CraftInputs = Readonly<Record<string, number>>;

export const canCraftWith = (slots: Slots, inputs: CraftInputs): boolean =>
  Object.entries(inputs).every(
    ([id, n]) => Number.isInteger(n) && n > 0 && itemDef(id) !== undefined && countItem(slots, id) >= n,
  );

/** Atomic: inputs consumed only if the full output fits. */
export function craftIn(slots: Slots, inputs: CraftInputs, output: string, count: number): boolean {
  if (Object.keys(inputs).length === 0) return false;
  if (!itemDef(output) || !Number.isInteger(count) || count <= 0) return false;
  if (!canCraftWith(slots, inputs)) return false;
  const snapshot = slots.map((s) => (s ? { ...s } : null));
  for (const [id, n] of Object.entries(inputs)) removeFromSlots(slots, id, n);
  if (addToSlots(slots, output, count) > 0) {
    for (let i = 0; i < slots.length; i++) slots[i] = snapshot[i] ?? null;
    return false;
  }
  return true;
}

export function maxCraftIn(slots: Slots, inputs: CraftInputs, output: string, count: number): number {
  if (Object.keys(inputs).length === 0 || !itemDef(output)) return 0;
  let bound = Number.POSITIVE_INFINITY;
  for (const [id, need] of Object.entries(inputs)) {
    if (!itemDef(id) || !Number.isInteger(need) || need <= 0) return 0;
    bound = Math.min(bound, Math.floor(countItem(slots, id) / need));
  }
  if (!Number.isFinite(bound) || bound <= 0) return 0;
  const simulation = deserializeSlots(serializeSlots(slots), slots.length);
  let done = 0;
  while (done < bound && craftIn(simulation, inputs, output, count)) done++;
  return done;
}

export function craftManyIn(slots: Slots, inputs: CraftInputs, output: string, count: number, times: number): number {
  if (!Number.isInteger(times) || times <= 0) return 0;
  let done = 0;
  while (done < times && craftIn(slots, inputs, output, count)) done++;
  return done;
}
