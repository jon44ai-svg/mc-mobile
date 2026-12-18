import { consumeDirtyOverflow, drainDirty, markDirty, type DirtyChunk } from './chunk-dirty';
import { chunkKey, parseEditSnapshot, serializeEdits, type ChunkEditSnapshot } from './chunk-edits';
import { chunkCoordOf, isLoaded, loadChunk, unloadChunk } from './chunk-ops';
import type { ChunkedState, ChunkedWorldStats, EnsureChunksResult, RegionSnapshot } from './chunk-state';
import { DEFAULT_MAX_LOAD_PER_CALL, MAX_EXPORT_CHUNKS_PER_AXIS, MAX_STREAM_RADIUS_CHUNKS } from './chunk-state';
import { CHUNK_X, CHUNK_Y, CHUNK_Z, chunkIndex, generateChunk } from './terrain/chunk-generator';

export function ensureChunksAround(
  s: ChunkedState,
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
  for (let dz = -radius; dz <= radius; dz++)
    for (let dx = -radius; dx <= radius; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 <= radius * radius && !isLoaded(s, ccx + dx, ccz + dz)) missing.push({ cx: ccx + dx, cz: ccz + dz, d2 });
    }
  missing.sort((a, b) => a.d2 - b.d2 || a.cx - b.cx || a.cz - b.cz);
  let loaded = 0;
  for (const m of missing) {
    if (loaded >= budget) break;
    if (loadChunk(s, m.cx, m.cz)) loaded++;
  }
  const keep = radius + s.unloadMargin;
  let unloaded = 0;
  for (const chunk of Array.from(s.chunks.values())) {
    const dx = chunk.cx - ccx;
    const dz = chunk.cz - ccz;
    if (dx * dx + dz * dz > keep * keep && unloadChunk(s, chunk.cx, chunk.cz)) unloaded++;
  }
  return { loaded, unloaded, pending: missing.length - loaded, totalLoaded: s.chunks.size };
}

export function loadEdits(s: ChunkedState, snapshot: unknown): boolean {
  const parsed = parseEditSnapshot(snapshot, { seed: s.seed, preset: s.preset, maxCoordinate: s.maxCoordinate });
  if (!parsed) return false;
  s.diffs.clear();
  for (const [key, edits] of parsed) s.diffs.set(key, edits);
  for (const chunk of s.chunks.values()) {
    const edits = s.diffs.get(chunkKey(chunk.cx, chunk.cz)) ?? new Map<number, number>();
    chunk.data.set(chunk.base);
    for (const [idx, id] of edits) chunk.data[idx] = id;
    chunk.edits.clear();
    for (const [idx, id] of edits) chunk.edits.set(idx, id);
    if (chunk.edits.size > 0) s.diffs.set(chunkKey(chunk.cx, chunk.cz), chunk.edits);
    markDirty(s.dirty, chunk.cx, chunk.cz, true);
  }
  return true;
}

function regionVoxels(s: ChunkedState, cx: number, cz: number): Uint8Array {
  const resident = s.chunks.get(chunkKey(cx, cz));
  if (resident) return resident.data;
  const voxels = generateChunk(s.seed, cx, cz, s.preset);
  const edits = s.diffs.get(chunkKey(cx, cz));
  if (edits) for (const [idx, id] of edits) voxels[idx] = id;
  return voxels;
}

export function exportRegion(s: ChunkedState, cx0: number, cz0: number, cx1: number, cz1: number): RegionSnapshot {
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
  for (let cz = loZ; cz <= hiZ; cz++)
    for (let cx = loX; cx <= hiX; cx++) {
      const voxels = regionVoxels(s, cx, cz);
      for (let y = 0; y < CHUNK_Y; y++)
        for (let lz = 0; lz < CHUNK_Z; lz++) {
          const src = chunkIndex(0, y, lz);
          const dst = (y * sz + (cz * CHUNK_Z + lz - originZ)) * sx + (cx * CHUNK_X - originX);
          data.set(voxels.subarray(src, src + CHUNK_X), dst);
        }
    }
  return { data, sx, sy: CHUNK_Y, sz, originX, originZ };
}

export function drainDirtyChunks(s: ChunkedState): DirtyChunk[] {
  return drainDirty(s.dirty);
}

export function consumeOverflow(s: ChunkedState): boolean {
  return consumeDirtyOverflow(s.dirty);
}

export function stats(s: ChunkedState): ChunkedWorldStats {
  let totalEdits = 0;
  let editedChunks = 0;
  for (const edits of s.diffs.values()) {
    if (edits.size > 0) editedChunks++;
    totalEdits += edits.size;
  }
  return {
    loadedChunks: s.chunks.size,
    editedChunks,
    totalEdits,
    dirtyChunks: s.dirty.map.size,
    dirtyOverflowed: s.dirty.overflowed,
  };
}

export function serialize(s: ChunkedState): ChunkEditSnapshot {
  return serializeEdits(s.diffs, s.seed, s.preset);
}
