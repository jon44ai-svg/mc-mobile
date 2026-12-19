import { CURRENT_WORLD_HEIGHT, WORLD_HALF_EXTENT, type SavePlayer } from './types';
import { isRecord } from './validate-fields';

/** Translation applied to every stored position during save migration. */
export interface PositionOffset {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function insideExtent(x: number, y: number, z: number): boolean {
  return (
    x >= -WORLD_HALF_EXTENT &&
    x < WORLD_HALF_EXTENT &&
    z >= -WORLD_HALF_EXTENT &&
    z < WORLD_HALF_EXTENT &&
    y >= 0 &&
    y < CURRENT_WORLD_HEIGHT
  );
}

const HALF_BLOCK = 0.5;
const ENTITY_KEY_PARTS = 3;

const clampToExtent = (v: number): number =>
  Math.min(WORLD_HALF_EXTENT - HALF_BLOCK, Math.max(-WORLD_HALF_EXTENT + HALF_BLOCK, v));

/** Player always survives migration: shifted, then clamped into the extent. */
export function migratePlayer(player: SavePlayer, offset: PositionOffset): { player: SavePlayer; clamped: boolean } {
  const x = player.pos.x + offset.x;
  const z = player.pos.z + offset.z;
  const clampedX = clampToExtent(x);
  const clampedZ = clampToExtent(z);
  return {
    clamped: clampedX !== x || clampedZ !== z,
    player: {
      pos: { x: clampedX, y: player.pos.y + offset.y, z: clampedZ },
      yaw: player.yaw,
      pitch: player.pitch,
    },
  };
}

export interface BedSpawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/** Bed spawn shifts with the world; one landing outside the extent is dropped. */
export function migrateBedSpawn(bed: BedSpawn | undefined, offset: PositionOffset): BedSpawn | undefined {
  if (bed === undefined) return undefined;
  const moved = { x: bed.x + offset.x, y: bed.y + offset.y, z: bed.z + offset.z, yaw: bed.yaw };
  return insideExtent(moved.x, moved.y, moved.z) ? moved : undefined;
}

function parseEntityKey(key: string): { x: number; y: number; z: number } | null {
  const parts = key.split(',');
  if (parts.length !== ENTITY_KEY_PARTS) return null;
  const nums = parts.map(Number);
  if (!nums.every((n) => Number.isInteger(n))) return null;
  return { x: nums[0] ?? 0, y: nums[1] ?? 0, z: nums[2] ?? 0 };
}

/**
 * Block-entities are stored as a record keyed "x,y,z" (opaque to the codec,
 * validated by BlockEntities.load). Keys shift by the same offset as the
 * voxels they belong to; entries landing outside the 1024x96x1024 extent
 * drop (counted for the migration report). Unparseable keys pass through
 * untouched — load already drops them, migration must not lose data it
 * does not understand.
 */
export function migrateEntities(entities: unknown, offset: PositionOffset): { entities: unknown; dropped: number } {
  if (!isRecord(entities)) return { entities, dropped: 0 };
  const out: Record<string, unknown> = {};
  let dropped = 0;
  for (const [key, value] of Object.entries(entities)) {
    const pos = parseEntityKey(key);
    if (pos === null) {
      out[key] = value;
      continue;
    }
    const x = pos.x + offset.x;
    const y = pos.y + offset.y;
    const z = pos.z + offset.z;
    if (!insideExtent(x, y, z)) {
      dropped++;
      continue;
    }
    out[`${x},${y},${z}`] = value;
  }
  return { entities: out, dropped };
}
