import { Rng } from '../rng';
import { heightAtColumn, type GenContext } from './context';
import { stampStructure, type StructureType } from './structures-stamp';

function siteOk(ctx: GenContext, x: number, z: number, placed: readonly { x: number; z: number }[]): boolean {
  const { dims } = ctx;
  const margin = 6;
  if (x < margin || z < margin || x >= dims.sx - margin || z >= dims.sz - margin) return false;
  const dx = x - dims.sx / 2;
  const dz = z - dims.sz / 2;
  if (dx * dx + dz * dz < 100) return false;
  for (const p of placed) {
    const px = x - p.x;
    const pz = z - p.z;
    if (px * px + pz * pz < 256) return false;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let fx = x - 2; fx <= x + 2; fx++)
    for (let fz = z - 2; fz <= z + 2; fz++) {
      const h = heightAtColumn(ctx, fx, fz);
      if (h <= ctx.waterLevel) return false;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  return hi - lo <= 2;
}

function findSite(
  ctx: GenContext,
  rng: Rng,
  placed: readonly { x: number; z: number }[],
): { x: number; z: number } | null {
  const { dims } = ctx;
  const margin = 6;
  for (let attempt = 0; attempt < 300; attempt++) {
    const x = rng.int(margin, dims.sx - margin - 1);
    const z = rng.int(margin, dims.sz - margin - 1);
    if (siteOk(ctx, x, z, placed)) return { x, z };
  }
  let best: { x: number; z: number } | null = null;
  let bestH = -Infinity;
  for (let x = margin; x < dims.sx - margin; x += 2)
    for (let z = margin; z < dims.sz - margin; z += 2) {
      const h = heightAtColumn(ctx, x, z);
      if (h > ctx.waterLevel && h > bestH && siteOk(ctx, x, z, placed)) {
        best = { x, z };
        bestH = h;
      }
    }
  if (best) return best;
  let fx = Math.floor(dims.sx / 2);
  let fz = Math.floor(dims.sz / 2);
  bestH = -Infinity;
  for (let x = margin; x < dims.sx - margin; x++)
    for (let z = margin; z < dims.sz - margin; z++) {
      const h = heightAtColumn(ctx, x, z);
      if (h > bestH) {
        bestH = h;
        fx = x;
        fz = z;
      }
    }
  return dims.sx > margin * 2 ? { x: fx, z: fz } : null;
}

export function placeStructures(ctx: GenContext): void {
  const count = ctx.dims.sx >= 64 ? 2 : 1;
  const rng = new Rng(ctx.seed).stream('structures');
  const placed: { x: number; z: number }[] = [];
  const types: readonly StructureType[] = ['hut', 'tower', 'well'];
  let firstType = rng.int(0, 2);
  for (let i = 0; i < count; i++) {
    const site = findSite(ctx, rng, placed);
    if (!site) continue;
    placed.push(site);
    const type = types[(firstType + i) % 3] ?? 'hut';
    firstType = (firstType + 1) % 3;
    stampStructure(ctx, type, site.x, site.z);
  }
}
