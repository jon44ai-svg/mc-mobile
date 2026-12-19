import { WORLD_HEIGHT } from '../../config/config';
import { SALT, hash2, saltedSeed } from './hash';
import {
  biomeKernel,
  climateAt,
  heightKernel,
  type Climate,
  type HeightParams,
  type TerrainPreset,
} from './kernel-height';
import { stampCanopy, stampTrunk, treeDensity, treeKindForBiome, treeShape, type TreeOrigin } from './kernel-tree';
import { TREE_MAX_ABOVE_WATER_BLOCKS } from './tuning';

export const TREE_CANOPY_RADIUS = 3;
export const CHUNK_Y = WORLD_HEIGHT;

const normalisePreset = (preset: TerrainPreset): TerrainPreset =>
  preset === 'flat' || preset === 'mountains' ? preset : 'normal';

export const chunkParams = (seed: number, preset: TerrainPreset, waterLevel: number): HeightParams => ({
  seed,
  preset: normalisePreset(preset),
  waterLevel,
  cap: CHUNK_Y - 8,
});

function originAt(
  params: HeightParams,
  x: number,
  z: number,
  densityRoll: number,
  scratch: Climate,
): TreeOrigin | null {
  const flat = params.preset === 'flat';
  const climate = flat ? undefined : climateAt(params.seed, x, z, scratch);
  const h = heightKernel(params, x, z, climate);
  const biome = biomeKernel(params, x, z, h, climate);
  const density = flat ? 0.18 : treeDensity(biome);
  if (density === 0 || densityRoll >= density) return null;
  if (h <= params.waterLevel + 1) return null;
  const savannaSand = biome === 'savanna' && hash2(x, z, saltedSeed(params.seed, SALT.decor + 11)) < 0.35;
  const surfaceOk =
    biome === 'snow' || biome === 'swamp' || savannaSand || h < params.waterLevel + TREE_MAX_ABOVE_WATER_BLOCKS;
  if (!surfaceOk) return null;
  const maxSlope = biome === 'jungle' ? 2 : 1;
  for (const [nx, nz] of [
    [x + 1, z],
    [x - 1, z],
    [x, z + 1],
    [x, z - 1],
  ] as const)
    if (Math.abs(heightKernel(params, nx, nz) - h) > maxSlope) return null;
  const kind = treeKindForBiome(biome);
  const shape = treeShape(params.seed, x, z, kind);
  if (h + shape.trunk + 2 >= CHUNK_Y) return null;
  return { x, z, groundY: h, kind, trunk: shape.trunk, branchDx: shape.branchDx };
}

/** Origins on the jittered 4x4 world grid whose canopy can touch the rect. */
export function treeOriginsNear(params: HeightParams, x0: number, z0: number, x1: number, z1: number): TreeOrigin[] {
  const treeSeed = saltedSeed(params.seed, SALT.tree);
  const origins: TreeOrigin[] = [];
  const scratch: Climate = { temp: 0, moist: 0 };
  const maxDensity = params.preset === 'flat' ? 0.18 : 0.85;
  for (
    let cellX = Math.floor((x0 - TREE_CANOPY_RADIUS) / 4);
    cellX <= Math.floor((x1 + TREE_CANOPY_RADIUS) / 4);
    cellX++
  )
    for (
      let cellZ = Math.floor((z0 - TREE_CANOPY_RADIUS) / 4);
      cellZ <= Math.floor((z1 + TREE_CANOPY_RADIUS) / 4);
      cellZ++
    ) {
      const x = cellX * 4 + Math.floor(hash2(cellX, cellZ, treeSeed) * 4);
      const z = cellZ * 4 + Math.floor(hash2(cellX, cellZ, treeSeed + 1) * 4);
      const densityRoll = hash2(x, z, treeSeed + 2);
      if (densityRoll >= maxDensity) continue;
      const origin = originAt(params, x, z, densityRoll, scratch);
      if (origin !== null) origins.push(origin);
    }
  return origins;
}

/** Canopies first, then trunks/branches: border-consistent stamping. */
export function stampChunkTrees(
  seed: number,
  origins: readonly TreeOrigin[],
  get: (x: number, y: number, z: number) => number,
  set: (x: number, y: number, z: number, id: number) => void,
): void {
  for (const tree of origins) stampCanopy(seed, tree, get, set);
  for (const tree of origins) stampTrunk(tree, get, set);
}
