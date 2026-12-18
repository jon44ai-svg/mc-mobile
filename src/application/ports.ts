import type { GameEvent, GameMode } from '../domain/contracts';
import type { ItemStack } from '../domain/inventory';

/** User settings layered over CONFIG defaults; persisted by the shell. */
export interface Settings {
  sensitivity: number;
  fov: number;
  invertY: boolean;
  quality: 'auto' | 'high' | 'balanced' | 'low';
  buttonScale: number;
  buttonOpacity: number;
  leftHanded: boolean;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  reducedMotion: boolean;
  showFps: boolean;
  backend: 'auto' | 'webgpu' | 'webgl';
  /** Local diagnostic log (memory-only; export is explicit). See docs/LOGGING.md. */
  diagnosticsEnabled: boolean;
  /**
   * Batch 1 death rule: true = keep inventory/armor on death, false =
   * drop them (vanilla default). Applied via applySettings like the rest.
   */
  keepInventory: boolean;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  sensitivity: 1,
  fov: 75,
  invertY: false,
  quality: 'auto',
  buttonScale: 1,
  buttonOpacity: 0.85,
  leftHanded: false,
  sfxVolume: 0.8,
  musicVolume: 0.5,
  muted: false,
  reducedMotion: false,
  showFps: false,
  backend: 'auto',
  diagnosticsEnabled: true,
  keepInventory: false,
});

const QUALITIES: readonly Settings['quality'][] = ['auto', 'high', 'balanced', 'low'];
const BACKENDS: readonly Settings['backend'][] = ['auto', 'webgpu', 'webgl'];

function clampSetting(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function boolSetting(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOfSetting<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * Validate/clamp an unknown value into a complete Settings object.
 * Single owner of settings validation: shell persistence, save-snapshot
 * restore and import all funnel through here (field-by-field degrade to
 * DEFAULT_SETTINGS, never throw).
 */
export function sanitizeSettings(raw: unknown): Settings {
  const src: Record<string, unknown> = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    sensitivity: clampSetting(src['sensitivity'], 0.2, 3, d.sensitivity),
    fov: clampSetting(src['fov'], 50, 110, d.fov),
    invertY: boolSetting(src['invertY'], d.invertY),
    quality: oneOfSetting(src['quality'], QUALITIES, d.quality),
    buttonScale: clampSetting(src['buttonScale'], 0.7, 1.5, d.buttonScale),
    buttonOpacity: clampSetting(src['buttonOpacity'], 0.3, 1, d.buttonOpacity),
    leftHanded: boolSetting(src['leftHanded'], d.leftHanded),
    sfxVolume: clampSetting(src['sfxVolume'], 0, 1, d.sfxVolume),
    musicVolume: clampSetting(src['musicVolume'], 0, 1, d.musicVolume),
    muted: boolSetting(src['muted'], d.muted),
    reducedMotion: boolSetting(src['reducedMotion'], d.reducedMotion),
    showFps: boolSetting(src['showFps'], d.showFps),
    backend: oneOfSetting(src['backend'], BACKENDS, d.backend),
    diagnosticsEnabled: boolSetting(src['diagnosticsEnabled'], d.diagnosticsEnabled),
    keepInventory: boolSetting(src['keepInventory'], d.keepInventory),
  };
}

export type WorldPreset = 'normal' | 'flat' | 'island' | 'mountains';

export interface WorldMeta {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly size: number;
  readonly preset: WorldPreset;
  readonly mode: GameMode;
  readonly createdAt: number;
  readonly updatedAt: number;
}

// ------------------------------------------------------------ Batch 1 UI
//
// Additive, optional panel/armor state. The game (coordinator wiring in
// game.ts) owns this state and emits it inside HudState; the shell only
// renders it and calls the optional GamePort methods below. Everything
// here is optional so the pre-Batch-1 game keeps compiling unchanged.

export type ArmorSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots';

export const ARMOR_SLOTS: readonly ArmorSlot[] = Object.freeze(['helmet', 'chestplate', 'leggings', 'boots']);

/** Equipped armor, one stack (or null) per slot. */
export type ArmorState = Readonly<Record<ArmorSlot, ItemStack | null>>;

export type Batch1PanelKind = 'chest' | 'furnace' | 'crafting-table' | 'sign' | 'armor';

/** Furnace snapshot for the panel; mirrors the block-entity furnace state. */
export interface FurnaceHudState {
  readonly input: ItemStack | null;
  readonly fuel: ItemStack | null;
  readonly output: ItemStack | null;
  /** Seconds of smelt progress toward the current input item. */
  readonly progressSeconds: number;
  /** Seconds one item takes to smelt (denominator for the progress bar). */
  readonly smeltTotalSeconds: number;
  /** Seconds of burn remaining from the current fuel item. */
  readonly burnLeftSeconds: number;
  /** Total burn seconds the current fuel item provided (bar denominator). */
  readonly burnTotalSeconds: number;
  /** True while actively smelting (burning with a smeltable input). */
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
  /** kind='furnace'. */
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
  /** Batch 1: open chest/furnace/crafting-table/sign/armor panel, if any. */
  readonly panel?: OpenPanelState | null;
  /** Batch 1: equipped armor per slot (absent until armor is wired). */
  readonly armor?: ArmorState;
  /** Batch 1: total armor points; shell derives from `armor` when absent. */
  readonly armorPoints?: number;
  /** Batch 1: bow draw 0..1 while drawing, null/absent when not drawing. */
  readonly bowDraw?: number | null;
  /** Batch 1: effective keep-inventory death rule (mirrors Settings). */
  readonly keepInventory?: boolean;
}

/** A stored save could not be loaded and was quarantined, not overwritten. */
export interface SaveRecoveryInfo {
  readonly worldId: string;
  readonly reason: string;
  readonly detail: string;
}

export interface GameCallbacks {
  onEvent(event: GameEvent): void;
  /** Settings restored from the loaded save snapshot (shell should adopt). */
  onSettingsRestored?(settings: Settings): void;
  /** Save was corrupt/incompatible: quarantined, saving blocked until choice. */
  onSaveRecovery?(info: SaveRecoveryInfo): void;
  onHud(state: HudState): void;
  onPauseRequest(): void;
  onReady(backend: string): void;
  onFatal(error: unknown): void;
}

/** What the React shell may call on the imperative game. */
export interface GamePort {
  start(): Promise<void>;
  pause(): void;
  resume(): void;
  dispose(): void;
  selectSlot(index: number): void;
  /** Assign a shortcut; an already-assigned item swaps slots (no duplicates). */
  assignHotbar(slot: number, itemId: string): void;
  swapHotbar(a: number, b: number): void;
  clearHotbar(slot: number): void;
  /** Move/split/merge/swap inventory stacks; false = refused, no mutation. */
  moveInventory(from: number, to: number, count?: number): boolean;
  /** Merge partial stacks and compact gaps. */
  tidyInventory(): void;
  /** Creative only: put a full stack in a slot (or first fit); false in survival. */
  giveCreative(itemId: string, inventorySlot?: number): boolean;
  craft(recipeId: string): boolean;
  /** Craft up to `times`; returns how many crafts actually happened. */
  craftMany(recipeId: string, times: number): number;
  eatSelected(): boolean;
  respawn(): void;
  toggleFly(): void;
  applySettings(settings: Settings): void;
  /** Resolves true when persisted (or nothing to persist yet), false on failure. */
  saveNow(): Promise<boolean>;
  readonly hud: HudState;

  // ---------------------------------------------------------- Batch 1
  // Optional until coordinator wiring lands in game.ts; the shell
  // feature-detects each method and toasts "not available yet" instead
  // of crashing. All return false = refused, no mutation (moveInventory
  // convention). Implementations must emit a fresh HudState afterwards.

  /** Open the armor panel (shell "Armor" button); sets hud.panel. */
  openArmorPanel?(): void;
  /** Close hud.panel; return crafting-grid items to the bag, resume play. */
  closePanel?(): void;
  /**
   * Tap-to-transfer a whole stack between the open chest and the bag:
   * side 'chest' moves chestSlots[index] to the bag (first fit/merge),
   * side 'inventory' moves inventory[index] into the chest.
   */
  quickTransferChest?(side: 'chest' | 'inventory', index: number): boolean;
  /**
   * Tap-to-transfer with the open furnace. from='inventory' routes
   * inventory[inventoryIndex] to input (smeltable) or fuel (burnable),
   * refusing anything else; from='input'|'fuel'|'output' takes that
   * slot's stack into the bag (inventoryIndex ignored).
   */
  furnaceQuickMove?(from: 'input' | 'fuel' | 'output' | 'inventory', inventoryIndex?: number): boolean;
  /** Move one item from inventory[inventoryIndex] into grid cell 0..8. */
  placeCraftingGrid?(gridIndex: number, inventoryIndex: number): boolean;
  /** Return grid cell 0..8's stack to the bag. */
  clearCraftingGridSlot?(gridIndex: number): boolean;
  /** Craft the previewed grid result once (consumes grid, gives result). */
  craftFromGrid?(): boolean;
  /** Save edited text to the open sign (game clamps to MAX_SIGN_CHARS). */
  saveSignText?(text: string): boolean;
  /** Equip inventory[inventoryIndex] armor; worn piece swaps back to bag. */
  equipArmor?(inventoryIndex: number): boolean;
  /** Unequip a worn piece back into the bag; false when the bag is full. */
  unequipArmor?(slot: ArmorSlot): boolean;
}
