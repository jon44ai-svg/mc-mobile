import { MAX_LIGHT, type LightingInput, type LightingResult } from './lighting';
import { flattenLightTable } from './lighting-flood';
import { relightChannel, type Region } from './lighting-relight-flood';

/**
 * Bounded relight: recompute light exactly inside a set of full-height
 * columns, given light outside them is already correct for the current
 * data. Columns reseed from scratch (emissive cells, sky column
 * seeds) plus boundary entry candidates from the fixed outside
 * values, then flood within the region: the whole-window flood's
 * fixed point restricted to the region, byte-equal to computeLighting
 * wherever the outside-correct precondition holds.
 *
 * Preconditions: edits change light only within horizontal Manhattan
 * distance MAX_LIGHT of an edited column (horizontal steps attenuate
 * >= 1; the free sky step is vertical, hence full-height columns) —
 * editRelightColumns builds that region. A window shift keeps kept
 * interior columns correct; entering strip + MAX_LIGHT around it and
 * the leaving edge form the region.
 */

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

export interface RelightOptions {
  /** False skips snapshot/changed scan (window shift: strips remesh anyway). */
  readonly reportChanged?: boolean;
}

/**
 * Recompute block+sky light inside `columns` in place; returns cells
 * whose light changed. Caller guarantees outside light is correct.
 */
export function relightColumns(
  input: LightingInput,
  lighting: LightingResult,
  columns: Uint8Array,
  options: RelightOptions = {},
): ChangedCell[] {
  const { sx, sy, sz } = input;
  const columnIndices: number[] = [];
  for (let column = 0; column < columns.length; column++) if (columns[column] === 1) columnIndices.push(column);
  if (columnIndices.length === 0 || sx * sy * sz === 0) return [];
  const layer = sx * sz;
  const reportChanged = options.reportChanged !== false;
  const oldBlock = new Uint8Array(reportChanged ? columnIndices.length * sy : 0);
  const oldSky = new Uint8Array(reportChanged ? columnIndices.length * sy : 0);
  if (reportChanged) {
    columnIndices.forEach((column, i) => {
      for (let y = 0; y < sy; y++) {
        oldBlock[i * sy + y] = lighting.block[y * layer + column] ?? 0;
        oldSky[i * sy + y] = lighting.sky[y * layer + column] ?? 0;
      }
    });
  }
  const { emissive, opacity } = flattenLightTable(input.table);
  const region: Region = {
    data: input.data,
    opacity,
    columns,
    sx,
    sy,
    sz,
    queue: new Int32Array(Math.max(1, columnIndices.length * sy)),
    inQueue: new Uint8Array(sx * sy * sz),
    head: 0,
    tail: 0,
    size: 0,
  };
  relightChannel(
    region,
    lighting.block,
    columnIndices,
    (x, z) => {
      for (let y = 0; y < sy; y++) {
        const idx = y * layer + z * sx + x;
        lighting.block[idx] = emissive[input.data[idx] ?? 0] ?? 0;
      }
    },
    false,
  );
  relightChannel(
    region,
    lighting.sky,
    columnIndices,
    (x, z) => {
      let level = MAX_LIGHT;
      for (let y = sy - 1; y >= 0; y--) {
        const idx = y * layer + z * sx + x;
        const op = opacity[input.data[idx] ?? 0] ?? 0;
        if (op >= MAX_LIGHT) {
          lighting.sky[idx] = 0;
          level = 0;
        } else {
          level = Math.max(0, level - op);
          lighting.sky[idx] = level;
        }
      }
    },
    true,
  );
  const changed: ChangedCell[] = [];
  if (!reportChanged) return changed;
  columnIndices.forEach((column, i) => {
    for (let y = 0; y < sy; y++) {
      const idx = y * layer + column;
      if (lighting.block[idx] !== oldBlock[i * sy + y] || lighting.sky[idx] !== oldSky[i * sy + y]) {
        changed.push({ x: column % sx, y, z: Math.floor(column / sx) });
      }
    }
  });
  return changed;
}
