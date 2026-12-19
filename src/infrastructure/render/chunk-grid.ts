import type { ChunkMeshSlots } from './chunk-mesh';

/** Chunk records + dirty-key math (pure; WorldRenderer owns lifetime). */

export const SECTION_CENTRE_FRACTION = 0.5;

export interface ChunkRecord extends ChunkMeshSlots {
  readonly key: string;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  dirty: boolean;
  /** Bumped per dispatch/edit; stale worker results are discarded. */
  version: number;
  inFlight: boolean;
  /** Job currently owning this chunk; stale replies carry another id. */
  currentJobId: number;
}

export function chunkKey(cx: number, cy: number, cz: number): string {
  return `${cx},${cy},${cz}`;
}

/**
 * Records iterate centre-out: the renderer meshes dirty chunks in map
 * order under a per-frame budget (synchronous meshing in the
 * single-file build), and the player stands at the window centre after
 * recentring, so their chunks must mesh before the far corners.
 */
export function createChunkRecords(
  worldSize: { readonly sx: number; readonly sy: number; readonly sz: number },
  chunkSize: number,
): Map<string, ChunkRecord> {
  const records: ChunkRecord[] = [];
  for (let cz = 0; cz * chunkSize < worldSize.sz; cz++) {
    for (let cy = 0; cy * chunkSize < worldSize.sy; cy++) {
      for (let cx = 0; cx * chunkSize < worldSize.sx; cx++) {
        records.push({
          key: chunkKey(cx, cy, cz),
          cx,
          cy,
          cz,
          opaqueMesh: null,
          translucentMesh: null,
          quadsOpaque: 0,
          quadsTranslucent: 0,
          dirty: true,
          version: 0,
          inFlight: false,
          currentJobId: 0,
          meshed: false,
        });
      }
    }
  }
  const centre = {
    cx: Math.floor(worldSize.sx / chunkSize / 2),
    cy: Math.floor(worldSize.sy / chunkSize / 2),
    cz: Math.floor(worldSize.sz / chunkSize / 2),
  };
  const ringOf = (r: ChunkRecord): number => Math.max(Math.abs(r.cx - centre.cx), Math.abs(r.cz - centre.cz));
  records.sort(
    (a, b) =>
      ringOf(a) - ringOf(b) ||
      Math.abs(a.cy - centre.cy) - Math.abs(b.cy - centre.cy) ||
      a.cz - b.cz ||
      a.cy - b.cy ||
      a.cx - b.cx,
  );
  return new Map(records.map((record) => [record.key, record]));
}

/**
 * Chunk keys a changed voxel can affect: its own chunk plus neighbour
 * chunks at borders (faces/AO), including diagonals at edges/corners.
 */
export function chunkKeysAroundVoxel(x: number, y: number, z: number, chunkSize: number): string[] {
  const axisOffsets = (value: number): number[] => {
    const local = ((value % chunkSize) + chunkSize) % chunkSize;
    const offsets = [0];
    if (local === 0) offsets.push(-1);
    if (local === chunkSize - 1) offsets.push(1);
    return offsets;
  };
  const cx = Math.floor(x / chunkSize);
  const cy = Math.floor(y / chunkSize);
  const cz = Math.floor(z / chunkSize);
  const keys: string[] = [];
  for (const dx of axisOffsets(x)) {
    for (const dy of axisOffsets(y)) {
      for (const dz of axisOffsets(z)) keys.push(chunkKey(cx + dx, cy + dy, cz + dz));
    }
  }
  return keys;
}

export interface ChunkTotals {
  readonly dirtyChunks: number;
  readonly pendingJobs: number;
  readonly meshedChunks: number;
  readonly quadsOpaque: number;
  readonly quadsTranslucent: number;
}

export function totalChunkStats(chunks: Iterable<ChunkRecord>): ChunkTotals {
  let dirtyChunks = 0;
  let pendingJobs = 0;
  let meshedChunks = 0;
  let quadsOpaque = 0;
  let quadsTranslucent = 0;
  for (const chunk of chunks) {
    if (chunk.dirty) dirtyChunks++;
    if (chunk.inFlight) pendingJobs++;
    if (chunk.meshed) meshedChunks++;
    quadsOpaque += chunk.quadsOpaque;
    quadsTranslucent += chunk.quadsTranslucent;
  }
  return { dirtyChunks, pendingJobs, meshedChunks, quadsOpaque, quadsTranslucent };
}

/**
 * Next dirty chunk nearest the focus (player, window-local voxels).
 * Map order (centre-out) breaks ties, so the default centre focus
 * preserves the original dispatch order.
 */
export function pickNextDirtyChunk(
  chunks: Iterable<ChunkRecord>,
  chunkSize: number,
  focus: { readonly x: number; readonly y: number; readonly z: number },
): ChunkRecord | undefined {
  let best: ChunkRecord | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const chunk of chunks) {
    if (!chunk.dirty || chunk.inFlight) continue;
    const dx = (chunk.cx + SECTION_CENTRE_FRACTION) * chunkSize - focus.x;
    const dy = (chunk.cy + SECTION_CENTRE_FRACTION) * chunkSize - focus.y;
    const dz = (chunk.cz + SECTION_CENTRE_FRACTION) * chunkSize - focus.z;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = chunk;
    }
  }
  return best;
}
