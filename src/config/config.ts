import { version } from '../../package.json';

/**
 * Single source for semantic constants shared across layers. Other modules
 * import these names instead of re-stating literals (36/9/16/11/40/0.32/1337
 * each used to live in several files and could drift independently).
 * Runtime user settings layer over these defaults (presentation/settings).
 */

/** App version, from package.json — the only place it is bumped. */
export const APP_VERSION: string = version;

export const DEFAULT_SEED = 1337;
export const DEFAULT_WORLD_SIZE = 48;
export const WORLD_HEIGHT = 40;
export const CHUNK_SIZE = 16;
export const WATER_LEVEL = 11;

export const INVENTORY_CAPACITY = 36;
export const HOTBAR_SIZE = 9;
export const DEFAULT_STACK_SIZE = 64;
export const FOOD_STACK_SIZE = 16;

export const DAY_CYCLE_SECONDS = 600;
export const DAY_START_TIME = 0.32;

export const DEFAULT_SFX_VOLUME = 1;
export const DEFAULT_MUSIC_VOLUME = 0.6;
export const ERROR_TOAST_DEDUPE_MS = 10_000;
export const ERROR_TOAST_DURATION_MS = 8_000;

export type GameMode = 'creative' | 'survival';

export const GAME_MODES: readonly GameMode[] = Object.freeze(['creative', 'survival']);

/** Creative is the default mode; survival is opt-in (2026-12-17). */
export const DEFAULT_GAME_MODE: GameMode = 'creative';

export interface GameModePolicy {
  readonly hostilesEnabled: boolean;
  readonly consumesInventory: boolean;
  readonly canFly: boolean;
  readonly canCraft: boolean;
  readonly starterKit: boolean;
}

/** Mode behaviour as data, so call sites read policy instead of mode strings. */
export const GAME_MODE_POLICY: Readonly<Record<GameMode, GameModePolicy>> = Object.freeze({
  creative: Object.freeze({
    hostilesEnabled: false,
    consumesInventory: false,
    canFly: true,
    canCraft: false,
    starterKit: false,
  }),
  survival: Object.freeze({
    hostilesEnabled: true,
    consumesInventory: true,
    canFly: false,
    canCraft: true,
    starterKit: true,
  }),
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Tunables for the whole game. Deep-frozen so accidental writes fail loudly. */
export const CONFIG = deepFreeze({
  world: {
    sizeX: DEFAULT_WORLD_SIZE,
    sizeY: WORLD_HEIGHT,
    sizeZ: DEFAULT_WORLD_SIZE,
    seed: DEFAULT_SEED,
    chunk: CHUNK_SIZE,
    waterLevel: WATER_LEVEL,
  },
  player: {
    width: 0.6,
    height: 1.8,
    eye: 1.62,
    speed: 4.5,
    sprintMultiplier: 1.65,
    flySpeed: 10,
    swimSpeed: 3.2,
    jump: 8.2,
    gravity: 24,
    terminalVelocity: -32,
    stepHeight: 1.01,
  },
  interact: {
    reach: 6,
    lookSens: 0.0042,
    // Tap-to-place window runs right up to the hold-to-break delay: a
    // release before break engages places. The old 220ms tap / 350ms break
    // pair left a 220-350ms dead zone where a natural tap did nothing.
    breakDelay: 350,
    breakRepeat: 280,
    placeRepeat: 230,
    tapTime: 340,
    tapMove: 16,
  },
  day: { cycleSeconds: DAY_CYCLE_SECONDS, startTime: DAY_START_TIME },
  sky: 0x8fc4e8,
});
