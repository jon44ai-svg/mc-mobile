import { AIR, BLOCK, blockDef } from '../config/blocks';
import {
  clampToWorldExtent,
  CONFIG,
  isInsideWorldExtent,
  PLAYER_HALF_WIDTH_BLOCKS,
  WORLD_HEIGHT,
} from '../config/config';
import type { Mob } from '../domain/entities';
import { isOpenableSolid } from '../domain/interact';
import type { Player } from '../domain/player';
import { lookDirection, raycastVoxel, type RaycastHit } from '../domain/raycast';
import type { GameState } from './game-state';
import { MOB_HITBOX_PADDING_BLOCKS } from './game-tuning';

/** Outside the extent, or in an unloaded chunk: an invisible wall. */
function isBorderWall(state: GameState, x: number, z: number): boolean {
  if (!state.chunked) return false;
  if (!isInsideWorldExtent(x, 0, z)) return true;
  return !state.chunked.isLoaded(Math.floor(x / CONFIG.world.chunk), Math.floor(z / CONFIG.world.chunk));
}

export function isSolid(state: GameState, x: number, y: number, z: number): boolean {
  const { logic, world } = state;
  if (!logic || !world) return y < 0;
  if (y < 0) return true;
  if (y >= WORLD_HEIGHT) return false;
  if (isBorderWall(state, x, z)) return true;
  if (!state.chunked && (x < 0 || x >= world.sx || z < 0 || z >= world.sz)) return true;
  return isOpenableSolid(logic.get(x, y, z), state.entities.get(x, y, z));
}

export function clampPlayerToExtent(player: Player): void {
  const clampedX = clampToWorldExtent(player.pos.x, PLAYER_HALF_WIDTH_BLOCKS);
  const clampedZ = clampToWorldExtent(player.pos.z, PLAYER_HALF_WIDTH_BLOCKS);
  if (clampedX !== player.pos.x) player.vel.x = 0;
  if (clampedZ !== player.pos.z) player.vel.z = 0;
  player.pos.x = clampedX;
  player.pos.z = clampedZ;
}

export function blockAt(state: GameState, pos: { x: number; y: number; z: number }): number {
  return state.logic?.get(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)) ?? AIR;
}

/** Top Y of the contiguous water column at the player's feet (or eye
 * when feet are in an air pocket below the surface); null when dry.
 * Feeds swim buoyancy: surface = top of the highest water block. */
export function liquidSurfaceY(
  logic: { get(x: number, y: number, z: number): number } | null,
  pos: { x: number; y: number; z: number },
): number | null {
  if (!logic) return null;
  const bx = Math.floor(pos.x);
  const bz = Math.floor(pos.z);
  let by = Math.floor(pos.y);
  if (logic.get(bx, by, bz) !== BLOCK.water) {
    // Eye may still be submerged when feet dip into a pocket/cave air.
    by += 1;
    if (logic.get(bx, by, bz) !== BLOCK.water) return null;
  }
  while (by + 1 < CONFIG.world.sizeY && logic.get(bx, by + 1, bz) === BLOCK.water) by++;
  return by + 1;
}

export function surfaceY(state: GameState, x: number, z: number): number | null {
  // surfaceY floors float coords to the voxel column; world.get with
  // floats would always read AIR.
  return state.logic?.surfaceY(x, z) ?? null;
}

export function aim(state: GameState, selectable?: (blockId: number) => boolean): RaycastHit | null {
  const { logic, player } = state;
  if (!logic || !player) return null;
  // Aim from player yaw/pitch, not the camera quaternion: the camera is
  // only synced in the render loop, so a tap between look input and the
  // next frame (or before the first frame) aimed at a stale direction.
  const dir = lookDirection(player.yaw, player.pitch);
  const hit = raycastVoxel(
    logic,
    player.eyePosition,
    dir,
    CONFIG.interact.reach,
    selectable ?? ((id) => id !== AIR && id !== BLOCK.water && id !== BLOCK.lava),
  );
  // Blocks outside the extent cannot be targeted (break/place/interact).
  if (hit && state.chunked && !isInsideWorldExtent(hit.x, hit.y, hit.z)) return null;
  return hit;
}

export function mobInCrosshair(state: GameState): Mob | null {
  const { player, mobs } = state;
  if (!player || !state.rendering || !mobs) return null;
  const eye = player.eyePosition;
  const dir = lookDirection(player.yaw, player.pitch);
  let best: Mob | null = null;
  let bestT = CONFIG.interact.reach;
  for (const mob of mobs.all()) {
    const w = mob.def.width / 2 + MOB_HITBOX_PADDING_BLOCKS;
    const min = { x: mob.pos.x - w, y: mob.pos.y, z: mob.pos.z - w };
    const max = { x: mob.pos.x + w, y: mob.pos.y + mob.def.height, z: mob.pos.z + w };
    let tmin = 0;
    let tmax = bestT;
    let ok = true;
    for (const axis of ['x', 'y', 'z'] as const) {
      const d = dir[axis];
      if (Math.abs(d) < 1e-8) {
        if (eye[axis] < min[axis] || eye[axis] > max[axis]) ok = false;
      } else {
        let t1 = (min[axis] - eye[axis]) / d;
        let t2 = (max[axis] - eye[axis]) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) ok = false;
      }
    }
    if (ok && tmin < bestT) {
      bestT = tmin;
      best = mob;
    }
  }
  return best;
}

/** Sand/gravel gravity: settle a column downward after edits. */
export function settleColumn(state: GameState, x: number, startY: number, z: number): void {
  const logic = state.logic;
  if (!logic) return;
  if (state.chunked && !isInsideWorldExtent(x, 0, z)) return;
  for (let y = Math.max(1, startY); y < CONFIG.world.sizeY; y++) {
    const id = logic.get(x, y, z);
    if (!blockDef(id)?.gravity) continue;
    let target = y;
    while (target > 1) {
      const below = logic.get(x, target - 1, z);
      if (below === AIR || below === BLOCK.water) target--;
      else break;
    }
    if (target !== y) {
      logic.set(x, y, z, AIR);
      logic.set(x, target, z, id);
    }
  }
}
