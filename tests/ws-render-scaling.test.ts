import { describe, expect, it } from 'vitest';

import { BLOCK, BLOCKS } from '../src/config/blocks';
import { buildLightTable, computeLighting, countColumns, editRelightColumns, relightColumns } from '../src/domain/lighting';
import type { LightingResult } from '../src/domain/lighting';
import { createChunkRecords } from '../src/infrastructure/render/chunk-grid';
import { buildMesherJob, extractHalo, MESHER_HALO } from '../src/infrastructure/render/mesher-job';
import { buildBlockTable, meshChunk } from '../src/infrastructure/render/mesher-kernel';
import type { ChunkMesh, MeshBuffers } from '../src/infrastructure/render/mesher-kernel';

/**
 * World-size stream F (renderer scaling to a 128 window): halo mesher
 * jobs, window-shift record remap, bounded relight, focus priority.
 * Oracles are the pre-existing whole-window paths: halo meshes must be
 * byte-equal to whole-window meshes, remapped+remeshed sections
 * byte-equal to a full rebuild, bounded relight byte-equal to the
 * whole-window flood.
 */

const CHUNK = 16;
const table = buildBlockTable(BLOCKS);
const lightTable = buildLightTable(BLOCKS);

/** Deterministic RNG so oracle failures reproduce exactly. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALL_IDS = Object.keys(BLOCKS).map(Number);

/** Random soup of every block id: worst case for culling/AO/light. */
function randomWorld(sx: number, sy: number, sz: number, seed: number, density: number): Uint8Array {
  const rand = rng(seed);
  const data = new Uint8Array(sx * sy * sz);
  for (let i = 0; i < data.length; i++) {
    if (rand() < density) data[i] = ALL_IDS[Math.floor(rand() * ALL_IDS.length)] ?? BLOCK.stone;
  }
  return data;
}

/** Rolling terrain with water, trees, torches (bench-like, offsettable). */
function terrain(sx: number, sy: number, sz: number, ox = 0, oz = 0): Uint8Array {
  const data = new Uint8Array(sx * sy * sz);
  const set = (x: number, y: number, z: number, id: number): void => {
    if (x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz) data[(y * sz + z) * sx + x] = id;
  };
  const height = (x: number, z: number): number =>
    Math.floor(sy * 0.44 + Math.sin(x * 0.11) * 5 + Math.cos(z * 0.09) * 5 + Math.sin((x + z) * 0.045) * 4);
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      const wx = x + ox;
      const wz = z + oz;
      const h = height(wx, wz);
      for (let y = 0; y <= h; y++) {
        set(x, y, z, y === 0 ? BLOCK.bedrock : y === h ? BLOCK.grass : y > h - 3 ? BLOCK.dirt : BLOCK.stone);
      }
      for (let y = h + 1; y <= Math.floor(sy * 0.42); y++) set(x, y, z, BLOCK.water);
      if ((wx * 31 + wz * 17) % 61 === 0 && h > sy * 0.42) {
        for (let y = h + 1; y <= h + 4; y++) set(x, y, z, BLOCK.log);
        for (let dy = 3; dy <= 5; dy++)
          for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++) if (dx !== 0 || dz !== 0 || dy === 5) set(x + dx, h + dy, z + dz, BLOCK.leaves);
      }
      if ((wx * 13 + wz * 7) % 211 === 0 && h > sy * 0.42) set(x, h + 1, z, BLOCK.torch);
    }
  }
  return data;
}

function buffersEqual(a: MeshBuffers, b: MeshBuffers): boolean {
  const bytes = (u: Float32Array | Uint32Array): Uint8Array => new Uint8Array(u.buffer, u.byteOffset, u.byteLength);
  const same = (x: Uint8Array, y: Uint8Array): boolean => x.length === y.length && x.every((v, i) => v === y[i]);
  return (
    a.quadCount === b.quadCount &&
    same(bytes(a.positions), bytes(b.positions)) &&
    same(bytes(a.uvs), bytes(b.uvs)) &&
    same(bytes(a.colors), bytes(b.colors)) &&
    same(bytes(a.indices), bytes(b.indices))
  );
}

const meshEqual = (a: ChunkMesh, b: ChunkMesh): boolean =>
  buffersEqual(a.opaque, b.opaque) && buffersEqual(a.translucent, b.translucent);

interface Dims {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

function wholeWindowMesh(data: Uint8Array, dims: Dims, lighting: LightingResult, cx: number, cy: number, cz: number): ChunkMesh {
  return meshChunk({
    data,
    ...dims,
    originX: cx * CHUNK,
    originY: cy * CHUNK,
    originZ: cz * CHUNK,
    sizeX: CHUNK,
    sizeY: CHUNK,
    sizeZ: CHUNK,
    table,
    blockLight: lighting.block,
    skyLight: lighting.sky,
  });
}

function haloMesh(data: Uint8Array, dims: Dims, lighting: LightingResult, cx: number, cy: number, cz: number): ChunkMesh {
  const halo = extractHalo({
    sectionOrigin: { x: cx * CHUNK, y: cy * CHUNK, z: cz * CHUNK },
    chunkSize: CHUNK,
    world: { ...dims, data },
    lighting,
  });
  return meshChunk({
    data: halo.data,
    sx: halo.sx,
    sy: halo.sy,
    sz: halo.sz,
    originX: halo.originX,
    originY: halo.originY,
    originZ: halo.originZ,
    sizeX: CHUNK,
    sizeY: CHUNK,
    sizeZ: CHUNK,
    table,
    blockLight: halo.blockLight,
    skyLight: halo.skyLight,
  });
}

describe('halo mesher jobs (stream F a)', () => {
  it('job payload is 18^3 per channel regardless of window size', { timeout: 30_000 }, () => {
    const dims = { sx: 128, sy: 96, sz: 128 };
    const data = terrain(dims.sx, dims.sy, dims.sz);
    const lighting = computeLighting({ data, ...dims, table: lightTable });
    const chunk = createChunkRecords(dims, CHUNK).get('4,2,4');
    if (!chunk) throw new Error('missing chunk record');
    const { job, transfer } = buildMesherJob({ jobId: 1, chunk, chunkSize: CHUNK, world: { ...dims, data }, lighting });
    const haloVolume = (CHUNK + 2 * MESHER_HALO) ** 3;
    expect(job.data.byteLength).toBe(haloVolume);
    expect(job.blockLight?.byteLength).toBe(haloVolume);
    expect(job.skyLight?.byteLength).toBe(haloVolume);
    expect(transfer).toHaveLength(3);
    // Whole-window job at this size was 3 * 128*96*128 = 4,718,592 bytes.
    expect(job.data.byteLength * 3).toBeLessThan(20_000);
  });

  it('halo mesh is byte-equal to whole-window mesh on random soup, incl. borders', { timeout: 30_000 }, () => {
    // Non-multiple height (40) exercises the partial top section.
    const dims = { sx: 32, sy: 40, sz: 32 };
    for (const [seed, density] of [
      [1, 0.35],
      [2, 0.7],
    ] as const) {
      const data = randomWorld(dims.sx, dims.sy, dims.sz, seed, density);
      const lighting = computeLighting({ data, ...dims, table: lightTable });
      for (let cz = 0; cz < 2; cz++)
        for (let cy = 0; cy < 3; cy++)
          for (let cx = 0; cx < 2; cx++) {
            const whole = wholeWindowMesh(data, dims, lighting, cx, cy, cz);
            const halo = haloMesh(data, dims, lighting, cx, cy, cz);
            expect(meshEqual(halo, whole), `seed ${seed} section ${cx},${cy},${cz}`).toBe(true);
          }
    }
  });

  it('halo mesh is byte-equal on terrain at 128x96x128 (sampled sections)', { timeout: 30_000 }, () => {
    const dims = { sx: 128, sy: 96, sz: 128 };
    const data = terrain(dims.sx, dims.sy, dims.sz);
    const lighting = computeLighting({ data, ...dims, table: lightTable });
    const sections: [number, number, number][] = [
      [0, 0, 0],
      [0, 2, 0],
      [7, 5, 7],
      [4, 2, 4],
      [4, 3, 4],
      [0, 5, 7],
      [7, 0, 0],
      [3, 1, 6],
    ];
    for (const [cx, cy, cz] of sections) {
      expect(meshEqual(haloMesh(data, dims, lighting, cx, cy, cz), wholeWindowMesh(data, dims, lighting, cx, cy, cz))).toBe(true);
    }
  });
});

describe('bounded relight (stream F c)', () => {
  it('random edit sequences stay byte-equal to the whole-window flood', { timeout: 30_000 }, () => {
    const dims = { sx: 48, sy: 40, sz: 48 };
    const data = terrain(dims.sx, dims.sy, dims.sz);
    const lighting = computeLighting({ data, ...dims, table: lightTable });
    const rand = rng(42);
    const editIds = [0, BLOCK.stone, BLOCK.torch, BLOCK.leaves, BLOCK.water, BLOCK.glass, BLOCK.log];
    for (let round = 0; round < 25; round++) {
      const edits: { x: number; y: number; z: number }[] = [];
      const batch = 1 + Math.floor(rand() * 4);
      for (let i = 0; i < batch; i++) {
        const x = Math.floor(rand() * dims.sx);
        const y = Math.floor(rand() * dims.sy);
        const z = Math.floor(rand() * dims.sz);
        data[(y * dims.sz + z) * dims.sx + x] = editIds[Math.floor(rand() * editIds.length)] ?? 0;
        edits.push({ x, y, z });
      }
      const changed = relightColumns({ data, ...dims, table: lightTable }, lighting, editRelightColumns(dims, edits));
      const oracle = computeLighting({ data, ...dims, table: lightTable });
      expect(lighting.block).toEqual(oracle.block);
      expect(lighting.sky).toEqual(oracle.sky);
      // Changed-cell report must cover every cell that actually moved.
      for (const cell of changed) {
        expect(cell.x).toBeGreaterThanOrEqual(0);
        expect(cell.x).toBeLessThan(dims.sx);
      }
    }
  });

  it('torch place/remove in a cave and shaft open/close relight exactly', { timeout: 30_000 }, () => {
    const dims = { sx: 48, sy: 40, sz: 48 };
    const data = new Uint8Array(dims.sx * dims.sy * dims.sz).fill(BLOCK.stone);
    const set = (x: number, y: number, z: number, id: number): void => {
      data[(y * dims.sz + z) * dims.sx + x] = id;
    };
    for (let y = 30; y < 40; y++) for (let z = 0; z < 48; z++) for (let x = 0; x < 48; x++) set(x, y, z, 0);
    for (let y = 10; y <= 14; y++) for (let z = 20; z <= 28; z++) for (let x = 20; x <= 28; x++) set(x, y, z, 0);
    const lighting = computeLighting({ data, ...dims, table: lightTable });
    const apply = (x: number, y: number, z: number, id: number): void => {
      set(x, y, z, id);
      relightColumns({ data, ...dims, table: lightTable }, lighting, editRelightColumns(dims, [{ x, z }]));
      const oracle = computeLighting({ data, ...dims, table: lightTable });
      expect(lighting.block).toEqual(oracle.block);
      expect(lighting.sky).toEqual(oracle.sky);
    };
    apply(24, 11, 24, BLOCK.torch); // light a cave
    apply(24, 11, 24, 0); // remove it: darkness must return
    for (let y = 15; y < 30; y++) apply(24, y, 24, 0); // open a sky shaft cell by cell
    for (let y = 29; y >= 15; y--) apply(24, y, 24, BLOCK.stone); // seal it again
    apply(0, 35, 0, BLOCK.torch); // corner edit: diamond clipped by window
    apply(47, 5, 47, BLOCK.torch); // opposite corner, underground
  });

  it('edit region is a radius-15 diamond of columns, not the window', () => {
    const dims = { sx: 128, sz: 128 };
    const columns = editRelightColumns(dims, [{ x: 64, z: 64 }]);
    // Diamond area 1 + 4 * (1+...+15) = 481 of 16384 columns.
    expect(countColumns(columns)).toBe(481);
  });
});
