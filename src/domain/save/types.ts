import type { Settings, WorldMeta, WorldPreset } from '../../application/ports';
import type { GameMode } from '../contracts';
import type { ItemStack } from '../inventory';

export const SAVE_VERSION = 1;
export const EXPORT_PREFIX = 'VOXEL1.';

// Aligned with the chunkEdits bound (2M edits, ~28M JSON chars worst case);
// the old 1M cap quarantined legitimately grown streaming saves. encodeSave
// refuses over-cap text so a written save is always readable back.
export const MAX_SAVE_CHARS = 32_000_000;
/** Base64 inflates by 4/3; export codes get the correspondingly looser cap. */
export const MAX_EXPORT_CODE_CHARS = Math.ceil((MAX_SAVE_CHARS * 4) / 3) + EXPORT_PREFIX.length;

/** One edit per voxel of the largest bounded world. */
export const MAX_BOUNDED_EDITS = 96 * 96 * 40;
export const MAX_WORLD_SIZE = 256;
export const HOTBAR_SLOT_COUNT = 9;
export const INVENTORY_SLOT_COUNT = 36;
export const ARMOR_SLOT_COUNT = 4;
export const MAX_VITAL_POINTS = 20;
export const PITCH_LIMIT_RADIANS = 1.55;
export const DEFAULT_TIME_OF_DAY = 0.32;
/** The only preset with infinite chunk streaming; others are bounded. */
export const STREAMING_PRESET = 'normal';

// Mode policy snapshot: save-layer survival/creative branches read this, not mode strings.
export type ModePolicy =
  | { readonly mode: 'creative'; readonly canDie: false; readonly consumesInventory: false }
  | { readonly mode: 'survival'; readonly canDie: true; readonly consumesInventory: true };

export function modePolicy(mode: GameMode): ModePolicy {
  return mode === 'survival'
    ? { mode, canDie: true, consumesInventory: true }
    : { mode: 'creative', canDie: false, consumesInventory: false };
}

export interface SavePlayer {
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;
  readonly pitch: number;
}

/** Streaming edit diffs, exactly as ChunkedWorld.serializeEdits emits them. */
export interface ChunkEdits {
  readonly version: 1;
  readonly seed: number;
  readonly preset: WorldPreset;
  readonly chunks: readonly {
    readonly cx: number;
    readonly cz: number;
    readonly edits: readonly (readonly [number, number])[];
  }[];
}

export interface SaveSnapshot {
  readonly version: 1;
  readonly meta: WorldMeta;
  readonly player: SavePlayer;
  readonly selectedSlot: number;
  readonly hotbar: readonly (string | null)[];
  readonly inventory: readonly (ItemStack | null)[];
  readonly health: number;
  readonly hunger: number;
  /** Absent in pre-2026-12-18 saves, where health <= 0 implies it. */
  readonly dead?: boolean;
  readonly timeOfDay: number;
  readonly settings?: Settings;
  /** Opaque to the codec, validated by the objective tracker on load. */
  readonly objectives?: unknown;
  /** Bounded-world diff edits: [flat index, block id]. */
  readonly edits?: readonly (readonly [number, number])[];
  /** Opaque to the codec, validated by BlockEntities.load on load. */
  readonly entities?: unknown;
  readonly armor?: readonly (ItemStack | null)[];
  readonly bedSpawn?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number };
  readonly chunkEdits?: ChunkEdits;
  /** Full-world RLE+base64url voxel data (bounded presets). */
  readonly dataRle?: string;
  readonly checksum?: string;
  readonly savedAt?: number;
}

export interface SnapshotInput {
  readonly meta: WorldMeta;
  readonly player: SavePlayer;
  readonly selectedSlot: number;
  readonly hotbar: readonly (string | null)[];
  readonly inventory: readonly (ItemStack | null)[];
  readonly health: number;
  readonly hunger: number;
  readonly dead?: boolean;
  readonly timeOfDay: number;
  readonly settings?: Settings;
  readonly objectives?: unknown;
  readonly savedAt?: number;
  readonly entities?: unknown;
  readonly armor?: readonly (ItemStack | null)[];
  readonly bedSpawn?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number };
  readonly chunkEdits?: ChunkEdits;
  /** Streaming worlds save seed+chunkEdits instead of full RLE. */
  readonly omitDataRle?: boolean;
}

export function snapshotModePolicy(snapshot: SaveSnapshot): ModePolicy {
  return modePolicy(snapshot.meta.mode);
}
