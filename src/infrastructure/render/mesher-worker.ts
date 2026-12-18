import { BLOCKS } from '../../config/blocks';
import { buildBlockTable, meshChunk } from './mesher-kernel';

/**
 * Mesher worker entry (spawned by world-renderer.ts via
 * `new Worker(new URL('./mesher-worker.ts', import.meta.url))`).
 * Receives a transferable copy of the world voxels plus a chunk rect,
 * returns transferable geometry buffers. The block table is rebuilt
 * here from the registry so jobs stay small and always in sync.
 */

export interface MesherJob {
  readonly jobId: number;
  /** Chunk key "cx,cy,cz" echoed back for routing. */
  readonly key: string;
  readonly version: number;
  readonly data: Uint8Array;
  /** Whole-world light levels; optional for protocol compatibility. */
  readonly blockLight?: Uint8Array | undefined;
  readonly skyLight?: Uint8Array | undefined;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

export interface MesherError {
  readonly jobId: number;
  readonly key: string;
  readonly version: number;
  readonly error: string;
}

export interface MesherResult {
  readonly jobId: number;
  readonly key: string;
  readonly version: number;
  readonly opaque: {
    readonly positions: Float32Array;
    readonly uvs: Float32Array;
    readonly colors: Float32Array;
    readonly indices: Uint32Array;
    readonly quadCount: number;
  };
  readonly translucent: MesherResult['opaque'];
  readonly meshMs: number;
}

const table = buildBlockTable(BLOCKS);

interface WorkerScope {
  addEventListener(type: 'message', fn: (event: MessageEvent<MesherJob>) => void): void;
  postMessage(message: MesherResult | MesherError, transfer?: Transferable[]): void;
}

// `self` is typed as Window under the DOM lib; narrow to the worker API.
const scope = globalThis as unknown as WorkerScope;

scope.addEventListener('message', (event) => {
  const job = event.data;
  const t0 = performance.now();
  try {
    const mesh = meshChunk({
      data: job.data,
      sx: job.sx,
      sy: job.sy,
      sz: job.sz,
      originX: job.originX,
      originY: job.originY,
      originZ: job.originZ,
      sizeX: job.sizeX,
      sizeY: job.sizeY,
      sizeZ: job.sizeZ,
      table,
      blockLight: job.blockLight,
      skyLight: job.skyLight,
    });
    const result: MesherResult = {
      jobId: job.jobId,
      key: job.key,
      version: job.version,
      opaque: mesh.opaque,
      translucent: mesh.translucent,
      meshMs: performance.now() - t0,
    };
    scope.postMessage(result, [
      mesh.opaque.positions.buffer,
      mesh.opaque.uvs.buffer,
      mesh.opaque.colors.buffer,
      mesh.opaque.indices.buffer,
      mesh.translucent.positions.buffer,
      mesh.translucent.uvs.buffer,
      mesh.translucent.colors.buffer,
      mesh.translucent.indices.buffer,
    ]);
  } catch (error) {
    // Per-job error channel: one bad chunk must not kill the pool.
    scope.postMessage(
      {
        jobId: job.jobId,
        key: job.key,
        version: job.version,
        error: error instanceof Error ? error.message : String(error),
      },
      [],
    );
  }
});
