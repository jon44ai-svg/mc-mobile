import type { ItemStack } from '../../domain/inventory';

/**
 * Pure hotbar-slot presentation rules: which stacks render, and the short
 * label that fits a phone-width slot (~38px at 390px viewport) on two
 * lines. The full name stays in the selected-name pill and aria-label;
 * this label only has to identify the slot at a glance, never truncate
 * to an illegible "Wo...".
 */

/** A stack with no stock left renders as an empty slot, not a dimmed 0. */
export function stockedStack(stack: ItemStack | null): ItemStack | null {
  return stack !== null && stack.count > 0 ? stack : null;
}

/**
 * Word abbreviations keeping every label word at most 7 characters, so
 * two lines at 7px fit the narrowest slot. Only words that actually
 * overflow are shortened; short names pass through untouched.
 */
const WORD_ABBREVIATIONS: Readonly<Record<string, string>> = Object.freeze({
  Pickaxe: 'Pick',
  Chestplate: 'Chest',
  Leggings: 'Legs',
  Crafting: 'Craft',
  Cobblestone: 'Cobble',
  Sandstone: 'Sandst.',
  Charcoal: 'Charc.',
  Farmland: 'Farml.',
  Diamond: 'Diam.',
  Trapdoor: 'Trap Door',
});

export function hotbarShortLabel(itemName: string): string {
  return itemName
    .split(' ')
    .map((word) => WORD_ABBREVIATIONS[word] ?? word)
    .join(' ');
}
