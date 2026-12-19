import type { Settings, WorldMeta, WorldPreset } from '../../application/ports';
import { DAY_START_TIME, HOTBAR_SIZE, INVENTORY_CAPACITY } from '../../config/config';
import type { GameModePolicy } from '../../config/game-mode';
import type { ItemStack } from '../inventory';

export const SAVE_VERSION = 1;
export const EXPORT_PREFIX = 'VOXEL1.';

// Aligned with the chunkEdits bound (2M edits, ~28M JSON chars worst case);
// the old 1M cap quarantined legitimately grown streaming saves. encodeSave
// refuses over-cap text so a written save is always readable back.
export const MAX_SAVE_CHARS = 32_000_000;
/** Base64 inflates by 4/3; export codes get the correspondingly looser cap. */
export const MAX_EXPORT_CODE_CHARS = Math.ceil((MAX_SAVE_CHARS * 4) / 3) + EXPORT_PREFIX.length;

/**
 * World-size wave (2026-12-19): playable extent 1024x96x1024. Legacy worlds
 * were bounded 48/72/96 across and 40 high (streaming 'normal' kept the same
 * meta sizes); they migrate to the centre of the new extent, y += 18 so old
 * terrain (~y14 surface) lands on the new base terrain (~y32). See migrate.ts.
 */
export const CURRENT_WORLD_SIZE = 1024;
export const CURRENT_WORLD_HEIGHT = 96;
export const WORLD_HALF_EXTENT = CURRENT_WORLD_SIZE >> 1;
const LEGACY_SIZE_SMALL = 48;
const LEGACY_SIZE_MEDIUM = 72;
const LEGACY_SIZE_LARGE = 96;
export const LEGACY_WORLD_SIZES: readonly number[] = [LEGACY_SIZE_SMALL, LEGACY_SIZE_MEDIUM, LEGACY_SIZE_LARGE];
export const LEGACY_WORLD_HEIGHT = 40;
export const MIGRATION_Y_OFFSET = 18;
/** Generation version of the 1024x96 base terrain chunkEdits diff against. */
export const TERRAIN_GEN_VERSION = 2;
export const CHUNK_EDITS_VERSION = 2 as const;

export function isLegacyWorldSize(size: number): boolean {
  return LEGACY_WORLD_SIZES.includes(size);
}

/** Voxels in the largest legacy bounded world; also the dataRle decode cap. */
export const MAX_LEGACY_BOUNDED_VOXELS = LEGACY_SIZE_LARGE * LEGACY_SIZE_LARGE * LEGACY_WORLD_HEIGHT;
/** One edit per voxel of the largest bounded world. */
export const MAX_BOUNDED_EDITS = MAX_LEGACY_BOUNDED_VOXELS;
export const MAX_WORLD_SIZE = CURRENT_WORLD_SIZE;
export const HOTBAR_SLOT_COUNT = HOTBAR_SIZE;
export const INVENTORY_SLOT_COUNT = INVENTORY_CAPACITY;
export const ARMOR_SLOT_COUNT = 4;
export const MAX_VITAL_POINTS = 20;
export const PITCH_LIMIT_RADIANS = 1.55;
export const DEFAULT_TIME_OF_DAY = DAY_START_TIME;
/** The only preset with infinite chunk streaming; others are bounded. */
export const STREAMING_PRESET = 'normal';

// Save-layer survival/creative branches read this Pick of the canonical
// config policy (gameModePolicy), not mode strings.
export type ModePolicy = Pick<GameModePolicy, 'mode' | 'takesDamage' | 'consumesInventory'>;

/** WorldMeta as stored in a save; sizeY appears once migrated (96). */
export type SaveMeta = WorldMeta & { readonly sizeY?: number };

export interface SavePlayer {
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;
  readonly pitch: number;
}

export interface ChunkEditChunk {
  readonly cx: number;
  readonly cz: number;
  readonly edits: readonly (readonly [number, number])[];
}

/** Streaming edit diffs v1 (legacy 40-high base), as pre-wave saves hold them. */
export interface ChunkEditsV1 {
  readonly version: 1;
  readonly seed: number;
  readonly preset: WorldPreset;
  readonly chunks: readonly ChunkEditChunk[];
}

/**
 * Streaming edit diffs v2: indices address the 96-high base terrain, and
 * genVersion pins which generation algorithm the diffs were recorded
 * against, so a future terrain change can migrate instead of corrupting.
 */
export interface ChunkEditsV2 {
  readonly version: typeof CHUNK_EDITS_VERSION;
  readonly genVersion: number;
  readonly seed: number;
  readonly preset: WorldPreset;
  readonly chunks: readonly ChunkEditChunk[];
}

export type ChunkEdits = ChunkEditsV1 | ChunkEditsV2;

export interface SaveSnapshot {
  readonly version: 1;
  readonly meta: SaveMeta;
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
  readonly meta: SaveMeta;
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
