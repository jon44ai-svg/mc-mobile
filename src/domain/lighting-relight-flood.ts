import { MAX_LIGHT } from './lighting';

/** Region flood for bounded relight (see lighting-relight.ts). */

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

function enqueue(r: Region, idx: number): void {
  if (r.inQueue[idx] === 1) return;
  r.inQueue[idx] = 1;
  r.queue[r.tail] = idx;
  r.tail = r.tail + 1 === r.queue.length ? 0 : r.tail + 1;
  r.size++;
}

function trySpread(
  r: Region,
  light: Uint8Array,
  level: number,
  nIdx: number,
  downward: boolean,
  skyMode: boolean,
): void {
  const op = r.opacity[r.data[nIdx] ?? 0] ?? 0;
  const candidate = skyMode && downward && level === MAX_LIGHT && op === 0 ? MAX_LIGHT : level - Math.max(1, op);
  if (candidate > (light[nIdx] ?? 0)) {
    light[nIdx] = candidate;
    enqueue(r, nIdx);
  }
}

function flood(r: Region, light: Uint8Array, skyMode: boolean): void {
  const layer = r.sx * r.sz;
  while (r.size > 0) {
    const idx = r.queue[r.head] ?? 0;
    r.inQueue[idx] = 0;
    r.head = r.head + 1 === r.queue.length ? 0 : r.head + 1;
    r.size--;
    const level = light[idx] ?? 0;
    if (level <= 1) continue;
    const x = idx % r.sx;
    const z = Math.floor(idx / r.sx) % r.sz;
    const y = Math.floor(idx / layer);
    if (x > 0 && r.columns[z * r.sx + x - 1] === 1) trySpread(r, light, level, idx - 1, false, skyMode);
    if (x < r.sx - 1 && r.columns[z * r.sx + x + 1] === 1) trySpread(r, light, level, idx + 1, false, skyMode);
    if (z > 0 && r.columns[(z - 1) * r.sx + x] === 1) trySpread(r, light, level, idx - r.sx, false, skyMode);
    if (z < r.sz - 1 && r.columns[(z + 1) * r.sx + x] === 1) trySpread(r, light, level, idx + r.sx, false, skyMode);
    if (y > 0) trySpread(r, light, level, idx - layer, true, skyMode);
    if (y < r.sy - 1) trySpread(r, light, level, idx + layer, false, skyMode);
  }
  r.head = 0;
  r.tail = 0;
}

/** Seed one channel inside the region, add boundary entries, flood. */
export function relightChannel(
  r: Region,
  light: Uint8Array,
  columnIndices: readonly number[],
  seedColumn: (x: number, z: number) => void,
  skyMode: boolean,
): void {
  const layer = r.sx * r.sz;
  for (const column of columnIndices) seedColumn(column % r.sx, Math.floor(column / r.sx));
  for (const column of columnIndices) {
    const x = column % r.sx;
    const z = Math.floor(column / r.sx);
    const outside: number[] = [];
    if (x > 0 && r.columns[column - 1] !== 1) outside.push(-1);
    if (x < r.sx - 1 && r.columns[column + 1] !== 1) outside.push(1);
    if (z > 0 && r.columns[column - r.sx] !== 1) outside.push(-r.sx);
    if (z < r.sz - 1 && r.columns[column + r.sx] !== 1) outside.push(r.sx);
    // Boundary entries + frontier enqueue in one pass. Enqueue only
    // cells that can raise a neighbour: enqueueing every lit cell
    // (open sky is level 15) churns the queue for no change. Neighbour
    // values read here are seeded but maybe not yet boundary-raised,
    // i.e. darker-or-equal, so the filter only over-enqueues.
    for (let y = 0; y < r.sy; y++) {
      const idx = y * layer + column;
      if (outside.length > 0) {
        const attenuation = Math.max(1, r.opacity[r.data[idx] ?? 0] ?? 0);
        for (const offset of outside) {
          const candidate = (light[idx + offset] ?? 0) - attenuation;
          if (candidate > (light[idx] ?? 0)) light[idx] = candidate;
        }
      }
      const level = light[idx] ?? 0;
      if (level <= 1) continue;
      const threshold = level - 1;
      const darker =
        (x > 0 && r.columns[column - 1] === 1 && (light[idx - 1] ?? 0) < threshold) ||
        (x < r.sx - 1 && r.columns[column + 1] === 1 && (light[idx + 1] ?? 0) < threshold) ||
        (z > 0 && r.columns[column - r.sx] === 1 && (light[idx - r.sx] ?? 0) < threshold) ||
        (z < r.sz - 1 && r.columns[column + r.sx] === 1 && (light[idx + r.sx] ?? 0) < threshold) ||
        (y > 0 && (light[idx - layer] ?? 0) < threshold) ||
        (y < r.sy - 1 && (light[idx + layer] ?? 0) < threshold) ||
        // Free downward sky step can raise a level-14 cell below.
        (skyMode &&
          level === MAX_LIGHT &&
          y > 0 &&
          (r.opacity[r.data[idx - layer] ?? 0] ?? 0) === 0 &&
          (light[idx - layer] ?? 0) < MAX_LIGHT);
      if (darker) enqueue(r, idx);
    }
  }
  flood(r, light, skyMode);
}
