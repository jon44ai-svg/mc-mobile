import type { ChunkRecord } from './chunk-grid';
import type { MesherJob } from './mesher-worker';

/**
 * Worker job snapshots: the chunk section plus a 1-voxel halo on every
 * side (18^3 for a 16^3 section). The mesher samples at most one cell
 * beyond the section (face neighbour, face-light cell, AO side/corner
 * cells), so the halo mesh is byte-equal to meshing from a whole-window
 * snapshot, at ~17KB per job instead of ~4.7MB at a 128x96x128 window.
 *
 * Cells outside the window pad as air with full light, matching the
 * kernel's out-of-bounds reads (id 0, light curve 1) in whole-window
 * meshing, so border sections also mesh identically.
 */
export const MESHER_HALO = 1;
const OUTSIDE_LIGHT = 15;

export interface HaloSnapshot {
  readonly data: Uint8Array;
  readonly blockLight: Uint8Array;
  readonly skyLight: Uint8Array;
  /** Halo volume edge per axis (section size + 2 * halo). */
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  /** Section origin inside the halo volume (the halo width). */
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
}

interface WindowSnapshot {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly data: Uint8Array;
}

function copyHaloRows(params: {
  readonly source: Uint8Array;
  readonly target: Uint8Array;
  readonly window: WindowSnapshot;
  readonly sectionOrigin: { readonly x: number; readonly y: number; readonly z: number };
  readonly haloSize: number;
}): void {
  const { source, target, window, sectionOrigin, haloSize } = params;
  // Source x-range intersecting the window; the rest stays padding.
  const x0 = sectionOrigin.x - MESHER_HALO;
  const copyFromX = Math.max(0, x0);
  const copyToX = Math.min(window.sx, x0 + haloSize);
  if (copyToX <= copyFromX) return;
  const targetX = copyFromX - x0;
  const runLength = copyToX - copyFromX;
  for (let hy = 0; hy < haloSize; hy++) {
    const wy = sectionOrigin.y - MESHER_HALO + hy;
    if (wy < 0 || wy >= window.sy) continue;
    for (let hz = 0; hz < haloSize; hz++) {
      const wz = sectionOrigin.z - MESHER_HALO + hz;
      if (wz < 0 || wz >= window.sz) continue;
      const sourceIndex = (wy * window.sz + wz) * window.sx + copyFromX;
      const targetIndex = (hy * haloSize + hz) * haloSize + targetX;
      target.set(source.subarray(sourceIndex, sourceIndex + runLength), targetIndex);
    }
  }
}

/** Extract section+halo copies of voxel data and both light channels. */
export function extractHalo(params: {
  readonly sectionOrigin: { readonly x: number; readonly y: number; readonly z: number };
  readonly chunkSize: number;
  readonly world: WindowSnapshot;
  readonly lighting: { readonly block: Uint8Array; readonly sky: Uint8Array };
}): HaloSnapshot {
  const haloSize = params.chunkSize + MESHER_HALO + MESHER_HALO;
  const volume = haloSize * haloSize * haloSize;
  const data = new Uint8Array(volume);
  const blockLight = new Uint8Array(volume).fill(OUTSIDE_LIGHT);
  const skyLight = new Uint8Array(volume).fill(OUTSIDE_LIGHT);
  const copyParams = { window: params.world, sectionOrigin: params.sectionOrigin, haloSize };
  copyHaloRows({ ...copyParams, source: params.world.data, target: data });
  copyHaloRows({ ...copyParams, source: params.lighting.block, target: blockLight });
  copyHaloRows({ ...copyParams, source: params.lighting.sky, target: skyLight });
  return {
    data,
    blockLight,
    skyLight,
    sx: haloSize,
    sy: haloSize,
    sz: haloSize,
    originX: MESHER_HALO,
    originY: MESHER_HALO,
    originZ: MESHER_HALO,
  };
}

export function buildMesherJob(params: {
  readonly jobId: number;
  readonly chunk: ChunkRecord;
  readonly chunkSize: number;
  readonly world: WindowSnapshot;
  readonly lighting: { readonly block: Uint8Array; readonly sky: Uint8Array };
}): { readonly job: MesherJob; readonly transfer: Transferable[] } {
  const { chunk, chunkSize } = params;
  const halo = extractHalo({
    sectionOrigin: { x: chunk.cx * chunkSize, y: chunk.cy * chunkSize, z: chunk.cz * chunkSize },
    chunkSize,
    world: params.world,
    lighting: params.lighting,
  });
  const job: MesherJob = {
    jobId: params.jobId,
    key: chunk.key,
    version: chunk.version,
    data: halo.data,
    blockLight: halo.blockLight,
    skyLight: halo.skyLight,
    sx: halo.sx,
    sy: halo.sy,
    sz: halo.sz,
    originX: halo.originX,
    originY: halo.originY,
    originZ: halo.originZ,
    sizeX: chunkSize,
    sizeY: chunkSize,
    sizeZ: chunkSize,
  };
  return { job, transfer: [halo.data.buffer, halo.blockLight.buffer, halo.skyLight.buffer] };
}
