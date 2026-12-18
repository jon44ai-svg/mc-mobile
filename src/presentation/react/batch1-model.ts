import {
  ARMOR_SLOTS,
  type ArmorSlot,
  type ArmorState,
  type Batch1PanelKind,
  type FurnaceHudState,
  type HudState,
  type OpenPanelState,
} from '../../application/ports';
import { itemDef } from '../../config/items';
import { MAX_SIGN_CHARS } from '../../domain/block-entities';
import type { ItemStack } from '../../domain/inventory';

/**
 * Pure view-model helpers for the Batch 1 panels (chest / furnace /
 * crafting grid / sign / armor / bow). No React, no game state —
 * unit-tested in tests/batch1-ui.test.ts. Panels render from these so
 * clamping/derivation rules live in exactly one place.
 */

export { MAX_SIGN_CHARS };

export const CHEST_PANEL_SLOTS = 27;
export const CRAFTING_GRID_CELLS = 9;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 0..100 integer percent for bars/aria, clamped, NaN-safe. */
export function percent01(value: number): number {
  return Math.round(clamp01(value) * 100);
}

const PANEL_KINDS: ReadonlySet<Batch1PanelKind> = new Set(['chest', 'furnace', 'crafting-table', 'sign', 'armor']);

/**
 * The panel to render for a HUD snapshot, or null. Validates the kind
 * (a future/unknown kind renders nothing instead of crashing) and
 * normalises the payload: chest slots padded/truncated to 27, grid to
 * 9, missing furnace/sign payloads become empty-but-renderable.
 */
export function resolvePanel(hud: Pick<HudState, 'panel'>): OpenPanelState | null {
  const panel = hud.panel;
  if (!panel || !PANEL_KINDS.has(panel.kind)) return null;
  switch (panel.kind) {
    case 'chest':
      return { ...panel, chestSlots: padSlots(panel.chestSlots, CHEST_PANEL_SLOTS) };
    case 'crafting-table':
      return {
        ...panel,
        craftingGrid: padSlots(panel.craftingGrid, CRAFTING_GRID_CELLS),
        craftingResult: panel.craftingResult ?? null,
      };
    case 'furnace':
      return { ...panel, furnace: panel.furnace ?? emptyFurnace() };
    case 'sign':
      return { ...panel, signText: (panel.signText ?? '').slice(0, MAX_SIGN_CHARS) };
    case 'armor':
      return panel;
  }
}

export function padSlots(
  slots: readonly (ItemStack | null)[] | undefined,
  length: number,
): readonly (ItemStack | null)[] {
  return Array.from({ length }, (_, i) => slots?.[i] ?? null);
}

export function emptyFurnace(): FurnaceHudState {
  return {
    input: null,
    fuel: null,
    output: null,
    progressSeconds: 0,
    smeltTotalSeconds: 0,
    burnLeftSeconds: 0,
    burnTotalSeconds: 0,
    lit: false,
  };
}

/** Smelt progress 0..1; 0 when idle/no input (total unknown or zero). */
export function furnaceProgress01(furnace: FurnaceHudState): number {
  if (!furnace.input || furnace.smeltTotalSeconds <= 0) return 0;
  return clamp01(furnace.progressSeconds / furnace.smeltTotalSeconds);
}

/** Remaining burn 0..1; 0 when unlit or the fuel total is unknown. */
export function furnaceBurn01(furnace: FurnaceHudState): number {
  if (furnace.burnTotalSeconds <= 0) return 0;
  return clamp01(furnace.burnLeftSeconds / furnace.burnTotalSeconds);
}

export function furnaceStatusText(furnace: FurnaceHudState): string {
  if (furnace.lit) return `Smelting… ${percent01(furnaceProgress01(furnace))}%`;
  if (furnace.input && !furnace.fuel && furnace.burnLeftSeconds <= 0) return 'Needs fuel';
  if (furnace.input) return 'Ready';
  if (furnace.output) return 'Done — tap the result to collect it';
  return 'Tap a smeltable item or fuel in your bag';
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
