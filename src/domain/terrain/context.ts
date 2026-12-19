import type { Biome, HeightParams, TerrainPreset } from './kernel-height';
import type { VoxelGet, VoxelSet } from './kernel-tree';

export interface Dims {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

/** Bounded-generation state passed to pipeline stages (no class state). */
export interface GenContext {
  readonly seed: number;
  readonly preset: TerrainPreset;
  readonly waterLevel: number;
  readonly dims: Dims;
  readonly heights: Int16Array;
  readonly biomes: Biome[];
  /** Voxel buffer, index (y * sz + z) * sx + x; get/set wrap it. */
  readonly data: Uint8Array;
  readonly get: VoxelGet;
  readonly set: VoxelSet;
}

export const heightAtColumn = (ctx: GenContext, x: number, z: number): number => ctx.heights[z * ctx.dims.sx + x] ?? 0;

export interface TerrainState {
  readonly seed: number;
  readonly preset: TerrainPreset;
  readonly waterLevel: number;
  readonly sizeHint: number;
  lastDims: Dims | null;
}

export function heightParams(s: TerrainState, dims: Dims): HeightParams {
  return {
    seed: s.seed,
    preset: s.preset,
    waterLevel: s.waterLevel,
    cap: Math.max(4, dims.sy - 8),
    ...(s.preset === 'island' ? { island: { sx: dims.sx, sz: dims.sz } } : {}),
  };
}
