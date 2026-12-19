import { AIR, BLOCK } from '../../config/blocks';
import { CHUNK_Y, chunkParams, stampChunkTrees, treeOriginsNear } from './chunk-trees';
import { carveChunkCaves, placeChunkOres } from './chunk-underground';
import { decorBlockId, swampLily, writeColumn } from './kernel-column';
import { biomeKernel, climateAt, heightKernel, type Biome, type Climate, type TerrainPreset } from './kernel-height';
import { CHUNK_WATER_LEVEL, CHUNK_X_BLOCKS, CHUNK_Z_BLOCKS } from './tuning';

export { CHUNK_Y, TREE_CANOPY_RADIUS } from './chunk-trees';
export type ChunkPreset = TerrainPreset;

export const CHUNK_X = CHUNK_X_BLOCKS;
export const CHUNK_Z = CHUNK_Z_BLOCKS;
export const CHUNK_VOLUME = CHUNK_X * CHUNK_Y * CHUNK_Z;
export { CHUNK_WATER_LEVEL } from './tuning';

export const chunkIndex = (lx: number, y: number, lz: number): number => (y * CHUNK_Z + lz) * CHUNK_X + lx;

/**
 * Per-chunk streaming generation. Height/biome/column/tree/decor all
 * come from the shared kernel, so chunk and bounded worlds agree at
 * every column. Differences from bounded output: no spawn clearing,
 * structures or diamond floor; island falls back to normal.
 */

export function chunkHeightAt(seed: number, x: number, z: number, preset: ChunkPreset = 'normal'): number {
  return heightKernel(chunkParams(seed | 0, preset, CHUNK_WATER_LEVEL), x, z);
}

export function chunkBiomeAt(
  seed: number,
  x: number,
  z: number,
  preset: ChunkPreset = 'normal',
  height?: number,
): Biome {
  const params = chunkParams(seed | 0, preset, CHUNK_WATER_LEVEL);
  return biomeKernel(params, x, z, height ?? heightKernel(params, x, z));
}

export interface ChunkBuffer {
  readonly data: Uint8Array;
  readonly heights: Int16Array;
  readonly biomes: Biome[];
  readonly get: (x: number, y: number, z: number) => number;
  readonly set: (x: number, y: number, z: number, id: number) => void;
}

function createBuffer(x0: number, z0: number): ChunkBuffer {
  const data = new Uint8Array(CHUNK_VOLUME);
  const inside = (x: number, y: number, z: number): boolean =>
    x >= x0 && x < x0 + CHUNK_X && y >= 0 && y < CHUNK_Y && z >= z0 && z < z0 + CHUNK_Z;
  return {
    data,
    heights: new Int16Array(CHUNK_X * CHUNK_Z),
    biomes: Array.from({ length: CHUNK_X * CHUNK_Z }, (): Biome => 'plains'),
    get: (x, y, z) => (inside(x, y, z) ? (data[chunkIndex(x - x0, y, z - z0)] ?? AIR) : AIR),
    set: (x, y, z, id) => {
      if (inside(x, y, z)) data[chunkIndex(x - x0, y, z - z0)] = id;
    },
  };
}

function fillColumns(buf: ChunkBuffer, seed: number, preset: ChunkPreset, x0: number, z0: number): void {
  const params = chunkParams(seed, preset, CHUNK_WATER_LEVEL);
  const scratch: Climate = { temp: 0, moist: 0 };
  for (let lx = 0; lx < CHUNK_X; lx++)
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const x = x0 + lx;
      const z = z0 + lz;
      const climate = params.preset === 'flat' ? undefined : climateAt(seed, x, z, scratch);
      const h = heightKernel(params, x, z, climate);
      const biome = biomeKernel(params, x, z, h, climate);
      buf.heights[lz * CHUNK_X + lx] = h;
      buf.biomes[lz * CHUNK_X + lx] = biome;
      const column = { seed, preset: params.preset, waterLevel: CHUNK_WATER_LEVEL };
      writeColumn({
        data: buf.data,
        base: lz * CHUNK_X + lx,
        stride: CHUNK_X * CHUNK_Z,
        ceilingY: CHUNK_Y - 1,
        params: column,
        x,
        z,
        height: h,
        biome,
      });
    }
}

function placeDecor(buf: ChunkBuffer, seed: number, x0: number, z0: number): void {
  for (let lx = 0; lx < CHUNK_X; lx++)
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const h = buf.heights[lz * CHUNK_X + lx] ?? 0;
      const x = x0 + lx;
      const z = z0 + lz;
      const biome = buf.biomes[lz * CHUNK_X + lx] ?? 'plains';
      if (biome === 'swamp' && h === CHUNK_WATER_LEVEL - 1 && buf.get(x, CHUNK_WATER_LEVEL + 1, z) === AIR) {
        if (swampLily(seed, x, z)) buf.set(x, CHUNK_WATER_LEVEL + 1, z, BLOCK.flower);
        continue;
      }
      if (h <= CHUNK_WATER_LEVEL || buf.get(x, h + 1, z) !== AIR) continue;
      const id = decorBlockId(seed, x, z, biome, buf.get(x, h, z));
      if (id !== 0) buf.set(x, h + 1, z, id);
    }
}

export function generateChunk(seed: number, cx: number, cz: number, preset: ChunkPreset = 'normal'): Uint8Array {
  const s = seed | 0;
  const x0 = cx * CHUNK_X;
  const z0 = cz * CHUNK_Z;
  const buf = createBuffer(x0, z0);
  fillColumns(buf, s, preset, x0, z0);
  if (chunkParams(s, preset, CHUNK_WATER_LEVEL).preset !== 'flat') carveChunkCaves(buf, s, x0, z0);
  placeChunkOres(buf, s, cx, cz);
  const origins = treeOriginsNear(
    chunkParams(s, preset, CHUNK_WATER_LEVEL),
    x0,
    z0,
    x0 + CHUNK_X - 1,
    z0 + CHUNK_Z - 1,
  );
  stampChunkTrees(s, origins, buf.get, buf.set);
  placeDecor(buf, s, x0, z0);
  return buf.data;
}
