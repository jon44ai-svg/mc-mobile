import type { Batch1PanelKind, FurnaceHudState, HudState, OpenPanelState } from '../../application/ports';
import { CRAFTING_GRID_CELLS } from '../../config/config';
import { MAX_SIGN_CHARS } from '../../domain/block-entities';
import type { ItemStack } from '../../domain/inventory';

// Pure panel view-model helpers; derivation rules live here only.

export { MAX_SIGN_CHARS };

export const CHEST_PANEL_SLOTS = 27;
export { CRAFTING_GRID_CELLS } from '../../config/config';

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
 * Panel as rendered: the application's OpenPanelState is already
 * discriminated with required payloads; resolvePanel only normalises
 * slot counts and sign length defensively.
 */
export type ResolvedPanel = OpenPanelState;

export function resolvePanel(hud: Pick<HudState, 'panel'>): ResolvedPanel | null {
  const panel = hud.panel;
  if (!panel || !PANEL_KINDS.has(panel.kind)) return null;
  switch (panel.kind) {
    case 'chest':
      return { ...panel, chestSlots: padSlots(panel.chestSlots, CHEST_PANEL_SLOTS) };
    case 'crafting-table':
      return { ...panel, craftingGrid: padSlots(panel.craftingGrid, CRAFTING_GRID_CELLS) };
    case 'sign':
      return { ...panel, signText: panel.signText.slice(0, MAX_SIGN_CHARS) };
    case 'furnace':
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

export * from './batch1-armor-model';
