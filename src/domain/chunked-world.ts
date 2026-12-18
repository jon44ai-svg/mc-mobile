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
import type { IBlockSink, IBlockSource } from './contracts';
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
 * Streaming voxel storage behind the block ports: 16x40x16 column
 * chunks, generated base + sparse player-edit diff per chunk.
 * Unloading keeps the diff; reloading regenerates and reapplies it.
 * get() on an unloaded chunk is AIR (reads never generate); set()
 * auto-loads. Thin facade over pure functions on ChunkedState.
 */
export class ChunkedWorld implements IBlockSource, IBlockSink {
  readonly sy = CHUNK_Y;
  readonly #s: ChunkedState;

  constructor(options: ChunkedWorldOptions) {
    this.#s = createChunkedState(options);
  }

  get seed(): number {
    return this.#s.seed;
  }
  get preset(): ChunkPreset {
    return this.#s.preset;
  }
  get maxCoordinate(): number {
    return this.#s.maxCoordinate;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return inBounds(this.#s, x, y, z);
  }
  get(x: number, y: number, z: number): number {
    return getBlock(this.#s, x, y, z);
  }
  surfaceY(x: number, z: number): number | null {
    return surfaceY(this.#s, x, z);
  }
  surfaceBlockId(x: number, z: number): number | null {
    const y = surfaceY(this.#s, x, z);
    return y === null ? null : getBlock(this.#s, Math.floor(x), y - 1, Math.floor(z));
  }
  set(x: number, y: number, z: number, id: number): boolean {
    return setBlock(this.#s, x, y, z, id);
  }
  transact(fn: () => void): void {
    transact(this.#s, fn);
  }
  onChange(fn: (changes: readonly import('./contracts').BlockChange[]) => void): () => void {
    this.#s.listeners.add(fn);
    return () => {
      this.#s.listeners.delete(fn);
    };
  }
  isLoaded(cx: number, cz: number): boolean {
    return isLoaded(this.#s, cx, cz);
  }
  loadedChunks(): { cx: number; cz: number }[] {
    return Array.from(this.#s.chunks.values(), (c) => ({ cx: c.cx, cz: c.cz }));
  }
  loadChunk(cx: number, cz: number): boolean {
    return loadChunk(this.#s, cx, cz);
  }
  unloadChunk(cx: number, cz: number): boolean {
    return unloadChunk(this.#s, cx, cz);
  }
  ensureChunksAround(x: number, z: number, radiusChunks: number, maxLoad?: number) {
    return ensureChunksAround(this.#s, x, z, radiusChunks, maxLoad);
  }
  drainDirtyChunks() {
    return drainDirtyChunks(this.#s);
  }
  /** True once if dirty entries were evicted; renderer must reconcile. */
  consumeDirtyOverflow(): boolean {
    return consumeOverflow(this.#s);
  }
  exportRegion(cx0: number, cz0: number, cx1: number, cz1: number) {
    return exportRegion(this.#s, cx0, cz0, cx1, cz1);
  }
  serializeEdits() {
    return serialize(this.#s);
  }
  loadEdits(snapshot: unknown): boolean {
    return loadEdits(this.#s, snapshot);
  }
  stats() {
    return stats(this.#s);
  }
}
