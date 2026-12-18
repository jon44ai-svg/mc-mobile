import { AIR, isKnownBlockId, isSolidBlock } from '../config/blocks';
import type { BlockChange, IBlockSink, IBlockSource } from './contracts';
import {
  CHUNK_VOLUME,
  CHUNK_X,
  CHUNK_Y,
  CHUNK_Z,
  chunkIndex,
  generateChunk,
  type ChunkPreset,
} from './terrain/chunk-generator';

/**
 * ChunkedWorld: streaming voxel storage behind the same block ports as the
 * bounded World (#18 infinite chunk streaming).
 *
 * Model: 16x40x16 full-height column chunks in a map keyed by chunk
 * coordinates (negative coordinates supported). Each loaded chunk keeps its
 * generated `base` plus the player's edits as a sparse diff (voxel index ->
 * block id, only where it differs from base). Unloading drops the voxel
 * arrays but keeps the diff in a persistent diff store; reloading
 * regenerates the base deterministically and reapplies the diff, so edits
 * survive unload/reload and serialize compactly for saves.
 *
 * Coordinates are capped at ±maxCoordinate (default 30000) on x/z and
 * y in [0, 40): "infinite" within float32-safe render precision, not
 * literally unbounded. inBounds() reports that cap; get() on an unloaded
 * chunk returns AIR and surfaceY() returns null (the loader owns residency —
 * reads never trigger generation), while set() auto-loads its chunk so a
 * placement can never be silently lost. Load/unload do not emit per-block
 * onChange events; they mark chunks dirty for the renderer instead
 * (drainDirtyChunks), including loaded neighbours whose border faces change.
 */

export const DEFAULT_MAX_COORDINATE = 30000;
/** Hard cap on ensureChunksAround radius (chunks); (2*32+1)^2 ≈ 4k chunks. */
export const MAX_STREAM_RADIUS_CHUNKS = 32;
export const DEFAULT_UNLOAD_MARGIN_CHUNKS = 2;
export const DEFAULT_MAX_LOAD_PER_CALL = 8;
/** Save-diff validation caps (loadEdits rejects anything larger, atomically). */
export const MAX_EDIT_CHUNKS = 100_000;
export const MAX_TOTAL_EDITS = 2_000_000;
/** exportRegion cap per axis, in chunks (64x64 chunks = 1024x1024 blocks). */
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

export interface DirtyChunk extends ChunkCoord {
  /** False when the chunk was unloaded: the renderer should drop its mesh. */
  readonly loaded: boolean;
}

export interface EnsureChunksResult {
  readonly loaded: number;
  readonly unloaded: number;
  /** Missing in-radius chunks still waiting on a later budgeted call. */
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

/** Serializable player-edit diffs; the save layer stores this verbatim. */
export interface ChunkEditSnapshot {
  readonly version: 1;
  readonly seed: number;
  readonly preset: ChunkPreset;
  readonly chunks: readonly {
    readonly cx: number;
    readonly cz: number;
    /** [voxelIndexInChunk, blockId] pairs, sorted by index. */
    readonly edits: readonly (readonly [number, number])[];
  }[];
}

export interface ChunkedWorldStats {
  readonly loadedChunks: number;
  readonly editedChunks: number;
  readonly totalEdits: number;
  readonly dirtyChunks: number;
}

type Listener = (changes: readonly BlockChange[]) => void;
type EditMap = Map<number, number>;

interface LoadedChunk {
  readonly cx: number;
  readonly cz: number;
  readonly base: Uint8Array;
  readonly data: Uint8Array;
  readonly edits: EditMap;
}

const keyOf = (cx: number, cz: number): string => `${cx},${cz}`;
export const chunkCoordOf = (x: number): number => Math.floor(x / CHUNK_X);

export class ChunkedWorld implements IBlockSource, IBlockSink {
  readonly seed: number;
  readonly preset: ChunkPreset;
  readonly maxCoordinate: number;
  readonly sy = CHUNK_Y;
  readonly #unloadMargin: number;
  readonly #chunks = new Map<string, LoadedChunk>();
  /** Persistent edit diffs, kept for loaded and unloaded chunks alike. */
  readonly #diffs = new Map<string, EditMap>();
  readonly #dirty = new Map<string, DirtyChunk>();
  readonly #listeners = new Set<Listener>();
  #batch: BlockChange[] | null = null;

  constructor(options: ChunkedWorldOptions) {
    this.seed = Number.isFinite(options.seed) ? options.seed | 0 : 0;
    this.preset = options.preset ?? 'normal';
    this.maxCoordinate =
      Number.isInteger(options.maxCoordinate) && (options.maxCoordinate as number) > 0
        ? (options.maxCoordinate as number)
        : DEFAULT_MAX_COORDINATE;
    this.#unloadMargin =
      Number.isInteger(options.unloadMarginChunks) && (options.unloadMarginChunks as number) >= 0
        ? (options.unloadMarginChunks as number)
        : DEFAULT_UNLOAD_MARGIN_CHUNKS;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      Number.isInteger(z) &&
      Math.abs(x) <= this.maxCoordinate &&
      Math.abs(z) <= this.maxCoordinate &&
      y >= 0 &&
      y < CHUNK_Y
    );
  }

  get(x: number, y: number, z: number): number {
    if (!this.inBounds(x, y, z)) return AIR;
    const chunk = this.#chunks.get(keyOf(chunkCoordOf(x), chunkCoordOf(z)));
    if (!chunk) return AIR;
    return chunk.data[chunkIndex(x - chunk.cx * CHUNK_X, y, z - chunk.cz * CHUNK_Z)] ?? AIR;
  }

  /** Feet Y of the surface at a float world column, or null (World parity). */
  surfaceY(x: number, z: number): number | null {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    if (Math.abs(bx) > this.maxCoordinate || Math.abs(bz) > this.maxCoordinate) return null;
    if (!this.isLoaded(chunkCoordOf(bx), chunkCoordOf(bz))) return null;
    for (let y = CHUNK_Y - 1; y >= 0; y--) {
      if (isSolidBlock(this.get(bx, y, bz))) return y + 1;
    }
    return null;
  }

  surfaceBlockId(x: number, z: number): number | null {
    const y = this.surfaceY(x, z);
    return y === null ? null : this.get(Math.floor(x), y - 1, Math.floor(z));
  }

  /**
   * Set a voxel, auto-loading its chunk if needed. Returns true when the
   * voxel actually changed; invalid input is a no-op (World parity).
   */
  set(x: number, y: number, z: number, id: number): boolean {
    if (!this.inBounds(x, y, z) || !isKnownBlockId(id)) return false;
    const cx = chunkCoordOf(x);
    const cz = chunkCoordOf(z);
    if (!this.isLoaded(cx, cz)) this.loadChunk(cx, cz);
    const chunk = this.#chunks.get(keyOf(cx, cz));
    if (!chunk) return false;
    const idx = chunkIndex(x - cx * CHUNK_X, y, z - cz * CHUNK_Z);
    const prev = chunk.data[idx] ?? AIR;
    if (prev === id) return false;
    chunk.data[idx] = id;
    if ((chunk.base[idx] ?? AIR) === id) chunk.edits.delete(idx);
    else chunk.edits.set(idx, id);
    if (chunk.edits.size === 0) this.#diffs.delete(keyOf(cx, cz));
    else this.#diffs.set(keyOf(cx, cz), chunk.edits);
    this.#markDirty(cx, cz, true);
    // Border edits change the neighbour's exposed faces too.
    const lx = x - cx * CHUNK_X;
    const lz = z - cz * CHUNK_Z;
    if (lx === 0) this.#markDirtyIfLoaded(cx - 1, cz);
    if (lx === CHUNK_X - 1) this.#markDirtyIfLoaded(cx + 1, cz);
    if (lz === 0) this.#markDirtyIfLoaded(cx, cz - 1);
    if (lz === CHUNK_Z - 1) this.#markDirtyIfLoaded(cx, cz + 1);
    const change: BlockChange = Object.freeze({ x, y, z, prev, next: id });
    if (this.#batch) this.#batch.push(change);
    else this.#notify([change]);
    return true;
  }

  transact(fn: () => void): void {
    if (this.#batch) {
      fn();
      return;
    }
    this.#batch = [];
    try {
      fn();
    } finally {
      const changes = this.#batch;
      this.#batch = null;
      if (changes.length > 0) this.#notify(changes);
    }
  }

  onChange(fn: Listener): () => void {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  isLoaded(cx: number, cz: number): boolean {
    return this.#chunks.has(keyOf(cx, cz));
  }

  loadedChunks(): ChunkCoord[] {
    return Array.from(this.#chunks.values(), (c) => ({ cx: c.cx, cz: c.cz }));
  }

  /** Generate (or regenerate + reapply edits) a chunk. False if resident/invalid. */
  loadChunk(cx: number, cz: number): boolean {
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) return false;
    if (Math.abs(cx * CHUNK_X) > this.maxCoordinate || Math.abs(cz * CHUNK_Z) > this.maxCoordinate) return false;
    const key = keyOf(cx, cz);
    if (this.#chunks.has(key)) return false;
    const base = generateChunk(this.seed, cx, cz, this.preset);
    const data = new Uint8Array(base);
    const edits = this.#diffs.get(key) ?? new Map<number, number>();
    for (const [idx, id] of edits) data[idx] = id;
    this.#chunks.set(key, { cx, cz, base, data, edits });
    this.#markDirty(cx, cz, true);
    this.#markDirtyIfLoaded(cx - 1, cz);
    this.#markDirtyIfLoaded(cx + 1, cz);
    this.#markDirtyIfLoaded(cx, cz - 1);
    this.#markDirtyIfLoaded(cx, cz + 1);
    return true;
  }

  /** Drop a chunk's voxels, keeping its edit diff for reload/save. */
  unloadChunk(cx: number, cz: number): boolean {
    const key = keyOf(cx, cz);
    const chunk = this.#chunks.get(key);
    if (!chunk) return false;
    if (chunk.edits.size > 0) this.#diffs.set(key, chunk.edits);
    else this.#diffs.delete(key);
    this.#chunks.delete(key);
    this.#markDirty(cx, cz, false);
    this.#markDirtyIfLoaded(cx - 1, cz);
    this.#markDirtyIfLoaded(cx + 1, cz);
    this.#markDirtyIfLoaded(cx, cz - 1);
    this.#markDirtyIfLoaded(cx, cz + 1);
    return true;
  }

  /**
   * Streaming loader: load missing chunks within `radiusChunks` of the
   * world position (x, z), nearest first, at most `maxLoad` per call so a
   * frame budget can spread generation; unload chunks beyond
   * radius + unloadMargin. Radius is clamped to MAX_STREAM_RADIUS_CHUNKS.
   */
  ensureChunksAround(
    x: number,
    z: number,
    radiusChunks: number,
    maxLoad: number = DEFAULT_MAX_LOAD_PER_CALL,
  ): EnsureChunksResult {
    const radius = Math.max(0, Math.min(MAX_STREAM_RADIUS_CHUNKS, Math.floor(radiusChunks) || 0));
    const budget = Math.max(0, Math.floor(maxLoad) || 0);
    const ccx = chunkCoordOf(x);
    const ccz = chunkCoordOf(z);
    const missing: { cx: number; cz: number; d2: number }[] = [];
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > radius * radius) continue;
        const cx = ccx + dx;
        const cz = ccz + dz;
        if (!this.isLoaded(cx, cz)) missing.push({ cx, cz, d2 });
      }
    }
    missing.sort((a, b) => a.d2 - b.d2 || a.cx - b.cx || a.cz - b.cz);
    let loaded = 0;
    for (const m of missing) {
      if (loaded >= budget) break;
      if (this.loadChunk(m.cx, m.cz)) loaded++;
    }
    const keep = radius + this.#unloadMargin;
    let unloaded = 0;
    for (const chunk of Array.from(this.#chunks.values())) {
      const dx = chunk.cx - ccx;
      const dz = chunk.cz - ccz;
      if (dx * dx + dz * dz > keep * keep && this.unloadChunk(chunk.cx, chunk.cz)) unloaded++;
    }
    return { loaded, unloaded, pending: missing.length - loaded, totalLoaded: this.#chunks.size };
  }

  /** Chunks needing (re)meshing or mesh removal since the last drain. */
  drainDirtyChunks(): DirtyChunk[] {
    const out = Array.from(this.#dirty.values());
    this.#dirty.clear();
    return out;
  }

  /**
   * Flat snapshot of a chunk rectangle in World.data indexing
   * ((y*sz + (z-originZ))*sx + (x-originX)) for renderer/save bridges.
   * Unloaded chunks are generated on the fly (base + saved edits) without
   * becoming resident, so the snapshot is always complete terrain.
   */
  exportRegion(cx0: number, cz0: number, cx1: number, cz1: number): RegionSnapshot {
    const loX = Math.min(cx0, cx1);
    const hiX = Math.max(cx0, cx1);
    const loZ = Math.min(cz0, cz1);
    const hiZ = Math.max(cz0, cz1);
    if (
      ![loX, hiX, loZ, hiZ].every(Number.isInteger) ||
      hiX - loX + 1 > MAX_EXPORT_CHUNKS_PER_AXIS ||
      hiZ - loZ + 1 > MAX_EXPORT_CHUNKS_PER_AXIS
    ) {
      throw new Error(`exportRegion: rectangle too large or non-integer (${cx0},${cz0})-(${cx1},${cz1})`);
    }
    const sx = (hiX - loX + 1) * CHUNK_X;
    const sz = (hiZ - loZ + 1) * CHUNK_Z;
    const originX = loX * CHUNK_X;
    const originZ = loZ * CHUNK_Z;
    const data = new Uint8Array(sx * CHUNK_Y * sz);
    for (let cz = loZ; cz <= hiZ; cz++) {
      for (let cx = loX; cx <= hiX; cx++) {
        const resident = this.#chunks.get(keyOf(cx, cz));
        let voxels: Uint8Array;
        if (resident) {
          voxels = resident.data;
        } else {
          voxels = generateChunk(this.seed, cx, cz, this.preset);
          const edits = this.#diffs.get(keyOf(cx, cz));
          if (edits) for (const [idx, id] of edits) voxels[idx] = id;
        }
        for (let y = 0; y < CHUNK_Y; y++) {
          for (let lz = 0; lz < CHUNK_Z; lz++) {
            const src = chunkIndex(0, y, lz);
            const dst = (y * sz + (cz * CHUNK_Z + lz - originZ)) * sx + (cx * CHUNK_X - originX);
            data.set(voxels.subarray(src, src + CHUNK_X), dst);
          }
        }
      }
    }
    return { data, sx, sy: CHUNK_Y, sz, originX, originZ };
  }

  /** All player edits (loaded + unloaded chunks), deterministically ordered. */
  serializeEdits(): ChunkEditSnapshot {
    const chunks: ChunkEditSnapshot['chunks'][number][] = [];
    for (const [key, edits] of this.#diffs) {
      if (edits.size === 0) continue;
      const [cxRaw, czRaw] = key.split(',');
      const cx = Number(cxRaw);
      const cz = Number(czRaw);
      const pairs: [number, number][] = [];
      for (let idx = 0; idx < CHUNK_VOLUME; idx++) {
        const id = edits.get(idx);
        if (id !== undefined) pairs.push([idx, id]);
      }
      chunks.push({ cx, cz, edits: pairs });
    }
    chunks.sort((a, b) => a.cx - b.cx || a.cz - b.cz);
    return { version: 1, seed: this.seed, preset: this.preset, chunks };
  }

  /**
   * Replace all edit diffs from a snapshot (save load). Fully validated and
   * atomic: any malformed/oversized/seed-mismatched input returns false and
   * leaves the world untouched. Loaded chunks are rebuilt from base+edits
   * and marked dirty; no per-block onChange is emitted.
   */
  loadEdits(snapshot: unknown): boolean {
    const parsed = parseEditSnapshot(snapshot, this.seed, this.maxCoordinate);
    if (!parsed) return false;
    this.#diffs.clear();
    for (const [key, edits] of parsed) this.#diffs.set(key, edits);
    for (const chunk of this.#chunks.values()) {
      const edits = this.#diffs.get(keyOf(chunk.cx, chunk.cz)) ?? new Map<number, number>();
      chunk.data.set(chunk.base);
      for (const [idx, id] of edits) chunk.data[idx] = id;
      // LoadedChunk.edits is readonly by reference; swap contents in place.
      chunk.edits.clear();
      for (const [idx, id] of edits) chunk.edits.set(idx, id);
      if (chunk.edits.size > 0) this.#diffs.set(keyOf(chunk.cx, chunk.cz), chunk.edits);
      this.#markDirty(chunk.cx, chunk.cz, true);
    }
    return true;
  }

  stats(): ChunkedWorldStats {
    let totalEdits = 0;
    let editedChunks = 0;
    for (const edits of this.#diffs.values()) {
      if (edits.size > 0) editedChunks++;
      totalEdits += edits.size;
    }
    return {
      loadedChunks: this.#chunks.size,
      editedChunks,
      totalEdits,
      dirtyChunks: this.#dirty.size,
    };
  }

  #markDirty(cx: number, cz: number, loaded: boolean): void {
    this.#dirty.set(keyOf(cx, cz), { cx, cz, loaded });
  }

  #markDirtyIfLoaded(cx: number, cz: number): void {
    if (this.isLoaded(cx, cz)) this.#markDirty(cx, cz, true);
  }

  #notify(changes: readonly BlockChange[]): void {
    const frozen = Object.freeze([...changes]);
    for (const fn of Array.from(this.#listeners)) {
      try {
        fn(frozen);
      } catch {
        // Isolated by design, same as World.
      }
    }
  }
}

function parseEditSnapshot(snapshot: unknown, seed: number, maxCoordinate: number): Map<string, EditMap> | null {
  if (typeof snapshot !== 'object' || snapshot === null) return null;
  const snap = snapshot as Record<string, unknown>;
  if (snap['version'] !== 1) return null;
  if (snap['seed'] !== seed) return null;
  if (!Array.isArray(snap['chunks']) || snap['chunks'].length > MAX_EDIT_CHUNKS) return null;
  const out = new Map<string, EditMap>();
  let total = 0;
  for (const entry of snap['chunks'] as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { cx, cz, edits } = entry as Record<string, unknown>;
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) return null;
    if (Math.abs((cx as number) * CHUNK_X) > maxCoordinate || Math.abs((cz as number) * CHUNK_Z) > maxCoordinate) {
      return null;
    }
    if (!Array.isArray(edits) || edits.length > CHUNK_VOLUME) return null;
    total += edits.length;
    if (total > MAX_TOTAL_EDITS) return null;
    const map: EditMap = new Map();
    for (const pair of edits as unknown[]) {
      if (!Array.isArray(pair) || pair.length !== 2) return null;
      const [idx, id] = pair as unknown[];
      if (!Number.isInteger(idx) || (idx as number) < 0 || (idx as number) >= CHUNK_VOLUME) return null;
      if (!Number.isInteger(id) || !isKnownBlockId(id as number)) return null;
      map.set(idx as number, id as number);
    }
    if (map.size > 0) out.set(keyOf(cx as number, cz as number), map);
  }
  return out;
}
