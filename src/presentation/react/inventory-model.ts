import { ITEMS, itemDef, type ItemCategory, type ItemDef } from '../../config/items';
import type { ItemStack } from '../../domain/inventory';

/**
 * Pure presentation model for the inventory sheet: creative-palette
 * search/categories and stack labels/details (tooltips, aria, inspector).
 * No React, no game state — unit-tested in tests/inventory-ui.test.ts.
 */

export type PaletteTab = 'all' | ItemCategory;

export const PALETTE_TABS: readonly { readonly id: PaletteTab; readonly label: string }[] = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'tools', label: 'Tools' },
  { id: 'food', label: 'Food' },
  { id: 'materials', label: 'Materials' },
]);

const CATEGORY_ORDER: Readonly<Record<ItemCategory, number>> = {
  blocks: 0,
  tools: 1,
  food: 2,
  materials: 3,
};

/** Every item in the game, grouped by category then name (palette order). */
export const ALL_ITEMS: readonly ItemDef[] = Object.freeze(
  // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
  Object.values(ITEMS).sort(
    (a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.name.localeCompare(b.name),
  ),
);

/** Palette filter: category tab + free-text search over name and id. */
export function paletteItems(query: string, tab: PaletteTab): readonly ItemDef[] {
  const q = query.trim().toLowerCase();
  return ALL_ITEMS.filter((def) => {
    if (tab !== 'all' && def.category !== tab) return false;
    if (q === '') return true;
    return def.name.toLowerCase().includes(q) || def.id.toLowerCase().includes(q);
  });
}

export function stackName(stack: ItemStack | null): string {
  if (!stack) return 'Empty slot';
  return itemDef(stack.itemId)?.name ?? stack.itemId;
}

/** Short label for aria/tooltips: name + count (incl. explicit zero) + durability. */
export function stackLabel(stack: ItemStack | null): string {
  if (!stack) return 'Empty slot';
  const def = itemDef(stack.itemId);
  const name = def?.name ?? stack.itemId;
  if (stack.count <= 0) return `${name}, none left`;
  const parts = [stack.count > 1 ? `${name}, ${stack.count}` : name];
  if (def && Number.isFinite(def.durability)) {
    parts.push(`durability ${stack.durability ?? def.durability} of ${def.durability}`);
  }
  return parts.join(', ');
}

/** Inspector line: what the item is and how it behaves. */
export function itemDetail(itemId: string, stack?: ItemStack | null): string {
  const def = itemDef(itemId);
  if (!def) return itemId;
  const parts: string[] = [];
  if (def.category === 'blocks') parts.push('Block');
  else if (def.armorSlot) {
    const slot = `${def.armorSlot[0]?.toUpperCase()}${def.armorSlot.slice(1)}`;
    parts.push(`${slot} armor · +${def.armorPoints} armor points`);
  } else if (def.tool === 'bow') parts.push('Bow · ranged, needs arrows');
  else if (def.id === 'shield') parts.push('Shield · hold to block');
  else if (def.category === 'tools') parts.push(`${def.tool[0]?.toUpperCase()}${def.tool.slice(1)} · tier ${def.tier}`);
  else if (def.category === 'food') parts.push(`Food · restores ${def.food} hunger`);
  else parts.push('Material');
  if (Number.isFinite(def.durability)) {
    parts.push(`durability ${stack?.durability ?? def.durability}/${def.durability}`);
  }
  if (def.stack > 1) parts.push(`stacks to ${def.stack}`);
  return parts.join(' · ');
}

/** 0..1 durability fraction for the bar, null when not a damaged tool. */
export function durabilityFraction(stack: ItemStack | null): number | null {
  if (!stack || stack.count <= 0) return null;
  const def = itemDef(stack.itemId);
  if (!def || !Number.isFinite(def.durability) || def.durability <= 0) return null;
  const remaining = stack.durability ?? def.durability;
  if (remaining >= def.durability) return null; // full tools show no bar (Minecraft)
  return Math.min(1, Math.max(0, remaining / def.durability));
}
