import { AIR, isSolidBlock } from '../config/blocks';
import type { IBlockSource, Vec3 } from './contracts';

/**
 * Unit look direction for yaw/pitch (radians). Yaw 0 faces -z (north),
 * positive pitch looks up. Matches the camera's YXZ rotation and the
 * player's movement basis, but is computed from player state directly so
 * aiming never depends on the render loop having run since the last look
 * input (a stale camera quaternion made taps/RMB aim at the previous
 * frame's direction, or the spawn direction before the first frame).
 */
export function lookDirection(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cosPitch, y: Math.sin(pitch), z: -Math.cos(yaw) * cosPitch };
}

export interface RaycastHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  blockId: number;
  distance: number;
}

/**
 * Voxel raycast (Amanatides & Woo DDA). Selects solid blocks by default;
 * pass a predicate for other queries. Non-solid blocks (water, flowers,
 * torch) are targeted only when `includeNonSolid` is set — flowers/torch
 * yes (breakable), water no (handled by the predicate the caller passes).
 */
export function raycastVoxel(
  world: IBlockSource,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  selectable: (blockId: number) => boolean = (id) => isSolidBlock(id) || id === 18 || id === 19,
): RaycastHit | null {
  const dirLen = Math.hypot(dir.x, dir.y, dir.z);
  if (
    !Number.isFinite(dirLen) ||
    dirLen === 0 ||
    !Number.isFinite(maxDist) ||
    maxDist <= 0 ||
    !Number.isFinite(origin.x + origin.y + origin.z)
  )
    return null;
  const d = { x: dir.x / dirLen, y: dir.y / dirLen, z: dir.z / dirLen };

  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  const stepX = d.x > 0 ? 1 : -1;
  const stepY = d.y > 0 ? 1 : -1;
  const stepZ = d.z > 0 ? 1 : -1;
  const tdx = d.x !== 0 ? Math.abs(1 / d.x) : Infinity;
  const tdy = d.y !== 0 ? Math.abs(1 / d.y) : Infinity;
  const tdz = d.z !== 0 ? Math.abs(1 / d.z) : Infinity;
  let tmx = d.x !== 0 ? (x + (d.x > 0 ? 1 : 0) - origin.x) / d.x : Infinity;
  let tmy = d.y !== 0 ? (y + (d.y > 0 ? 1 : 0) - origin.y) / d.y : Infinity;
  let tmz = d.z !== 0 ? (z + (d.z > 0 ? 1 : 0) - origin.z) / d.z : Infinity;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;
  let first = true;

  // Step budget: a huge finite maxDist must not step billions of cells.
  let budget = Math.ceil(maxDist * 3) + 3;
  while (t <= maxDist && budget-- > 0) {
    if (world.inBounds(x, y, z)) {
      const id = world.get(x, y, z);
      // Starting inside a selectable block: report it with a zero normal so
      // callers can distinguish it (break head block, never place).
      if (id !== AIR && selectable(id) && (!first || (nx === 0 && ny === 0 && nz === 0))) {
        return { x, y, z, nx, ny, nz, blockId: id, distance: t };
      }
    }
    first = false;
    if (tmx <= tmy && tmx <= tmz) {
      x += stepX;
      t = tmx;
      tmx += tdx;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tmy <= tmz) {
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
