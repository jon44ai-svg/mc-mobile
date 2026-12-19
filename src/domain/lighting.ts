/**
 * Dynamic block + sky lighting. Pure typed-array flood fill over a
 * voxel snapshot (see lighting-flood.ts); the caller passes a
 * per-block-id table, so no registry/DOM/Three import is needed.
 * Whole-world recompute is stateless (removing a torch relights
 * correctly by construction); lighting-relight.ts adds an exact
 * bounded-region recompute for edits/shifts at large window sizes.
 */

export const MAX_LIGHT = 15;

/** Horizontal neighbour offsets [dx, dz] for light propagation. */
export const HORIZONTAL_DIRECTIONS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export interface LightBlockInfo {
  readonly emissive: number;
  /** Attenuation entering the cell; 15 (opaque cube) blocks light. */
  readonly opacity: number;
}

/** Indexed by block id; index 0 (air) and unknown ids are undefined. */
export type LightTable = readonly (LightBlockInfo | undefined)[];

export interface LightTableSource {
  readonly emissive: number;
  readonly transparency: 'opaque' | 'cutout' | 'translucent' | 'invisible';
  readonly liquid: boolean;
  readonly cross: boolean;
  readonly shape?: string;
}

function opacityOf(def: LightTableSource): number {
  const shape = def.shape ?? (def.cross ? 'cross' : 'cube');
  if (def.transparency === 'opaque' && shape === 'cube') return MAX_LIGHT;
  if (def.liquid) return 2;
  if (def.transparency === 'cutout' && shape === 'cube') return 2;
  if (shape !== 'cube' && shape !== 'cross' && shape !== 'crop') return 1;
  return 0;
}

/** Only full opaque cubes fully block; partial shapes/leaves/liquids attenuate. */
export function buildLightTable(blocks: Readonly<Record<number, LightTableSource>>): LightTable {
  const table: (LightBlockInfo | undefined)[] = [];
  for (const [key, def] of Object.entries(blocks)) {
    const emissive = Number.isFinite(def.emissive) ? Math.min(MAX_LIGHT, Math.max(0, Math.floor(def.emissive))) : 0;
    table[Number(key)] = Object.freeze({ emissive, opacity: opacityOf(def) });
  }
  return Object.freeze(table);
}

export interface LightingInput {
  readonly data: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly table: LightTable;
}

export interface LightingResult {
  readonly block: Uint8Array;
  readonly sky: Uint8Array;
}

/** Brightness for a level 0-15; mesher kernel carries an identical curve. */
export const AMBIENT_FLOOR = 0.08;

export function lightBrightness(level: number): number {
  const t = Math.min(MAX_LIGHT, Math.max(0, level)) / MAX_LIGHT;
  return AMBIENT_FLOOR + (1 - AMBIENT_FLOOR) * Math.pow(t, 1.6);
}

export { computeLighting } from './lighting-flood';
export { relightColumns } from './lighting-relight';
export type { RelightRegion } from './lighting-relight';

export interface ChangedCell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Column mask (index z*sx+x) covering every column an edit can relight. */
export function editRelightColumns(
  dims: { readonly sx: number; readonly sz: number },
  edits: readonly { readonly x: number; readonly z: number }[],
): Uint8Array {
  const columns = new Uint8Array(dims.sx * dims.sz);
  for (const edit of edits) {
    for (let dz = -MAX_LIGHT; dz <= MAX_LIGHT; dz++) {
      const z = edit.z + dz;
      if (z < 0 || z >= dims.sz) continue;
      const reach = MAX_LIGHT - Math.abs(dz);
      columns.fill(
        1,
        z * dims.sx + Math.max(0, edit.x - reach),
        z * dims.sx + Math.min(dims.sx - 1, edit.x + reach) + 1,
      );
    }
  }
  return columns;
}

export function countColumns(columns: Uint8Array): number {
  let count = 0;
  for (const value of columns) count += value;
  return count;
}
