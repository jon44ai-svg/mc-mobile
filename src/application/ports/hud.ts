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

export interface PanelPos {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * The panel the player currently has open, discriminated by kind with
 * required payloads. `pos` is the block position (null for armor,
 * which is opened from the bag; crafting-table may also be pos-less).
 */
export type OpenPanelState =
  | { readonly kind: 'chest'; readonly pos: PanelPos; readonly chestSlots: readonly (ItemStack | null)[] }
  | { readonly kind: 'furnace'; readonly pos: PanelPos; readonly furnace: FurnaceHudState }
  | {
      readonly kind: 'crafting-table';
      readonly pos: PanelPos | null;
      /** 9 grid cells, row-major; items are game-owned. */
      readonly craftingGrid: readonly (ItemStack | null)[];
      /** Previewed result, null = no matching recipe. */
      readonly craftingResult: ItemStack | null;
    }
  | { readonly kind: 'sign'; readonly pos: PanelPos; readonly signText: string }
  | { readonly kind: 'armor'; readonly pos: null };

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
  readonly panel: OpenPanelState | null;
  /** Absent until the game first reports it (armor UI hidden pre-wiring). */
  readonly armor?: ArmorState;
  /** Shell derives from `armor` when absent. */
  readonly armorPoints?: number;
  /** Bow draw 0..1 while drawing, null when not. */
  readonly bowDraw: number | null;
  readonly keepInventory: boolean;
}
