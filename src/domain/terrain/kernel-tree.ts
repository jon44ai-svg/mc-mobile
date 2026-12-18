import { AIR, BLOCK } from '../../config/blocks';
import { SALT, hash2, hash3, saltedSeed } from './hash';
import type { Biome } from './kernel-height';

export type TreeKind = 'oak' | 'pine' | 'jungle' | 'acacia' | 'swamp';

/** Canopy layers as [dy from trunk top, radius]. */
export const CANOPY_LAYERS: Readonly<Record<TreeKind, readonly (readonly [number, number])[]>> = {
  pine: [
    [-4, 2],
    [-3, 1],
    [-2, 2],
    [-1, 1],
    [0, 1],
    [1, 0],
  ],
  jungle: [
    [-2, 3],
    [-1, 2],
    [0, 2],
    [1, 1],
  ],
  acacia: [
    [0, 3],
    [1, 2],
  ],
  swamp: [
    [-2, 2],
    [-1, 2],
    [0, 1],
  ],
  oak: [
    [-2, 2],
    [-1, 2],
    [0, 1],
    [1, 1],
  ],
};

export const treeLogId = (kind: TreeKind): number =>
  kind === 'jungle' ? BLOCK.jungleLog : kind === 'acacia' ? BLOCK.acaciaLog : BLOCK.log;
export const treeLeafId = (kind: TreeKind): number =>
  kind === 'jungle' ? BLOCK.jungleLeaves : kind === 'acacia' ? BLOCK.acaciaLeaves : BLOCK.leaves;

export const treeDensity = (biome: Biome): number =>
  biome === 'jungle'
    ? 0.85
    : biome === 'forest'
      ? 0.55
      : biome === 'swamp'
        ? 0.3
        : biome === 'savanna' || biome === 'snow'
          ? 0.22
          : biome === 'plains'
            ? 0.18
            : 0;

export const treeKindForBiome = (biome: Biome): TreeKind =>
  biome === 'jungle'
    ? 'jungle'
    : biome === 'savanna'
      ? 'acacia'
      : biome === 'swamp'
        ? 'swamp'
        : biome === 'snow'
          ? 'pine'
          : 'oak';

export interface TreeShape {
  readonly trunk: number;
  readonly branchDx: number;
}

export function treeShape(seed: number, x: number, z: number, kind: TreeKind): TreeShape {
  const roll = hash2(x, z, saltedSeed(seed, SALT.tree + 3));
  const trunk =
    kind === 'jungle'
      ? 7 + Math.floor(roll * 4)
      : kind === 'acacia'
        ? 5 + Math.floor(roll * 2)
        : kind === 'pine'
          ? 6 + Math.floor(roll * 3)
          : 4 + Math.floor(roll * 3);
  return { trunk, branchDx: kind === 'acacia' ? (roll < 0.5 ? 1 : -1) : 0 };
}

export type VoxelGet = (x: number, y: number, z: number) => number;
export type VoxelSet = (x: number, y: number, z: number, id: number) => void;

export interface TreeOrigin {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly kind: TreeKind;
  readonly trunk: number;
  readonly branchDx: number;
}

/** Stamp canopy (air-only) in world coords; `set` clips to its buffer. */
export function stampCanopy(seed: number, tree: TreeOrigin, get: VoxelGet, set: VoxelSet): void {
  const top = tree.groundY + tree.trunk;
  for (const [dy, radius] of CANOPY_LAYERS[tree.kind]) {
    const y = top + dy;
    for (let dx = -radius; dx <= radius; dx++)
      for (let dz = -radius; dz <= radius; dz++) {
        if (dx === 0 && dz === 0 && y <= top) continue;
        const corner = Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 0;
        if (corner && hash3(tree.x + dx, y, tree.z + dz, saltedSeed(seed, SALT.tree + 4)) < 0.6) continue;
        if (get(tree.x + dx, y, tree.z + dz) === AIR) set(tree.x + dx, y, tree.z + dz, treeLeafId(tree.kind));
      }
  }
}

export function stampTrunk(tree: TreeOrigin, get: VoxelGet, set: VoxelSet): void {
  const top = tree.groundY + tree.trunk;
  for (let y = tree.groundY + 1; y <= top; y++) set(tree.x, y, tree.z, treeLogId(tree.kind));
  if (tree.kind === 'acacia') {
    const current = get(tree.x + tree.branchDx, top - 1, tree.z);
    if (current === AIR || current === treeLeafId(tree.kind)) {
      set(tree.x + tree.branchDx, top - 1, tree.z, treeLogId(tree.kind));
    }
  }
}

/** Bounded-generator tree: canopy then trunk, skipped if it would clip the top. */
export function stampTree(
  seed: number,
  x: number,
  groundY: number,
  z: number,
  kind: TreeKind,
  sy: number,
  get: VoxelGet,
  set: VoxelSet,
): void {
  const shape = treeShape(seed, x, z, kind);
  if (groundY + shape.trunk + 2 >= sy) return;
  const tree: TreeOrigin = { x, z, groundY, kind, trunk: shape.trunk, branchDx: shape.branchDx };
  stampCanopy(seed, tree, get, set);
  stampTrunk(tree, get, set);
}
