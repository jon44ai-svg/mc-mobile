import type { Batch1PanelKind, FurnaceHudState, HudState, OpenPanelState } from '../../application/ports';
import { MAX_SIGN_CHARS } from '../../domain/block-entities';
import type { ItemStack } from '../../domain/inventory';

// Pure panel view-model helpers; derivation rules live here only.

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
 * Normalised panel: discriminated by kind with required payloads, so
 * panels never re-derive defaults with `??` chains. The application
 * OpenPanelState stays optional-fielded (flag: make it discriminated
 * there and this normalisation shrinks to validation only).
 */
export type ResolvedPanel =
  | { readonly kind: 'chest'; readonly pos: OpenPanelState['pos']; readonly chestSlots: readonly (ItemStack | null)[] }
  | { readonly kind: 'furnace'; readonly pos: OpenPanelState['pos']; readonly furnace: FurnaceHudState }
  | {
      readonly kind: 'crafting-table';
      readonly pos: OpenPanelState['pos'];
      readonly craftingGrid: readonly (ItemStack | null)[];
      readonly craftingResult: ItemStack | null;
    }
  | { readonly kind: 'sign'; readonly pos: OpenPanelState['pos']; readonly signText: string }
  | { readonly kind: 'armor'; readonly pos: OpenPanelState['pos'] };

export function resolvePanel(hud: Pick<HudState, 'panel'>): ResolvedPanel | null {
  const panel = hud.panel;
  if (!panel || !PANEL_KINDS.has(panel.kind)) return null;
  switch (panel.kind) {
    case 'chest':
      return { kind: 'chest', pos: panel.pos, chestSlots: padSlots(panel.chestSlots, CHEST_PANEL_SLOTS) };
    case 'crafting-table':
      return {
        kind: 'crafting-table',
        pos: panel.pos,
        craftingGrid: padSlots(panel.craftingGrid, CRAFTING_GRID_CELLS),
        craftingResult: panel.craftingResult ?? null,
      };
    case 'furnace':
      return { kind: 'furnace', pos: panel.pos, furnace: panel.furnace ?? emptyFurnace() };
    case 'sign':
      return { kind: 'sign', pos: panel.pos, signText: (panel.signText ?? '').slice(0, MAX_SIGN_CHARS) };
    case 'armor':
      return { kind: 'armor', pos: panel.pos };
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
