import { AIR, BLOCK } from '../../config/blocks';
import type { ChunkBuffer } from './chunk-generator';
import { Lattice3, SALT, saltedSeed } from './hash';
import { oreCell } from './kernel-column';
import {
  CAVE_A_THRESHOLD,
  CAVE_B_THRESHOLD,
  CHUNK_WATER_LEVEL,
  CHUNK_X_BLOCKS as CHUNK_X,
  CHUNK_Y_BLOCKS as CHUNK_Y,
  CHUNK_Z_BLOCKS as CHUNK_Z,
} from './tuning';

// Cave noise scales (blocks per lattice cell), shared with the bounded
// generator's carveCaves so both carve the same caves at a column.
const CAVE_A_SPACING = 6;
const CAVE_B_SPACING = 3;
const CAVE_B_Y_STRETCH = 1.6;
// Lattice windows cover the chunk plus the +1 interpolation cell.
const LATTICE_WINDOW_XZ = CHUNK_X + 8;

const localIndex = (lx: number, y: number, lz: number): number => (y * CHUNK_Z + lz) * CHUNK_X + lx;

/**
 * Carve caves below the surface (never draining water columns, never
 * breaching the bedrock floor). Direct buffer writes: at 96 blocks tall
 * the underground is ~3x the old 40-block volume, and per-voxel closure
 * get/set dominated chunk generation time.
 */
export function carveChunkCaves(buf: ChunkBuffer, seed: number, x0: number, z0: number): void {
  const caveA = new Lattice3({
    seed: saltedSeed(seed, SALT.caveA),
    spacing: CAVE_A_SPACING,
    sizeX: LATTICE_WINDOW_XZ,
    sizeY: CHUNK_Y,
    sizeZ: LATTICE_WINDOW_XZ,
    origin: { x: Math.floor(x0 / CAVE_A_SPACING), y: 0, z: Math.floor(z0 / CAVE_A_SPACING) },
  });
  const caveB = new Lattice3({
    seed: saltedSeed(seed, SALT.caveB),
    spacing: CAVE_B_SPACING,
    sizeX: LATTICE_WINDOW_XZ,
    sizeY: Math.ceil(CHUNK_Y * CAVE_B_Y_STRETCH),
    sizeZ: LATTICE_WINDOW_XZ,
    origin: { x: Math.floor(x0 / CAVE_B_SPACING), y: 0, z: Math.floor(z0 / CAVE_B_SPACING) },
  });
  const { data } = buf;
  for (let lx = 0; lx < CHUNK_X; lx++)
    for (let lz = 0; lz < CHUNK_Z; lz++) {
      const h = buf.heights[lz * CHUNK_X + lx] ?? 0;
      if (h <= CHUNK_WATER_LEVEL) continue;
      const x = x0 + lx;
      const z = z0 + lz;
      for (let y = 2; y <= h - 3; y++) {
        const fade = Math.min(0.07, (h - y) * 0.004);
        if (
          caveA.sample(x, y, z) > CAVE_A_THRESHOLD - fade &&
          caveB.sample(x, y * CAVE_B_Y_STRETCH, z) > CAVE_B_THRESHOLD - fade
        ) {
          const index = localIndex(lx, y, lz);
          const id = data[index] ?? AIR;
          if (id !== AIR && id !== BLOCK.bedrock) data[index] = AIR;
        }
      }
    }
}

export function placeChunkOres(buf: ChunkBuffer, seed: number, cx: number, cz: number): void {
  const { data } = buf;
  // Cells above the highest column hold no stone; rolling them is waste
  // (at 96 tall most of the column is sky above ~32-block terrain).
  let maxHeight = 0;
  for (const h of buf.heights) if (h > maxHeight) maxHeight = h;
  for (let cy = 1; cy * 2 <= maxHeight; cy++)
    for (let cellZ = 0; cellZ < CHUNK_Z / 2; cellZ++)
      for (let cellX = 0; cellX < CHUNK_X / 2; cellX++) {
        const cell = oreCell(seed, cx * (CHUNK_X / 2) + cellX, cy, cz * (CHUNK_Z / 2) + cellZ, CHUNK_Y);
        if (cell === null) continue;
        for (let y = cy * 2; y <= Math.min(cy * 2 + 1, cell.maxY); y++)
          for (let lz = cellZ * 2; lz <= cellZ * 2 + 1; lz++)
            for (let lx = cellX * 2; lx <= cellX * 2 + 1; lx++) {
              const index = localIndex(lx, y, lz);
              if (data[index] === BLOCK.stone) data[index] = cell.id;
            }
      }
}
