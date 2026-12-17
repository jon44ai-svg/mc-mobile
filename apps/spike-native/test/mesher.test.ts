import { describe, expect, test } from 'bun:test';

import { meshAllChunks, meshChunk } from '../src/mesher';
import { ATLAS_HEIGHT, ATLAS_WIDTH, TILE, generateAtlasPixels, tileUvRect } from '../src/tiles';
import { BLOCK, WORLD_X, WORLD_Y, WORLD_Z, VoxelWorld, generateWorld } from '../src/world';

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

describe('world generation', () => {
  test('is deterministic and fills terrain plus water', () => {
    const a = generateWorld();
    const b = generateWorld();
    expect(Array.from(a.blocks)).toEqual(Array.from(b.blocks));
    expect(a.countNonAir()).toBeGreaterThan(4000);
    let water = 0;
    let leaves = 0;
    let planks = 0;
    for (const block of a.blocks) {
      if (block === BLOCK.water) water++;
      if (block === BLOCK.leaves) leaves++;
      if (block === BLOCK.planks) planks++;
    }
    expect(water).toBeGreaterThan(0);
    expect(planks).toBeGreaterThan(0);
    expect(leaves).toBeGreaterThanOrEqual(0);
    expect(WORLD_X * WORLD_Y * WORLD_Z).toBe(a.blocks.length);
  });
});

describe('mesher', () => {
  test('a lone cube emits 6 quads with in-range indices and AO-bright colours', () => {
    const world = new VoxelWorld();
    world.set(8, 8, 8, BLOCK.grass);
    const mesh = meshChunk(world, 0, 0);
    expect(mesh.opaque.quadCount).toBe(6);
    expect(mesh.translucent.quadCount).toBe(0);
    expect(mesh.opaque.positions.length).toBe(6 * 4 * 3);
    expect(mesh.opaque.indices.length).toBe(6 * 6);
    const vertexCount = mesh.opaque.positions.length / 3;
    for (const index of mesh.opaque.indices) expect(index).toBeLessThan(vertexCount);
    for (const c of mesh.opaque.colors) {
      expect(c).toBeGreaterThan(0);
      expect(c).toBeLessThanOrEqual(1);
    }
    // Top face (shade 1, AO open) reaches full day-tint red channel.
    expect(Math.max(...mesh.opaque.colors)).toBeCloseTo(1, 5);
  });

  test('adjacent opaque cubes cull the shared faces', () => {
    const world = new VoxelWorld();
    world.set(8, 8, 8, BLOCK.stone);
    world.set(9, 8, 8, BLOCK.stone);
    expect(meshChunk(world, 0, 0).opaque.quadCount).toBe(10);
  });

  test('water goes to the translucent bucket, top dipped below 1', () => {
    const world = new VoxelWorld();
    world.set(8, 8, 8, BLOCK.water);
    const mesh = meshChunk(world, 0, 0);
    expect(mesh.opaque.quadCount).toBe(0);
    expect(mesh.translucent.quadCount).toBe(6);
    let maxY = 0;
    for (let i = 1; i < mesh.translucent.positions.length; i += 3) {
      maxY = Math.max(maxY, mesh.translucent.positions[i] ?? 0);
    }
    expect(maxY).toBeCloseTo(8.88, 5);
  });

  test('AO darkens vertices next to an occluder', () => {
    const open = new VoxelWorld();
    open.set(8, 8, 8, BLOCK.grass);
    const occluded = new VoxelWorld();
    occluded.set(8, 8, 8, BLOCK.grass);
    occluded.set(9, 9, 8, BLOCK.stone);
    occluded.set(8, 9, 9, BLOCK.stone);
    occluded.set(9, 9, 9, BLOCK.stone);
    const minColor = (world: VoxelWorld): number =>
      Math.min(...meshChunk(world, 0, 0).opaque.colors);
    expect(minColor(occluded)).toBeLessThan(minColor(open));
  });

  test('meshes all 9 chunks of the generated world with timing', () => {
    const world = generateWorld();
    const result = meshAllChunks(world);
    expect(result.chunks.length).toBe(9);
    expect(result.chunkMs.length).toBe(9);
    expect(result.quadCount).toBeGreaterThan(1000);
    expect(result.totalMs).toBeGreaterThanOrEqual(0);
    for (const chunk of result.chunks) {
      for (const data of [chunk.opaque, chunk.translucent]) {
        expect(data.indices.length).toBe(data.quadCount * 6);
        expect(data.uvs.length).toBe(data.quadCount * 4 * 2);
        for (const uv of data.uvs) {
          expect(uv).toBeGreaterThanOrEqual(0);
          expect(uv).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
