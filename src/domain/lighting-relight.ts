import { MAX_LIGHT, type ChangedCell, type LightingInput, type LightingResult } from './lighting';
import { flattenLightTable } from './lighting-flood';
import { relightChannel } from './lighting-relight-flood';
import { changedCells, snapshotColumns } from './lighting-relight-frontier';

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
  /** Reused hot-path scratch (one flood at a time; no per-cell allocs). */
  readonly step: { level: number; nIdx: number; downward: boolean; skyMode: boolean };
  readonly frontier: { idx: number; column: number; y: number; level: number; skyMode: boolean };
  head: number;
  tail: number;
  size: number;
}

export interface RelightRegion {
  readonly columns: Uint8Array;
  /** False skips snapshot/changed scan (window shift: strips remesh anyway). */
  readonly reportChanged?: boolean;
}

function seedBlockColumns(params: {
  readonly input: LightingInput;
  readonly lighting: LightingResult;
  readonly emissive: Uint8Array;
  readonly columnIndices: readonly number[];
}): void {
  const { input, lighting, emissive, columnIndices } = params;
  const layer = input.sx * input.sz;
  for (let y = 0; y < input.sy; y++) {
    const rowBase = y * layer;
    for (const column of columnIndices) {
      const idx = rowBase + column;
      lighting.block[idx] = emissive[input.data[idx] ?? 0] ?? 0;
    }
  }
}

function seedSkyColumns(params: {
  readonly input: LightingInput;
  readonly lighting: LightingResult;
  readonly opacity: Uint8Array;
  readonly columnIndices: readonly number[];
}): void {
  const { input, lighting, opacity, columnIndices } = params;
  const layer = input.sx * input.sz;
  const levels = new Uint8Array(columnIndices.length).fill(MAX_LIGHT);
  for (let y = input.sy - 1; y >= 0; y--) {
    const rowBase = y * layer;
    for (let i = 0; i < columnIndices.length; i++) {
      const idx = rowBase + (columnIndices[i] ?? 0);
      const op = opacity[input.data[idx] ?? 0] ?? 0;
      if (op >= MAX_LIGHT) {
        lighting.sky[idx] = 0;
        levels[i] = 0;
      } else {
        const level = Math.max(0, (levels[i] ?? 0) - op);
        levels[i] = level;
        lighting.sky[idx] = level;
      }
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
    step: { level: 0, nIdx: 0, downward: false, skyMode: false },
    frontier: { idx: 0, column: 0, y: 0, level: 0, skyMode: false },
    head: 0,
    tail: 0,
    size: 0,
  };
  relightChannel(floodRegion, lighting.block, {
    columnIndices,
    skyMode: false,
    seedColumns: () => seedBlockColumns({ input, lighting, emissive, columnIndices }),
  });
  relightChannel(floodRegion, lighting.sky, {
    columnIndices,
    skyMode: true,
    seedColumns: () => seedSkyColumns({ input, lighting, opacity, columnIndices }),
  });
  return old === null ? [] : changedCells({ lighting, old, columnIndices, dims: input });
}
