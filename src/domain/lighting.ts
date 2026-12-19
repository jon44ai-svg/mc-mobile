/**
 * Dynamic block + sky lighting. Pure typed-array flood fill over a
 * voxel snapshot (see lighting-flood.ts); the caller passes a
 * per-block-id table, so no registry/DOM/Three import is needed.
 * Whole-world recompute is stateless (removing a torch relights
 * correctly by construction); lighting-relight.ts adds an exact
 * bounded-region recompute for edits/shifts at large window sizes.
 */

export const MAX_LIGHT = 15;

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
export { countColumns, editRelightColumns, relightColumns } from './lighting-relight';
export type { ChangedCell } from './lighting-relight';
