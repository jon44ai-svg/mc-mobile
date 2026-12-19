import { describe, expect, it } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import { ChunkedWorld, MAX_STREAM_RADIUS_CHUNKS } from '../src/domain/chunked-world';
import {
  CHUNK_VOLUME,
  CHUNK_WATER_LEVEL,
  CHUNK_Y,
  chunkHeightAt,
  generateChunk,
} from '../src/domain/terrain/chunk-generator';
import { TerrainGenerator } from '../src/domain/terrain/terrain-generator';

const count = (data: Uint8Array, id: number): number => data.reduce((n, v) => n + (v === id ? 1 : 0), 0);

describe('chunk generator', () => {
  it('is deterministic: same seed/chunk regenerates identical bytes', () => {
    const a = generateChunk(42, -3, 5);
    const b = generateChunk(42, -3, 5);
    expect(a.length).toBe(CHUNK_VOLUME);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const other = generateChunk(43, -3, 5);
    expect(Buffer.from(a).equals(Buffer.from(other))).toBe(false);
  });

  it('height has no seam discontinuity: seam columns match the bounded generator', () => {
    // Batch 1 parity: chunk height is the bounded generator's height
    // function verbatim (river/lake/swamp shaping included), a pure
    // function of world coords. That shaping can step >2 between
    // adjacent columns at river banks / swamp pool edges — in chunk
    // interiors exactly as at seams — so the old <=2 seam bound no
    // longer describes the terrain; exact agreement with the bounded
    // height at seam-adjacent columns is the continuity invariant.
    for (const seed of [1, 42, 12345]) {
      const gen = new TerrainGenerator({ seed, preset: 'normal', waterLevel: CHUNK_WATER_LEVEL, size: 96 });
      for (let z = -40; z < 40; z++) {
        // Seam between chunk cx=-1 (x=-1) and cx=0 (x=0), and cx=0/1 at x=15/16.
        for (const x of [-1, 0, 15, 16]) {
          expect(chunkHeightAt(seed, x, z)).toBe(gen.heightAt(x, z));
          expect(chunkHeightAt(seed, z, x)).toBe(gen.heightAt(z, x));
        }
      }
    }
  });

  it('produces playable terrain: bedrock floor, ores, water, surface, trees somewhere', () => {
    let water = 0;
    let ores = 0;
    let logs = 0;
    let grass = 0;
    let bedrockFloor = 0;
    let waterAboveLevel = 0;
    for (let cx = -2; cx <= 2; cx++) {
      for (let cz = -2; cz <= 2; cz++) {
        const data = generateChunk(42, cx, cz);
        for (let i = 0; i < 256; i++) if (data[i] === BLOCK.bedrock) bedrockFloor++;
        for (let y = CHUNK_WATER_LEVEL + 1; y < CHUNK_Y; y++) {
          for (let i = 0; i < 256; i++) if (data[y * 256 + i] === BLOCK.water) waterAboveLevel++;
        }
        water += count(data, BLOCK.water);
        ores += count(data, BLOCK.coalOre) + count(data, BLOCK.ironOre);
        logs += count(data, BLOCK.log);
        grass += count(data, BLOCK.grass);
      }
    }
    expect(bedrockFloor).toBe(25 * 256);
    expect(waterAboveLevel).toBe(0);
    expect(water).toBeGreaterThan(0);
    expect(ores).toBeGreaterThan(0);
    expect(logs).toBeGreaterThan(0);
    expect(grass).toBeGreaterThan(0);
  }, 60_000);

  it('flat preset is level grass at waterLevel+1 with trees', () => {
    const data = generateChunk(7, 0, 0, 'flat');
    expect(chunkHeightAt(7, 100, -100, 'flat')).toBe(CHUNK_WATER_LEVEL + 1);
    expect(count(data, BLOCK.grass)).toBe(256);
    expect(count(data, BLOCK.water)).toBe(0);
  });
});

describe('ChunkedWorld', () => {
  it('supports negative coordinates and caps inBounds', () => {
    const world = new ChunkedWorld({ seed: 42 });
    expect(world.inBounds(-30000, 0, 30000)).toBe(true);
    expect(world.inBounds(-30001, 0, 0)).toBe(false);
    expect(world.inBounds(0, CHUNK_Y, 0)).toBe(false);
    expect(world.inBounds(0.5, 0, 0)).toBe(false);
    expect(world.loadChunk(-2, -3)).toBe(true);
    expect(world.loadChunk(-2, -3)).toBe(false); // already resident
    expect(world.get(-32, 0, -48)).toBe(BLOCK.bedrock);
    // Unloaded reads are AIR / null surface, never implicit generation.
    expect(world.get(500, 10, 500)).toBe(AIR);
    expect(world.surfaceY(500.5, 500.5)).toBeNull();
    const y = world.surfaceY(-31.5, -47.5);
    expect(y).not.toBeNull();
    expect(world.surfaceBlockId(-31.5, -47.5)).not.toBeNull();
  });

  it('edits survive unload/reload and reverting to base clears the diff', () => {
    const world = new ChunkedWorld({ seed: 42 });
    world.loadChunk(0, 0);
    const before = world.get(3, 20, 3);
    expect(world.set(3, 20, 3, BLOCK.brick)).toBe(true);
    expect(world.set(3, 20, 3, BLOCK.brick)).toBe(false); // no-op
    expect(world.stats().totalEdits).toBe(1);
    expect(world.unloadChunk(0, 0)).toBe(true);
    expect(world.get(3, 20, 3)).toBe(AIR); // unloaded
    expect(world.loadChunk(0, 0)).toBe(true);
    expect(world.get(3, 20, 3)).toBe(BLOCK.brick); // diff reapplied
    expect(world.set(3, 20, 3, before)).toBe(true);
    expect(world.stats().totalEdits).toBe(0);
  });

  it('set auto-loads its chunk; onChange/transact match World shape', () => {
    const world = new ChunkedWorld({ seed: 1 });
    const seen: number[] = [];
    const off = world.onChange((changes) => seen.push(changes.length));
    expect(world.set(-100, 30, -100, BLOCK.glass)).toBe(true);
    expect(world.isLoaded(-7, -7)).toBe(true);
    expect(world.get(-100, 30, -100)).toBe(BLOCK.glass);
    world.transact(() => {
      world.set(-100, 31, -100, BLOCK.glass);
      world.set(-99, 31, -100, BLOCK.glass);
    });
    expect(seen).toEqual([1, 2]);
    off();
    world.set(-98, 31, -100, BLOCK.glass);
    expect(seen).toEqual([1, 2]);
    expect(world.set(0, 99, 0, BLOCK.glass)).toBe(false);
    expect(world.set(0, 10, 0, 999)).toBe(false);
  });

  it('loader budgets nearest-first and unloads beyond radius+margin', () => {
    const world = new ChunkedWorld({ seed: 42, unloadMarginChunks: 1 });
    const first = world.ensureChunksAround(8, 8, 2, 3);
    expect(first.loaded).toBe(3);
    expect(first.pending).toBeGreaterThan(0);
    expect(world.isLoaded(0, 0)).toBe(true); // centre first
    let guard = 0;
    while (world.ensureChunksAround(8, 8, 2, 4).pending > 0 && guard++ < 20) {
      // budgeted calls converge
    }
    expect(world.stats().loadedChunks).toBe(13); // radius-2 disc
    const moved = world.ensureChunksAround(8 + 16 * 20, 8, 1, 100);
    expect(moved.unloaded).toBe(13); // everything left behind is dropped
    expect(world.isLoaded(0, 0)).toBe(false);
    expect(world.stats().loadedChunks).toBe(5); // radius-1 disc
    // Radius clamp is documented behaviour, not a crash.
    const clamped = new ChunkedWorld({ seed: 1 }).ensureChunksAround(0, 0, 999, 1);
    expect(clamped.pending).toBeGreaterThan(MAX_STREAM_RADIUS_CHUNKS);
  });

  it('drainDirtyChunks reports loads, border neighbours and unloads once', () => {
    const world = new ChunkedWorld({ seed: 42 });
    world.loadChunk(0, 0);
    world.loadChunk(1, 0);
    const dirty = world.drainDirtyChunks();
    expect(dirty).toContainEqual({ cx: 0, cz: 0, loaded: true });
    expect(dirty).toContainEqual({ cx: 1, cz: 0, loaded: true });
    expect(world.drainDirtyChunks()).toEqual([]);
    world.set(15, 30, 8, BLOCK.brick); // border edit dirties neighbour too
    const afterEdit = world.drainDirtyChunks();
    expect(afterEdit).toContainEqual({ cx: 0, cz: 0, loaded: true });
    expect(afterEdit).toContainEqual({ cx: 1, cz: 0, loaded: true });
    world.unloadChunk(1, 0);
    expect(world.drainDirtyChunks()).toContainEqual({ cx: 1, cz: 0, loaded: false });
  });

  it('exportRegion uses World indexing and includes unloaded terrain + edits', () => {
    const world = new ChunkedWorld({ seed: 42 });
    world.set(-1, 30, -1, BLOCK.brick); // chunk (-1,-1), auto-loaded
    world.unloadChunk(-1, -1);
    const region = world.exportRegion(-1, -1, 0, 0);
    expect(region.sx).toBe(32);
    expect(region.sz).toBe(32);
    expect(region.sy).toBe(CHUNK_Y);
    expect(region.originX).toBe(-16);
    expect(region.originZ).toBe(-16);
    const idx = (x: number, y: number, z: number): number =>
      (y * region.sz + (z - region.originZ)) * region.sx + (x - region.originX);
    expect(region.data[idx(-1, 30, -1)]).toBe(BLOCK.brick); // edit from diff store
    expect(region.data[idx(0, 0, 0)]).toBe(BLOCK.bedrock); // generated, not resident
    expect(world.isLoaded(0, 0)).toBe(false); // export does not load
    expect(() => world.exportRegion(0, 0, 100, 0)).toThrow('exportRegion');
  });

  it('serializeEdits/loadEdits round-trips and rejects malformed snapshots atomically', () => {
    const a = new ChunkedWorld({ seed: 42 });
    a.set(3, 20, 3, BLOCK.brick);
    a.set(-40, 25, 17, BLOCK.glass);
    a.unloadChunk(0, 0);
    const snapshot = a.serializeEdits();
    expect(snapshot.chunks).toHaveLength(2);

    const b = new ChunkedWorld({ seed: 42 });
    b.loadChunk(0, 0);
    expect(b.loadEdits(JSON.parse(JSON.stringify(snapshot)) as unknown)).toBe(true);
    expect(b.get(3, 20, 3)).toBe(BLOCK.brick); // applied to resident chunk
    b.loadChunk(-3, 1);
    expect(b.get(-40, 25, 17)).toBe(BLOCK.glass);

    const before = b.serializeEdits();
    expect(b.loadEdits(null)).toBe(false);
    expect(b.loadEdits({ version: 2, seed: 42, chunks: [] })).toBe(false);
    expect(b.loadEdits({ version: 1, seed: 99, chunks: [] })).toBe(false); // seed mismatch
    expect(b.loadEdits({ version: 1, seed: 42, chunks: [{ cx: 0, cz: 0, edits: [[999999, 1]] }] })).toBe(false);
    expect(b.loadEdits({ version: 1, seed: 42, chunks: [{ cx: 0, cz: 0, edits: [[0, 999]] }] })).toBe(false);
    expect(b.serializeEdits()).toEqual(before); // untouched after rejects
  });
});
