import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { FRAME_CHUNK_LOAD_BUDGET, streamChunkRadius } from '../src/application/game-tuning';
import { fillWindow, recentredOrigin, windowOriginFor, type WindowOrigin } from '../src/application/world-window';
import { CONFIG, DEFAULT_SEED } from '../src/config/config';
import { ChunkedWorld } from '../src/domain/chunked-world';
import { World } from '../src/domain/world';
import { WorldRenderer } from '../src/infrastructure/render/world-renderer';

/**
 * Fast-movement proof for Jo's 2026-12-19 00:50 video: flying east
 * (-6,14,20) -> (20,17,20) in ~3.6s showed hole chunks and floating
 * slabs. z=20-23 sits in the old recentre-loop band (z mod 16 in
 * [4,8)); this drives the real syncWindow sequence (ensureChunks ->
 * recentredOrigin -> fillWindow -> group move -> rebuild -> budgeted
 * sync update, as in the single-file build) across chunk borders
 * from negative to positive x and asserts no rebuild loop, near
 * chunks remeshed first, full settle within a bounded frame count,
 * and no stale displaced meshes afterwards.
 */

// Smallest render distance: same recentre/remesh mechanism as the
// 128 default, at a chunk count the sync-meshing settle bound can prove.
const WINDOW = 64;
const CHUNK = CONFIG.world.chunk;
const TOTAL_CHUNKS = (WINDOW / CHUNK) ** 2 * (CONFIG.world.sizeY / CHUNK);
/** Sync meshing guarantees >= 1 chunk/update, so chunks settle in <= count. */
const SETTLE_BOUND_FRAMES = TOTAL_CHUNKS + 3;

interface Harness {
  readonly chunked: ChunkedWorld;
  readonly world: World;
  readonly renderer: WorldRenderer;
  origin: WindowOrigin;
  rebuildFrames: number[];
  frame: number;
}

function makeHarness(start: { x: number; z: number }): Harness {
  const chunked = new ChunkedWorld({ seed: DEFAULT_SEED });
  const world = new World({ sizeX: WINDOW, sizeY: CONFIG.world.sizeY, sizeZ: WINDOW });
  const origin = windowOriginFor(start, WINDOW);
  fillWindow(world, chunked, origin);
  // Worst-case phone budget: the 4ms sync deadline can allow a single
  // chunk per frame, so prove ordering/settle under that bound.
  const renderer = new WorldRenderer(world, new THREE.Scene(), { useWorkers: false, syncBudgetPerUpdate: 1 });
  renderer.group.position.set(origin.x, 0, origin.z);
  return { chunked, world, renderer, origin, rebuildFrames: [], frame: 0 };
}

/** One simulate+render frame, mirroring events.syncWindow + renderFrame. */
function stepFrame(h: Harness, pos: { x: number; z: number }): void {
  h.frame++;
  h.chunked.ensureChunksAround(pos.x, pos.z, streamChunkRadius(WINDOW), FRAME_CHUNK_LOAD_BUDGET);
  const next = recentredOrigin(h.world, h.origin, pos);
  if (next !== null) {
    h.origin = next;
    fillWindow(h.world, h.chunked, next);
    h.renderer.group.position.set(next.x, 0, next.z);
    h.rebuildFrames.push(h.frame);
    h.renderer.rebuild();
  }
  h.renderer.update();
}

function settle(h: Harness, pos: { x: number; z: number }): number {
  let frames = 0;
  while (h.renderer.stats.dirtyChunks > 0 && frames < SETTLE_BOUND_FRAMES) {
    stepFrame(h, pos);
    frames++;
  }
  return frames;
}

/** Per-chunk-position geometry identity + size, for stale-mesh checks. */
function meshFingerprints(renderer: WorldRenderer): Map<string, string> {
  const out = new Map<string, string>();
  for (const child of renderer.group.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const key = `${child.position.x},${child.position.y},${child.position.z}`;
    const quads = (child.geometry.index?.count ?? 0) / 6;
    out.set(key, `${child.geometry.uuid}:${quads}`);
  }
  return out;
}

const quadCounts = (renderer: WorldRenderer): Map<string, number> =>
  new Map([...meshFingerprints(renderer)].map(([key, fp]) => [key, Number(fp.split(':')[1])]));

describe('fast movement across chunk borders (sync meshing)', () => {
  it('fly east -6 -> 20 at z=21: no rebuild loop, bounded settle, no stale meshes', () => {
    const start = { x: -6, z: 21 };
    const h = makeHarness(start);
    settle(h, start);
    expect(h.renderer.stats.meshedChunks).toBe(TOTAL_CHUNKS);

    const frames = 216; // 3.6s at 60fps, as in Jo's video
    for (let i = 1; i <= frames; i++) {
      stepFrame(h, { x: -6 + (26 * i) / frames, z: 21 });
    }
    const end = { x: 20, z: 21 };
    const settleFrames = settle(h, end);

    // (1) Recentres only at window-boundary crossings, never per-frame:
    // 26 blocks east crosses at most two 16-block origin steps.
    expect(h.rebuildFrames.length).toBeGreaterThanOrEqual(1);
    expect(h.rebuildFrames.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < h.rebuildFrames.length; i++) {
      expect((h.rebuildFrames[i] ?? 0) - (h.rebuildFrames[i - 1] ?? 0)).toBeGreaterThan(30);
    }
    // (2) Everything meshed after a bounded settle.
    expect(settleFrames).toBeLessThanOrEqual(SETTLE_BOUND_FRAMES);
    expect(h.renderer.stats.dirtyChunks).toBe(0);
    expect(h.renderer.stats.meshedChunks).toBe(TOTAL_CHUNKS);
    expect(h.renderer.group.position.x).toBe(h.origin.x);
    expect(h.renderer.group.position.z).toBe(h.origin.z);

    // (3) No stale displaced meshes: identical chunk geometry (by
    // position and quad count) to a fresh renderer at the same origin.
    const fresh = makeHarness(end);
    expect(fresh.origin).toEqual(h.origin);
    settle(fresh, end);
    expect(quadCounts(h.renderer)).toEqual(quadCounts(fresh.renderer));
    h.renderer.dispose();
    fresh.renderer.dispose();
  }, 30_000);

  it('teleport -6 -> 20 at z=21: centre chunk remeshes before corners', () => {
    const start = { x: -6, z: 21 };
    const h = makeHarness(start);
    settle(h, start);
    const before = meshFingerprints(h.renderer);

    const end = { x: 20, z: 21 };
    stepFrame(h, end); // recentre + rebuild + first budgeted update
    expect(h.rebuildFrames).toHaveLength(1);

    // Track the frame each chunk position first gets fresh geometry.
    const refreshedAt = new Map<string, number>();
    for (let frame = 1; frame <= SETTLE_BOUND_FRAMES && h.renderer.stats.dirtyChunks > 0; frame++) {
      for (const [key, fp] of meshFingerprints(h.renderer)) {
        if (before.get(key) !== fp && !refreshedAt.has(key)) refreshedAt.set(key, frame);
      }
      stepFrame(h, end);
    }
    expect(h.renderer.stats.dirtyChunks).toBe(0);
    expect(h.renderer.stats.meshedChunks).toBe(TOTAL_CHUNKS);

    const centreKey = `${CHUNK * 2},${CHUNK},${CHUNK * 2}`;
    const cornerKey = `0,${CHUNK},0`;
    const centreFrame = refreshedAt.get(centreKey);
    const cornerFrame = refreshedAt.get(cornerKey);
    expect(centreFrame).toBeDefined();
    expect(cornerFrame).toBeDefined();
    expect(centreFrame ?? Infinity).toBeLessThan(cornerFrame ?? 0);
    h.renderer.dispose();
  }, 30_000);
});
