import { AIR, BLOCK } from '../../config/blocks';
import type { Dims } from './context';
import type { VoxelGet } from './kernel-tree';

export interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

const GROUND_BLOCKS: ReadonlySet<number> = new Set([
  BLOCK.grass,
  BLOCK.dirt,
  BLOCK.stone,
  BLOCK.sand,
  BLOCK.cobble,
  BLOCK.snow,
  BLOCK.gravel,
  BLOCK.sandstone,
  BLOCK.clay,
  BLOCK.mud,
]);

interface Surface {
  readonly y: Int16Array;
  readonly id: Uint8Array;
}

function scanSurface(get: VoxelGet, dims: Dims): Surface {
  const y = new Int16Array(dims.sx * dims.sz).fill(-1);
  const id = new Uint8Array(dims.sx * dims.sz);
  for (let x = 0; x < dims.sx; x++)
    for (let z = 0; z < dims.sz; z++)
      for (let yy = dims.sy - 1; yy >= 0; yy--) {
        const block = get(x, yy, z);
        if (block !== AIR && block !== BLOCK.water) {
          y[z * dims.sx + x] = yy;
          id[z * dims.sx + x] = block;
          break;
        }
      }
  return { y, id };
}

/** Safe spawn: centre-out, tiers relax slope then dryness; never mutates. */
export function findSpawn(get: VoxelGet, dims: Dims, waterLevel: number): SpawnPoint {
  const { sx, sz } = dims;
  const surf = scanSurface(get, dims);
  const candidates: { x: number; z: number; d: number }[] = [];
  for (let x = 0; x < sx; x++)
    for (let z = 0; z < sz; z++) {
      const dx = x - sx / 2;
      const dz = z - sz / 2;
      candidates.push({ x, z, d: dx * dx + dz * dz });
    }
  candidates.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
  const headroom = (x: number, y: number, z: number): boolean =>
    [y + 1, y + 2].every((yy) => {
      const id = get(x, yy, z);
      return id === AIR || id === BLOCK.flower;
    });
  const slope = (x: number, z: number, y: number): number => {
    let worst = 0;
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= sx || nz >= sz) continue;
        worst = Math.max(worst, Math.abs((surf.y[nz * sx + nx] ?? y) - y));
      }
    return worst;
  };
  const tiers: readonly ((x: number, z: number, y: number, id: number) => boolean)[] = [
    (x, z, y, id) => y > waterLevel && GROUND_BLOCKS.has(id) && headroom(x, y, z) && slope(x, z, y) <= 2,
    (x, z, y, id) => y > waterLevel && GROUND_BLOCKS.has(id) && headroom(x, y, z) && slope(x, z, y) <= 4,
    (x, z, y, id) => y >= waterLevel && GROUND_BLOCKS.has(id) && headroom(x, y, z),
    (x, z, y) => y >= 1 && headroom(x, y, z),
  ];
  for (const tier of tiers)
    for (const { x, z } of candidates) {
      const y = surf.y[z * sx + x] ?? -1;
      const id = surf.id[z * sx + x] ?? AIR;
      if (y < 1 || !tier(x, z, y, id)) continue;
      if (get(x, y - 1, z) === AIR || get(x, y - 1, z) === BLOCK.water) continue;
      return { x: x + 0.5, y: y + 1, z: z + 0.5, yaw: 0.7 };
    }
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  return { x: cx + 0.5, y: Math.max(1, surf.y[cz * sx + cx] ?? 1) + 1, z: cz + 0.5, yaw: 0.7 };
}
