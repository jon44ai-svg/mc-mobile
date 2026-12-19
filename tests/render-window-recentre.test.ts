import { describe, expect, it } from 'vitest';

import { fillWindow, recentredOrigin, windowOriginFor } from '../src/application/world-window';
import { CONFIG, DEFAULT_RENDER_DISTANCE, DEFAULT_SEED } from '../src/config/config';
import { ChunkedWorld } from '../src/domain/chunked-world';
import { World } from '../src/domain/world';
import { createChunkRecords } from '../src/infrastructure/render/chunk-grid';

/**
 * Regression: Jo's 2026-12-19 phone screenshots at (-9, 10, 8) showed
 * hole chunks and floating terrain slices in the single-file build
 * (synchronous meshing, small per-frame budget). The window origin was
 * floor-quantised, which parks the player up to a full chunk east/south
 * of centre; for positions where that offset reaches the recentre
 * threshold, recentredOrigin kept returning the SAME origin, so
 * syncWindow refilled the window and called renderer.rebuild() every
 * frame. Each rebuild re-dirtied all chunks and the sync budget only
 * ever remeshed the first chunks in iteration order — the rest stayed
 * stale (displaced slices) or unmeshed (holes) forever.
 */

const WINDOW_SIZE = DEFAULT_RENDER_DISTANCE;
const CHUNK = CONFIG.world.chunk;

const makeWindow = (): World => new World({ sizeX: WINDOW_SIZE, sizeY: CONFIG.world.sizeY, sizeZ: WINDOW_SIZE });

describe('render window recentring', () => {
  it("Jo's position (-9, 8): a freshly centred window does not recentre again", () => {
    const world = makeWindow();
    const pos = { x: -9, z: 8 };
    const origin = windowOriginFor(pos, WINDOW_SIZE);
    expect(recentredOrigin(world, origin, pos)).toBeNull();
  });

  it('recentring is idempotent at every position (no per-frame rebuild loop)', () => {
    const world = makeWindow();
    let violations = 0;
    for (let x = -64; x <= 64; x += 0.5) {
      for (let z = -64; z <= 64; z += 0.5) {
        const pos = { x, z };
        const origin = windowOriginFor(pos, WINDOW_SIZE);
        // Chunk-aligned origin, player inside the window, and the
        // invariant syncWindow relies on: after recentring once, the
        // next frame must not ask to recentre again.
        if (origin.x % CHUNK !== 0 || origin.z % CHUNK !== 0) violations++;
        if (pos.x < origin.x || pos.x >= origin.x + WINDOW_SIZE) violations++;
        if (pos.z < origin.z || pos.z >= origin.z + WINDOW_SIZE) violations++;
        if (recentredOrigin(world, origin, pos) !== null) violations++;
      }
    }
    expect(violations).toBe(0);
  });

  it('recentring is idempotent at other window sizes too', () => {
    for (const size of [64, 96, 192]) {
      const world = new World({ sizeX: size, sizeY: CONFIG.world.sizeY, sizeZ: size });
      let violations = 0;
      for (let x = -64; x <= 64; x += 1) {
        for (let z = -64; z <= 64; z += 1) {
          const pos = { x, z };
          if (recentredOrigin(world, windowOriginFor(pos, size), pos) !== null) violations++;
        }
      }
      expect(violations).toBe(0);
    }
  });

  it('recentredOrigin never returns the current origin unchanged', () => {
    const world = makeWindow();
    // Player far outside the central half of a stale window.
    const stale = { x: 0, z: 0 };
    const pos = { x: -9, z: 8 };
    const next = recentredOrigin(world, stale, pos);
    expect(next).not.toBeNull();
    expect(next).not.toEqual(stale);
    // And whatever it returns settles immediately.
    expect(recentredOrigin(world, next ?? stale, pos)).toBeNull();
  });

  it('still recentres when the player walks out of the central half', () => {
    const world = makeWindow();
    const origin = windowOriginFor({ x: 0, z: 0 }, WINDOW_SIZE);
    const centre = { x: origin.x + WINDOW_SIZE / 2, z: origin.z + WINDOW_SIZE / 2 };
    expect(recentredOrigin(world, origin, centre)).toBeNull();
    const walked = { x: centre.x + WINDOW_SIZE / 4 + CHUNK, z: centre.z };
    const next = recentredOrigin(world, origin, walked);
    expect(next).not.toBeNull();
    expect((next ?? origin).x).toBeGreaterThan(origin.x);
    expect(recentredOrigin(world, next ?? origin, walked)).toBeNull();
  });
});

describe('window data at negative coordinates', () => {
  it('fillWindow around (-9, 8) mirrors the chunked world voxel-for-voxel', () => {
    const chunked = new ChunkedWorld({ seed: DEFAULT_SEED });
    const world = makeWindow();
    const origin = windowOriginFor({ x: -9, z: 8 }, WINDOW_SIZE);
    // Streaming radius (5 at 128) is circular, so window corners are
    // generated for render but not resident; load the full square so
    // the voxel-for-voxel mirror comparison reads resident chunks.
    chunked.ensureChunksAround(origin.x + WINDOW_SIZE / 2, origin.z + WINDOW_SIZE / 2, 6, 400);
    fillWindow(world, chunked, origin);
    let mismatches = 0;
    for (let y = 0; y < world.sy; y++)
      for (let z = 0; z < world.sz; z++)
        for (let x = 0; x < world.sx; x++)
          if (world.get(x, y, z) !== chunked.get(origin.x + x, y, origin.z + z)) mismatches++;
    expect(mismatches).toBe(0);
  }, 30_000);
});

describe('sync meshing order', () => {
  it('chunk records iterate centre-out so a small sync budget meshes the player area first', () => {
    const world = makeWindow();
    const records = [...createChunkRecords(world, CHUNK).values()];
    // 128 diameter = 8x8 columns, 96 height = 6 vertical chunks.
    expect(records).toHaveLength(8 * 8 * 6);
    const centreChunk = Math.floor(WINDOW_SIZE / CHUNK / 2);
    // First record is the centre column chunk (player stands there
    // after recentring); the far corners come last.
    const first = records[0];
    expect(first?.cx).toBe(centreChunk);
    expect(first?.cz).toBe(centreChunk);
    const distance = (r: (typeof records)[number]): number =>
      Math.max(Math.abs(r.cx - centreChunk), Math.abs(r.cz - centreChunk));
    const distances = records.map(distance);
    expect(distances.every((d, i) => i === 0 || (distances[i - 1] ?? 0) <= d)).toBe(true);
  });
});
