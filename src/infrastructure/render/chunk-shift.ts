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

export function planWindowShift(params: {
  readonly current: ReadonlyMap<string, ChunkRecord>;
  readonly worldSize: { readonly sx: number; readonly sy: number; readonly sz: number };
  readonly chunkSize: number;
  readonly dxChunks: number;
  readonly dzChunks: number;
}): WindowShiftPlan | null {
  const { current, worldSize, chunkSize, dxChunks, dzChunks } = params;
  const colsX = Math.ceil(worldSize.sx / chunkSize);
  const colsZ = Math.ceil(worldSize.sz / chunkSize);
  if (dxChunks === 0 && dzChunks === 0) return null;
  if (Math.abs(dxChunks) >= colsX || Math.abs(dzChunks) >= colsZ) return null;
  const records = new Map<string, ChunkRecord>();
  const shiftContext = { cols: { x: colsX, z: colsZ }, shift: { dx: dxChunks, dz: dzChunks } };
  let keptClean = 0;
  for (const template of createChunkRecords(worldSize, chunkSize).values()) {
    const source = sourceRecord(current, template, shiftContext);
    if (!source) {
      records.set(template.key, template);
      continue;
    }
    const dirty = keptDirty(source, template, shiftContext);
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
  return {
    records,
    dropped: droppedRecords(current, { x: colsX, z: colsZ }, { dx: dxChunks, dz: dzChunks }),
    keptClean,
  };
}

function droppedRecords(
  current: ReadonlyMap<string, ChunkRecord>,
  cols: { readonly x: number; readonly z: number },
  shift: { readonly dx: number; readonly dz: number },
): ChunkRecord[] {
  const dropped: ChunkRecord[] = [];
  for (const record of current.values()) {
    const cx = record.cx - shift.dx;
    const cz = record.cz - shift.dz;
    if (cx < 0 || cx >= cols.x || cz < 0 || cz >= cols.z) dropped.push(record);
  }
  return dropped;
}

interface ShiftContext {
  readonly cols: { readonly x: number; readonly z: number };
  readonly shift: { readonly dx: number; readonly dz: number };
}

function sourceRecord(
  current: ReadonlyMap<string, ChunkRecord>,
  template: ChunkRecord,
  context: ShiftContext,
): ChunkRecord | undefined {
  const { cols, shift } = context;
  const cx = template.cx + shift.dx;
  const cz = template.cz + shift.dz;
  if (cx < 0 || cx >= cols.x || cz < 0 || cz >= cols.z) return undefined;
  return current.get(chunkKey(cx, template.cy, cz));
}

function keptDirty(source: ChunkRecord, template: ChunkRecord, context: ShiftContext): boolean {
  const { cols, shift } = context;
  if (source.dirty || source.inFlight || !source.meshed) return true;
  return stripDirty(template.cx, cols.x, shift.dx) || stripDirty(template.cz, cols.z, shift.dz);
}
