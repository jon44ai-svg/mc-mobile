import type { MeshBuffers } from './mesher-tiles';

/** Growable typed-array quad sink; explicit state, no allocation churn. */
export interface QuadSink {
  positions: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  verts: number;
  indexCount: number;
  quadCount: number;
}

export function createQuadSink(): QuadSink {
  return {
    positions: new Float32Array(1024 * 3),
    uvs: new Float32Array(1024 * 2),
    colors: new Float32Array(1024 * 3),
    indices: new Uint32Array(1024 * 6),
    verts: 0,
    indexCount: 0,
    quadCount: 0,
  };
}

function growFloat(arr: Float32Array, length: number): Float32Array {
  const next = new Float32Array(length);
  next.set(arr);
  return next;
}

function growUint(arr: Uint32Array, length: number): Uint32Array {
  const next = new Uint32Array(length);
  next.set(arr);
  return next;
}

function ensureVerts(sink: QuadSink, extra: number): void {
  if (sink.verts + extra <= sink.positions.length / 3) return;
  let cap = sink.positions.length / 3;
  while (cap < sink.verts + extra) cap *= 2;
  sink.positions = growFloat(sink.positions, cap * 3);
  sink.uvs = growFloat(sink.uvs, cap * 2);
  sink.colors = growFloat(sink.colors, cap * 3);
  sink.indices = growUint(sink.indices, cap * 6);
}

/**
 * Append one quad. `verts` is 4 corners x (x,y,z,u,v,brightness);
 * `flip` swaps the triangulation diagonal (AO interpolation).
 */
export function pushQuad(sink: QuadSink, verts: readonly number[], flip: boolean): void {
  ensureVerts(sink, 4);
  const base = sink.verts;
  for (let i = 0; i < 4; i++) {
    const o = i * 6;
    const p = (base + i) * 3;
    sink.positions[p] = verts[o] ?? 0;
    sink.positions[p + 1] = verts[o + 1] ?? 0;
    sink.positions[p + 2] = verts[o + 2] ?? 0;
    sink.colors[p] = verts[o + 5] ?? 1;
    sink.colors[p + 1] = verts[o + 5] ?? 1;
    sink.colors[p + 2] = verts[o + 5] ?? 1;
    const t = (base + i) * 2;
    sink.uvs[t] = verts[o + 3] ?? 0;
    sink.uvs[t + 1] = verts[o + 4] ?? 0;
  }
  const idx = sink.indexCount;
  const order = flip ? [0, 1, 3, 0, 3, 2] : [0, 1, 2, 2, 1, 3];
  for (let i = 0; i < 6; i++) sink.indices[idx + i] = base + (order[i] ?? 0);
  sink.verts += 4;
  sink.indexCount += 6;
  sink.quadCount++;
}

export function finishSink(sink: QuadSink): MeshBuffers {
  return {
    positions: sink.positions.slice(0, sink.verts * 3),
    uvs: sink.uvs.slice(0, sink.verts * 2),
    colors: sink.colors.slice(0, sink.verts * 3),
    indices: sink.indices.slice(0, sink.indexCount),
    quadCount: sink.quadCount,
  };
}
