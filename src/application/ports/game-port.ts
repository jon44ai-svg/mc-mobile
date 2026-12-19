import type { GameEvent } from '../../domain/contracts';
import type { ArmorSlot, HudState } from './hud';
import type { Settings, WorldMeta } from './settings';

/** A stored save could not be loaded and was quarantined, not overwritten. */
export interface SaveRecoveryInfo {
  readonly worldId: string;
  readonly reason: string;
  readonly detail: string;
}

/**
 * The loaded world now lives at the current extent (legacy save migrated,
 * broken v0.4.0 meta repaired, or shell meta was stale): the shell must
 * adopt `meta` into its index/session or the next save re-breaks the save.
 */
export interface WorldMigrationInfo {
  readonly meta: WorldMeta;
  readonly fromSize: number;
  /** Edits dropped for landing outside the +/-512 border (warn the user). */
  readonly droppedEdits: number;
  readonly droppedChunks: number;
  /** A pre-migration backup copy of the original save is kept. */
  readonly backupKept: boolean;
}

export interface GameCallbacks {
  onEvent(event: GameEvent): void;
  /** Settings restored from the loaded save snapshot (shell should adopt). */
  onSettingsRestored?(settings: Settings): void;
  /** World migrated/repaired to the current extent (shell should adopt meta). */
  onWorldMigrated?(info: WorldMigrationInfo): void;
  /** Save was corrupt/incompatible: quarantined, saving blocked until choice. */
  onSaveRecovery?(info: SaveRecoveryInfo): void;
  onHud(state: HudState): void;
  onPauseRequest(): void;
  onReady(backend: string): void;
  onFatal(error: unknown): void;
}

/** Touch HUD elements, handed over as typed refs (null = not rendered). */
export interface GameControlElements {
  readonly joystickBase: HTMLElement | null;
  readonly joystickKnob: HTMLElement | null;
  readonly place: HTMLElement | null;
  readonly break: HTMLElement | null;
  readonly jump: HTMLElement | null;
  readonly down: HTMLElement | null;
}

/** No touch HUD rendered (tests, desktop-only embeds). */
export const NO_GAME_CONTROLS: GameControlElements = Object.freeze({
  joystickBase: null,
  joystickKnob: null,
  place: null,
  break: null,
  jump: null,
  down: null,
});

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
  /** True when persisted/nothing to persist; false on failure or while load is unsettled/blocked. */
  saveNow(): Promise<boolean>;
  readonly hud: HudState;

  // Panel/armor methods: required fields, explicit null = not wired
  // (the presentation stub); the real game always provides them.
  // False = refused, no mutation; implementations emit a fresh HudState.

  readonly openArmorPanel: (() => void) | null;
  /** Close hud.panel; return crafting-grid items to the bag. */
  readonly closePanel: (() => void) | null;
  /**
   * Tap-to-transfer a whole stack between the open chest and the bag:
   * side 'chest' moves chestSlots[index] to the bag (first fit/merge),
   * side 'inventory' moves inventory[index] into the chest.
   */
  readonly quickTransferChest: ((side: 'chest' | 'inventory', index: number) => boolean) | null;
  /**
   * Tap-to-transfer with the open furnace. from='inventory' routes
   * inventory[inventoryIndex] to input (smeltable) or fuel (burnable),
   * refusing anything else; from='input'|'fuel'|'output' takes that
   * slot's stack into the bag (inventoryIndex ignored).
   */
  readonly furnaceQuickMove:
    | ((from: 'input' | 'fuel' | 'output' | 'inventory', inventoryIndex?: number) => boolean)
    | null;
  readonly placeCraftingGrid: ((gridIndex: number, inventoryIndex: number) => boolean) | null;
  readonly clearCraftingGridSlot: ((gridIndex: number) => boolean) | null;
  readonly craftFromGrid: (() => boolean) | null;
  /** Save edited text to the open sign (game clamps to MAX_SIGN_CHARS). */
  readonly saveSignText: ((text: string) => boolean) | null;
  /** Equip inventory[inventoryIndex] armor; worn piece swaps back to bag. */
  readonly equipArmor: ((inventoryIndex: number) => boolean) | null;
  /** Unequip a worn piece back into the bag; false when the bag is full. */
  readonly unequipArmor: ((slot: ArmorSlot) => boolean) | null;
}
