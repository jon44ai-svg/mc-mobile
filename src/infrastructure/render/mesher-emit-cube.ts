import { idAt, lightCurveAt, occludes } from './mesher-context';
import type { MeshContext } from './mesher-context';
import { FACES } from './mesher-faces';
import { pushQuad } from './mesher-quad-sink';
import type { QuadSink } from './mesher-quad-sink';
import { AO_CURVE, SHAPE_CUBE } from './mesher-shapes';
import { LIQUID_SURFACE_HEIGHT, TRANSPARENCY } from './mesher-tiles';

/** Full-cube faces with neighbour culling, per-vertex AO and light. */
export function emitCubeFaces(
  ctx: MeshContext,
  sink: QuadSink,
  id: number,
  x: number,
  y: number,
  z: number,
  transp: number,
  emissiveBoost: number,
): void {
  const lx = x - ctx.originX;
  const ly = y - ctx.originY;
  const lz = z - ctx.originZ;
  const lowered = ((ctx.flags[id] ?? 0) & 1) !== 0 && idAt(ctx, x, y + 1, z) !== id;
  const withAo = transp !== TRANSPARENCY.translucent;

  for (const face of FACES) {
    const dx = face.dir[0];
    const dy = face.dir[1];
    const dz = face.dir[2];
    // Face visibility: drawn when the neighbour is air/unknown/
    // invisible/cross, or non-opaque and not the same block
    // (glass-glass, water-water cull; leaves-leaves draws; glass
    // against water or leaves still draws).
    const nId = idAt(ctx, x + dx, y + dy, z + dz);
    if (nId !== 0) {
      const nFlag = ctx.flags[nId] ?? 0;
      // Only full cubes cull: a slab/fence/door neighbour must
      // not make this cube's face disappear.
      if ((nFlag & 4) !== 0 && (ctx.shapeCode[nId] ?? 0) === SHAPE_CUBE) {
        const nTransp = ctx.transparency[nId] ?? 0;
        if (nTransp === TRANSPARENCY.opaque) continue;
        // Cutout (leaves) same-id faces draw: alpha holes must not
        // see through the canopy. Translucent same-id still culls.
        if (nTransp === TRANSPARENCY.translucent && nId === id) continue;
      }
    }

    const tile =
      face.slot === 0 ? (ctx.tileTop[id] ?? 0) : face.slot === 2 ? (ctx.tileBottom[id] ?? 0) : (ctx.tileSide[id] ?? 0);
    const t = tile * 4;
    const u0 = ctx.uvRects[t] ?? 0;
    const v0 = ctx.uvRects[t + 1] ?? 0;
    const du = (ctx.uvRects[t + 2] ?? 1) - u0;
    const dv = (ctx.uvRects[t + 3] ?? 1) - v0;
    const bx = x + dx;
    const by = y + dy;
    const bz = z + dz;
    // Face light is sampled in the cell the face opens onto
    // (flat per face; AO still gradients across vertices).
    const faceLight = ctx.hasLight ? lightCurveAt(ctx, bx, by, bz) : 1;

    for (let i = 0; i < 4; i++) {
      const corner = face.corners[i] ?? [0, 0, 0];
      const cx = corner[0];
      const cy = corner[1];
      const cz = corner[2];

      // Per-vertex AO: side1/side2/corner sampled in the cell
      // layer just outside this face, offset toward this vertex.
      let ao = 3;
      if (withAo) {
        // The two tangent offsets toward this vertex.
        let t1x = 0;
        let t1y = 0;
        const t1z = 0;
        const t2x = 0;
        let t2y = 0;
        let t2z = 0;
        if (dx === 0) {
          t1x = cx === 1 ? 1 : -1;
          if (dy === 0) t2y = cy === 1 ? 1 : -1;
          else t2z = cz === 1 ? 1 : -1;
        } else {
          t1y = cy === 1 ? 1 : -1;
          t2z = cz === 1 ? 1 : -1;
        }
        const side1 = occludes(ctx, bx + t1x, by + t1y, bz + t1z) ? 1 : 0;
        const side2 = occludes(ctx, bx + t2x, by + t2y, bz + t2z) ? 1 : 0;
        const cornerOcc = occludes(ctx, bx + t1x + t2x, by + t1y + t2y, bz + t1z + t2z) ? 1 : 0;
        ao = side1 === 1 && side2 === 1 ? 0 : 3 - (side1 + side2 + cornerOcc);
      }
      ctx.aoLevels[i] = ao;

      // Texture orientation: sides upright (v = y), top/bottom
      // mapped from x/z so tile art is never rotated sideways.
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

      const vy = lowered && cy === 1 ? LIQUID_SURFACE_HEIGHT : cy;
      const o = i * 6;
      ctx.verts[o] = lx + cx;
      ctx.verts[o + 1] = ly + vy;
      ctx.verts[o + 2] = lz + cz;
      ctx.verts[o + 3] = u0 + tu * du;
      ctx.verts[o + 4] = v0 + tv * dv;
      ctx.verts[o + 5] = ctx.hasLight
        ? Math.min(1.15, Math.max(face.shade * (AO_CURVE[ao] ?? 1) * faceLight, emissiveBoost))
        : Math.min(1.15, face.shade * (AO_CURVE[ao] ?? 1) + emissiveBoost);
    }

    // Flip the diagonal when the other pairing interpolates AO
    // more smoothly (classic 0fps voxel AO rule).
    const flip = (ctx.aoLevels[0] ?? 3) + (ctx.aoLevels[3] ?? 3) > (ctx.aoLevels[1] ?? 3) + (ctx.aoLevels[2] ?? 3);
    pushQuad(sink, ctx.verts, flip);
  }
}
