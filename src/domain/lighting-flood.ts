import { MAX_LIGHT, type LightingInput, type LightingResult, type LightTable } from './lighting';

/** BFS flood over a voxel snapshot; index `(y*sz+z)*sx+x`. */
interface Flood {
  readonly data: Uint8Array;
  readonly opacity: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly queue: Int32Array;
  readonly inQueue: Uint8Array;
  head: number;
  tail: number;
  size: number;
}

function enqueue(f: Flood, idx: number): void {
  if (f.inQueue[idx] === 1) return;
  f.inQueue[idx] = 1;
  f.queue[f.tail] = idx;
  f.tail = f.tail + 1 === f.queue.length ? 0 : f.tail + 1;
  f.size++;
}

function neighbour(f: Flood, idx: number, dir: number): number {
  const x = idx % f.sx;
  const z = Math.floor(idx / f.sx) % f.sz;
  const y = Math.floor(idx / (f.sx * f.sz));
  if (dir === 0) return x === 0 ? -1 : idx - 1;
  if (dir === 1) return x === f.sx - 1 ? -1 : idx + 1;
  if (dir === 2) return z === 0 ? -1 : idx - f.sx;
  if (dir === 3) return z === f.sz - 1 ? -1 : idx + f.sx;
  if (dir === 4) return y === 0 ? -1 : idx - f.sx * f.sz;
  return y === f.sy - 1 ? -1 : idx + f.sx * f.sz;
}

function spread(f: Flood, light: Uint8Array, idx: number, skyMode: boolean): void {
  const level = light[idx] ?? 0;
  if (level <= 1) return;
  for (let dir = 0; dir < 6; dir++) {
    const nIdx = neighbour(f, idx, dir);
    if (nIdx < 0) continue;
    const op = f.opacity[f.data[nIdx] ?? 0] ?? 0;
    const candidate = skyMode && dir === 4 && level === MAX_LIGHT && op === 0 ? MAX_LIGHT : level - Math.max(1, op);
    if (candidate > (light[nIdx] ?? 0)) {
      light[nIdx] = candidate;
      enqueue(f, nIdx);
    }
  }
}

function flood(f: Flood, light: Uint8Array, skyMode: boolean): void {
  // `size`, not head===tail, decides emptiness (full queue regression).
  while (f.size > 0) {
    const idx = f.queue[f.head] ?? 0;
    f.inQueue[idx] = 0;
    f.head = f.head + 1 === f.queue.length ? 0 : f.head + 1;
    f.size--;
    spread(f, light, idx, skyMode);
  }
  f.head = 0;
  f.tail = 0;
}

function seedBlockLight(f: Flood, block: Uint8Array, emissive: Uint8Array): void {
  for (let idx = 0; idx < block.length; idx++) {
    const e = emissive[f.data[idx] ?? 0] ?? 0;
    if (e > 0) {
      block[idx] = e;
      enqueue(f, idx);
    }
  }
}

function seedSkyColumns(f: Flood, sky: Uint8Array): void {
  for (let z = 0; z < f.sz; z++) {
    for (let x = 0; x < f.sx; x++) {
      let level = MAX_LIGHT;
      for (let y = f.sy - 1; y >= 0; y--) {
        const idx = y * f.sx * f.sz + z * f.sx + x;
        const op = f.opacity[f.data[idx] ?? 0] ?? 0;
        if (op >= MAX_LIGHT) {
          sky[idx] = 0;
          level = 0;
        } else {
          level = Math.max(0, level - op);
          sky[idx] = level;
        }
      }
    }
  }
}

function hasDarkerNeighbour(f: Flood, sky: Uint8Array, idx: number, level: number): boolean {
  for (let dir = 0; dir < 6; dir++) {
    const nIdx = neighbour(f, idx, dir);
    if (nIdx >= 0 && (sky[nIdx] ?? 0) < level - 1) return true;
  }
  return false;
}

function seedSkyBoundary(f: Flood, sky: Uint8Array): void {
  for (let idx = 0; idx < sky.length; idx++) {
    const level = sky[idx] ?? 0;
    if (level > 1 && hasDarkerNeighbour(f, sky, idx, level)) enqueue(f, idx);
  }
}

const clampLight = (v: number): number => Math.min(MAX_LIGHT, Math.max(0, Math.floor(v) || 0));

export function flattenLightTable(table: LightTable): { emissive: Uint8Array; opacity: Uint8Array } {
  const emissive = new Uint8Array(256);
  const opacity = new Uint8Array(256);
  for (let id = 0; id < table.length && id < 256; id++) {
    const info = table[id];
    if (info === undefined) continue;
    emissive[id] = clampLight(info.emissive);
    opacity[id] = clampLight(info.opacity);
  }
  return { emissive, opacity };
}

export function computeLighting(input: LightingInput): LightingResult {
  const sx = Math.max(0, Math.floor(input.sx) || 0);
  const sy = Math.max(0, Math.floor(input.sy) || 0);
  const sz = Math.max(0, Math.floor(input.sz) || 0);
  const n = sx * sy * sz;
  const block = new Uint8Array(n);
  const sky = new Uint8Array(n);
  if (n === 0 || input.data.length < n) return { block, sky };
  const { emissive, opacity } = flattenLightTable(input.table);
  const f: Flood = {
    data: input.data,
    opacity,
    sx,
    sy,
    sz,
    queue: new Int32Array(n),
    inQueue: new Uint8Array(n),
    head: 0,
    tail: 0,
    size: 0,
  };
  seedBlockLight(f, block, emissive);
  flood(f, block, false);
  seedSkyColumns(f, sky);
  seedSkyBoundary(f, sky);
  flood(f, sky, true);
  return { block, sky };
}
