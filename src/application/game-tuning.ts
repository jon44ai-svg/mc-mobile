/**
 * Application-layer tunables with no config home yet. Shared semantic
 * constants (inventory/hotbar/stack sizes) live in src/config/config.
 */
import { CHUNK_SIZE } from '../config/config';
export const ATTACK_COOLDOWN_SECONDS = 0.35;
export const AUTOSAVE_INTERVAL_SECONDS = 5;
export const CROP_TICK_INTERVAL_SECONDS = 5;
export const FPS_LOG_INTERVAL_SECONDS = 5;
export const HUD_EMIT_INTERVAL_SECONDS = 0.25;
export const MAX_FRAME_DT_SECONDS = 0.05;

export const DROWN_AFTER_SECONDS = 12;
export const DROWN_REPEAT_AT_SECONDS = 10;
export const DROWN_DAMAGE = 1;
export const LAVA_DAMAGE_INTERVAL_SECONDS = 0.5;
export const LAVA_DAMAGE = 2;
export const BED_HEAL_AMOUNT = 4;
export const STARTER_APPLE_COUNT = 3;

export const STEP_DISTANCE_BLOCKS = 2.1;
export const PICKUP_RADIUS_BLOCKS = 1.8;
export const HOSTILE_SLEEP_RADIUS_BLOCKS = 12;
export const MOB_HITBOX_PADDING_BLOCKS = 0.15;
export const JUMP_VELOCITY_THRESHOLD = 4;
export const LANDING_IMPACT_THRESHOLD = 2;

export const EXERTION_SPRINT = 1;
export const EXERTION_BREAKING = 0.5;
export const EXERTION_IDLE = 0.15;

/**
 * Chunk-streaming radius for a render window of the given diameter:
 * half the window in chunks, plus one ring of margin so logic/solidity
 * just outside the window stays resident (128 diameter -> 8x8 columns,
 * radius 5). The diameter is the loaded window size, so a settings
 * change only takes effect on the next world load.
 */
export function streamChunkRadius(windowDiameterBlocks: number): number {
  return Math.ceil(windowDiameterBlocks / CHUNK_SIZE / 2) + 1;
}
export const INITIAL_CHUNK_LOAD_BUDGET = 200;
export const WINDOW_CHUNK_LOAD_BUDGET = 400;
export const FRAME_CHUNK_LOAD_BUDGET = 3;
export const SPAWN_SEARCH_RADIUS_BLOCKS = 64;
export const SPAWN_YAW_RADIANS = 0.7;
export const SPAWN_EPSILON_BLOCKS = 0.01;
export const RESPAWN_PITCH_RADIANS = -0.15;

export const CAMERA_NEAR_BLOCKS = 0.05;
export const CAMERA_FAR_BLOCKS = 400;
/** Fog matched to the render-window diameter so the window edge fades out. */
export const FOG_NEAR_FRACTION_OF_RENDER_DISTANCE = 0.28;
export const FOG_FAR_FRACTION_OF_RENDER_DISTANCE = 0.48;
export function fogRangeForRenderDistance(windowDiameterBlocks: number): { near: number; far: number } {
  return {
    near: windowDiameterBlocks * FOG_NEAR_FRACTION_OF_RENDER_DISTANCE,
    far: windowDiameterBlocks * FOG_FAR_FRACTION_OF_RENDER_DISTANCE,
  };
}
export const SPRINT_FOV_BOOST_DEGREES = 6;
export const PORTRAIT_FOV_MAX_DEGREES = 95;
export const PORTRAIT_FOV_GAIN_DEGREES = 28;
export const FOV_LERP_RATE = 8;
export const VIEWMODEL_SWAY = 0.35;

export const MOB_DEATH_PARTICLE_COUNT = 18;
export const MOB_DEATH_PARTICLE_COLOR = 0xb85c4a;
export const BLOCK_BREAK_PARTICLE_COUNT = 18;
export const HIGHLIGHT_BOX_SIZE = 1.002;
export const HIGHLIGHT_OPACITY = 0.55;

/** FPS-over-time graph: rolling window sampled at a fixed display rate. */
const MS_PER_SECOND = 1000;
export const FPS_GRAPH_WINDOW_SECONDS = 60;
export const FPS_GRAPH_SAMPLES_PER_SECOND = 4;
export const FPS_GRAPH_SAMPLE_CAPACITY = FPS_GRAPH_WINDOW_SECONDS * FPS_GRAPH_SAMPLES_PER_SECOND;
export const FPS_GRAPH_SAMPLE_INTERVAL_MS = MS_PER_SECOND / FPS_GRAPH_SAMPLES_PER_SECOND;
/** A frame gap longer than this is a pause/tab switch, not a hitch: it resets the sampler instead of cratering a sample. */
export const FPS_GRAPH_MAX_FRAME_GAP_MS = 1000;
