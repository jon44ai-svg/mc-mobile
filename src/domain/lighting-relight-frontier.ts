import { HORIZONTAL_DIRECTIONS, MAX_LIGHT } from './lighting';
import type { Region } from './lighting-relight';

/** Can this seeded cell raise an in-region neighbour? */
export function canRaiseNeighbour(
  r: Region,
  light: Uint8Array,
  cell: {
    readonly idx: number;
    readonly column: number;
    readonly y: number;
    readonly level: number;
    readonly skyMode: boolean;
  },
): boolean {
  const { idx, column, y, level, skyMode } = cell;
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
