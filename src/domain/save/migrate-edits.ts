import { CHUNK_SIZE } from '../../config/config';
import { decodeRle } from './rle';
import {
  CURRENT_WORLD_HEIGHT,
  LEGACY_WORLD_HEIGHT,
  MIGRATION_Y_OFFSET,
  WORLD_HALF_EXTENT,
  type ChunkEditChunk,
  type SaveSnapshot,
} from './types';

/**
 * Voxel-edit transforms for save migration: every legacy shape becomes
 * chunkEdits-v2 diffs in the 1024x96x1024 extent. Edits landing outside
 * the extent drop into the accumulator's counter (reported + logged by
 * the caller, never silently).
 */

const CHUNK_FLOOR = CHUNK_SIZE * CHUNK_SIZE;
const MIN_CHUNK = -WORLD_HALF_EXTENT / CHUNK_SIZE;
const MAX_CHUNK = WORLD_HALF_EXTENT / CHUNK_SIZE - 1;

export interface EditAccumulator {
  readonly byChunk: Map<string, { cx: number; cz: number; edits: [number, number][] }>;
  kept: number;
  dropped: number;
}

export function newAccumulator(): EditAccumulator {
  return { byChunk: new Map(), kept: 0, dropped: 0 };
}

interface EditPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly id: number;
}

function addEdit(acc: EditAccumulator, { x, y, z, id }: EditPlacement): void {
  if (
    x < -WORLD_HALF_EXTENT ||
    x >= WORLD_HALF_EXTENT ||
    z < -WORLD_HALF_EXTENT ||
    z >= WORLD_HALF_EXTENT ||
    y < 0 ||
    y >= CURRENT_WORLD_HEIGHT
  ) {
    acc.dropped++;
    return;
  }
  const cx = Math.floor(x / CHUNK_SIZE);
  const cz = Math.floor(z / CHUNK_SIZE);
  const key = `${cx},${cz}`;
  let chunk = acc.byChunk.get(key);
  if (!chunk) {
    chunk = { cx, cz, edits: [] };
    acc.byChunk.set(key, chunk);
  }
  chunk.edits.push([(y * CHUNK_SIZE + (z - cz * CHUNK_SIZE)) * CHUNK_SIZE + (x - cx * CHUNK_SIZE), id]);
  acc.kept++;
}

export function finishChunks(acc: EditAccumulator): ChunkEditChunk[] {
  const chunks = [...acc.byChunk.values()];
  for (const chunk of chunks) chunk.edits.sort((a, b) => a[0] - b[0]);
  chunks.sort((a, b) => a.cx - b.cx || a.cz - b.cz);
  return chunks;
}

function readdressChunkEdits(snapshot: SaveSnapshot, acc: EditAccumulator, yOffset: number): { droppedChunks: number } {
  let droppedChunks = 0;
  for (const chunk of snapshot.chunkEdits?.chunks ?? []) {
    if (chunk.cx < MIN_CHUNK || chunk.cx > MAX_CHUNK || chunk.cz < MIN_CHUNK || chunk.cz > MAX_CHUNK) {
      droppedChunks++;
      acc.dropped += chunk.edits.length;
      continue;
    }
    for (const [index, id] of chunk.edits) {
      const y = Math.floor(index / CHUNK_FLOOR);
      const lx = index % CHUNK_SIZE;
      const lz = Math.floor(index / CHUNK_SIZE) % CHUNK_SIZE;
      addEdit(acc, { x: chunk.cx * CHUNK_SIZE + lx, y: y + yOffset, z: chunk.cz * CHUNK_SIZE + lz, id });
    }
  }
  return { droppedChunks };
}

/** Streaming v1 diffs: xz kept verbatim, y += 18, out-of-extent chunks drop. */
export function migrateStreamingEdits(snapshot: SaveSnapshot, acc: EditAccumulator): { droppedChunks: number } {
  return readdressChunkEdits(snapshot, acc, MIGRATION_Y_OFFSET);
}

/**
 * chunkEdits v2 diffs already address the 1024x96 extent (a v0.4.0 autosave
 * wrote them under a legacy-size meta): keep verbatim, no y shift, only
 * out-of-extent chunks drop counted.
 */
export function keepCurrentEdits(snapshot: SaveSnapshot, acc: EditAccumulator): { droppedChunks: number } {
  return readdressChunkEdits(snapshot, acc, 0);
}

/**
 * Bounded dataRle stamp: voxels land centred at (x - size/2, y + 18,
 * z - size/2), diffed against the new base terrain so only real
 * differences become edits. False when the voxel data length mismatches.
 */
export function stampBoundedData(
  snapshot: SaveSnapshot,
  baseBlockAt: (x: number, y: number, z: number) => number,
  acc: EditAccumulator,
): boolean {
  const size = snapshot.meta.size;
  const data = snapshot.dataRle === undefined ? null : decodeRle(snapshot.dataRle, size * size * LEGACY_WORLD_HEIGHT);
  if (data === null) return false;
  const half = size >> 1;
  for (let ly = 0; ly < LEGACY_WORLD_HEIGHT; ly++) {
    for (let lz = 0; lz < size; lz++) {
      for (let lx = 0; lx < size; lx++) {
        const id = data[(ly * size + lz) * size + lx] ?? 0;
        const x = lx - half;
        const y = ly + MIGRATION_Y_OFFSET;
        const z = lz - half;
        if (id !== baseBlockAt(x, y, z)) addEdit(acc, { x, y, z, id });
      }
    }
  }
  return true;
}

/** Bounded edits[]: explicit edits re-addressed centred + y18, no base diff. */
export function convertBoundedEdits(snapshot: SaveSnapshot, acc: EditAccumulator): void {
  const size = snapshot.meta.size;
  const half = size >> 1;
  for (const [index, id] of snapshot.edits ?? []) {
    const lx = index % size;
    const lz = Math.floor(index / size) % size;
    const ly = Math.floor(index / (size * size));
    if (ly >= LEGACY_WORLD_HEIGHT) {
      acc.dropped++;
      continue;
    }
    addEdit(acc, { x: lx - half, y: ly + MIGRATION_Y_OFFSET, z: lz - half, id });
  }
}
