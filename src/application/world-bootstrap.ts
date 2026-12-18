import { AIR, BLOCK } from '../config/blocks';
import { CONFIG } from '../config/config';
import { ChunkedWorld } from '../domain/chunked-world';
import { TerrainGenerator } from '../domain/terrain/terrain-generator';
import { World } from '../domain/world';
import {
  INITIAL_CHUNK_LOAD_BUDGET,
  SPAWN_SEARCH_RADIUS_BLOCKS,
  SPAWN_YAW_RADIANS,
  STREAM_CHUNK_RADIUS,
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
  /** Bounded render window (streaming) or the whole world (bounded). */
  readonly world: World;
  /** Logic world gameplay reads/writes: chunked when streaming. */
  readonly logic: World | ChunkedWorld;
  readonly chunked: ChunkedWorld | null;
  readonly spawn: SpawnPoint;
  readonly windowOrigin: WindowOrigin;
}

/** First dry grass column with headroom, spiral-scanning from origin. */
function findStreamingSpawn(chunked: ChunkedWorld, fallback: SpawnPoint): SpawnPoint {
  for (let r = 0; r < SPAWN_SEARCH_RADIUS_BLOCKS; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const sy = chunked.surfaceY(dx + 0.5, dz + 0.5);
        if (sy === null || sy <= CONFIG.world.waterLevel + 1) continue;
        const dryGrass = chunked.get(dx, sy - 1, dz) === BLOCK.grass;
        const headroom = chunked.get(dx, sy, dz) === AIR && chunked.get(dx, sy + 1, dz) === AIR;
        if (dryGrass && headroom) return { x: dx + 0.5, y: sy, z: dz + 0.5, yaw: SPAWN_YAW_RADIANS };
      }
    }
  }
  return fallback;
}

/**
 * Build the logic world for a preset. Normal worlds stream infinitely
 * (ChunkedWorld logic + mirrored render window); flat/island/mountains
 * keep the bounded generator and full RLE saves.
 */
export function bootstrapWorld(meta: WorldMeta): BootstrappedWorld {
  const world = new World({ sizeX: meta.size, sizeY: CONFIG.world.sizeY, sizeZ: meta.size });
  const fallback: SpawnPoint = {
    x: meta.size / 2 + 0.5,
    y: 24,
    z: meta.size / 2 + 0.5,
    yaw: SPAWN_YAW_RADIANS,
  };
  if (meta.preset !== 'normal') {
    const generator = new TerrainGenerator({ seed: meta.seed, preset: meta.preset, size: meta.size });
    generator.generate(world);
    const point = generator.spawnPoint(world);
    return {
      world,
      logic: world,
      chunked: null,
      spawn: { x: point.x, y: point.y, z: point.z, yaw: point.yaw },
      windowOrigin: { x: 0, z: 0 },
    };
  }
  const chunked = new ChunkedWorld({ seed: meta.seed, preset: meta.preset });
  chunked.ensureChunksAround(0, 0, STREAM_CHUNK_RADIUS, INITIAL_CHUNK_LOAD_BUDGET);
  const spawn = findStreamingSpawn(chunked, fallback);
  const windowOrigin = windowOriginFor(spawn, meta.size);
  fillWindow(world, chunked, windowOrigin);
  return { world, logic: chunked, chunked, spawn, windowOrigin };
}
