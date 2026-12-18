import { AIR, BLOCK } from '../../config/blocks';
import { Rng } from '../rng';
import { heightAtColumn, type GenContext } from './context';
import { SALT, Lattice3, saltedSeed } from './hash';
import { oreCell } from './kernel-column';
import { CAVE_A_THRESHOLD, CAVE_B_THRESHOLD } from './tuning';

/** Guaranteed minimum diamond-ore blocks for a footprint (progression floor). */
export const minimumDiamondOre = (sizeX: number, sizeZ: number): number =>
  Math.max(6, Math.ceil((sizeX * sizeZ) / 384));

export function carveCaves(ctx: GenContext): void {
  const { dims } = ctx;
  const caveA = new Lattice3(saltedSeed(ctx.seed, SALT.caveA), 6, dims.sx, dims.sy, dims.sz);
  const caveB = new Lattice3(saltedSeed(ctx.seed, SALT.caveB), 3, dims.sx, dims.sy * 2, dims.sz);
  for (let x = 0; x < dims.sx; x++)
    for (let z = 0; z < dims.sz; z++) {
      const h = heightAtColumn(ctx, x, z);
      if (h <= ctx.waterLevel) continue; // never drain lakes/seas
      for (let y = 2; y <= h - 3; y++) {
        const fade = Math.min(0.07, (h - y) * 0.004);
        if (caveA.sample(x, y, z) > CAVE_A_THRESHOLD - fade && caveB.sample(x, y * 1.6, z) > CAVE_B_THRESHOLD - fade) {
          const id = ctx.get(x, y, z);
          if (id !== AIR && id !== BLOCK.bedrock) ctx.set(x, y, z, AIR);
        }
      }
    }
}

export function placeOres(ctx: GenContext): void {
  const { dims } = ctx;
  for (let cy = 1; cy * 2 < dims.sy; cy++)
    for (let cz = 0; cz * 2 < dims.sz; cz++)
      for (let cx = 0; cx * 2 < dims.sx; cx++) {
        const cell = oreCell(ctx.seed, cx, cy, cz, dims.sy);
        if (cell === null) continue;
        for (let y = cy * 2; y <= Math.min(cy * 2 + 1, cell.maxY); y++)
          for (let z = cz * 2; z <= Math.min(cz * 2 + 1, dims.sz - 1); z++)
            for (let x = cx * 2; x <= Math.min(cx * 2 + 1, dims.sx - 1); x++)
              if (ctx.get(x, y, z) === BLOCK.stone) ctx.set(x, y, z, cell.id);
      }
}

function countDiamonds(ctx: GenContext): number {
  let count = 0;
  for (let y = 1; y <= 6; y++)
    for (let z = 0; z < ctx.dims.sz; z++)
      for (let x = 0; x < ctx.dims.sx; x++) if (ctx.get(x, y, z) === BLOCK.diamondOre) count++;
  return count;
}

/** Top up diamond ore to the floor; worlds above it are untouched. */
export function guaranteeDiamonds(ctx: GenContext): void {
  const { dims } = ctx;
  const minimum = minimumDiamondOre(dims.sx, dims.sz);
  let count = countDiamonds(ctx);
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
    const y = rng.int(2, 5);
    for (const [dx, dy, dz] of cluster) {
      if (count >= minimum) break;
      if (ctx.get(x + dx, y + dy, z + dz) === BLOCK.stone) {
        ctx.set(x + dx, y + dy, z + dz, BLOCK.diamondOre);
        count++;
      }
    }
  }
  for (let y = 2; y <= 6 && count < minimum; y++)
    for (let z = 0; z < dims.sz && count < minimum; z++)
      for (let x = 0; x < dims.sx && count < minimum; x++)
        if (ctx.get(x, y, z) === BLOCK.stone) {
          ctx.set(x, y, z, BLOCK.diamondOre);
          count++;
        }
}

export function fillWater(ctx: GenContext): void {
  const top = Math.min(ctx.waterLevel, ctx.dims.sy - 1);
  for (let x = 0; x < ctx.dims.sx; x++)
    for (let z = 0; z < ctx.dims.sz; z++)
      for (let y = heightAtColumn(ctx, x, z) + 1; y <= top; y++) ctx.set(x, y, z, BLOCK.water);
}
