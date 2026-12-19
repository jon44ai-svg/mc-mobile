import { MAX_LIGHT, type ChangedCell, type LightingInput, type LightingResult } from './lighting';
import { flattenLightTable } from './lighting-flood';
import { relightChannel } from './lighting-relight-flood';

/**
 * Bounded relight: recompute light exactly inside full-height
 * columns, given light outside them is already correct. Columns
 * reseed (emissive, sky seeds) plus boundary entries from fixed
 * outside values, then flood within the region: byte-equal to
 * computeLighting wherever the precondition holds. Edits change
 * light only within horizontal Manhattan distance MAX_LIGHT of an
 * edited column; shifts invalidate strips (chunk-lighting.ts).
 */

export interface Region {
  readonly data: Uint8Array;
  readonly opacity: Uint8Array;
  readonly columns: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly queue: Int32Array;
  readonly inQueue: Uint8Array;
  head: number;
  tail: number;
  size: number;
}

export interface RelightRegion {
  readonly columns: Uint8Array;
  /** False skips snapshot/changed scan (window shift: strips remesh anyway). */
  readonly reportChanged?: boolean;
}

interface Snapshot {
  readonly block: Uint8Array;
  readonly sky: Uint8Array;
}

function snapshotColumns(lighting: LightingResult, columnIndices: readonly number[], dims: LightingInput): Snapshot {
  const layer = dims.sx * dims.sz;
  const block = new Uint8Array(columnIndices.length * dims.sy);
  const sky = new Uint8Array(columnIndices.length * dims.sy);
  columnIndices.forEach((column, i) => {
    for (let y = 0; y < dims.sy; y++) {
      block[i * dims.sy + y] = lighting.block[y * layer + column] ?? 0;
      sky[i * dims.sy + y] = lighting.sky[y * layer + column] ?? 0;
    }
  });
  return { block, sky };
}

function changedCells(params: {
  readonly lighting: LightingResult;
  readonly old: Snapshot;
  readonly columnIndices: readonly number[];
  readonly dims: LightingInput;
}): ChangedCell[] {
  const { lighting, old, columnIndices, dims } = params;
  const layer = dims.sx * dims.sz;
  const changed: ChangedCell[] = [];
  columnIndices.forEach((column, i) => {
    for (let y = 0; y < dims.sy; y++) {
      const idx = y * layer + column;
      if (lighting.block[idx] !== old.block[i * dims.sy + y] || lighting.sky[idx] !== old.sky[i * dims.sy + y]) {
        changed.push({ x: column % dims.sx, y, z: Math.floor(column / dims.sx) });
      }
    }
  });
  return changed;
}

function seedBlockColumn(params: {
  readonly input: LightingInput;
  readonly lighting: LightingResult;
  readonly emissive: Uint8Array;
  readonly x: number;
  readonly z: number;
}): void {
  const { input, lighting, emissive, x, z } = params;
  const layer = input.sx * input.sz;
  for (let y = 0; y < input.sy; y++) {
    const idx = y * layer + z * input.sx + x;
    lighting.block[idx] = emissive[input.data[idx] ?? 0] ?? 0;
  }
}

function seedSkyColumn(params: {
  readonly input: LightingInput;
  readonly lighting: LightingResult;
  readonly opacity: Uint8Array;
  readonly x: number;
  readonly z: number;
}): void {
  const { input, lighting, opacity, x, z } = params;
  const layer = input.sx * input.sz;
  let level = MAX_LIGHT;
  for (let y = input.sy - 1; y >= 0; y--) {
    const idx = y * layer + z * input.sx + x;
    const op = opacity[input.data[idx] ?? 0] ?? 0;
    if (op >= MAX_LIGHT) {
      lighting.sky[idx] = 0;
      level = 0;
    } else {
      level = Math.max(0, level - op);
      lighting.sky[idx] = level;
    }
  }
}

/**
 * Recompute block+sky light inside the region columns in place;
 * returns cells whose light changed. Caller guarantees outside
 * light is correct for the current data.
 */
export function relightColumns(input: LightingInput, lighting: LightingResult, region: RelightRegion): ChangedCell[] {
  const { sx, sy, sz } = input;
  const columnIndices: number[] = [];
  for (let column = 0; column < region.columns.length; column++) {
    if (region.columns[column] === 1) columnIndices.push(column);
  }
  if (columnIndices.length === 0 || sx * sy * sz === 0) return [];
  const reportChanged = region.reportChanged !== false;
  const old = reportChanged ? snapshotColumns(lighting, columnIndices, input) : null;
  const { emissive, opacity } = flattenLightTable(input.table);
  const floodRegion: Region = {
    data: input.data,
    opacity,
    columns: region.columns,
    sx,
    sy,
    sz,
    queue: new Int32Array(Math.max(1, columnIndices.length * sy)),
    inQueue: new Uint8Array(sx * sy * sz),
    head: 0,
    tail: 0,
    size: 0,
  };
  relightChannel(floodRegion, lighting.block, {
    columnIndices,
    skyMode: false,
    seedColumn: (x, z) => seedBlockColumn({ input, lighting, emissive, x, z }),
  });
  relightChannel(floodRegion, lighting.sky, {
    columnIndices,
    skyMode: true,
    seedColumn: (x, z) => seedSkyColumn({ input, lighting, opacity, x, z }),
  });
  return old === null ? [] : changedCells({ lighting, old, columnIndices, dims: input });
}
