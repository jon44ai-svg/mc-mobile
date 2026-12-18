import { AIR, BLOCK } from '../../config/blocks';
import type { ChunkBuffer } from './chunk-generator';
import { SALT, noise3, saltedSeed } from './hash';
import { oreCell } from './kernel-column';
import {
  CHUNK_WATER_LEVEL,
  CHUNK_X_BLOCKS as CHUNK_X,
  CHUNK_Y_BLOCKS as CHUNK_Y,
  CHUNK_Z_BLOCKS as CHUNK_Z,
} from './tuning';
import { CAVE_A_THRESHOLD, CAVE_B_THRESHOLD } from './tuning';

export function carveChunkCaves(buf: ChunkBuffer, seed: number, x0: number, z0: number): void {
  const caveA = saltedSeed(seed, SALT.caveA);
  const caveB = saltedSeed(seed, SALT.caveB);
  for (let lx = 0; lx < CHUNK_X; lx++)
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const h = buf.heights[lz * CHUNK_X + lx] ?? 0;
      if (h <= CHUNK_WATER_LEVEL) continue;
      const x = x0 + lx;
      const z = z0 + lz;
      for (let y = 2; y <= h - 3; y++) {
        const fade = Math.min(0.07, (h - y) * 0.004);
        if (
          noise3(x / 6, y / 6, z / 6, caveA) > CAVE_A_THRESHOLD - fade &&
          noise3(x / 3, (y * 1.6) / 3, z / 3, caveB) > CAVE_B_THRESHOLD - fade
        ) {
          const id = buf.get(x, y, z);
          if (id !== AIR && id !== BLOCK.bedrock) buf.set(x, y, z, AIR);
        }
      }
    }
}

export function placeChunkOres(buf: ChunkBuffer, seed: number, cx: number, cz: number, x0: number, z0: number): void {
  for (let cy = 1; cy * 2 < CHUNK_Y; cy++)
    for (let cellZ = 0; cellZ < CHUNK_Z / 2; cellZ++)
      for (let cellX = 0; cellX < CHUNK_X / 2; cellX++) {
        const cell = oreCell(seed, cx * (CHUNK_X / 2) + cellX, cy, cz * (CHUNK_Z / 2) + cellZ, CHUNK_Y);
        if (cell === null) continue;
        for (let y = cy * 2; y <= Math.min(cy * 2 + 1, cell.maxY); y++)
          for (let lz = cellZ * 2; lz <= cellZ * 2 + 1; lz++)
            for (let lx = cellX * 2; lx <= cellX * 2 + 1; lx++)
              if (buf.get(x0 + lx, y, z0 + lz) === BLOCK.stone) buf.set(x0 + lx, y, z0 + lz, cell.id);
      }
}
