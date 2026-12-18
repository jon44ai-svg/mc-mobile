import type { ItemDef } from './item-def';
import { ARMOR_ITEMS } from './items-armor';
import { MATERIAL_ITEMS } from './items-materials';
import { TOOL_ITEMS } from './items-tools';

export type { ItemCategory, ItemDef } from './item-def';
export { RECIPES, type Recipe } from './crafting-recipes';

/** Full item registry; data lives in items-materials/tools/armor. */
export const ITEMS: Readonly<Record<string, ItemDef>> = Object.freeze({
  ...MATERIAL_ITEMS,
  ...TOOL_ITEMS,
  ...ARMOR_ITEMS,
});

export function itemDef(id: string): ItemDef | undefined {
  return Object.hasOwn(ITEMS, id) ? ITEMS[id] : undefined;
}
