import { describe, expect, test } from 'bun:test';

import { HALO_SIZE, VERTEX_FLOATS, meshSection } from '../src/kernel';
import { buildSectionQueue, extractHalo } from '../src/mesher';
import { SampleLog, formatReport, summarize } from '../src/metrics';
import { ATLAS_HEIGHT, ATLAS_WIDTH, TILE, generateAtlasPixels, tileUvRect } from '../src/tiles';
import {
  BLOCK,
  GEN_X,
  GEN_Y,
  GEN_Z,
  SECTION_COUNT,
  VoxelWorld,
  generateWorld,
} from '../src/world';

function haloWith(blocks: readonly (readonly [number, number, number, number])[]): Uint8Array {
  const halo = new Uint8Array(HALO_SIZE * HALO_SIZE * HALO_SIZE);
  for (const [x, y, z, block] of blocks) {
    halo[((y + 1) * HALO_SIZE + (z + 1)) * HALO_SIZE + (x + 1)] = block;
  }
  return halo;
}

describe('atlas', () => {
  test('generates deterministic RGBA pixels with cutout leaves and translucent water', () => {
    const a = generateAtlasPixels();
    const b = generateAtlasPixels();
    expect(a.width).toBe(ATLAS_WIDTH);
    expect(a.height).toBe(ATLAS_HEIGHT);
    expect(a.data.length).toBe(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    const alphaAt = (tile: number, px: number, py: number): number => {
      const ox = (tile % 4) * 16;
      const oy = Math.floor(tile / 4) * 16;
      return a.data[((oy + py) * ATLAS_WIDTH + ox + px) * 4 + 3] ?? -1;
    };
    let leafHoles = 0;
    for (let py = 0; py < 16; py++) {
      for (let px = 0; px < 16; px++) if (alphaAt(TILE.leaves, px, py) === 0) leafHoles++;
    }
    expect(leafHoles).toBeGreaterThan(0);
    expect(alphaAt(TILE.water, 0, 0)).toBeGreaterThan(0);
    expect(alphaAt(TILE.water, 0, 0)).toBeLessThan(255);
    expect(alphaAt(TILE.grassTop, 0, 0)).toBe(255);
  });

  test('tile UV rects stay inside the atlas with v1 above v0', () => {
    for (let tile = 0; tile < 8; tile++) {
      const rect = tileUvRect(tile as typeof TILE.grassTop);
      expect(rect.u0).toBeGreaterThanOrEqual(0);
      expect(rect.u1).toBeLessThanOrEqual(1);
      expect(rect.v1).toBeGreaterThan(rect.v0);
    }
  });
});

describe('world generation (render-128 window + halo)', () => {
  test('is deterministic, 160x32x160 generated, terrain plus water', () => {
    const a = generateWorld();
    const b = generateWorld();
    expect(a.blocks.length).toBe(GEN_X * GEN_Y * GEN_Z);
    expect(Array.from(a.blocks)).toEqual(Array.from(b.blocks));
    let water = 0;
    let leaves = 0;
    for (const block of a.blocks) {
      if (block === BLOCK.water) water++;
      if (block === BLOCK.leaves) leaves++;
    }
    expect(water).toBeGreaterThan(0);
    expect(leaves).toBeGreaterThan(0);
    expect(a.countNonAir()).toBeGreaterThan(100_000);
  });

  test('below-world reads solid so bottom faces cull', () => {
    const world = new VoxelWorld();
    expect(world.get(8, -1, 8)).toBe(BLOCK.stone);
    expect(world.get(-1, 8, 8)).toBe(BLOCK.air);
  });
});

describe('section queue', () => {
  test('128 sections, centre-first, all origins inside the window', () => {
    const queue = buildSectionQueue();
    expect(queue.length).toBe(128);
    expect(SECTION_COUNT).toBe(128);
    expect(new Set(queue.map((s) => s.key)).size).toBe(128);
    const first = queue[0];
    expect(first?.originX).toBeGreaterThanOrEqual(48);
    expect(first?.originX).toBeLessThanOrEqual(64);
    expect(first?.originY).toBe(16);
    for (const s of queue) {
      expect(s.originX % 16).toBe(0);
      expect(s.originX).toBeLessThan(128);
      expect(s.originZ).toBeLessThan(128);
      expect([0, 16]).toContain(s.originY);
    }
  });
});

describe('kernel', () => {
  test('a lone cube emits 6 quads, packed verts, in-range indices', () => {
    const mesh = meshSection(haloWith([[8, 8, 8, BLOCK.grass]]), 0, 0, 0);
    expect(mesh.opaqueQuads).toBe(6);
    expect(mesh.waterQuads).toBe(0);
    expect(mesh.opaqueVerts.length).toBe(6 * 4 * VERTEX_FLOATS);
    expect(mesh.opaqueIndices.length).toBe(6 * 6);
    for (const index of mesh.opaqueIndices) expect(index).toBeLessThan(24);
    // Colour channels (offsets 8,9,10) in (0,1]; top face reaches 1.
    let maxRed = 0;
    for (let v = 0; v < 24; v++) {
      const r = mesh.opaqueVerts[v * VERTEX_FLOATS + 8] ?? 0;
      expect(r).toBeGreaterThan(0);
      expect(r).toBeLessThanOrEqual(1);
      maxRed = Math.max(maxRed, r);
    }
    expect(maxRed).toBeCloseTo(1, 5);
  });

  test('adjacent opaque cubes cull the shared faces; halo neighbours cull too', () => {
    const pair = meshSection(
      haloWith([
        [8, 8, 8, BLOCK.stone],
        [9, 8, 8, BLOCK.stone],
      ]),
      0, 0, 0,
    );
    expect(pair.opaqueQuads).toBe(10);
    // Cube at the section edge with a halo neighbour outside: the
    // outward face must cull (this is the window-edge behaviour).
    const edge = meshSection(
      haloWith([
        [0, 8, 8, BLOCK.stone],
        [-1, 8, 8, BLOCK.stone],
      ]),
      0, 0, 0,
    );
    expect(edge.opaqueQuads).toBe(5);
  });

  test('water goes to the translucent bucket, top dipped below 1', () => {
    const mesh = meshSection(haloWith([[8, 8, 8, BLOCK.water]]), 0, 0, 0);
    expect(mesh.opaqueQuads).toBe(0);
    expect(mesh.waterQuads).toBe(6);
    let maxY = 0;
    for (let v = 0; v < 24; v++) {
      maxY = Math.max(maxY, mesh.waterVerts[v * VERTEX_FLOATS + 1] ?? 0);
    }
    expect(maxY).toBeCloseTo(8.88, 5);
  });

  test('AO darkens vertices next to an occluder', () => {
    const minRed = (halo: Uint8Array): number => {
      const mesh = meshSection(halo, 0, 0, 0);
      let min = Infinity;
      for (let v = 0; v < mesh.opaqueVerts.length / VERTEX_FLOATS; v++) {
        min = Math.min(min, mesh.opaqueVerts[v * VERTEX_FLOATS + 8] ?? 1);
      }
      return min;
    };
    const open = minRed(haloWith([[8, 8, 8, BLOCK.grass]]));
    const occluded = minRed(
      haloWith([
        [8, 8, 8, BLOCK.grass],
        [9, 9, 8, BLOCK.stone],
        [8, 9, 9, BLOCK.stone],
        [9, 9, 9, BLOCK.stone],
      ]),
    );
    expect(occluded).toBeLessThan(open);
  });

  test('meshes the full render-128 window: quad load in expected band', () => {
    const world = generateWorld();
    let quads = 0;
    let meshes = 0;
    for (const section of buildSectionQueue()) {
      const mesh = meshSection(
        extractHalo(world, section),
        section.originX,
        section.originY,
        section.originZ,
      );
      quads += mesh.opaqueQuads + mesh.waterQuads;
      meshes += (mesh.opaqueQuads > 0 ? 1 : 0) + (mesh.waterQuads > 0 ? 1 : 0);
      expect(mesh.opaqueIndices.length).toBe(mesh.opaqueQuads * 6);
      expect(mesh.opaqueVerts.length).toBe(mesh.opaqueQuads * 4 * VERTEX_FLOATS);
    }
    // Measured 47,160 quads / 155 meshes at authoring time; band
    // guards against silent scale regressions, not exact terrain.
    expect(quads).toBeGreaterThan(30_000);
    expect(quads).toBeLessThan(70_000);
    expect(meshes).toBeGreaterThan(100);
    expect(meshes).toBeLessThanOrEqual(256);
  });
});

describe('metrics', () => {
  test('percentiles and fps derivation in the export text', () => {
    const summary = summarize([10, 20, 30, 40, 100]);
    expect(summary.count).toBe(5);
    expect(summary.p50).toBe(30);
    expect(summary.p95).toBe(100);
    expect(summary.max).toBe(100);
    expect(summary.total).toBe(200);
    expect(summarize([]).count).toBe(0);

    const log = new SampleLog();
    log.push(16.7);
    log.push(Number.NaN);
    expect(log.count).toBe(1);

    const text = formatReport({
      mode: 'worklet',
      workletFallback: true,
      fallbackReason: 'boom',
      sectionsDone: 128,
      sectionsTotal: 128,
      quads: 47160,
      drawMeshes: 155,
      streamWallMs: 4200,
      worldGenMs: 90,
      mesh: summarize([1, 2, 3]),
      dispatch: summarize([2, 4]),
      streamingFrame: summarize([16.7, 33.4]),
      streamingRender: summarize([5, 9]),
      steadyFrame: summarize([16.7, 16.7, 16.7]),
      steadyRender: summarize([6, 7]),
      adapter: 'ARM Mali-G68',
      canvasPx: '1080x2400 @dpr2.00',
    });
    expect(text).toContain('WORKLET FALLBACK');
    expect(text).toContain('sections: 128/128');
    expect(text).toContain('quads: 47160');
    expect(text).toContain('steady: fps p50 59.9');
    expect(text).toContain('mesh/section: p50 2.0ms');
  });
});
