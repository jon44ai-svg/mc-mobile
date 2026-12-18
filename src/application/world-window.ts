import { AIR } from '../config/blocks';
import { CONFIG } from '../config/config';
import type { ChunkedWorld } from '../domain/chunked-world';
import { applySaveToWorld, type SaveSnapshot } from '../domain/save';
import type { World } from '../domain/world';
import { STREAM_CHUNK_RADIUS, WINDOW_CHUNK_LOAD_BUDGET } from './game-tuning';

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
    x: Math.round((pos.x - size * WINDOW_CENTRE_FRACTION) / CONFIG.world.chunk) * CONFIG.world.chunk,
    z: Math.round((pos.z - size * WINDOW_CENTRE_FRACTION) / CONFIG.world.chunk) * CONFIG.world.chunk,
  };
}

/** Mirror the chunked logic world into the bounded render window. */
export function fillWindow(world: World, chunked: ChunkedWorld, origin: WindowOrigin): void {
  const chunkX0 = Math.floor(origin.x / CONFIG.world.chunk);
  const chunkZ0 = Math.floor(origin.z / CONFIG.world.chunk);
  const chunks = Math.ceil(world.sx / CONFIG.world.chunk);
  chunked.ensureChunksAround(
    origin.x + world.sx / 2,
    origin.z + world.sz / 2,
    Math.ceil(chunks / 2) + 1,
    WINDOW_CHUNK_LOAD_BUDGET,
  );
  const region = chunked.exportRegion(chunkX0, chunkZ0, chunkX0 + chunks - 1, chunkZ0 + chunks - 1);
  // Region may be wider than the window when size is not a chunk multiple.
  if (region.sx === world.sx && region.sz === world.sz) {
    world.loadData(region.data);
    return;
  }
  const data = new Uint8Array(world.data.length);
  for (let y = 0; y < world.sy; y++)
    for (let z = 0; z < world.sz; z++)
      for (let x = 0; x < world.sx; x++)
        data[(y * world.sz + z) * world.sx + x] = region.data[(y * region.sz + z) * region.sx + x] ?? AIR;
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
 * Apply a save snapshot to the logic world. Returns the render-window
 * origin to use, or null when the snapshot cannot be applied (caller
 * must then block saving instead of overwriting the save).
 */
export function applySnapshot(world: World, chunked: ChunkedWorld | null, snapshot: SaveSnapshot): WindowOrigin | null {
  if (!chunked) return applySaveToWorld(world, snapshot) ? { x: 0, z: 0 } : null;
  if (snapshot.chunkEdits !== undefined) {
    if (!chunked.loadEdits(snapshot.chunkEdits)) return null;
  } else if (snapshot.dataRle !== undefined) {
    // Legacy bounded save migrating into streaming: stamp its voxels at
    // the origin; diffs vs generated base preserve them exactly.
    if (!applySaveToWorld(world, snapshot)) return null;
    chunked.ensureChunksAround(world.sx / 2, world.sz / 2, STREAM_CHUNK_RADIUS, WINDOW_CHUNK_LOAD_BUDGET);
    chunked.transact(() => {
      for (let y = 0; y < world.sy; y++)
        for (let z = 0; z < world.sz; z++)
          for (let x = 0; x < world.sx; x++) {
            const id = world.get(x, y, z);
            if (chunked.get(x, y, z) !== id) chunked.set(x, y, z, id);
          }
    });
  } else {
    return null;
  }
  const origin = windowOriginFor(snapshot.player.pos, world.sx);
  fillWindow(world, chunked, origin);
  return origin;
}
