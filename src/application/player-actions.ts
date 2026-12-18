import { HOTBAR_SIZE, INVENTORY_CAPACITY } from '../config/config';
import type { GameModePolicy } from '../config/game-mode';
import { RECIPES, itemDef } from '../config/items';
import { repairCombine } from '../domain/combat';
import { assignHotbarItem, clearHotbarSlot, swapHotbarSlots } from '../domain/hotbar';
import { Inventory } from '../domain/inventory';
import type { Vitals } from '../domain/vitals';

/** Bag + hotbar shortcuts; plain record mutated by these functions. */
export interface BagRecord {
  inventory: Inventory;
  hotbar: (string | null)[];
  selectedSlot: number;
}

export function createBag(hotbar: readonly (string | null)[]): BagRecord {
  return { inventory: new Inventory(INVENTORY_CAPACITY), hotbar: [...hotbar], selectedSlot: 0 };
}

export function selectedItemId(bag: BagRecord): string | null {
  return bag.hotbar[bag.selectedSlot] ?? null;
}

export function selectSlot(bag: BagRecord, index: number): boolean {
  if (index < 0 || index >= HOTBAR_SIZE || index === bag.selectedSlot) return false;
  bag.selectedSlot = index;
  return true;
}

export function assignHotbar(bag: BagRecord, slot: number, itemId: string): boolean {
  if (slot < 0 || slot >= HOTBAR_SIZE || !itemDef(itemId)) return false;
  bag.hotbar = [...assignHotbarItem(bag.hotbar, slot, itemId)];
  bag.selectedSlot = slot;
  return true;
}

export function swapHotbar(bag: BagRecord, a: number, b: number): boolean {
  const next = swapHotbarSlots(bag.hotbar, a, b);
  if (next === bag.hotbar) return false;
  bag.hotbar = [...next];
  return true;
}

export function clearHotbar(bag: BagRecord, slot: number): boolean {
  const next = clearHotbarSlot(bag.hotbar, slot);
  if (next === bag.hotbar) return false;
  bag.hotbar = [...next];
  return true;
}

export function moveInventory(bag: BagRecord, from: number, to: number, count: number | undefined): boolean {
  // Repair: dropping a damaged tool/armor onto its twin combines them.
  const src = bag.inventory.slots[from];
  const dst = bag.inventory.slots[to];
  if (src && dst && src.itemId === dst.itemId && from !== to) {
    const repaired = repairCombine(dst, src);
    if (repaired) {
      bag.inventory.slots[to] = repaired;
      bag.inventory.slots[from] = null;
      return true;
    }
  }
  return bag.inventory.moveSlot(from, to, count);
}

export function giveCreative(
  bag: BagRecord,
  policy: GameModePolicy,
  itemId: string,
  inventorySlot: number | undefined,
): boolean {
  if (!policy.hasCreativePalette) return false;
  const def = itemDef(itemId);
  if (!def) return false;
  const placed =
    inventorySlot === undefined
      ? def.stack - bag.inventory.add(itemId, def.stack)
      : bag.inventory.insertAt(inventorySlot, itemId, def.stack);
  return placed > 0;
}

export type CraftOutcome =
  | { readonly kind: 'unknown-recipe' }
  | { readonly kind: 'invalid-times' }
  | { readonly kind: 'wrong-mode' }
  | { readonly kind: 'missing-ingredients' }
  | { readonly kind: 'crafted'; readonly done: number; readonly output: string; readonly count: number };

export function craftMany(bag: BagRecord, policy: GameModePolicy, recipeId: string, times: number): CraftOutcome {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { kind: 'unknown-recipe' };
  if (!Number.isInteger(times) || times <= 0) return { kind: 'invalid-times' };
  // Creative gets items from the palette; crafting there used to add
  // finite stacks and report success even when nothing fit.
  if (!policy.canCraft) return { kind: 'wrong-mode' };
  const done = bag.inventory.craftMany(recipe.inputs, recipe.output, recipe.count, times);
  if (done === 0) return { kind: 'missing-ingredients' };
  return { kind: 'crafted', done, output: recipe.output, count: recipe.count * done };
}

export type EatOutcome =
  | { readonly kind: 'empty-hand' }
  | { readonly kind: 'not-food' | 'no-inventory' | 'full'; readonly itemId: string }
  | { readonly kind: 'eaten'; readonly itemId: string };

export function eatSelected(bag: BagRecord, policy: GameModePolicy, vitals: Vitals): EatOutcome {
  const itemId = selectedItemId(bag);
  const def = itemId ? itemDef(itemId) : undefined;
  if (!itemId || !def) return { kind: 'empty-hand' };
  if (def.food <= 0) return { kind: 'not-food', itemId };
  if (!policy.consumesInventory) {
    vitals.eat(def.food);
    return { kind: 'eaten', itemId };
  }
  if (!bag.inventory.has(itemId)) return { kind: 'no-inventory', itemId };
  if (!vitals.eat(def.food)) return { kind: 'full', itemId };
  bag.inventory.remove(itemId, 1);
  return { kind: 'eaten', itemId };
}

/** Wear the selected tool; true when it broke (caller clicks). */
export function damageSelectedTool(bag: BagRecord): boolean {
  const itemId = selectedItemId(bag);
  if (!itemId) return false;
  const slot = bag.inventory.slots.findIndex((s) => s?.itemId === itemId);
  return slot >= 0 && bag.inventory.damageTool(slot);
}
