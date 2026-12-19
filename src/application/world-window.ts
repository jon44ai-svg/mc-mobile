import { AIR } from '../config/blocks';
import {
  CHUNK_SIZE,
  clampToWorldExtent,
  isInsideWorldExtent,
  WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE,
  WORLD_EXTENT_MIN_BLOCK,
  WORLD_HEIGHT,
} from '../config/config';
import type { ChunkedWorld } from '../domain/chunked-world';
import { applySaveToWorld, decodeRle, type SaveSnapshot } from '../domain/save';
import type { World } from '../domain/world';
import { streamChunkRadius, WINDOW_CHUNK_LOAD_BUDGET } from './game-tuning';

const WINDOW_CENTRE_FRACTION = 0.5;

export interface WindowOrigin {
  readonly x: number;
  readonly z: number;
}

/**
 * Chunk-aligned render-window origin centred on a position. Rounds to
 * the NEAREST chunk alignment: flooring parked the player up to a full
 * chunk east/south of centre, which can reach recentredOrigin's
 * threshold and retrigger a window refill + full remesh every frame.
 */
export function windowOriginFor(pos: { x: number; z: number }, size: number): WindowOrigin {
  return {
    x: Math.round((pos.x - size * WINDOW_CENTRE_FRACTION) / CHUNK_SIZE) * CHUNK_SIZE,
    z: Math.round((pos.z - size * WINDOW_CENTRE_FRACTION) / CHUNK_SIZE) * CHUNK_SIZE,
  };
}

/**
 * Mirror the chunked logic world into the bounded render window.
 * Voxels outside the playable extent are masked to AIR: near the border
 * the window overhangs the extent, and the logic world may hold
 * generated terrain there that must never render (or be edited).
 */
export function fillWindow(world: World, chunked: ChunkedWorld, origin: WindowOrigin): void {
  const chunkX0 = Math.floor(origin.x / CHUNK_SIZE);
  const chunkZ0 = Math.floor(origin.z / CHUNK_SIZE);
  const chunks = Math.ceil(world.sx / CHUNK_SIZE);
  chunked.ensureChunksAround(
    origin.x + world.sx / 2,
    origin.z + world.sz / 2,
    streamChunkRadius(world.sx),
    WINDOW_CHUNK_LOAD_BUDGET,
  );
  const region = chunked.exportRegion(chunkX0, chunkZ0, chunkX0 + chunks - 1, chunkZ0 + chunks - 1);
  const overhangsExtent =
    origin.x < WORLD_EXTENT_MIN_BLOCK ||
    origin.x + world.sx > WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE ||
    origin.z < WORLD_EXTENT_MIN_BLOCK ||
    origin.z + world.sz > WORLD_EXTENT_MAX_BLOCK_EXCLUSIVE;
  if (!overhangsExtent && region.sx === world.sx && region.sz === world.sz) {
    world.loadData(region.data);
    return;
  }
  const data = new Uint8Array(world.data.length);
  for (let y = 0; y < world.sy; y++)
    for (let z = 0; z < world.sz; z++)
      for (let x = 0; x < world.sx; x++) {
        if (!isInsideWorldExtent(origin.x + x, y, origin.z + z)) continue;
        data[(y * world.sz + z) * world.sx + x] = region.data[(y * region.sz + z) * region.sx + x] ?? AIR;
      }
  world.loadData(data);
}

/** New origin when the player leaves the window's central half, else null. */
export function recentredOrigin(
  world: World,
  origin: WindowOrigin,
  playerPos: { x: number; z: number },
): WindowOrigin | null {
  const cx = origin.x + world.sx / 2;
  const cz = origin.z + world.sz / 2;
  if (Math.abs(playerPos.x - cx) < world.sx / 4 && Math.abs(playerPos.z - cz) < world.sz / 4) return null;
  const next = windowOriginFor(playerPos, world.sx);
  // Never report the current origin as a move: callers refill the
  // window and rebuild every chunk mesh on a non-null result, so a
  // same-origin "recentre" would repeat that work every frame and
  // starve budgeted (synchronous) meshing of all but the first chunks.
  if (next.x === origin.x && next.z === origin.z) return null;
  return next;
}

/**
 * Stamp a legacy bounded save's voxels into the chunked world at the
 * origin. The legacy world was meta.size x legacyHeight x meta.size
 * (height derived from the payload, e.g. 40 before the 96 raise), which
 * no longer matches the render window, so decode the RLE directly
 * instead of applying it to the window. Diffs vs the generated base
 * preserve the voxels exactly. False without mutating on bad payloads.
 */
function stampLegacyBoundedSave(chunked: ChunkedWorld, snapshot: SaveSnapshot): boolean {
  if (snapshot.dataRle === undefined) return false;
  const size = snapshot.meta.size;
  if (!Number.isInteger(size) || size <= 0) return false;
  const data = decodeRle(snapshot.dataRle);
  if (!data || data.length % (size * size) !== 0) return false;
  const legacyHeight = data.length / (size * size);
  if (legacyHeight <= 0) return false;
  chunked.ensureChunksAround(size / 2, size / 2, streamChunkRadius(size), WINDOW_CHUNK_LOAD_BUDGET);
  chunked.transact(() => {
    for (let y = 0; y < Math.min(legacyHeight, WORLD_HEIGHT); y++)
      for (let z = 0; z < size; z++)
        for (let x = 0; x < size; x++) {
          const id = data[(y * size + z) * size + x] ?? AIR;
          if (isInsideWorldExtent(x, y, z) && chunked.get(x, y, z) !== id) chunked.set(x, y, z, id);
        }
  });
  return true;
}

/**
 * Apply a save snapshot to the logic world. Returns the render-window
 * origin to use, or null when the snapshot cannot be applied (caller
 * must then block saving instead of overwriting the save).
 */
export function applySnapshot(world: World, chunked: ChunkedWorld | null, snapshot: SaveSnapshot): WindowOrigin | null {
  if (!chunked) return applySaveToWorld(world, snapshot) ? { x: 0, z: 0 } : null;
  if (snapshot.chunkEdits !== undefined) {
    if (!chunked.loadEdits(snapshot.chunkEdits)) return null;
  } else if (!stampLegacyBoundedSave(chunked, snapshot)) {
    return null;
  }
  const origin = windowOriginFor(
    { x: clampToWorldExtent(snapshot.player.pos.x, 0), z: clampToWorldExtent(snapshot.player.pos.z, 0) },
    world.sx,
  );
  fillWindow(world, chunked, origin);
  return origin;
}
