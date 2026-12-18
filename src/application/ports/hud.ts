import type { GameMode } from '../../domain/contracts';
import type { ItemStack } from '../../domain/inventory';

export type ArmorSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots';

export const ARMOR_SLOTS: readonly ArmorSlot[] = Object.freeze(['helmet', 'chestplate', 'leggings', 'boots']);

export type ArmorState = Readonly<Record<ArmorSlot, ItemStack | null>>;

export type Batch1PanelKind = 'chest' | 'furnace' | 'crafting-table' | 'sign' | 'armor';

export interface FurnaceHudState {
  readonly input: ItemStack | null;
  readonly fuel: ItemStack | null;
  readonly output: ItemStack | null;
  readonly progressSeconds: number;
  /** Denominator for the smelt progress bar. */
  readonly smeltTotalSeconds: number;
  readonly burnLeftSeconds: number;
  /** Denominator for the burn bar. */
  readonly burnTotalSeconds: number;
  readonly lit: boolean;
}

/**
 * The Batch 1 panel the player currently has open, if any. `pos` is the
 * block position for chest/furnace/crafting-table/sign (null for armor).
 * Only the payload matching `kind` is populated; the rest stay absent.
 */
export interface OpenPanelState {
  readonly kind: Batch1PanelKind;
  readonly pos?: { readonly x: number; readonly y: number; readonly z: number } | null;
  /** kind='chest': 27 slots. */
  readonly chestSlots?: readonly (ItemStack | null)[];
  readonly furnace?: FurnaceHudState | null;
  /** kind='sign': current sign text (editor seeds from this). */
  readonly signText?: string;
  /** kind='crafting-table': 9 grid cells, row-major; items are game-owned. */
  readonly craftingGrid?: readonly (ItemStack | null)[];
  /** kind='crafting-table': previewed result, null = no matching recipe. */
  readonly craftingResult?: ItemStack | null;
}

/** HUD-facing snapshot; emitted throttled, never per frame. */
export interface HudState {
  readonly mode: GameMode;
  readonly selectedSlot: number;
  readonly hotbar: readonly (ItemStack | null)[];
  readonly inventory: readonly (ItemStack | null)[];
  readonly health: number;
  readonly hunger: number;
  readonly fps: number;
  readonly backend: string;
  readonly coords: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;
  readonly timeOfDay: number;
  readonly targetName: string | null;
  readonly targetBreakable: boolean;
  readonly crackProgress: number;
  readonly flying: boolean;
  readonly paused: boolean;
  readonly dead: boolean;
  /** Last save attempt failed; progress may not persist until one succeeds. */
  readonly saveFailed: boolean;
  readonly objectives: readonly { readonly id: string; readonly text: string; readonly done: boolean }[];
  readonly panel?: OpenPanelState | null;
  readonly armor?: ArmorState;
  /** Shell derives from `armor` when absent. */
  readonly armorPoints?: number;
  /** Bow draw 0..1 while drawing, null when not. */
  readonly bowDraw?: number | null;
  readonly keepInventory?: boolean;
}
