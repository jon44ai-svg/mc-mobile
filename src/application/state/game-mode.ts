import type { GameMode } from '../../domain/contracts';

/**
 * Survival/creative rules as one capability record, decided once from
 * the world mode instead of re-derived at ~25 scattered
 * `mode === 'survival'` sites in game.ts. Mode is fixed for a world's
 * lifetime, so the policy is a frozen value object injected at
 * construction; live settings (e.g. keepInventory) stay separate and
 * combine with a capability at the call site.
 *
 * Domain/presentation sites still branching on mode (placement.ts,
 * save.ts, GameScreen/InventorySheet/screens) are flagged for
 * integration to adopt this record; they are outside stream A.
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
