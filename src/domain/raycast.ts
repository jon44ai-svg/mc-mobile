import { AIR } from '../config/blocks';
import type { IBlockSource, Vec3 } from './contracts';

export interface RaycastHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

/**
 * Voxel raycast (Amanatides & Woo DDA).
 *
 * Pure function over IBlockSource - depends on the read abstraction only, so
 * it can be unit-tested with a plain object and reused for any pick query.
 * `dir` must be normalized.
 */
export function raycastVoxel(world: IBlockSource, origin: Vec3, dir: Vec3, maxDist: number): RaycastHit | null {
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);

  const stepX = dir.x > 0 ? 1 : -1;
  const stepY = dir.y > 0 ? 1 : -1;
  const stepZ = dir.z > 0 ? 1 : -1;

  const tdx = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
  const tdy = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
  const tdz = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;

  let tmx = dir.x !== 0 ? (x + (dir.x > 0 ? 1 : 0) - origin.x) / dir.x : Infinity;
  let tmy = dir.y !== 0 ? (y + (dir.y > 0 ? 1 : 0) - origin.y) / dir.y : Infinity;
  let tmz = dir.z !== 0 ? (z + (dir.z > 0 ? 1 : 0) - origin.z) / dir.z : Infinity;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;

  while (t <= maxDist) {
    if (world.inBounds(x, y, z) && world.get(x, y, z) !== AIR) {
      return { x, y, z, nx, ny, nz };
    }
    if (tmx < tmy && tmx < tmz) {
      x += stepX;
      t = tmx;
      tmx += tdx;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tmy < tmz) {
      y += stepY;
      t = tmy;
      tmy += tdy;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      z += stepZ;
      t = tmz;
      tmz += tdz;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }
  }
  return null;
}
