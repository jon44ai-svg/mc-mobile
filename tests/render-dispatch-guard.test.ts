import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BLOCK } from '../src/config/blocks';
import { World } from '../src/domain/world';
import type { WorkerLike } from '../src/infrastructure/render/mesher-pool';
import type { MesherError, MesherJob, MesherResult } from '../src/infrastructure/render/mesher-worker';
import { WorldRenderer } from '../src/infrastructure/render/world-renderer';

/**
 * Worker dispatch guards (lighting-stream cross-finding, 2026-12-19):
 * a finishing worker dispatched the next dirty chunk directly from
 * onMessage, bypassing update()'s relight-before-dispatch rule, so the
 * next job carried pre-edit lighting. And rebuild() marked chunks
 * dirty without invalidating in-flight results, letting a stale
 * (pre-recentre) mesh install before the remesh landed.
 */

class FakeWorker implements WorkerLike {
  static instances: FakeWorker[] = [];
  readonly jobs: MesherJob[] = [];
  #message: ((event: MessageEvent<MesherResult | MesherError>) => void) | null = null;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: MesherJob): void {
    this.jobs.push(message);
  }

  terminate(): void {
    // No-op fake.
  }

  addEventListener(type: string, fn: never): void {
    if (type === 'message') this.#message = fn;
  }

  emit(message: MesherResult | MesherError): void {
    this.#message?.({ data: message } as MessageEvent<MesherResult | MesherError>);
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

afterEach(() => {
  FakeWorker.instances = [];
  vi.unstubAllGlobals();
});

function makeRenderer(): { world: World; renderer: WorldRenderer; worker: FakeWorker } {
  vi.stubGlobal('Worker', FakeWorker);
  const world = new World({ sizeX: 16, sizeY: 16, sizeZ: 16 });
  world.set(8, 8, 8, BLOCK.stone);
  const renderer = new WorldRenderer(world, new THREE.Scene(), { maxWorkers: 1 });
  const worker = FakeWorker.instances[0];
  if (!worker) throw new Error('worker not spawned');
  return { world, renderer, worker };
}

describe('WorldRenderer dispatch guards', () => {
  it('rebuild() invalidates in-flight results instead of installing stale meshes', () => {
    const { renderer, worker } = makeRenderer();
    renderer.update();
    const first = worker.jobs[0];
    if (!first) throw new Error('job not dispatched');
    renderer.rebuild(); // e.g. window recentre while meshing
    worker.emit(resultFor(first)); // stale result lands
    // Discarded, not installed; a fresh remesh is dispatched instead.
    expect(renderer.stats.meshedChunks).toBe(0);
    expect(worker.jobs).toHaveLength(2);
    const second = worker.jobs[1];
    if (!second) throw new Error('remesh not dispatched');
    worker.emit(resultFor(second));
    expect(renderer.stats.meshedChunks).toBe(1);
    expect(renderer.stats.dirtyChunks).toBe(0);
    renderer.dispose();
  });

  it('dispatch after an edit carries post-edit lighting, not stale arrays', () => {
    const { world, renderer, worker } = makeRenderer();
    renderer.update();
    const first = worker.jobs[0];
    if (!first) throw new Error('job not dispatched');
    // Jobs carry section+halo snapshots: torch at world (8,9,8) is at
    // halo coords (9,10,9) in the 18^3 volume of chunk (0,0,0).
    const torchIndex = (10 * 18 + 9) * 18 + 9;
    expect(first.blockLight?.[torchIndex] ?? 0).toBe(0);
    world.set(8, 9, 8, BLOCK.torch); // edit while job in flight
    worker.emit(resultFor(first)); // finishing worker dispatches next job
    const second = worker.jobs[1];
    if (!second) throw new Error('remesh not dispatched');
    // The remesh job must see the torch's block light.
    expect(second.blockLight?.[torchIndex] ?? 0).toBeGreaterThan(0);
    renderer.dispose();
  });
});
