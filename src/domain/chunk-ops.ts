import { AIR, isKnownBlockId, isSolidBlock } from '../config/blocks';
import { markDirty } from './chunk-dirty';
import { chunkKey } from './chunk-edits';
import type { ChunkedState } from './chunk-state';
import type { BlockChange } from './contracts';
import { CHUNK_X, CHUNK_Y, CHUNK_Z, chunkIndex, generateChunk } from './terrain/chunk-generator';

export const chunkCoordOf = (x: number): number => Math.floor(x / CHUNK_X);
export const isLoaded = (s: ChunkedState, cx: number, cz: number): boolean => s.chunks.has(chunkKey(cx, cz));

export function inBounds(s: ChunkedState, x: number, y: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Number.isInteger(z) &&
    Math.abs(x) <= s.maxCoordinate &&
    Math.abs(z) <= s.maxCoordinate &&
    y >= 0 &&
    y < CHUNK_Y
  );
}

export function getBlock(s: ChunkedState, x: number, y: number, z: number): number {
  if (!inBounds(s, x, y, z)) return AIR;
  const chunk = s.chunks.get(chunkKey(chunkCoordOf(x), chunkCoordOf(z)));
  if (!chunk) return AIR;
  return chunk.data[chunkIndex(x - chunk.cx * CHUNK_X, y, z - chunk.cz * CHUNK_Z)] ?? AIR;
}

export function surfaceY(s: ChunkedState, x: number, z: number): number | null {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  if (Math.abs(bx) > s.maxCoordinate || Math.abs(bz) > s.maxCoordinate) return null;
  if (!isLoaded(s, chunkCoordOf(bx), chunkCoordOf(bz))) return null;
  for (let y = CHUNK_Y - 1; y >= 0; y--) if (isSolidBlock(getBlock(s, bx, y, bz))) return y + 1;
  return null;
}

const markNeighbours = (s: ChunkedState, cx: number, cz: number): void => {
  for (const [nx, nz] of [
    [cx - 1, cz],
    [cx + 1, cz],
    [cx, cz - 1],
    [cx, cz + 1],
  ] as const)
    if (isLoaded(s, nx, nz)) markDirty(s.dirty, nx, nz, true);
};

export function loadChunk(s: ChunkedState, cx: number, cz: number): boolean {
  if (!Number.isInteger(cx) || !Number.isInteger(cz)) return false;
  if (Math.abs(cx * CHUNK_X) > s.maxCoordinate || Math.abs(cz * CHUNK_Z) > s.maxCoordinate) return false;
  const key = chunkKey(cx, cz);
  if (s.chunks.has(key)) return false;
  const base = generateChunk(s.seed, cx, cz, s.preset);
  const data = new Uint8Array(base);
  const edits = s.diffs.get(key) ?? new Map<number, number>();
  for (const [idx, id] of edits) data[idx] = id;
  s.chunks.set(key, { cx, cz, base, data, edits });
  markDirty(s.dirty, cx, cz, true);
  markNeighbours(s, cx, cz);
  return true;
}

export function unloadChunk(s: ChunkedState, cx: number, cz: number): boolean {
  const key = chunkKey(cx, cz);
  const chunk = s.chunks.get(key);
  if (!chunk) return false;
  if (chunk.edits.size > 0) s.diffs.set(key, chunk.edits);
  else s.diffs.delete(key);
  s.chunks.delete(key);
  markDirty(s.dirty, cx, cz, false);
  markNeighbours(s, cx, cz);
  return true;
}

function notify(s: ChunkedState, changes: readonly BlockChange[]): void {
  const frozen = Object.freeze([...changes]);
  for (const fn of Array.from(s.listeners)) {
    try {
      fn(frozen);
    } catch {
      // Listener errors are isolated by design.
    }
  }
}

export function setBlock(s: ChunkedState, x: number, y: number, z: number, id: number): boolean {
  if (!inBounds(s, x, y, z) || !isKnownBlockId(id)) return false;
  const cx = chunkCoordOf(x);
  const cz = chunkCoordOf(z);
  if (!isLoaded(s, cx, cz)) loadChunk(s, cx, cz);
  const chunk = s.chunks.get(chunkKey(cx, cz));
  if (!chunk) return false;
  const idx = chunkIndex(x - cx * CHUNK_X, y, z - cz * CHUNK_Z);
  const prev = chunk.data[idx] ?? AIR;
  if (prev === id) return false;
  chunk.data[idx] = id;
  if ((chunk.base[idx] ?? AIR) === id) chunk.edits.delete(idx);
  else chunk.edits.set(idx, id);
  if (chunk.edits.size === 0) s.diffs.delete(chunkKey(cx, cz));
  else s.diffs.set(chunkKey(cx, cz), chunk.edits);
  markDirty(s.dirty, cx, cz, true);
  const lx = x - cx * CHUNK_X;
  const lz = z - cz * CHUNK_Z;
  if (lx === 0 && isLoaded(s, cx - 1, cz)) markDirty(s.dirty, cx - 1, cz, true);
  if (lx === CHUNK_X - 1 && isLoaded(s, cx + 1, cz)) markDirty(s.dirty, cx + 1, cz, true);
  if (lz === 0 && isLoaded(s, cx, cz - 1)) markDirty(s.dirty, cx, cz - 1, true);
  if (lz === CHUNK_Z - 1 && isLoaded(s, cx, cz + 1)) markDirty(s.dirty, cx, cz + 1, true);
  const change: BlockChange = Object.freeze({ x, y, z, prev, next: id });
  if (s.batch) s.batch.push(change);
  else notify(s, [change]);
  return true;
}

export function transact(s: ChunkedState, fn: () => void): void {
  if (s.batch) {
    fn();
    return;
  }
  s.batch = [];
  try {
    fn();
  } finally {
    const changes = s.batch;
    s.batch = null;
    if (changes.length > 0) notify(s, changes);
  }
}
