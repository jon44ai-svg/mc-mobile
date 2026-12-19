/**
 * Section mesher kernel: one 16^3 section in, packed geometry out.
 *
 * Deliberately a single self-contained 'worklet' function: no imports,
 * no closure captures, no nested functions, only its parameters and
 * locals. That is what lets the exact same code run (a) directly on
 * the Hermes JS thread and (b) on a react-native-worklets worker
 * runtime via runOnRuntimeAsync, so v2's two meshing modes differ
 * only by thread + serialization, never by algorithm.
 *
 * Input: 18^3 block ids (section plus a 1-block halo on every side,
 * which is what face culling and per-vertex AO need), indexed
 * ((y*18)+z)*18+x; section-local coords 0..15 sit at halo index +1.
 * Block ids: 0 air, 1 grass, 2 dirt, 3 stone, 4 planks, 5 leaves,
 * 6 water, 7 sand (see world.ts BLOCK).
 *
 * Output per bucket (opaque+cutout, translucent water): interleaved
 * Float32 verts, 11 floats/vertex (pos3 normal3 uv2 colour3, colour =
 * face shade x AO x day tint baked in), Uint32 indices, quad count.
 * meshMs is Date.now() inside the kernel (available on both threads;
 * the JS caller also times externally with performance.now()).
 */

export interface SectionMesh {
  readonly opaqueVerts: Float32Array;
  readonly opaqueIndices: Uint32Array;
  readonly opaqueQuads: number;
  readonly waterVerts: Float32Array;
  readonly waterIndices: Uint32Array;
  readonly waterQuads: number;
  readonly meshMs: number;
}

export const HALO_SIZE = 18;
export const SECTION_SIZE = 16;
export const VERTEX_FLOATS = 11;

export function meshSection(
  blocks: Uint8Array,
  originX: number,
  originY: number,
  originZ: number,
): SectionMesh {
  'worklet';
  const startedAt = Date.now();
  // Face tables: dir xyz, shade, then 4 corners (xyz + tile uv),
  // CCW seen from outside. Same winding as the v1 mesher.
  const faceDir = [
    1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1,
  ];
  const faceShade = [0.8, 0.8, 1, 0.55, 0.68, 0.68];
  const faceCorners = [
    // +x
    1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1,
    // -x
    0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1,
    // +y
    0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1,
    // -y
    0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 0, 0,
    // +z
    0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1,
    // -z
    1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1,
  ];
  const aoBrightness = [0.42, 0.62, 0.8, 1];

  // Growable packed builders, one per bucket (0 opaque, 1 water).
  let verts0 = new Float32Array(44 * 512);
  let verts1 = new Float32Array(44 * 128);
  let indices0 = new Uint32Array(6 * 512);
  let indices1 = new Uint32Array(6 * 128);
  let quads0 = 0;
  let quads1 = 0;

  for (let y = 0; y < 16; y++) {
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) {
        const block = blocks[((y + 1) * 18 + (z + 1)) * 18 + (x + 1)] ?? 0;
        if (block === 0) continue;
        const isWater = block === 6;
        for (let face = 0; face < 6; face++) {
          const dx = faceDir[face * 3] ?? 0;
          const dy = faceDir[face * 3 + 1] ?? 0;
          const dz = faceDir[face * 3 + 2] ?? 0;
          const nx = x + dx;
          const ny = y + dy;
          const nz = z + dz;
          const neighbour =
            blocks[((ny + 1) * 18 + (nz + 1)) * 18 + (nx + 1)] ?? 0;
          // Face visibility: air shows; opaque hides; cutout/translucent
          // neighbour shows unless same material (leaves always show,
          // their alpha holes would see through the canopy).
          let visible = false;
          if (neighbour === 0) visible = true;
          else if (neighbour !== 5 && neighbour !== 6) visible = false;
          else if (neighbour === block) visible = block === 5;
          else visible = true;
          if (!visible) continue;

          // Tile: grass top/side/bottom = 0/1/2, dirt 2, stone 3,
          // planks 4, leaves 5, water 6, sand 7. Atlas is 4x2.
          let tile = 3;
          if (block === 1) tile = dy > 0 ? 0 : dy < 0 ? 2 : 1;
          else if (block === 2) tile = 2;
          else if (block === 4) tile = 4;
          else if (block === 5) tile = 5;
          else if (block === 6) tile = 6;
          else if (block === 7) tile = 7;
          const u0 = (tile % 4) / 4;
          const v1 = 1 - Math.floor(tile / 4) / 2;
          const shade = faceShade[face] ?? 1;

          // Grow the target bucket if this quad would overflow it.
          if (isWater) {
            if ((quads1 + 1) * 44 > verts1.length) {
              const grown = new Float32Array(verts1.length * 2);
              grown.set(verts1);
              verts1 = grown;
              const grownIdx = new Uint32Array(indices1.length * 2);
              grownIdx.set(indices1);
              indices1 = grownIdx;
            }
          } else if ((quads0 + 1) * 44 > verts0.length) {
            const grown = new Float32Array(verts0.length * 2);
            grown.set(verts0);
            verts0 = grown;
            const grownIdx = new Uint32Array(indices0.length * 2);
            grownIdx.set(indices0);
            indices0 = grownIdx;
          }
          const verts = isWater ? verts1 : verts0;
          const indices = isWater ? indices1 : indices0;
          const quadIndex = isWater ? quads1 : quads0;
          const vertBase = quadIndex * 44;
          const indexBase = quadIndex * 6;
          const vertexBase = quadIndex * 4;

          // Tangent axes for AO: the two axes the normal does not use.
          const axis0: number = dx === 0 ? 0 : 1;
          const axis1: number = dz === 0 ? 2 : 1;
          const aoLevels = [3, 3, 3, 3];
          for (let corner = 0; corner < 4; corner++) {
            const cBase = face * 20 + corner * 5;
            const cx = faceCorners[cBase] ?? 0;
            const cy = faceCorners[cBase + 1] ?? 0;
            const cz = faceCorners[cBase + 2] ?? 0;
            const cu = faceCorners[cBase + 3] ?? 0;
            const cv = faceCorners[cBase + 4] ?? 0;
            let ao = 3;
            if (!isWater) {
              const cornerCoords = [cx, cy, cz];
              const s0 = (cornerCoords[axis0] ?? 0) === 1 ? 1 : -1;
              const s1 = (cornerCoords[axis1] ?? 0) === 1 ? 1 : -1;
              const o0x = axis0 === 0 ? s0 : 0;
              const o0y = axis0 === 1 ? s0 : 0;
              const o0z = axis0 === 2 ? s0 : 0;
              const o1x = axis1 === 0 ? s1 : 0;
              const o1y = axis1 === 1 ? s1 : 0;
              const o1z = axis1 === 2 ? s1 : 0;
              // Occupied = opaque, at neighbour cell + tangent offsets.
              const bSide1 =
                blocks[((ny + o0y + 1) * 18 + (nz + o0z + 1)) * 18 + (nx + o0x + 1)] ?? 0;
              const bSide2 =
                blocks[((ny + o1y + 1) * 18 + (nz + o1z + 1)) * 18 + (nx + o1x + 1)] ?? 0;
              const bCorner =
                blocks[
                  ((ny + o0y + o1y + 1) * 18 + (nz + o0z + o1z + 1)) * 18 +
                    (nx + o0x + o1x + 1)
                ] ?? 0;
              const side1 = bSide1 !== 0 && bSide1 !== 5 && bSide1 !== 6 ? 1 : 0;
              const side2 = bSide2 !== 0 && bSide2 !== 5 && bSide2 !== 6 ? 1 : 0;
              const cornerOcc =
                bCorner !== 0 && bCorner !== 5 && bCorner !== 6 ? 1 : 0;
              ao = side1 === 1 && side2 === 1 ? 0 : 3 - (side1 + side2 + cornerOcc);
            }
            aoLevels[corner] = ao;
            const brightness = shade * (aoBrightness[ao] ?? 1);
            const topDip = isWater && cy === 1 ? 0.12 : 0;
            const o = vertBase + corner * 11;
            verts[o] = originX + x + cx;
            verts[o + 1] = originY + y + cy - topDip;
            verts[o + 2] = originZ + z + cz;
            verts[o + 3] = dx;
            verts[o + 4] = dy;
            verts[o + 5] = dz;
            verts[o + 6] = cu === 0 ? u0 : u0 + 0.25;
            verts[o + 7] = cv === 0 ? v1 - 0.5 : v1;
            verts[o + 8] = brightness;
            verts[o + 9] = brightness * 0.96;
            verts[o + 10] = brightness * 0.88;
          }
          // Flip the quad diagonal so AO interpolates along the
          // brighter pair (standard voxel AO anisotropy fix).
          const flip =
            (aoLevels[0] ?? 0) + (aoLevels[2] ?? 0) <
            (aoLevels[1] ?? 0) + (aoLevels[3] ?? 0);
          if (flip) {
            indices[indexBase] = vertexBase;
            indices[indexBase + 1] = vertexBase + 1;
            indices[indexBase + 2] = vertexBase + 3;
            indices[indexBase + 3] = vertexBase + 1;
            indices[indexBase + 4] = vertexBase + 2;
            indices[indexBase + 5] = vertexBase + 3;
          } else {
            indices[indexBase] = vertexBase;
            indices[indexBase + 1] = vertexBase + 1;
            indices[indexBase + 2] = vertexBase + 2;
            indices[indexBase + 3] = vertexBase;
            indices[indexBase + 4] = vertexBase + 2;
            indices[indexBase + 5] = vertexBase + 3;
          }
          if (isWater) quads1++;
          else quads0++;
        }
      }
    }
  }

  return {
    opaqueVerts: verts0.slice(0, quads0 * 44),
    opaqueIndices: indices0.slice(0, quads0 * 6),
    opaqueQuads: quads0,
    waterVerts: verts1.slice(0, quads1 * 44),
    waterIndices: indices1.slice(0, quads1 * 6),
    waterQuads: quads1,
    meshMs: Date.now() - startedAt,
  };
}
