import {
  HORIZONTAL_DIRECTIONS,
  MAX_LIGHT,
  type ChangedCell,
  type LightingInput,
  type LightingResult,
} from './lighting';
import type { Region } from './lighting-relight';

/** Can this seeded cell raise an in-region neighbour? */
export function canRaiseNeighbour(r: Region, light: Uint8Array): boolean {
  const { idx, column, y, level, skyMode } = r.frontier;
  const layer = r.sx * r.sz;
  const threshold = level - 1;
  if (darkerHorizontalNeighbour(r, light, { idx, column, threshold })) return true;
  if (y > 0 && (light[idx - layer] ?? 0) < threshold) return true;
  if (y < r.sy - 1 && (light[idx + layer] ?? 0) < threshold) return true;
  return freeSkyStepRaises(r, light, { idx, y, level, skyMode });
}

function darkerHorizontalNeighbour(
  r: Region,
  light: Uint8Array,
  cell: { readonly idx: number; readonly column: number; readonly threshold: number },
): boolean {
  const x = cell.column % r.sx;
  const z = Math.floor(cell.column / r.sx);
  for (const [dx, dz] of HORIZONTAL_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    if (nx < 0 || nx >= r.sx || nz < 0 || nz >= r.sz) continue;
    if (r.columns[nz * r.sx + nx] !== 1) continue;
    if ((light[cell.idx + dz * r.sx + dx] ?? 0) < cell.threshold) return true;
  }
  return false;
}

/** Free downward sky step can raise a level-14 cell below. */
function freeSkyStepRaises(
  r: Region,
  light: Uint8Array,
  cell: { readonly idx: number; readonly y: number; readonly level: number; readonly skyMode: boolean },
): boolean {
  if (!cell.skyMode || cell.level !== MAX_LIGHT || cell.y === 0) return false;
  const below = cell.idx - r.sx * r.sz;
  return (r.opacity[r.data[below] ?? 0] ?? 0) === 0 && (light[below] ?? 0) < MAX_LIGHT;
}

export interface Snapshot {
  readonly block: Uint8Array;
  readonly sky: Uint8Array;
}

export function snapshotColumns(
  lighting: LightingResult,
  columnIndices: readonly number[],
  dims: LightingInput,
): Snapshot {
  const layer = dims.sx * dims.sz;
  const cols = columnIndices.length;
  const block = new Uint8Array(cols * dims.sy);
  const sky = new Uint8Array(cols * dims.sy);
  // Y-major: sequential rows, not column strides (cache-hostile).
  for (let y = 0; y < dims.sy; y++) {
    const rowBase = y * layer;
    for (let i = 0; i < cols; i++) {
      const column = columnIndices[i] ?? 0;
      block[y * cols + i] = lighting.block[rowBase + column] ?? 0;
      sky[y * cols + i] = lighting.sky[rowBase + column] ?? 0;
    }
  }
  return { block, sky };
}

export function changedCells(params: {
  readonly lighting: LightingResult;
  readonly old: Snapshot;
  readonly columnIndices: readonly number[];
  readonly dims: LightingInput;
}): ChangedCell[] {
  const { lighting, old, columnIndices, dims } = params;
  const layer = dims.sx * dims.sz;
  const cols = columnIndices.length;
  const changed: ChangedCell[] = [];
  for (let y = 0; y < dims.sy; y++) {
    const rowBase = y * layer;
    for (let i = 0; i < cols; i++) {
      const column = columnIndices[i] ?? 0;
      const idx = rowBase + column;
      if (lighting.block[idx] !== old.block[y * cols + i] || lighting.sky[idx] !== old.sky[y * cols + i]) {
        changed.push({ x: column % dims.sx, y, z: Math.floor(column / dims.sx) });
      }
    }
  }
  return changed;
}
