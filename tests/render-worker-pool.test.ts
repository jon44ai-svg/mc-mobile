import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BLOCK } from '../src/config/blocks';
import { World } from '../src/domain/world';
import { MesherPool } from '../src/infrastructure/render/mesher-pool';
import type { WorkerLike } from '../src/infrastructure/render/mesher-pool';
import type { MesherError, MesherJob, MesherResult } from '../src/infrastructure/render/mesher-worker';
import { WorldRenderer } from '../src/infrastructure/render/world-renderer';

class FakeWorker implements WorkerLike {
  static instances: FakeWorker[] = [];
  readonly jobs: MesherJob[] = [];
  terminated = false;
  #message: ((event: MessageEvent<MesherResult | MesherError>) => void) | null = null;
  #error: (() => void) | null = null;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: MesherJob): void {
    this.jobs.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(type: string, fn: never): void {
    if (type === 'message') this.#message = fn;
    else this.#error = fn;
  }

  emit(message: MesherResult | MesherError): void {
    this.#message?.({ data: message } as MessageEvent<MesherResult | MesherError>);
  }

  crash(): void {
    this.#error?.();
  }
}

const emptyBuffers = () => ({
  positions: new Float32Array(0),
  uvs: new Float32Array(0),
  colors: new Float32Array(0),
  indices: new Uint32Array(0),
  quadCount: 0,
});

const resultFor = (job: MesherJob): MesherResult => ({
  jobId: job.jobId,
  key: job.key,
  version: job.version,
  opaque: emptyBuffers(),
  translucent: emptyBuffers(),
  meshMs: 1,
});

const job = (jobId: number): MesherJob => ({
  jobId,
  key: '0,0,0',
  version: jobId,
  data: new Uint8Array(1),
  sx: 1,
  sy: 1,
  sz: 1,
  originX: 0,
  originY: 0,
  originZ: 0,
  sizeX: 1,
  sizeY: 1,
  sizeZ: 1,
});

afterEach(() => {
  FakeWorker.instances = [];
  vi.unstubAllGlobals();
});

describe('MesherPool recovery', () => {
  it('one worker crash respawns it, requeues its job, pool survives', () => {
    const lost: MesherJob[] = [];
    const pool = new MesherPool({
      size: 2,
      createWorker: () => new FakeWorker(),
      callbacks: { onMessage: () => undefined, onJobLost: (j) => lost.push(j), onEmpty: () => undefined },
    });
    expect(pool.dispatch(job(1), [])).toBe(true);
    expect(pool.dispatch(job(2), [])).toBe(true);
    FakeWorker.instances[0]?.crash();
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
    expect(FakeWorker.instances).toHaveLength(3); // respawned
    expect(pool.size).toBe(2);
    expect(lost.map((j) => j.jobId)).toEqual([1]);
    // Surviving worker still completes its job; respawn takes new work.
    expect(pool.dispatch(job(3), [])).toBe(true);
    pool.dispose();
  });

  it('watchdog retires only the hung worker', () => {
    const lost: MesherJob[] = [];
    const pool = new MesherPool({
      size: 2,
      createWorker: () => new FakeWorker(),
      callbacks: { onMessage: () => undefined, onJobLost: (j) => lost.push(j), onEmpty: () => undefined },
    });
    pool.dispatch(job(1), []);
    pool.checkWatchdog(performance.now() + 60_000, 5_000);
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
    expect(FakeWorker.instances[1]?.terminated).toBe(false);
    expect(pool.size).toBe(2);
    expect(lost.map((j) => j.jobId)).toEqual([1]);
    pool.dispose();
  });

  it('repeated crashes spend the respawn budget and drain to empty', () => {
    let emptied = false;
    const pool = new MesherPool({
      size: 1,
      maxConsecutiveFailures: 2,
      createWorker: () => new FakeWorker(),
      callbacks: {
        onMessage: () => undefined,
        onJobLost: () => undefined,
        onEmpty: () => (emptied = true),
      },
    });
    for (let i = 0; i < 10 && pool.size > 0; i++) {
      FakeWorker.instances[FakeWorker.instances.length - 1]?.crash();
    }
    expect(pool.size).toBe(0);
    expect(emptied).toBe(true);
    pool.dispose();
  });

  it('ignores replies from retired workers', () => {
    const messages: (MesherResult | MesherError)[] = [];
    const pool = new MesherPool({
      size: 1,
      createWorker: () => new FakeWorker(),
      callbacks: { onMessage: (m) => messages.push(m), onJobLost: () => undefined, onEmpty: () => undefined },
    });
    pool.dispatch(job(1), []);
    const dead = FakeWorker.instances[0];
    dead?.crash();
    dead?.emit(resultFor(job(1)));
    expect(messages).toHaveLength(0);
    pool.dispose();
  });
});

function makeWorldRenderer(): { world: World; renderer: WorldRenderer } {
  vi.stubGlobal('Worker', FakeWorker);
  const world = new World({ sizeX: 16, sizeY: 16, sizeZ: 16 });
  world.set(8, 8, 8, BLOCK.stone);
  const renderer = new WorldRenderer(world, new THREE.Scene(), { maxWorkers: 1 });
  return { world, renderer };
}

describe('WorldRenderer worker error handling', () => {
  it('stale-version worker error remeshes instead of quarantining forever', () => {
    const { world, renderer } = makeWorldRenderer();
    renderer.update();
    const worker = FakeWorker.instances[0];
    const first = worker?.jobs[0];
    if (!worker || !first) throw new Error('job not dispatched');
    world.set(9, 8, 8, BLOCK.stone); // edit while in flight: version bump
    worker.emit({ jobId: first.jobId, key: first.key, version: first.version, error: 'boom' });
    // Not quarantined: remesh dispatched immediately on the error reply.
    expect(worker.jobs).toHaveLength(2);
    const second = worker.jobs[1];
    if (!second) throw new Error('remesh not dispatched');
    worker.emit(resultFor(second));
    expect(renderer.stats.dirtyChunks).toBe(0);
    expect(renderer.stats.meshedChunks).toBe(1);
    renderer.dispose();
  });

  it('current-version worker error quarantines until the next edit', () => {
    const { world, renderer } = makeWorldRenderer();
    renderer.update();
    const worker = FakeWorker.instances[0];
    const first = worker?.jobs[0];
    if (!worker || !first) throw new Error('job not dispatched');
    worker.emit({ jobId: first.jobId, key: first.key, version: first.version, error: 'poison' });
    expect(renderer.stats.dirtyChunks).toBe(0);
    renderer.update();
    expect(worker.jobs).toHaveLength(1); // no retry loop
    world.set(9, 8, 8, BLOCK.stone);
    expect(renderer.stats.dirtyChunks).toBe(1);
    renderer.dispose();
  });

  it('worker crash mid-job: chunk requeued and meshed by respawn', () => {
    const { renderer } = makeWorldRenderer();
    renderer.update();
    FakeWorker.instances[0]?.crash();
    expect(renderer.stats.usingWorkers).toBe(true);
    expect(renderer.stats.dirtyChunks).toBe(1);
    renderer.update();
    const respawn = FakeWorker.instances[1];
    const redispatched = respawn?.jobs[0];
    if (!respawn || !redispatched) throw new Error('job not redispatched to respawn');
    respawn.emit(resultFor(redispatched));
    expect(renderer.stats.meshedChunks).toBe(1);
    renderer.dispose();
  });
});
