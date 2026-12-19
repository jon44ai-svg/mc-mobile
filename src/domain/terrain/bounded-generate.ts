import { AIR, BLOCK } from '../../config/blocks';
import type { IBlockSink, IWorldDimensions } from '../contracts';
import { heightParams, type Dims, type GenContext, type TerrainState } from './context';
import { decorate, flatStarterGrove } from './decorate';
import { writeColumn } from './kernel-column';
import { biomeKernel, climateAt, heightKernel, type Biome, type HeightParams } from './kernel-height';
import { findSpawn } from './spawn';
import { placeStructures } from './structures';
import { carveCaves, guaranteeDiamonds, placeOres } from './underground';

function fillColumns(ctx: GenContext, params: HeightParams): void {
  const { dims } = ctx;
  for (let x = 0; x < dims.sx; x++)
    for (let z = 0; z < dims.sz; z++) {
      const climate = ctx.preset === 'flat' ? undefined : climateAt(ctx.seed, x, z);
      const h = heightKernel(params, x, z, climate);
      const biome = biomeKernel(params, x, z, h, climate);
      ctx.heights[z * dims.sx + x] = h;
      ctx.biomes[z * dims.sx + x] = biome;
      writeColumn({
        data: ctx.data,
        base: z * dims.sx + x,
        stride: dims.sx * dims.sz,
        ceilingY: dims.sy - 1,
        params: ctx,
        x,
        z,
        height: h,
        biome,
      });
    }
}

function clearSpawnCanopy(ctx: GenContext): void {
  const spawn = findSpawn(ctx.get, ctx.dims, ctx.waterLevel);
  const gx = Math.floor(spawn.x);
  const gz = Math.floor(spawn.z);
  for (let dx = -1; dx <= 1; dx++)
    for (let dz = -1; dz <= 1; dz++)
      for (let y = spawn.y; y <= spawn.y + 1; y++) {
        if (y <= (ctx.heights[(gz + dz) * ctx.dims.sx + (gx + dx)] ?? 0)) continue;
        const id = ctx.get(gx + dx, y, gz + dz);
        if (
          id === BLOCK.leaves ||
          id === BLOCK.jungleLeaves ||
          id === BLOCK.acaciaLeaves ||
          id === BLOCK.flower ||
          id === BLOCK.torch
        ) {
          ctx.set(gx + dx, y, gz + dz, AIR);
        }
      }
}

export interface BoundedSink extends IBlockSink, IWorldDimensions {
  get?(x: number, y: number, z: number): number;
  transact?(fn: () => void): void;
}

export function generateBounded(s: TerrainState, world: BoundedSink): void {
  const dims: Dims = { sx: world.sx, sy: world.sy, sz: world.sz };
  s.lastDims = dims;
  const data = new Uint8Array(dims.sx * dims.sy * dims.sz);
  const idx = (x: number, y: number, z: number): number => (y * dims.sz + z) * dims.sx + x;
  const inBounds = (x: number, y: number, z: number): boolean =>
    x >= 0 && x < dims.sx && y >= 0 && y < dims.sy && z >= 0 && z < dims.sz;
  const ctx: GenContext = {
    seed: s.seed,
    preset: s.preset,
    waterLevel: s.waterLevel,
    dims,
    heights: new Int16Array(dims.sx * dims.sz),
    biomes: Array.from({ length: dims.sx * dims.sz }, (): Biome => 'plains'),
    data,
    get: (x, y, z) => (inBounds(x, y, z) ? (data[idx(x, y, z)] ?? AIR) : AIR),
    set: (x, y, z, id) => {
      if (inBounds(x, y, z) && !(y === 0 && id !== BLOCK.bedrock)) data[idx(x, y, z)] = id;
    },
  };
  fillColumns(ctx, heightParams(s, dims));
  if (s.preset !== 'flat') carveCaves(ctx);
  placeOres(ctx); // flat too: no ores = survival soft-lock
  // Water is written by writeColumn during fillColumns.
  if (s.preset !== 'flat') {
    decorate(ctx);
    placeStructures(ctx);
    clearSpawnCanopy(ctx);
  } else {
    flatStarterGrove(ctx);
  }
  guaranteeDiamonds(ctx);
  const sourceGet = world.get?.bind(world) ?? null;
  const flush = (): void => {
    for (let y = 0; y < dims.sy; y++)
      for (let z = 0; z < dims.sz; z++)
        for (let x = 0; x < dims.sx; x++) {
          const id = data[idx(x, y, z)] ?? AIR;
          if (sourceGet === null || sourceGet(x, y, z) !== id) world.set(x, y, z, id);
        }
  };
  const transact = world.transact?.bind(world) ?? null;
  if (transact !== null) transact(flush);
  else flush();
}
