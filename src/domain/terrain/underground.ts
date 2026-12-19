import { AIR, BLOCK } from '../../config/blocks';
import { Rng } from '../rng';
import { heightAtColumn, type GenContext } from './context';
import { SALT, Lattice3, saltedSeed } from './hash';
import { oreCell } from './kernel-column';
import { CAVE_A_THRESHOLD, CAVE_B_THRESHOLD, diamondMaxY } from './tuning';

/** Guaranteed minimum diamond-ore blocks for a footprint (progression floor). */
export const minimumDiamondOre = (sizeX: number, sizeZ: number): number =>
  Math.max(6, Math.ceil((sizeX * sizeZ) / 384));

const indexOf = (ctx: GenContext, x: number, y: number, z: number): number => (y * ctx.dims.sz + z) * ctx.dims.sx + x;

export function carveCaves(ctx: GenContext): void {
  const { dims, data } = ctx;
  const caveA = new Lattice3({
    seed: saltedSeed(ctx.seed, SALT.caveA),
    spacing: 6,
    sizeX: dims.sx,
    sizeY: dims.sy,
    sizeZ: dims.sz,
  });
  const caveB = new Lattice3({
    seed: saltedSeed(ctx.seed, SALT.caveB),
    spacing: 3,
    sizeX: dims.sx,
    sizeY: dims.sy * 2,
    sizeZ: dims.sz,
  });
  for (let x = 0; x < dims.sx; x++)
    for (let z = 0; z < dims.sz; z++) {
      const h = heightAtColumn(ctx, x, z);
      if (h <= ctx.waterLevel) continue; // never drain lakes/seas
      for (let y = 2; y <= h - 3; y++) {
        const fade = Math.min(0.07, (h - y) * 0.004);
        if (caveA.sample(x, y, z) > CAVE_A_THRESHOLD - fade && caveB.sample(x, y * 1.6, z) > CAVE_B_THRESHOLD - fade) {
          const index = indexOf(ctx, x, y, z);
          const id = data[index] ?? AIR;
          if (id !== AIR && id !== BLOCK.bedrock) data[index] = AIR;
        }
      }
    }
}

export function placeOres(ctx: GenContext): void {
  const { dims, data } = ctx;
  // Cells above the highest column hold no stone; rolling them is waste
  // (at 96 tall most of the column is sky above ~32-block terrain).
  let maxHeight = 0;
  for (const h of ctx.heights) if (h > maxHeight) maxHeight = h;
  for (let cy = 1; cy * 2 <= maxHeight; cy++)
    for (let cz = 0; cz * 2 < dims.sz; cz++)
      for (let cx = 0; cx * 2 < dims.sx; cx++) {
        const cell = oreCell(ctx.seed, cx, cy, cz, dims.sy);
        if (cell === null) continue;
        for (let y = cy * 2; y <= Math.min(cy * 2 + 1, cell.maxY); y++)
          for (let z = cz * 2; z <= Math.min(cz * 2 + 1, dims.sz - 1); z++)
            for (let x = cx * 2; x <= Math.min(cx * 2 + 1, dims.sx - 1); x++) {
              const index = indexOf(ctx, x, y, z);
              if (data[index] === BLOCK.stone) data[index] = cell.id;
            }
      }
}

/** Diamond count, stopping early once `cap` is reached. */
function countDiamonds(ctx: GenContext, cap: number): number {
  const layer = ctx.dims.sx * ctx.dims.sz;
  let count = 0;
  for (let y = 1; y <= diamondMaxY(ctx.dims.sy); y++)
    for (let i = 0; i < layer; i++) {
      if (ctx.data[y * layer + i] === BLOCK.diamondOre) {
        count++;
        if (count >= cap) return count;
      }
    }
  return count;
}

/** Top up diamond ore to the floor; worlds above it are untouched. */
export function guaranteeDiamonds(ctx: GenContext): void {
  const { dims } = ctx;
  const minimum = minimumDiamondOre(dims.sx, dims.sz);
  let count = countDiamonds(ctx, minimum);
  if (count >= minimum) return;
  const rng = new Rng(ctx.seed).stream('diamond-guarantee');
  const cluster = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ] as const;
  for (let attempt = 0; attempt < 600 && count < minimum; attempt++) {
    const x = rng.int(1, Math.max(1, dims.sx - 3));
    const z = rng.int(1, Math.max(1, dims.sz - 3));
    const y = rng.int(2, Math.max(2, diamondMaxY(dims.sy) - 1));
    for (const [dx, dy, dz] of cluster) {
      if (count >= minimum) break;
      if (ctx.get(x + dx, y + dy, z + dz) === BLOCK.stone) {
        ctx.set(x + dx, y + dy, z + dz, BLOCK.diamondOre);
        count++;
      }
    }
  }
  for (let y = 2; y <= diamondMaxY(dims.sy) && count < minimum; y++)
    for (let z = 0; z < dims.sz && count < minimum; z++)
      for (let x = 0; x < dims.sx && count < minimum; x++)
        if (ctx.get(x, y, z) === BLOCK.stone) {
          ctx.set(x, y, z, BLOCK.diamondOre);
          count++;
        }
}
