import { HORIZONTAL_DIRECTIONS, MAX_LIGHT } from './lighting';
import type { Region } from './lighting-relight';
import { canRaiseNeighbour } from './lighting-relight-frontier';

/** Region flood for bounded relight (see lighting-relight.ts). */

function enqueue(r: Region, idx: number): void {
  if (r.inQueue[idx] === 1) return;
  r.inQueue[idx] = 1;
  r.queue[r.tail] = idx;
  r.tail = r.tail + 1 === r.queue.length ? 0 : r.tail + 1;
  r.size++;
}

function trySpread(r: Region, light: Uint8Array): void {
  const step = r.step;
  const op = r.opacity[r.data[step.nIdx] ?? 0] ?? 0;
  const freeSkyStep = step.skyMode && step.downward && step.level === MAX_LIGHT && op === 0;
  const candidate = freeSkyStep ? MAX_LIGHT : step.level - Math.max(1, op);
  if (candidate > (light[step.nIdx] ?? 0)) {
    light[step.nIdx] = candidate;
    enqueue(r, step.nIdx);
  }
}

function spreadFrom(r: Region, light: Uint8Array, cell: { readonly idx: number; readonly skyMode: boolean }): void {
  const { idx, skyMode } = cell;
  const level = light[idx] ?? 0;
  if (level <= 1) return;
  const layer = r.sx * r.sz;
  const x = idx % r.sx;
  const z = Math.floor(idx / r.sx) % r.sz;
  const y = Math.floor(idx / layer);
  r.step.level = level;
  r.step.skyMode = skyMode;
  r.step.downward = false;
  for (const [dx, dz] of HORIZONTAL_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    if (nx < 0 || nx >= r.sx || nz < 0 || nz >= r.sz) continue;
    if (r.columns[nz * r.sx + nx] !== 1) continue;
    r.step.nIdx = idx + dz * r.sx + dx;
    trySpread(r, light);
  }
  if (y > 0) {
    r.step.nIdx = idx - layer;
    r.step.downward = true;
    trySpread(r, light);
    r.step.downward = false;
  }
  if (y < r.sy - 1) {
    r.step.nIdx = idx + layer;
    trySpread(r, light);
  }
}

function flood(r: Region, light: Uint8Array, skyMode: boolean): void {
  while (r.size > 0) {
    const idx = r.queue[r.head] ?? 0;
    r.inQueue[idx] = 0;
    r.head = r.head + 1 === r.queue.length ? 0 : r.head + 1;
    r.size--;
    spreadFrom(r, light, { idx, skyMode });
  }
  r.head = 0;
  r.tail = 0;
}

/** Fixed outside light shining into one region cell. */
function applyBoundaryEntries(
  r: Region,
  light: Uint8Array,
  entry: { readonly idx: number; readonly outside: readonly number[] },
): void {
  const { idx, outside } = entry;
  const attenuation = Math.max(1, r.opacity[r.data[idx] ?? 0] ?? 0);
  for (const offset of outside) {
    const candidate = (light[idx + offset] ?? 0) - attenuation;
    if (candidate > (light[idx] ?? 0)) light[idx] = candidate;
  }
}

function outsideOffsets(r: Region, column: number): number[] {
  const x = column % r.sx;
  const z = Math.floor(column / r.sx);
  const outside: number[] = [];
  if (x > 0 && r.columns[column - 1] !== 1) outside.push(-1);
  if (x < r.sx - 1 && r.columns[column + 1] !== 1) outside.push(1);
  if (z > 0 && r.columns[column - r.sx] !== 1) outside.push(-r.sx);
  if (z < r.sz - 1 && r.columns[column + r.sx] !== 1) outside.push(r.sx);
  return outside;
}

/** Seed one channel inside the region, add boundary entries, flood. */
export function relightChannel(
  r: Region,
  light: Uint8Array,
  channel: {
    readonly columnIndices: readonly number[];
    readonly seedColumns: () => void;
    readonly skyMode: boolean;
  },
): void {
  const { columnIndices, seedColumns, skyMode } = channel;
  const layer = r.sx * r.sz;
  seedColumns();
  const outsideByColumn = columnIndices.map((column) => outsideOffsets(r, column));
  // Boundary entries + frontier enqueue, y-major for cache locality
  // (only cells that can raise a neighbour; neighbour values seeded
  // but maybe not boundary-raised yet, so the filter over-enqueues).
  r.frontier.skyMode = skyMode;
  for (let y = 0; y < r.sy; y++) {
    const rowBase = y * layer;
    r.frontier.y = y;
    for (let i = 0; i < columnIndices.length; i++) {
      const column = columnIndices[i] ?? 0;
      const idx = rowBase + column;
      const outside = outsideByColumn[i] ?? [];
      if (outside.length > 0) applyBoundaryEntries(r, light, { idx, outside });
      const level = light[idx] ?? 0;
      if (level <= 1) continue;
      r.frontier.idx = idx;
      r.frontier.column = column;
      r.frontier.level = level;
      if (canRaiseNeighbour(r, light)) enqueue(r, idx);
    }
  }
  flood(r, light, skyMode);
}
