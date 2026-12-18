import { itemDef } from '../../config/items';
import type { ItemStack } from '../inventory';
import { cloneStack } from './stack';

export function maxDurability(itemId: string): number | null {
  const def = itemDef(itemId);
  return def && Number.isFinite(def.durability) ? def.durability : null;
}

/** Remaining durability (full when unset), or null for unbreakable items. */
export function remainingDurability(stack: ItemStack): number | null {
  const max = maxDurability(stack.itemId);
  if (max === null) return null;
  return stack.durability === undefined ? max : Math.min(max, stack.durability);
}

export function isDamageable(stack: ItemStack): boolean {
  return maxDurability(stack.itemId) !== null;
}

export interface DamageToolResult {
  /** Updated stack, or null when the item broke (remove it). */
  readonly stack: ItemStack | null;
  readonly broken: boolean;
  /** Durability left after the hit (0 when broken, null when unbreakable). */
  readonly remaining: number | null;
}

/**
 * Wear a tool/armor/bow/shield stack by `amount` (default 1 use). Pure: the
 * input is not mutated. Unbreakable items pass through unchanged. A stack
 * worn to <= 0 breaks and comes back as null, matching Inventory.cleanup.
 */
export function damageTool(stack: ItemStack, amount = 1): DamageToolResult {
  const max = maxDurability(stack.itemId);
  if (max === null) return { stack: cloneStack(stack), broken: false, remaining: null };
  const before = remainingDurability(stack) ?? max;
  const wear = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const remaining = before - wear;
  if (remaining <= 0) return { stack: null, broken: true, remaining: 0 };
  const next = cloneStack(stack);
  // Full durability is stored as undefined (inventory convention).
  if (remaining >= max) delete next.durability;
  else next.durability = remaining;
  return { stack: next, broken: false, remaining };
}

/** Bonus fraction of max durability granted when combining two items. */
export const REPAIR_COMBINE_BONUS = 0.05;

/**
 * Combine two damaged copies of the same item into one (crafting-grid
 * repair): remaining durabilities add, plus a 5%-of-max bonus, capped at
 * full. Returns null when the pair cannot combine (different items,
 * unbreakable, multi-count, or either already full — combining a full item
 * would silently destroy it).
 */
export function repairCombine(a: ItemStack, b: ItemStack): ItemStack | null {
  if (a.itemId !== b.itemId || a.count !== 1 || b.count !== 1) return null;
  const max = maxDurability(a.itemId);
  if (max === null) return null;
  const ra = remainingDurability(a) ?? max;
  const rb = remainingDurability(b) ?? max;
  if (ra >= max || rb >= max || ra <= 0 || rb <= 0) return null;
  const repaired = Math.min(max, ra + rb + Math.floor(max * REPAIR_COMBINE_BONUS));
  const stack: ItemStack = { itemId: a.itemId, count: 1 };
  if (repaired < max) stack.durability = repaired;
  return stack;
}

/**
 * Material that repairs an item at an anvil-style bench, by item family.
 * Null when the item is unbreakable or has no material repair.
 */
export function repairMaterialFor(itemId: string): string | null {
  if (maxDurability(itemId) === null) return null;
  if (itemId === 'shield') return 'block:planks';
  if (itemId === 'bow') return 'string';
  if (itemId.startsWith('wood-')) return 'block:planks';
  if (itemId.startsWith('stone-')) return 'block:cobble';
  if (itemId.startsWith('iron-')) return 'iron';
  if (itemId.startsWith('diamond-')) return 'diamond';
  return null;
}

/** Fraction of max durability restored per repair material (vanilla anvil). */
export const REPAIR_PER_MATERIAL = 0.25;

export interface MaterialRepairResult {
  readonly stack: ItemStack;
  readonly materialsUsed: number;
  readonly restored: number;
}

/**
 * Repair with up to `materialCount` units of the item's repair material;
 * each restores 25% of max durability and only as many as needed are used.
 * Returns null when the item cannot be material-repaired, is already full,
 * or no material is offered. Caller consumes `materialsUsed` from inventory.
 */
export function repairWithMaterial(stack: ItemStack, materialCount: number): MaterialRepairResult | null {
  const max = maxDurability(stack.itemId);
  if (max === null || repairMaterialFor(stack.itemId) === null) return null;
  if (!Number.isInteger(materialCount) || materialCount <= 0) return null;
  const before = remainingDurability(stack) ?? max;
  if (before >= max || before <= 0) return null;
  const perUnit = Math.max(1, Math.floor(max * REPAIR_PER_MATERIAL));
  const needed = Math.ceil((max - before) / perUnit);
  const used = Math.min(materialCount, needed);
  const after = Math.min(max, before + used * perUnit);
  const next = cloneStack(stack);
  if (after >= max) delete next.durability;
  else next.durability = after;
  return { stack: next, materialsUsed: used, restored: after - before };
}
