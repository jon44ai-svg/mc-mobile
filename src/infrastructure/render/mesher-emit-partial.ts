import { lightCurveAt, occludes } from './mesher-context';
import type { MeshContext } from './mesher-context';
import { FACES } from './mesher-faces';
import { pushQuad } from './mesher-quad-sink';
import type { QuadSink } from './mesher-quad-sink';
import type { Box } from './mesher-shapes';

/**
 * Partial box (slab/stairs/fence/…) as up to 6 quads. Faces flush with
 * the cell boundary cull against full opaque neighbours; interior
 * faces always draw. No AO: face shade + light carry thin shapes.
 */
export function emitBox(
  ctx: MeshContext,
  sink: QuadSink,
  id: number,
  x: number,
  y: number,
  z: number,
  box: Box,
  emissiveBoost: number,
): void {
  const lx = x - ctx.originX;
  const ly = y - ctx.originY;
  const lz = z - ctx.originZ;

  const ownLight = ctx.hasLight ? lightCurveAt(ctx, x, y, z) : 1;
  for (const face of FACES) {
    const dx = face.dir[0];
    const dy = face.dir[1];
    const dz = face.dir[2];
    const flush =
      (dx < 0 && box[0] === 0) ||
      (dx > 0 && box[3] === 1) ||
      (dy < 0 && box[1] === 0) ||
      (dy > 0 && box[4] === 1) ||
      (dz < 0 && box[2] === 0) ||
      (dz > 0 && box[5] === 1);
    if (flush && occludes(ctx, x + dx, y + dy, z + dz)) continue;
    const tile =
      face.slot === 0 ? (ctx.tileTop[id] ?? 0) : face.slot === 2 ? (ctx.tileBottom[id] ?? 0) : (ctx.tileSide[id] ?? 0);
    const t = tile * 4;
    const u0 = ctx.uvRects[t] ?? 0;
    const v0 = ctx.uvRects[t + 1] ?? 0;
    const du = (ctx.uvRects[t + 2] ?? 1) - u0;
    const dv = (ctx.uvRects[t + 3] ?? 1) - v0;
    // The shape sits in its own cell's light, but a face opening
    // onto a brighter neighbour (slab top under sky) takes that too.
    const light = ctx.hasLight ? Math.max(ownLight, lightCurveAt(ctx, x + dx, y + dy, z + dz)) : 1;
    const bright = ctx.hasLight
      ? Math.min(1.15, Math.max(face.shade * light, emissiveBoost))
      : Math.min(1.15, face.shade + emissiveBoost);
    for (let i = 0; i < 4; i++) {
      const corner = face.corners[i] ?? [0, 0, 0];
      const cx = corner[0] === 1 ? box[3] : box[0];
      const cy = corner[1] === 1 ? box[4] : box[1];
      const cz = corner[2] === 1 ? box[5] : box[2];
      let tu: number;
      let tv: number;
      if (dy !== 0) {
        tu = cx;
        tv = dy > 0 ? 1 - cz : cz;
      } else if (dx !== 0) {
        tu = dx > 0 ? 1 - cz : cz;
        tv = cy;
      } else {
        tu = dz > 0 ? cx : 1 - cx;
        tv = cy;
      }
      const o = i * 6;
      ctx.verts[o] = lx + cx;
      ctx.verts[o + 1] = ly + cy;
      ctx.verts[o + 2] = lz + cz;
      ctx.verts[o + 3] = u0 + tu * du;
      ctx.verts[o + 4] = v0 + tv * dv;
      ctx.verts[o + 5] = bright;
    }
    pushQuad(sink, ctx.verts, false);
  }
}

/** Cross block (flower/torch): two diagonal quads, double-wound. */
export function emitCross(
  ctx: MeshContext,
  sink: QuadSink,
  id: number,
  x: number,
  y: number,
  z: number,
  emissiveBoost: number,
): void {
  const lx = x - ctx.originX;
  const ly = y - ctx.originY;
  const lz = z - ctx.originZ;

  const enclosed = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ].every(([dx, dy, dz]) => occludes(ctx, x + (dx ?? 0), y + (dy ?? 0), z + (dz ?? 0)));
  if (enclosed) return;
  // Cross block: two diagonal quads, each emitted double-wound
  // so the opaque material can stay FrontSide.
  const t = (ctx.tileSide[id] ?? 0) * 4;
  const u0 = ctx.uvRects[t] ?? 0;
  const v0 = ctx.uvRects[t + 1] ?? 0;
  const u1 = ctx.uvRects[t + 2] ?? 1;
  const v1 = ctx.uvRects[t + 3] ?? 1;
  // Cross blocks sit inside their own cell's light; emissive
  // ones (torch) stay bright even before propagation reaches.
  const bright = ctx.hasLight
    ? Math.min(1.15, Math.max(0.95 * lightCurveAt(ctx, x, y, z), emissiveBoost > 0 ? 0.3 + emissiveBoost : 0))
    : Math.min(1.15, 0.95 + emissiveBoost);
  const inset = 0.14;
  const height = (ctx.emissive[id] ?? 0) > 0 ? 0.72 : 0.92;
  for (let d = 0; d < 2; d++) {
    const ax = d === 0 ? inset : 1 - inset;
    const bx = d === 0 ? 1 - inset : inset;
    const quad = [
      lx + ax,
      ly,
      lz + inset,
      u0,
      v0,
      bright,
      lx + bx,
      ly,
      lz + 1 - inset,
      u1,
      v0,
      bright,
      lx + ax,
      ly + height,
      lz + inset,
      u0,
      v1,
      bright,
      lx + bx,
      ly + height,
      lz + 1 - inset,
      u1,
      v1,
      bright,
    ];
    pushQuad(sink, quad, false);
    // Reverse winding: swap corners 1<->2.
    pushQuad(
      sink,
      [
        quad[0] ?? 0,
        quad[1] ?? 0,
        quad[2] ?? 0,
        quad[3] ?? 0,
        quad[4] ?? 0,
        quad[5] ?? 0,
        quad[12] ?? 0,
        quad[13] ?? 0,
        quad[14] ?? 0,
        quad[15] ?? 0,
        quad[16] ?? 0,
        quad[17] ?? 0,
        quad[6] ?? 0,
        quad[7] ?? 0,
        quad[8] ?? 0,
        quad[9] ?? 0,
        quad[10] ?? 0,
        quad[11] ?? 0,
        quad[18] ?? 0,
        quad[19] ?? 0,
        quad[20] ?? 0,
        quad[21] ?? 0,
        quad[22] ?? 0,
        quad[23] ?? 0,
      ],
      false,
    );
  }
}
