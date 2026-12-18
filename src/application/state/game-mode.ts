import type { GameMode } from '../../domain/contracts';

/**
 * Survival/creative capability record, decided once from the world
 * mode. Live settings (keepInventory) combine at the call site.
 * Domain/presentation mode branches are flagged for integration.
 */
export interface GameModePolicy {
  readonly mode: GameMode;
  /** Fresh world gets the starter kit (pickaxe + apples). */
  readonly hasStarterKit: boolean;
  readonly areHostilesEnabled: boolean;
  readonly canFly: boolean;
  /** Creative palette give; crafting is survival-only. */
  readonly hasCreativePalette: boolean;
  readonly canCraft: boolean;
  /** Eating/placing/shooting consume inventory; tools take wear. */
  readonly consumesItems: boolean;
  /** Block/mob/crop drops are collected into the bag. */
  readonly collectsDrops: boolean;
  readonly breaksInstantly: boolean;
  /** Fall/drowning/hunger/lava/mob/arrow damage all apply. */
  readonly takesDamage: boolean;
  readonly doesHungerTick: boolean;
  /** Death drops inventory/armor (unless keepInventory setting). */
  readonly dropsInventoryOnDeath: boolean;
  /** HUD hotbar shows infinite counts instead of owned counts. */
  readonly hasInfiniteHotbarCounts: boolean;
}

const SURVIVAL: GameModePolicy = Object.freeze({
  mode: 'survival',
  hasStarterKit: true,
  areHostilesEnabled: true,
  canFly: false,
  hasCreativePalette: false,
  canCraft: true,
  consumesItems: true,
  collectsDrops: true,
  breaksInstantly: false,
  takesDamage: true,
  doesHungerTick: true,
  dropsInventoryOnDeath: true,
  hasInfiniteHotbarCounts: false,
});

const CREATIVE: GameModePolicy = Object.freeze({
  mode: 'creative',
  hasStarterKit: false,
  areHostilesEnabled: false,
  canFly: true,
  hasCreativePalette: true,
  canCraft: false,
  consumesItems: false,
  collectsDrops: false,
  breaksInstantly: true,
  takesDamage: false,
  doesHungerTick: false,
  dropsInventoryOnDeath: false,
  hasInfiniteHotbarCounts: true,
});

export function gameModePolicy(mode: GameMode): GameModePolicy {
  return mode === 'survival' ? SURVIVAL : CREATIVE;
}
