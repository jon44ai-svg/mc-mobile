import { AIR, BLOCK, isSolidBlock } from '../config/blocks';
import type { IBlockSource, Vec3 } from './contracts';

/** Yaw 0 faces -z; positive pitch looks up. From player state, never camera. */
export function lookDirection(yawRadians: number, pitchRadians: number): Vec3 {
  const cosPitch = Math.cos(pitchRadians);
  return { x: -Math.sin(yawRadians) * cosPitch, y: Math.sin(pitchRadians), z: -Math.cos(yawRadians) * cosPitch };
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
 * Ray-distance window (blocks) inside which axis crossings count as one
 * corner/edge crossing. Far below a visible chord through a side cell.
 */
const CORNER_TIE_EPSILON_BLOCKS = 1e-9;

/**
 * Voxel raycast (Amanatides & Woo DDA). The origin cell is never a hit:
 * an eye inside a block sees through it (backface-culled), so reporting
 * it labelled the crosshair with that block in every direction while
 * the player looked at sky. The first cell entered beyond it can hit.
 */
export function raycastVoxel(
  world: IBlockSource,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  selectable: (blockId: number) => boolean = (id) => isSolidBlock(id) || id === BLOCK.flower || id === BLOCK.torch,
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
  let isOriginCell = true;

  // Step budget: a huge finite maxDist must not step billions of cells.
  let budget = Math.ceil(maxDist * 3) + 3;
  while (t <= maxDist && budget-- > 0) {
    if (!isOriginCell && world.inBounds(x, y, z)) {
      const id = world.get(x, y, z);
      if (id !== AIR && selectable(id)) return { x, y, z, nx, ny, nz, blockId: id, distance: t };
    }
    isOriginCell = false;
    // Step every axis tied at the next crossing together: a ray through a
    // cell corner/edge enters only the diagonal cell, never the side
    // cells it touches at a point (those labelled the crosshair with a
    // block the player was not looking at). Normal keeps x>y>z priority
    // among tied axes, so placement lands in a face-adjacent cell.
    t = Math.min(tmx, tmy, tmz);
    nx = 0;
    ny = 0;
    nz = 0;
    if (tmx <= t + CORNER_TIE_EPSILON_BLOCKS) {
      x += stepX;
      tmx += tdx;
      nx = -stepX;
    }
    if (tmy <= t + CORNER_TIE_EPSILON_BLOCKS) {
      y += stepY;
      tmy += tdy;
      if (nx === 0) ny = -stepY;
    }
    if (tmz <= t + CORNER_TIE_EPSILON_BLOCKS) {
      z += stepZ;
      tmz += tdz;
      if (nx === 0 && ny === 0) nz = -stepZ;
    }
  }
  return null;
}
