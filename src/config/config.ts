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
/**
 * Playable world extent: a square of WORLD_EXTENT x WORLD_EXTENT blocks
 * centred on the origin, so block x/z live in [-512, 512) and chunk
 * coords in [-32, 31]. The render window (Settings.renderDistance) is a
 * separate, much smaller diameter streamed inside this extent; the two
 * must never be conflated (meta.size now records this extent).
 */
export const WORLD_EXTENT = 1024;
const WORLD_EXTENT_HALF_BLOCKS = WORLD_EXTENT / 2;
export const WORLD_EXTENT_MIN_BLOCK = -WORLD_EXTENT_HALF_BLOCKS;
export const WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE = WORLD_EXTENT_HALF_BLOCKS;
export const WORLD_HEIGHT = 96;
export const CHUNK_SIZE = 16;
export const WATER_LEVEL = 26;

/** Render-window diameters (blocks) the player can pick; applies on next world load. */
export const RENDER_DISTANCES = [64, 96, 128, 192] as const;
export type RenderDistance = (typeof RENDER_DISTANCES)[number];
const [, , defaultRenderDistance] = RENDER_DISTANCES;
export const DEFAULT_RENDER_DISTANCE: RenderDistance = defaultRenderDistance;

/** True when a block coordinate is inside the playable extent. */
export function isInsideWorldExtent(x: number, y: number, z: number): boolean {
  return (
    x >= WORLD_EXTENT_MIN_BLOCK &&
    x < WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE &&
    z >= WORLD_EXTENT_MIN_BLOCK &&
    z < WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE &&
    y >= 0 &&
    y < WORLD_HEIGHT
  );
}

/**
 * Clamp one horizontal position coordinate so a body with the given
 * half-width stays inside the extent (border clamp for the player).
 */
export function clampToWorldExtent(value: number, halfWidthBlocks: number): number {
  return Math.min(
    WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE - halfWidthBlocks,
    Math.max(WORLD_EXTENT_MIN_BLOCK + halfWidthBlocks, value),
  );
}

export const INVENTORY_CAPACITY = 36;
export const HOTBAR_SIZE = 9;
export const CRAFTING_GRID_CELLS = 9;
export const DEFAULT_STACK_SIZE = 64;
export const FOOD_STACK_SIZE = 16;

export const DAY_CYCLE_SECONDS = 600;
export const DAY_START_TIME = 0.32;

export const DEFAULT_SFX_VOLUME = 1;
export const DEFAULT_MUSIC_VOLUME = 0.6;
export const ERROR_TOAST_DEDUPE_MS = 10_000;
export const ERROR_TOAST_DURATION_MS = 8_000;

export {
  DEFAULT_GAME_MODE,
  GAME_MODES,
  GAME_MODE_POLICY,
  gameModePolicy,
  type GameMode,
  type GameModePolicy,
} from './game-mode';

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
    extent: WORLD_EXTENT,
    sizeY: WORLD_HEIGHT,
    seed: DEFAULT_SEED,
    chunk: CHUNK_SIZE,
    waterLevel: WATER_LEVEL,
    renderDistance: DEFAULT_RENDER_DISTANCE,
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
    stepEyeSmoothSeconds: 0.12,
    stepDownMaxDescentBlocksPerSecond: 3.6,
    groundAccelRatePerSecond: 14,
    airAccelRatePerSecond: 3,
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

/** Half the player body width; border clamps keep this inside the extent. */
export const PLAYER_HALF_WIDTH_BLOCKS = CONFIG.player.width / 2;
