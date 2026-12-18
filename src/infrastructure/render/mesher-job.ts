import type { ChunkRecord } from './chunk-grid';
import type { MesherJob } from './mesher-worker';

/**
 * Build a worker job with transferable snapshots. Whole-world copies
 * (~92KB at default size) are cheaper than halo extraction and always
 * border-correct.
 */
export function buildMesherJob(params: {
  readonly jobId: number;
  readonly chunk: ChunkRecord;
  readonly chunkSize: number;
  readonly world: { readonly sx: number; readonly sy: number; readonly sz: number; readonly data: Uint8Array };
  readonly lighting: { readonly block: Uint8Array; readonly sky: Uint8Array };
}): { readonly job: MesherJob; readonly transfer: Transferable[] } {
  const { chunk, chunkSize, world, lighting } = params;
  const data = world.data.slice();
  const blockLight = lighting.block.slice();
  const skyLight = lighting.sky.slice();
  const job: MesherJob = {
    jobId: params.jobId,
    key: chunk.key,
    version: chunk.version,
    data,
    blockLight,
    skyLight,
    sx: world.sx,
    sy: world.sy,
    sz: world.sz,
    originX: chunk.cx * chunkSize,
    originY: chunk.cy * chunkSize,
    originZ: chunk.cz * chunkSize,
    sizeX: chunkSize,
    sizeY: chunkSize,
    sizeZ: chunkSize,
  };
  return { job, transfer: [data.buffer, blockLight.buffer, skyLight.buffer] };
}
