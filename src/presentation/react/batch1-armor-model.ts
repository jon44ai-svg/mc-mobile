import { ARMOR_SLOTS, type ArmorSlot, type ArmorState, type HudState } from '../../application/ports';
import { itemDef } from '../../config/items';
import type { ItemStack } from '../../domain/inventory';
import { MAX_SIGN_CHARS } from '../../domain/block-entities';

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Total armor points from equipped pieces (unknown/mismatched = 0). */
export function armorPointsTotal(armor: ArmorState | undefined): number {
  if (!armor) return 0;
  let total = 0;
  for (const slot of ARMOR_SLOTS) {
    const stack = armor[slot];
    if (!stack || stack.count <= 0) continue;
    const def = itemDef(stack.itemId);
    if (def?.armorSlot === slot) total += def.armorPoints;
  }
  return total;
}

/** HUD armor points: the game's number when sent, else derived. */
export function hudArmorPoints(hud: Pick<HudState, 'armor' | 'armorPoints'>): number {
  if (typeof hud.armorPoints === 'number' && Number.isFinite(hud.armorPoints)) {
    return Math.max(0, Math.floor(hud.armorPoints));
  }
  return armorPointsTotal(hud.armor);
}

export const ARMOR_SLOT_LABELS: Readonly<Record<ArmorSlot, string>> = Object.freeze({
  helmet: 'Helmet',
  chestplate: 'Chestplate',
  leggings: 'Leggings',
  boots: 'Boots',
});

/** Armor pieces sitting in the bag, with their inventory index (equip list). */
export function equippableArmor(
  inventory: readonly (ItemStack | null)[],
): readonly { readonly index: number; readonly stack: ItemStack; readonly slot: ArmorSlot }[] {
  const out: { index: number; stack: ItemStack; slot: ArmorSlot }[] = [];
  inventory.forEach((stack, index) => {
    if (!stack || stack.count <= 0) return;
    const slot = itemDef(stack.itemId)?.armorSlot;
    if (slot) out.push({ index, stack, slot });
  });
  return out;
}

/** Bow draw 0..1 for the indicator, null when not drawing. */
export function bowDraw01(hud: Pick<HudState, 'bowDraw'>): number | null {
  if (hud.bowDraw === null || hud.bowDraw === undefined) return null;
  return clamp01(hud.bowDraw);
}

export function signCharsLeft(text: string): number {
  return Math.max(0, MAX_SIGN_CHARS - text.length);
}

export function craftingGridFilled(grid: readonly (ItemStack | null)[] | undefined): number {
  return (grid ?? []).filter((s) => s !== null && s.count > 0).length;
}

/** Effective death rule copy for the death/pause screens. */
export function deathRuleText(keepInventory: boolean): string {
  return keepInventory
    ? 'Keep inventory is on — your items stay with you.'
    : 'Your items dropped where you died. Turn on Keep inventory in Settings to change this.';
}
