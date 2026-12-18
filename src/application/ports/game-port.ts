import type { GameEvent } from '../../domain/contracts';
import type { ArmorSlot, HudState } from './hud';
import type { Settings } from './settings';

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
  placeCraftingGrid?(gridIndex: number, inventoryIndex: number): boolean;
  clearCraftingGridSlot?(gridIndex: number): boolean;
  craftFromGrid?(): boolean;
  /** Save edited text to the open sign (game clamps to MAX_SIGN_CHARS). */
  saveSignText?(text: string): boolean;
  /** Equip inventory[inventoryIndex] armor; worn piece swaps back to bag. */
  equipArmor?(inventoryIndex: number): boolean;
  /** Unequip a worn piece back into the bag; false when the bag is full. */
  unequipArmor?(slot: ArmorSlot): boolean;
}
