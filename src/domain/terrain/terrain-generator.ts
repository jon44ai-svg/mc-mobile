import { WATER_LEVEL } from '../../config/config';
import type { IBlockSink, IBlockSource, IWorldDimensions, IWorldGenerator } from '../contracts';
import { generateBounded } from './bounded-generate';
import { heightParams, type Dims, type TerrainState } from './context';
import { noise2 } from './hash';
import { biomeKernel, clamp, heightKernel, type Biome, type TerrainPreset } from './kernel-height';
import { findSpawn, type SpawnPoint } from './spawn';

export type { Biome, TerrainPreset } from './kernel-height';
export type { SpawnPoint } from './spawn';
export { minimumDiamondOre } from './underground';

/** Bump when generated output changes (determinism is a save-format feature). */
export const GEN_VERSION = 3;
export const DEFAULT_WATER_LEVEL = WATER_LEVEL;

export interface TerrainOptions {
  readonly seed: number;
  readonly preset?: TerrainPreset;
  readonly waterLevel?: number;
  readonly size?: number;
}

function createState(seedOrOptions: number | TerrainOptions): TerrainState {
  const options: TerrainOptions = typeof seedOrOptions === 'number' ? { seed: seedOrOptions } : seedOrOptions;
  const { waterLevel, size } = options;
  return {
    seed: Number.isFinite(options.seed) ? options.seed | 0 : 0,
    preset:
      options.preset === 'flat' || options.preset === 'island' || options.preset === 'mountains'
        ? options.preset
        : 'normal',
    waterLevel:
      waterLevel !== undefined && Number.isFinite(waterLevel)
        ? clamp(Math.floor(waterLevel), 1, 32)
        : DEFAULT_WATER_LEVEL,
    sizeHint: size !== undefined && Number.isFinite(size) && size > 0 ? Math.floor(size) : 48,
    lastDims: null,
  };
}

/** Deterministic bounded worldgen; pipeline stages in sibling modules. */
export class TerrainGenerator implements IWorldGenerator {
  readonly #state: TerrainState;

  constructor(seedOrOptions: number | TerrainOptions) {
    this.#state = createState(seedOrOptions);
  }

  get seed(): number {
    return this.#state.seed;
  }
  get preset(): TerrainPreset {
    return this.#state.preset;
  }
  get waterLevel(): number {
    return this.#state.waterLevel;
  }

  noise2(x: number, z: number): number {
    return noise2(x, z, this.#state.seed);
  }

  #dimsFor(maxY: number, sizeX?: number, sizeZ?: number): Dims {
    return {
      sx: sizeX ?? this.#state.lastDims?.sx ?? this.#state.sizeHint,
      sy: maxY,
      sz: sizeZ ?? this.#state.lastDims?.sz ?? this.#state.sizeHint,
    };
  }

  heightAt(x: number, z: number, maxY = 40, sizeX?: number, sizeZ?: number): number {
    return heightKernel(heightParams(this.#state, this.#dimsFor(maxY, sizeX, sizeZ)), x, z);
  }

  biomeAt(x: number, z: number, maxY = 40, sizeX?: number, sizeZ?: number): Biome {
    const params = heightParams(this.#state, this.#dimsFor(maxY, sizeX, sizeZ));
    return biomeKernel(params, x, z, heightKernel(params, x, z));
  }

  spawnPoint(world: IBlockSource & IWorldDimensions): SpawnPoint {
    return findSpawn((x, y, z) => world.get(x, y, z), world, this.#state.waterLevel);
  }

  generate(world: IBlockSink & IWorldDimensions): void {
    generateBounded(this.#state, world);
  }
}

export function findSpawnPoint(world: IBlockSource & IWorldDimensions, waterLevel = DEFAULT_WATER_LEVEL): SpawnPoint {
  return findSpawn((x, y, z) => world.get(x, y, z), world, waterLevel);
}
