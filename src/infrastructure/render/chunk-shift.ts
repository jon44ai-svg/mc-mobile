import { chunkKey, createChunkRecords } from './chunk-grid';
import type { ChunkRecord } from './chunk-grid';

/**
 * Record remap for a chunk-aligned window-origin shift. The window
 * content moves by (-dxChunks, -dzChunks) in local chunk coords, so a
 * section that stays in-window keeps its mesh (geometry is
 * section-local; the renderer repositions the mesh object and the
 * caller moves the group to the new origin, leaving world placement
 * unchanged). Only these sections remesh:
 * - entering strip: new content, fresh records;
 * - kept neighbour strip beside it: border faces/AO/face-light and
 *   baked light within radius 15 were computed against outside-window
 *   air/full-light, now real neighbours exist;
 * - leaving-edge strip: border faces were culled/lit against the
 *   dropped neighbour, now the window edge (air/full-light) applies;
 *   keeping it would leave see-through holes at the edge.
 * Kept interior sections are provably unchanged: their data, halo,
 * and light sources within radius 15 are identical. Sections that
 * were dirty, in flight, or never meshed stay dirty wherever they land.
 */
export interface WindowShiftPlan {
  readonly records: Map<string, ChunkRecord>;
  readonly dropped: ChunkRecord[];
  /** Kept sections whose mesh survives clean (no remesh). */
  readonly keptClean: number;
}

function stripDirty(cx: number, cols: number, shift: number): boolean {
  if (shift > 0) return cx === cols - shift - 1 || cx === 0;
  if (shift < 0) return cx === -shift || cx === cols - 1;
  return false;
}

export function planWindowShift(
  current: ReadonlyMap<string, ChunkRecord>,
  worldSize: { readonly sx: number; readonly sy: number; readonly sz: number },
  chunkSize: number,
  dxChunks: number,
  dzChunks: number,
): WindowShiftPlan | null {
  const colsX = Math.ceil(worldSize.sx / chunkSize);
  const colsZ = Math.ceil(worldSize.sz / chunkSize);
  if (dxChunks === 0 && dzChunks === 0) return null;
  if (Math.abs(dxChunks) >= colsX || Math.abs(dzChunks) >= colsZ) return null;
  const records = new Map<string, ChunkRecord>();
  let keptClean = 0;
  for (const template of createChunkRecords(worldSize, chunkSize).values()) {
    const sourceCx = template.cx + dxChunks;
    const sourceCz = template.cz + dzChunks;
    const source =
      sourceCx >= 0 && sourceCx < colsX && sourceCz >= 0 && sourceCz < colsZ
        ? current.get(chunkKey(sourceCx, template.cy, sourceCz))
        : undefined;
    if (!source) {
      records.set(template.key, template);
      continue;
    }
    const dirty =
      source.dirty ||
      source.inFlight ||
      !source.meshed ||
      stripDirty(template.cx, colsX, dxChunks) ||
      stripDirty(template.cz, colsZ, dzChunks);
    if (!dirty) keptClean++;
    records.set(template.key, {
      ...source,
      key: template.key,
      cx: template.cx,
      cy: template.cy,
      cz: template.cz,
      dirty,
      // Invalidate any in-flight job: it routes by old key/version.
      version: source.version + 1,
      inFlight: false,
      currentJobId: 0,
    });
  }
  const dropped: ChunkRecord[] = [];
  for (const record of current.values()) {
    const cx = record.cx - dxChunks;
    const cz = record.cz - dzChunks;
    if (cx < 0 || cx >= colsX || cz < 0 || cz >= colsZ) dropped.push(record);
  }
  return { records, dropped, keptClean };
}
