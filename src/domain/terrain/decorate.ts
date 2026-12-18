import { AIR, BLOCK } from '../../config/blocks';
import { heightAtColumn, type GenContext } from './context';
import { SALT, hash2, saltedSeed } from './hash';
import { decorBlockId, swampLily } from './kernel-column';
import { stampTree, treeDensity, treeKindForBiome } from './kernel-tree';

function treeSiteOk(ctx: GenContext, x: number, z: number, h: number, biome: string, surface: number): boolean {
  const surfaceOk =
    surface === BLOCK.grass ||
    surface === BLOCK.snow ||
    (biome === 'swamp' && surface === BLOCK.mud) ||
    (biome === 'savanna' && surface === BLOCK.sand);
  if (h <= ctx.waterLevel + 1 || !surfaceOk) return false;
  const dx = x - ctx.dims.sx / 2;
  const dz = z - ctx.dims.sz / 2;
  if (dx * dx + dz * dz < 25) return false; // spawn clearing
  const maxSlope = biome === 'jungle' ? 2 : 1;
  for (const [nx, nz] of [
    [x + 1, z],
    [x - 1, z],
    [x, z + 1],
    [x, z - 1],
  ] as const)
    if (Math.abs(heightAtColumn(ctx, nx, nz) - h) > maxSlope) return false;
  return true;
}

function placeTrees(ctx: GenContext): void {
  const treeSeed = saltedSeed(ctx.seed, SALT.tree);
  const { dims } = ctx;
  for (let cellX = 0; cellX * 4 < dims.sx; cellX++)
    for (let cellZ = 0; cellZ * 4 < dims.sz; cellZ++) {
      const x = cellX * 4 + Math.floor(hash2(cellX, cellZ, treeSeed) * 4);
      const z = cellZ * 4 + Math.floor(hash2(cellX, cellZ, treeSeed + 1) * 4);
      if (x < 3 || z < 3 || x >= dims.sx - 3 || z >= dims.sz - 3) continue;
      const biome = ctx.biomes[z * dims.sx + x] ?? 'plains';
      const density = treeDensity(biome);
      if (density === 0 || hash2(x, z, treeSeed + 2) >= density) continue;
      const h = heightAtColumn(ctx, x, z);
      if (!treeSiteOk(ctx, x, z, h, biome, ctx.get(x, h, z))) continue;
      stampTree(ctx.seed, x, h, z, treeKindForBiome(biome), dims.sy, ctx.get, ctx.set);
    }
}

function placeDecor(ctx: GenContext): void {
  const { dims } = ctx;
  for (let x = 0; x < dims.sx; x++)
    for (let z = 0; z < dims.sz; z++) {
      const h = heightAtColumn(ctx, x, z);
      const biome = ctx.biomes[z * dims.sx + x] ?? 'plains';
      if (biome === 'swamp' && h === ctx.waterLevel - 1 && ctx.get(x, ctx.waterLevel + 1, z) === AIR) {
        if (swampLily(ctx.seed, x, z)) ctx.set(x, ctx.waterLevel + 1, z, BLOCK.flower);
        continue;
      }
      if (h <= ctx.waterLevel || ctx.get(x, h + 1, z) !== AIR) continue;
      const id = decorBlockId(ctx.seed, x, z, biome, ctx.get(x, h, z));
      if (id !== 0) ctx.set(x, h + 1, z, id);
    }
}

export function decorate(ctx: GenContext): void {
  placeTrees(ctx);
  placeDecor(ctx);
}

/** Flat preset: deterministic grove + flowers so survival can progress. */
export function flatStarterGrove(ctx: GenContext): void {
  const { dims } = ctx;
  const cx = Math.floor(dims.sx / 2);
  const cz = Math.floor(dims.sz / 2);
  const offsets = [
    [-10, -8],
    [-7, -11],
    [9, -9],
    [11, 7],
    [-11, 9],
    [8, 11],
  ] as const;
  for (const [dx, dz] of offsets) {
    const x = cx + dx;
    const z = cz + dz;
    if (x < 3 || z < 3 || x >= dims.sx - 3 || z >= dims.sz - 3) continue;
    const h = ctx.heights[z * dims.sx + x] ?? ctx.waterLevel + 1;
    stampTree(ctx.seed, x, h, z, 'oak', dims.sy, ctx.get, ctx.set);
  }
  const decorSeed = saltedSeed(ctx.seed, SALT.decor);
  for (let x = 1; x < dims.sx - 1; x++)
    for (let z = 1; z < dims.sz - 1; z++) {
      if (Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2) continue;
      const h = ctx.heights[z * dims.sx + x] ?? ctx.waterLevel + 1;
      if (ctx.get(x, h, z) === BLOCK.grass && ctx.get(x, h + 1, z) === AIR && hash2(x, z, decorSeed) < 0.012) {
        ctx.set(x, h + 1, z, BLOCK.flower);
      }
    }
}
