/**
 * Render-window scaling bench at 128x96x128 (8x8 columns, 384
 * sections, 1.57M voxels): whole-window vs halo mesher jobs, whole
 * flood vs bounded edit relight, full rebuild vs shift remap.
 * Run: bun scripts/bench-render-window.ts
 * Desktop numbers; expect roughly 3-5x slower on a mid-range phone.
 */
import { BLOCK, BLOCKS } from '../src/config/blocks';
import { buildLightTable, computeLighting, editRelightColumns, relightColumns } from '../src/domain/lighting';
import { createChunkRecords } from '../src/infrastructure/render/chunk-grid';
import { shiftRelightColumns } from '../src/infrastructure/render/chunk-lighting';
import { planWindowShift } from '../src/infrastructure/render/chunk-shift';
import { buildMesherJob, extractHalo } from '../src/infrastructure/render/mesher-job';
import { buildBlockTable, meshChunk } from '../src/infrastructure/render/mesher-kernel';

const SX = 128;
const SY = 96;
const SZ = 128;
const CHUNK = 16;

function terrainHeight(x: number, z: number): number {
  return Math.floor(42 + Math.sin(x * 0.11) * 5 + Math.cos(z * 0.09) * 5 + Math.sin((x + z) * 0.045) * 4);
}

function makeTerrain(ox = 0, oz = 0): Uint8Array {
  const data = new Uint8Array(SX * SY * SZ);
  const set = (x: number, y: number, z: number, id: number): void => {
    if (x >= 0 && x < SX && y >= 0 && y < SY && z >= 0 && z < SZ) data[(y * SZ + z) * SX + x] = id;
  };
  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      const wx = x + ox;
      const wz = z + oz;
      const h = terrainHeight(wx, wz);
      for (let y = 0; y <= h; y++) {
        set(x, y, z, y === 0 ? BLOCK.bedrock : y === h ? BLOCK.grass : y > h - 3 ? BLOCK.dirt : BLOCK.stone);
      }
      for (let y = h + 1; y <= 40; y++) set(x, y, z, BLOCK.water);
      for (let y = 8; y < h - 4; y++) {
        if (((wx * 73856093) ^ (y * 19349663) ^ (wz * 83492791)) % 97 === 0) set(x, y, z, 0);
      }
      if ((wx * 31 + wz * 17) % 61 === 0 && h > 40) {
        for (let y = h + 1; y <= h + 4; y++) set(x, y, z, BLOCK.log);
        for (let dy = 3; dy <= 5; dy++)
          for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
              if (dx !== 0 || dz !== 0 || dy === 5) set(x + dx, h + dy, z + dz, BLOCK.leaves);
      }
      if ((wx * 13 + wz * 7) % 211 === 0 && h > 40) set(x, h + 1, z, BLOCK.torch);
    }
  }
  return data;
}

function timeit(label: string, iterations: number, fn: () => number): void {
  let sink = 0;
  for (let i = 0; i < 3; i++) sink += fn();
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    sink += fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)] ?? 0;
  const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
  console.log(
    `${label}: median=${median.toFixed(3)}ms p95=${p95.toFixed(3)}ms min=${(times[0] ?? 0).toFixed(3)}ms sink=${sink}`,
  );
}

const data = makeTerrain();
const lightTable = buildLightTable(BLOCKS);
const table = buildBlockTable(BLOCKS);
const lighting = computeLighting({ data, sx: SX, sy: SY, sz: SZ, table: lightTable });
console.log(
  `window ${SX}x${SY}x${SZ} = ${SX * SY * SZ} voxels, sections=${(SX / CHUNK) * (SY / CHUNK) * (SZ / CHUNK)}`,
);

timeit(
  'whole-window lighting flood (per edit batch, before)',
  15,
  () => computeLighting({ data, sx: SX, sy: SY, sz: SZ, table: lightTable }).sky[999_999] ?? 0,
);
// Bounded relight: toggle a torch underground, relight diamond only.
const torchIndex = (20 * SZ + 64) * SX + 64;
const editColumns = editRelightColumns({ sx: SX, sz: SZ }, [{ x: 64, z: 64 }]);
let torchOn = false;
timeit('bounded relight, 1 torch edit (after)', 30, () => {
  torchOn = !torchOn;
  data[torchIndex] = torchOn ? BLOCK.torch : 0;
  return relightColumns({ data, sx: SX, sy: SY, sz: SZ, table: lightTable }, lighting, { columns: editColumns }).length;
});
data[torchIndex] = 0;
relightColumns({ data, sx: SX, sy: SY, sz: SZ, table: lightTable }, lighting, { columns: editColumns });

const records = createChunkRecords({ sx: SX, sy: SY, sz: SZ }, CHUNK);
const chunk = records.get('4,2,4');
if (!chunk) throw new Error('missing chunk');
const { job } = buildMesherJob({
  jobId: 1,
  chunk,
  chunkSize: CHUNK,
  world: { sx: SX, sy: SY, sz: SZ, data },
  lighting,
});
console.log(
  `mesher job bytes: halo=${job.data.byteLength * 3} (3x${job.data.byteLength}) vs whole-window=${3 * SX * SY * SZ}`,
);
timeit(
  'buildMesherJob halo (after)',
  100,
  () =>
    buildMesherJob({ jobId: 1, chunk, chunkSize: CHUNK, world: { sx: SX, sy: SY, sz: SZ, data }, lighting }).job.data
      .length,
);
timeit('whole-window job copy (before, simulated)', 100, () => data.slice().length + lighting.block.slice().length);

const halo = extractHalo({
  sectionOrigin: { x: 64, y: 32, z: 64 },
  chunkSize: CHUNK,
  world: { sx: SX, sy: SY, sz: SZ, data },
  lighting,
});
timeit(
  'meshChunk surface section, halo input',
  100,
  () =>
    meshChunk({
      data: halo.data,
      sx: halo.sx,
      sy: halo.sy,
      sz: halo.sz,
      originX: 1,
      originY: 1,
      originZ: 1,
      sizeX: CHUNK,
      sizeY: CHUNK,
      sizeZ: CHUNK,
      table,
      blockLight: halo.blockLight,
      skyLight: halo.skyLight,
    }).opaque.quadCount,
);
timeit(
  'meshChunk surface section, whole-window input',
  100,
  () =>
    meshChunk({
      data,
      sx: SX,
      sy: SY,
      sz: SZ,
      originX: 64,
      originY: 32,
      originZ: 64,
      sizeX: CHUNK,
      sizeY: CHUNK,
      sizeZ: CHUNK,
      table,
      blockLight: lighting.block,
      skyLight: lighting.sky,
    }).opaque.quadCount,
);

// Shift: dirty sections + strip relight vs full rebuild mesh-all.
for (const record of records.values()) {
  record.dirty = false;
  record.meshed = true;
}
const plan = planWindowShift({
  current: records,
  worldSize: { sx: SX, sy: SY, sz: SZ },
  chunkSize: CHUNK,
  dxChunks: 1,
  dzChunks: 0,
});
if (!plan) throw new Error('missing shift plan');
const dirty = [...plan.records.values()].filter((record) => record.dirty);
console.log(`1-chunk shift: ${dirty.length} of ${records.size} sections remesh, ${plan.keptClean} kept clean`);
const shiftedData = makeTerrain(CHUNK, 0);
const shiftedLighting = computeLighting({ data: shiftedData, sx: SX, sy: SY, sz: SZ, table: lightTable });
const stripColumns = shiftRelightColumns({ dims: { sx: SX, sz: SZ }, chunkSize: CHUNK, dxChunks: 1, dzChunks: 0 });
timeit(
  'shift strip relight (after)',
  15,
  () =>
    relightColumns({ data: shiftedData, sx: SX, sy: SY, sz: SZ, table: lightTable }, shiftedLighting, {
      columns: stripColumns,
      reportChanged: false,
    }).length,
);
const meshSection = (cx: number, cy: number, cz: number): number => {
  const h = extractHalo({
    sectionOrigin: { x: cx * CHUNK, y: cy * CHUNK, z: cz * CHUNK },
    chunkSize: CHUNK,
    world: { sx: SX, sy: SY, sz: SZ, data: shiftedData },
    lighting: shiftedLighting,
  });
  return meshChunk({
    data: h.data,
    sx: h.sx,
    sy: h.sy,
    sz: h.sz,
    originX: 1,
    originY: 1,
    originZ: 1,
    sizeX: CHUNK,
    sizeY: CHUNK,
    sizeZ: CHUNK,
    table,
    blockLight: h.blockLight,
    skyLight: h.skyLight,
  }).opaque.quadCount;
};
timeit('remesh dirty strip sections only (after)', 5, () =>
  dirty.reduce((sum, record) => sum + meshSection(record.cx, record.cy, record.cz), 0),
);
timeit('remesh all 384 sections (full rebuild, before)', 3, () =>
  [...records.values()].reduce((sum, record) => sum + meshSection(record.cx, record.cy, record.cz), 0),
);
