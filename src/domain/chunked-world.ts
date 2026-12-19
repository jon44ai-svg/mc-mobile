import { getBlock, inBounds, isLoaded, loadChunk, setBlock, surfaceY, transact, unloadChunk } from './chunk-ops';
import { createChunkedState, type ChunkedState, type ChunkedWorldOptions } from './chunk-state';
import {
  consumeOverflow,
  drainDirtyChunks,
  ensureChunksAround,
  exportRegion,
  loadEdits,
  serialize,
  stats,
} from './chunk-streaming';
import type { BlockChange, IBlockSink, IBlockSource } from './contracts';
import { CHUNK_Y, type ChunkPreset } from './terrain/chunk-generator';

export { MAX_DIRTY_CHUNKS, type DirtyChunk } from './chunk-dirty';
export { MAX_EDIT_CHUNKS, MAX_TOTAL_EDITS, type ChunkEditSnapshot } from './chunk-edits';
export { chunkCoordOf } from './chunk-ops';
export {
  DEFAULT_MAX_COORDINATE,
  DEFAULT_MAX_LOAD_PER_CALL,
  DEFAULT_UNLOAD_MARGIN_CHUNKS,
  MAX_EXPORT_CHUNKS_PER_AXIS,
  MAX_STREAM_RADIUS_CHUNKS,
  type ChunkCoord,
  type ChunkedWorldOptions,
  type ChunkedWorldStats,
  type EnsureChunksResult,
  type RegionSnapshot,
} from './chunk-state';

/**
 * Streaming voxel storage behind the block ports: CHUNK_X x CHUNK_Y x
 * CHUNK_Z column chunks (16x96x16), generated base + sparse player-edit
 * diff per chunk.
 * Unloading keeps the diff; reloading regenerates and reapplies it.
 * get() on an unloaded chunk is AIR (reads never generate); set()
 * auto-loads. Thin facade over pure functions on ChunkedState.
 */
export class ChunkedWorld implements IBlockSource, IBlockSink {
  readonly sy = CHUNK_Y;
  readonly #state: ChunkedState;

  constructor(options: ChunkedWorldOptions) {
    this.#state = createChunkedState(options);
  }

  get seed(): number {
    return this.#state.seed;
  }
  get preset(): ChunkPreset {
    return this.#state.preset;
  }
  get maxCoordinate(): number {
    return this.#state.maxCoordinate;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return inBounds(this.#state, x, y, z);
  }
  get(x: number, y: number, z: number): number {
    return getBlock(this.#state, x, y, z);
  }
  surfaceY(x: number, z: number): number | null {
    return surfaceY(this.#state, x, z);
  }
  surfaceBlockId(x: number, z: number): number | null {
    const y = surfaceY(this.#state, x, z);
    return y === null ? null : getBlock(this.#state, Math.floor(x), y - 1, Math.floor(z));
  }
  set(x: number, y: number, z: number, id: number): boolean {
    return setBlock(this.#state, x, y, z, id);
  }
  transact(fn: () => void): void {
    transact(this.#state, fn);
  }
  onChange(fn: (changes: readonly BlockChange[]) => void): () => void {
    this.#state.listeners.add(fn);
    return () => {
      this.#state.listeners.delete(fn);
    };
  }
  isLoaded(cx: number, cz: number): boolean {
    return isLoaded(this.#state, cx, cz);
  }
  loadedChunks(): { cx: number; cz: number }[] {
    return Array.from(this.#state.chunks.values(), (c) => ({ cx: c.cx, cz: c.cz }));
  }
  loadChunk(cx: number, cz: number): boolean {
    return loadChunk(this.#state, cx, cz);
  }
  unloadChunk(cx: number, cz: number): boolean {
    return unloadChunk(this.#state, cx, cz);
  }
  ensureChunksAround(x: number, z: number, radiusChunks: number, maxLoad?: number) {
    return ensureChunksAround(this.#state, x, z, radiusChunks, maxLoad);
  }
  drainDirtyChunks() {
    return drainDirtyChunks(this.#state);
  }
  /** True once if dirty entries were evicted; renderer must reconcile. */
  consumeDirtyOverflow(): boolean {
    return consumeOverflow(this.#state);
  }
  exportRegion(cx0: number, cz0: number, cx1: number, cz1: number) {
    return exportRegion(this.#state, cx0, cz0, cx1, cz1);
  }
  serializeEdits() {
    return serialize(this.#state);
  }
  loadEdits(snapshot: unknown): boolean {
    return loadEdits(this.#state, snapshot);
  }
  stats() {
    return stats(this.#state);
  }
}
