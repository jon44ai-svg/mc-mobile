/**
 * The one canonical game-mode policy. Every layer reads capabilities
 * from here (or a Pick<> of it) instead of checking mode strings or
 * keeping a local copy: application GameModePolicy, shell
 * GameModeCapabilities, domain SurvivalPolicy/MobSpawnPolicy, save
 * ModePolicy and placement policy were five drifting duplicates of
 * this record until the code-quality integration (2026-12-18).
 */

export type GameMode = 'creative' | 'survival';

export const GAME_MODES: readonly GameMode[] = Object.freeze(['creative', 'survival']);

/** Creative is the default mode; survival is opt-in (2026-12-17). */
export const DEFAULT_GAME_MODE: GameMode = 'creative';

export interface GameModePolicy {
  readonly mode: GameMode;
  /** Fresh world gets the starter kit (pickaxe + apples). */
  readonly starterKit: boolean;
  readonly hostilesEnabled: boolean;
  readonly passivesEnabled: boolean;
  readonly canFly: boolean;
  /** Creative palette tab/give instead of survival crafting. */
  readonly hasCreativePalette: boolean;
  readonly canCraft: boolean;
  /** Eating restores hunger. */
  readonly canEat: boolean;
  /** Placing/eating/shooting consume inventory; tools take wear. */
  readonly consumesInventory: boolean;
  /** Block/mob/crop drops are collected into the bag. */
  readonly collectsDrops: boolean;
  readonly breaksInstantly: boolean;
  /** Fall/drowning/hunger/lava/mob/arrow damage all apply. */
  readonly takesDamage: boolean;
  readonly doesHungerTick: boolean;
  readonly regenerates: boolean;
  /** Death drops inventory/armor (unless keepInventory setting). */
  readonly dropsInventoryOnDeath: boolean;
  /** HUD hotbar shows infinite counts instead of owned counts. */
  readonly unlimitedStacks: boolean;
  /** Survival vitals (hearts/hunger) are meaningful in the HUD. */
  readonly showVitals: boolean;
  /** Giving items from the creative palette is allowed. */
  readonly canGiveItems: boolean;
}

export const GAME_MODE_POLICY: Readonly<Record<GameMode, GameModePolicy>> = Object.freeze({
  creative: Object.freeze({
    mode: 'creative',
    starterKit: false,
    hostilesEnabled: false,
    passivesEnabled: true,
    canFly: true,
    hasCreativePalette: true,
    canCraft: false,
    canEat: false,
    consumesInventory: false,
    collectsDrops: false,
    breaksInstantly: true,
    takesDamage: false,
    doesHungerTick: false,
    regenerates: false,
    dropsInventoryOnDeath: false,
    unlimitedStacks: true,
    showVitals: false,
    canGiveItems: true,
  }),
  survival: Object.freeze({
    mode: 'survival',
    starterKit: true,
    hostilesEnabled: true,
    passivesEnabled: true,
    canFly: false,
    hasCreativePalette: false,
    canCraft: true,
    canEat: true,
    consumesInventory: true,
    collectsDrops: true,
    breaksInstantly: false,
    takesDamage: true,
    doesHungerTick: true,
    regenerates: true,
    dropsInventoryOnDeath: true,
    unlimitedStacks: false,
    showVitals: true,
    canGiveItems: false,
  }),
});

export function gameModePolicy(mode: GameMode): GameModePolicy {
  return GAME_MODE_POLICY[mode];
}
