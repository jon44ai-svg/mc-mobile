import { createQuadSink } from './mesher-quad-sink';
import type { QuadSink } from './mesher-quad-sink';
import { LIGHT_CURVE, SHAPE_CODE, SHAPE_CUBE } from './mesher-shapes';
import { ATLAS_COLS, ATLAS_ROWS, TRANSPARENCY, tileUvRect } from './mesher-tiles';
import type { MeshChunkInput } from './mesher-tiles';

/**
 * Per-call meshing state, flattened to typed arrays so the inner loop
 * does no object lookups or allocations (bench-measured hot path).
 * Explicit state passed to pure emit functions; no class, no `this`.
 */
export interface MeshContext {
  readonly data: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly x0: number;
  readonly y0: number;
  readonly z0: number;
  readonly x1: number;
  readonly y1: number;
  readonly z1: number;
  readonly strideZ: number;
  readonly strideY: number;
  readonly transparency: Uint8Array;
  readonly tileTop: Uint8Array;
  readonly tileSide: Uint8Array;
  readonly tileBottom: Uint8Array;
  readonly emissive: Uint8Array;
  readonly shapeCode: Uint8Array;
  /** bit0 liquid, bit1 cross, bit2 known */
  readonly flags: Uint8Array;
  readonly blockLight: Uint8Array | undefined;
  readonly skyLight: Uint8Array | undefined;
  readonly hasLight: boolean;
  /** [u0, v0, u1, v1] x 256 tiles. */
  readonly uvRects: Float32Array;
  readonly opaque: QuadSink;
  readonly translucent: QuadSink;
  /** Scratch quad vertices, reused by every emit. */
  readonly verts: number[];
  readonly aoLevels: number[];
}

const clampTile = (t: number): number =>
  Number.isFinite(t) ? Math.min(ATLAS_COLS * ATLAS_ROWS - 1, Math.max(0, Math.floor(t))) : 0;

export function prepareMeshContext(input: MeshChunkInput): MeshContext {
  const sx = Math.max(0, Math.floor(input.sx) || 0);
  const sy = Math.max(0, Math.floor(input.sy) || 0);
  const sz = Math.max(0, Math.floor(input.sz) || 0);
  const originX = Math.floor(input.originX) || 0;
  const originY = Math.floor(input.originY) || 0;
  const originZ = Math.floor(input.originZ) || 0;
  const sizeX = Math.max(0, Math.floor(input.sizeX) || 0);
  const sizeY = Math.max(0, Math.floor(input.sizeY) || 0);
  const sizeZ = Math.max(0, Math.floor(input.sizeZ) || 0);

  const transparency = new Uint8Array(256);
  const tileTop = new Uint8Array(256);
  const tileSide = new Uint8Array(256);
  const tileBottom = new Uint8Array(256);
  const emissive = new Uint8Array(256);
  const shapeCode = new Uint8Array(256);
  const flags = new Uint8Array(256);
  for (let id = 0; id < input.table.length && id < 256; id++) {
    const info = input.table[id];
    if (info === undefined) continue;
    transparency[id] = info.transparency;
    tileTop[id] = clampTile(info.tileTop);
    tileSide[id] = clampTile(info.tileSide);
    tileBottom[id] = clampTile(info.tileBottom);
    emissive[id] = Number.isFinite(info.emissive) ? Math.min(15, Math.max(0, info.emissive)) : 0;
    flags[id] = 4 | (info.liquid ? 1 : 0) | (info.cross ? 2 : 0);
    shapeCode[id] = SHAPE_CODE[info.shape] ?? SHAPE_CUBE;
  }

  // Light channels honoured only when sized for this world.
  const voxelCount = sx * sy * sz;
  const blockLight =
    input.blockLight !== undefined && input.blockLight.length >= voxelCount ? input.blockLight : undefined;
  const skyLight = input.skyLight !== undefined && input.skyLight.length >= voxelCount ? input.skyLight : undefined;

  const uvRects = new Float32Array(256 * 4);
  for (let t = 0; t < 256; t++) {
    const r = tileUvRect(t);
    uvRects[t * 4] = r.u0;
    uvRects[t * 4 + 1] = r.v0;
    uvRects[t * 4 + 2] = r.u1;
    uvRects[t * 4 + 3] = r.v1;
  }

  return {
    data: input.data,
    sx,
    sy,
    sz,
    originX,
    originY,
    originZ,
    x0: Math.max(0, originX),
    y0: Math.max(0, originY),
    z0: Math.max(0, originZ),
    x1: Math.min(sx, originX + sizeX),
    y1: Math.min(sy, originY + sizeY),
    z1: Math.min(sz, originZ + sizeZ),
    strideZ: sx,
    strideY: sz * sx,
    transparency,
    tileTop,
    tileSide,
    tileBottom,
    emissive,
    shapeCode,
    flags,
    blockLight,
    skyLight,
    hasLight: blockLight !== undefined || skyLight !== undefined,
    uvRects,
    opaque: createQuadSink(),
    translucent: createQuadSink(),
    verts: Array.from({ length: 24 }, () => 0),
    aoLevels: [3, 3, 3, 3],
  };
}

export function idAt(ctx: MeshContext, x: number, y: number, z: number): number {
  if (x < 0 || x >= ctx.sx || y < 0 || y >= ctx.sy || z < 0 || z >= ctx.sz) return 0;
  return ctx.data[y * ctx.strideY + z * ctx.strideZ + x] ?? 0;
}

/** Only full opaque cubes occlude AO / cull neighbour faces. */
export function occludes(ctx: MeshContext, x: number, y: number, z: number): boolean {
  const id = idAt(ctx, x, y, z);
  return ctx.transparency[id] === TRANSPARENCY.opaque && (ctx.shapeCode[id] ?? 0) === SHAPE_CUBE;
}

/** Brightness curve value at a cell; outside the world is open sky. */
export function lightCurveAt(ctx: MeshContext, x: number, y: number, z: number): number {
  if (x < 0 || x >= ctx.sx || y < 0 || y >= ctx.sy || z < 0 || z >= ctx.sz) return 1;
  const idx = y * ctx.strideY + z * ctx.strideZ + x;
  const level = Math.max(ctx.blockLight?.[idx] ?? 0, ctx.skyLight?.[idx] ?? 0);
  return LIGHT_CURVE[Math.min(15, level)] ?? 1;
}

/** Tile for a face slot (0 top, 1 side, 2 bottom). */
export function tileForSlot(ctx: MeshContext, id: number, slot: 0 | 1 | 2): number {
  if (slot === 0) return ctx.tileTop[id] ?? 0;
  if (slot === 2) return ctx.tileBottom[id] ?? 0;
  return ctx.tileSide[id] ?? 0;
}
