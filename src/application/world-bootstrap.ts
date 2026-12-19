import { AIR, BLOCK } from '../config/blocks';
import { CHUNK_SIZE, CONFIG, DEFAULT_RENDER_DISTANCE, WORLD_HEIGHT, type RenderDistance } from '../config/config';
import { ChunkedWorld } from '../domain/chunked-world';
import { World } from '../domain/world';
import {
  INITIAL_CHUNK_LOAD_BUDGET,
  SPAWN_SEARCH_RADIUS_BLOCKS,
  SPAWN_YAW_RADIANS,
  streamChunkRadius,
} from './game-tuning';
import type { WorldMeta } from './ports';
import { fillWindow, windowOriginFor, type WindowOrigin } from './world-window';

export interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface BootstrappedWorld {
  /** Render window: renderDistance x WORLD_HEIGHT x renderDistance. */
  readonly world: World;
  /** Logic world gameplay reads/writes (chunked streaming, extent-bounded by gameplay rules). */
  readonly logic: ChunkedWorld;
  readonly chunked: ChunkedWorld;
  readonly spawn: SpawnPoint;
  readonly windowOrigin: WindowOrigin;
  /** Window diameter this load was built with (settings apply next load). */
  readonly renderDistance: RenderDistance;
}

const BLOCK_CENTRE_OFFSET = 0.5;

interface SpawnSearch {
  readonly chunked: ChunkedWorld;
  readonly requireGrass: boolean;
}

function spawnCandidate(search: SpawnSearch, dx: number, dz: number): SpawnPoint | null {
  const { chunked, requireGrass } = search;
  const sy = chunked.surfaceY(dx + BLOCK_CENTRE_OFFSET, dz + BLOCK_CENTRE_OFFSET);
  if (sy === null || sy <= CONFIG.world.waterLevel + 1) return null;
  if (requireGrass && chunked.get(dx, sy - 1, dz) !== BLOCK.grass) return null;
  const headroom = chunked.get(dx, sy, dz) === AIR && chunked.get(dx, sy + 1, dz) === AIR;
  return headroom ? { x: dx + BLOCK_CENTRE_OFFSET, y: sy, z: dz + BLOCK_CENTRE_OFFSET, yaw: SPAWN_YAW_RADIANS } : null;
}

function findSpawnInRing(search: SpawnSearch, radius: number): SpawnPoint | null {
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
      const candidate = spawnCandidate(search, dx, dz);
      if (candidate) return candidate;
    }
  }
  return null;
}

/** Dry surface column with headroom, spiral-scanning from the origin. */
function findStreamingSpawn(chunked: ChunkedWorld, fallback: SpawnPoint): SpawnPoint {
  // Prefer dry grass (normal/flat); mountains/island surfaces may have
  // none near the origin, so a second pass accepts any dry surface.
  for (const requireGrass of [true, false]) {
    for (let radius = 0; radius < SPAWN_SEARCH_RADIUS_BLOCKS; radius++) {
      const candidate = findSpawnInRing({ chunked, requireGrass }, radius);
      if (candidate) return candidate;
    }
  }
  return fallback;
}

/**
 * Build the logic world for a preset. Every preset streams through
 * ChunkedWorld inside the WORLD_EXTENT square (bounded full-world RLE
 * cannot scale to 1024x96x1024); the render window is a
 * renderDistance-diameter mirror of it. meta.size records the extent
 * (legacy worlds keep their old value) and no longer sizes the window.
 */
export function bootstrapWorld(
  meta: WorldMeta,
  renderDistance: RenderDistance = DEFAULT_RENDER_DISTANCE,
): BootstrappedWorld {
  const world = new World({ sizeX: renderDistance, sizeY: WORLD_HEIGHT, sizeZ: renderDistance });
  const chunked = new ChunkedWorld({ seed: meta.seed, preset: meta.preset });
  chunked.ensureChunksAround(0, 0, streamChunkRadius(renderDistance), INITIAL_CHUNK_LOAD_BUDGET);
  const fallback: SpawnPoint = {
    x: BLOCK_CENTRE_OFFSET,
    y: Math.min(WORLD_HEIGHT - 2, CONFIG.world.waterLevel + CHUNK_SIZE),
    z: BLOCK_CENTRE_OFFSET,
    yaw: SPAWN_YAW_RADIANS,
  };
  const spawn = findStreamingSpawn(chunked, fallback);
  const windowOrigin = windowOriginFor(spawn, renderDistance);
  fillWindow(world, chunked, windowOrigin);
  return { world, logic: chunked, chunked, spawn, windowOrigin, renderDistance };
}
