import { itemDef } from '../../config/items';
import type { ItemStack } from '../inventory';
import { damageTool } from './durability';
import { cloneStack } from './stack';

export type ArmorSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots';

export const ARMOR_SLOTS: readonly ArmorSlot[] = Object.freeze(['helmet', 'chestplate', 'leggings', 'boots']);

/** Equipped armor: one stack (or null) per slot. */
export interface ArmorSet {
  helmet: ItemStack | null;
  chestplate: ItemStack | null;
  leggings: ItemStack | null;
  boots: ItemStack | null;
}

export function emptyArmorSet(): ArmorSet {
  return { helmet: null, chestplate: null, leggings: null, boots: null };
}

export function cloneArmorSet(set: ArmorSet): ArmorSet {
  return {
    helmet: set.helmet ? cloneStack(set.helmet) : null,
    chestplate: set.chestplate ? cloneStack(set.chestplate) : null,
    leggings: set.leggings ? cloneStack(set.leggings) : null,
    boots: set.boots ? cloneStack(set.boots) : null,
  };
}

/** The armor slot an item belongs in, or null when it is not armor. */
export function armorSlotFor(itemId: string): ArmorSlot | null {
  return itemDef(itemId)?.armorSlot ?? null;
}

export type EquipResult =
  | { readonly ok: true; readonly armor: ArmorSet; readonly displaced: ItemStack | null }
  | { readonly ok: false; readonly reason: 'not-armor' | 'broken' | 'invalid-stack' };

/**
 * Equip a single armor piece into its own slot, returning the piece it
 * displaced (caller puts it back in the inventory). Rejects non-armor,
 * multi-count stacks and already-broken pieces; input set is not mutated.
 */
export function equipArmor(set: ArmorSet, stack: ItemStack): EquipResult {
  const def = itemDef(stack.itemId);
  if (!def?.armorSlot) return { ok: false, reason: 'not-armor' };
  if (!Number.isInteger(stack.count) || stack.count !== 1) return { ok: false, reason: 'invalid-stack' };
  if (stack.durability !== undefined && (!Number.isFinite(stack.durability) || stack.durability <= 0)) {
    return { ok: false, reason: 'broken' };
  }
  const armor = cloneArmorSet(set);
  const displaced = armor[def.armorSlot];
  armor[def.armorSlot] = cloneStack(stack);
  return { ok: true, armor, displaced };
}

/** Remove the piece in `slot`; `removed` is null when the slot was empty. */
export function unequipArmor(
  set: ArmorSet,
  slot: ArmorSlot,
): { readonly armor: ArmorSet; readonly removed: ItemStack | null } {
  const armor = cloneArmorSet(set);
  const removed = armor[slot];
  armor[slot] = null;
  return { armor, removed };
}

/**
 * Total armor points. Defensive: a stack sitting in the wrong slot (corrupt
 * save / hand-edited state) or worn out contributes nothing.
 */
export function totalArmorPoints(set: ArmorSet): number {
  let total = 0;
  for (const slot of ARMOR_SLOTS) {
    const stack = set[slot];
    if (!stack) continue;
    const def = itemDef(stack.itemId);
    if (!def || def.armorSlot !== slot) continue;
    if (stack.durability !== undefined && stack.durability <= 0) continue;
    total += def.armorPoints;
  }
  return total;
}

/** Reduction per armor point (vanilla-like): 4%, capped at 80% (20 points). */
export const ARMOR_REDUCTION_PER_POINT = 0.04;
export const ARMOR_MAX_REDUCTION = 0.8;
/** Armor never fully negates a hit: at least this much always lands. */
export const ARMOR_MIN_CHIP = 1;

/**
 * Damage remaining after armor. Full iron (15 pts) cuts 60%, full diamond
 * (20 pts) cuts 80%; any positive hit still chips for at least
 * ARMOR_MIN_CHIP (but never more than the incoming amount).
 */
export function damageAfterArmor(amount: number, armorPoints: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const points = Number.isFinite(armorPoints) ? Math.max(0, armorPoints) : 0;
  const reduction = Math.min(ARMOR_MAX_REDUCTION, points * ARMOR_REDUCTION_PER_POINT);
  return Math.min(amount, Math.max(ARMOR_MIN_CHIP, amount * (1 - reduction)));
}

/**
 * Wear every equipped piece by `amount` (call once per landed hit; amount 1
 * is the vanilla-ish default). Pieces that break are removed and reported.
 */
export function damageArmorSet(
  set: ArmorSet,
  amount = 1,
): { readonly armor: ArmorSet; readonly broken: readonly ArmorSlot[] } {
  const armor = cloneArmorSet(set);
  const broken: ArmorSlot[] = [];
  for (const slot of ARMOR_SLOTS) {
    const stack = armor[slot];
    if (!stack) continue;
    const result = damageTool(stack, amount);
    armor[slot] = result.stack;
    if (result.broken) broken.push(slot);
  }
  return { armor, broken };
}
