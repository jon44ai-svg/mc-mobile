import { createDirtyState, type DirtyState } from './chunk-dirty';
import type { EditMap } from './chunk-edits';
import type { BlockChange } from './contracts';
import type { ChunkPreset } from './terrain/chunk-generator';

export const DEFAULT_MAX_COORDINATE = 30000;
export const MAX_STREAM_RADIUS_CHUNKS = 32;
export const DEFAULT_UNLOAD_MARGIN_CHUNKS = 2;
export const DEFAULT_MAX_LOAD_PER_CALL = 8;
export const MAX_EXPORT_CHUNKS_PER_AXIS = 64;

export interface ChunkedWorldOptions {
  readonly seed: number;
  readonly preset?: ChunkPreset;
  readonly maxCoordinate?: number;
  readonly unloadMarginChunks?: number;
}

export interface ChunkCoord {
  readonly cx: number;
  readonly cz: number;
}

export interface EnsureChunksResult {
  readonly loaded: number;
  readonly unloaded: number;
  readonly pending: number;
  readonly totalLoaded: number;
}

export interface RegionSnapshot {
  readonly data: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly originX: number;
  readonly originZ: number;
}

export interface ChunkedWorldStats {
  readonly loadedChunks: number;
  readonly editedChunks: number;
  readonly totalEdits: number;
  readonly dirtyChunks: number;
  readonly dirtyOverflowed: boolean;
}

export interface LoadedChunk {
  readonly cx: number;
  readonly cz: number;
  readonly base: Uint8Array;
  readonly data: Uint8Array;
  readonly edits: EditMap;
}

export type ChunkListener = (changes: readonly BlockChange[]) => void;

/** Explicit state record; all chunk operations are pure functions over it. */
export interface ChunkedState {
  readonly seed: number;
  readonly preset: ChunkPreset;
  readonly maxCoordinate: number;
  readonly unloadMargin: number;
  readonly chunks: Map<string, LoadedChunk>;
  readonly diffs: Map<string, EditMap>;
  readonly dirty: DirtyState;
  readonly listeners: Set<ChunkListener>;
  batch: BlockChange[] | null;
}

const positiveInt = (v: number | undefined, fallback: number): number =>
  v !== undefined && Number.isInteger(v) && v > 0 ? v : fallback;

export function createChunkedState(options: ChunkedWorldOptions): ChunkedState {
  return {
    seed: Number.isFinite(options.seed) ? options.seed | 0 : 0,
    preset: options.preset ?? 'normal',
    maxCoordinate: positiveInt(options.maxCoordinate, DEFAULT_MAX_COORDINATE),
    unloadMargin:
      options.unloadMarginChunks !== undefined &&
      Number.isInteger(options.unloadMarginChunks) &&
      options.unloadMarginChunks >= 0
        ? options.unloadMarginChunks
        : DEFAULT_UNLOAD_MARGIN_CHUNKS,
    chunks: new Map(),
    diffs: new Map(),
    dirty: createDirtyState(),
    listeners: new Set(),
    batch: null,
  };
}
