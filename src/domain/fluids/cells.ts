import { AIR, BLOCK, blockDef } from '../../config/blocks';
import type { BlockEntities } from '../block-entities';
import type { IBlockSink, IBlockSource, Vec3 } from '../contracts';

export type FluidKind = 'water' | 'lava';

export type FluidWorld = IBlockSource & IBlockSink;

export interface FluidCell extends Vec3 {
  readonly kind: FluidKind;
  readonly level: number;
  readonly source: boolean;
}

export interface FluidTickResult {
  readonly changed: readonly Vec3[];
  /** Cells actually processed this call (<= budget). */
  readonly processed: number;
  /** Cells still queued for later ticks. */
  readonly pending: number;
}

export const FLUID_SOURCE_LEVEL = 7;
/** Horizontal level loss per step: water spreads 7 cells, lava 3. */
export const FLUID_SPREAD_DECREMENT: Readonly<Record<FluidKind, number>> = Object.freeze({
  water: 1,
  lava: 2,
});
/** Seconds between simulation steps when driven via update(dt). */
export const FLUID_TICK_SECONDS = 0.2;
/** Default max cells processed per tick step. */
export const DEFAULT_FLUID_BUDGET = 512;
/** Lava advances one wavefront every this many steps. */
export const LAVA_TICK_DIVISOR = 3;
/** Cap on steps per update(dt) call; excess time is dropped, not banked. */
export const MAX_FLUID_STEPS_PER_UPDATE = 5;

export const FLUID_BLOCK: Readonly<Record<FluidKind, number>> = Object.freeze({
  water: BLOCK.water,
  lava: BLOCK.lava,
});

export function fluidKindOfBlock(blockId: number): FluidKind | null {
  if (blockId === BLOCK.water) return 'water';
  if (blockId === BLOCK.lava) return 'lava';
  return null;
}

/** Fluid state at a voxel, or null. No sidecar entry = implicit source. */
export function fluidAt(world: FluidWorld, entities: BlockEntities, x: number, y: number, z: number): FluidCell | null {
  if (!world.inBounds(x, y, z)) return null;
  const kind = fluidKindOfBlock(world.get(x, y, z));
  if (!kind) return null;
  const state = entities.get(x, y, z);
  if (state?.kind === 'fluid') {
    return state.source
      ? { x, y, z, kind, level: FLUID_SOURCE_LEVEL, source: true }
      : {
          x,
          y,
          z,
          kind,
          level: Number.isFinite(state.level) ? Math.max(0, Math.min(FLUID_SOURCE_LEVEL, Math.floor(state.level))) : 0,
          source: false,
        };
  }
  return { x, y, z, kind, level: FLUID_SOURCE_LEVEL, source: true };
}

/** Can fluid occupy this voxel (air / cross / open door / same-kind fluid)? */
export function isFluidReplaceable(
  world: FluidWorld,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
): boolean {
  if (!world.inBounds(x, y, z)) return false;
  const id = world.get(x, y, z);
  if (id === AIR) return true;
  const def = blockDef(id);
  if (!def || def.liquid) return false;
  if (!def.solid) return true;
  // Open doors/trapdoors/gates let fluid through; closed ones block.
  if (def.interact === 'door') {
    const state = entities.get(x, y, z);
    return state?.kind === 'openable' && state.open;
  }
  return false;
}

/** Support for infinite-source promotion: solid, world edge, or source below. */
export function isFluidSupport(
  world: FluidWorld,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  kind: FluidKind,
): boolean {
  if (!world.inBounds(x, y, z)) return true; // world floor supports
  const below = fluidAt(world, entities, x, y, z);
  if (below) return below.kind === kind && below.source;
  if (isFluidReplaceable(world, entities, x, y, z)) return false;
  const def = blockDef(world.get(x, y, z));
  return def !== undefined && def.solid;
}

/** /** */
export function fillBucket(
  world: FluidWorld,
  entities: BlockEntities,
  pos: Vec3,
): 'water-bucket' | 'lava-bucket' | null {
  if (![pos.x, pos.y, pos.z].every(Number.isInteger)) return null;
  const cell = fluidAt(world, entities, pos.x, pos.y, pos.z);
  if (!cell || !cell.source) return null;
  world.set(pos.x, pos.y, pos.z, AIR);
  entities.delete(pos.x, pos.y, pos.z);
  return cell.kind === 'water' ? 'water-bucket' : 'lava-bucket';
}

/** /** */
export function emptyBucket(world: FluidWorld, entities: BlockEntities, pos: Vec3, kind: FluidKind): boolean {
  const { x, y, z } = pos;
  if (![x, y, z].every(Number.isInteger) || !world.inBounds(x, y, z)) return false;
  const existing = fluidAt(world, entities, x, y, z);
  if (existing) {
    if (existing.kind !== kind || existing.source) return false;
  } else if (!isFluidReplaceable(world, entities, x, y, z)) {
    return false;
  }
  world.set(x, y, z, FLUID_BLOCK[kind]);
  entities.set(x, y, z, { kind: 'fluid', level: FLUID_SOURCE_LEVEL, source: true });
  return true;
}

/** Fixed neighbour order keeps propagation deterministic. */
export const FLUID_NEIGHBOURS: readonly Vec3[] = Object.freeze([
  { x: 0, y: -1, z: 0 },
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 1, z: 0 },
]);
export const FLUID_HORIZONTAL: readonly Vec3[] = Object.freeze(FLUID_NEIGHBOURS.slice(1, 5));

export const fluidCellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
