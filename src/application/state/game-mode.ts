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
  readonly starterKit: boolean;
  readonly hostilesEnabled: boolean;
  readonly canFly: boolean;
  /** Creative palette give; crafting is survival-only. */
  readonly creativePalette: boolean;
  readonly craftingAllowed: boolean;
  /** Eating/placing/shooting consume inventory; tools take wear. */
  readonly consumesItems: boolean;
  /** Block/mob/crop drops are collected into the bag. */
  readonly collectsDrops: boolean;
  readonly instantBreak: boolean;
  /** Fall/drowning/hunger/lava/mob/arrow damage all apply. */
  readonly takesDamage: boolean;
  readonly hungerTicks: boolean;
  /** Death drops inventory/armor (unless keepInventory setting). */
  readonly dropsInventoryOnDeath: boolean;
  /** HUD hotbar shows infinite counts instead of owned counts. */
  readonly infiniteHotbarCounts: boolean;
}

const SURVIVAL: GameModePolicy = Object.freeze({
  mode: 'survival',
  starterKit: true,
  hostilesEnabled: true,
  canFly: false,
  creativePalette: false,
  craftingAllowed: true,
  consumesItems: true,
  collectsDrops: true,
  instantBreak: false,
  takesDamage: true,
  hungerTicks: true,
  dropsInventoryOnDeath: true,
  infiniteHotbarCounts: false,
});

const CREATIVE: GameModePolicy = Object.freeze({
  mode: 'creative',
  starterKit: false,
  hostilesEnabled: false,
  canFly: true,
  creativePalette: true,
  craftingAllowed: false,
  consumesItems: false,
  collectsDrops: false,
  instantBreak: true,
  takesDamage: false,
  hungerTicks: false,
  dropsInventoryOnDeath: false,
  infiniteHotbarCounts: true,
});

export function gameModePolicy(mode: GameMode): GameModePolicy {
  return mode === 'survival' ? SURVIVAL : CREATIVE;
}
