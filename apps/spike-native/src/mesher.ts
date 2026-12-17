/**
 * Chunk mesher kernel: pure typed-array code, no Three.js / no DOM.
 *
 * One 16^3 chunk at a time (neighbour lookups cross chunk borders via
 * the world, so border faces cull and AO is seamless). Emits two
 * buckets: opaque+cutout (grass/dirt/stone/planks/leaves/sand) and
 * translucent (water). Per-vertex colour = face shade x ambient
 * occlusion x day tint, so the material only needs map x vertexColour.
 */

import { tileUvRect } from './tiles';
import { BLOCK, CHUNK, isOpaque, isTranslucent, tileForFace } from './world';
import type { VoxelWorld } from './world';

export interface MeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
  readonly quadCount: number;
}

export interface ChunkMesh {
  readonly opaque: MeshData;
  readonly translucent: MeshData;
}

interface FaceDef {
  readonly dir: readonly [number, number, number];
  /** 4 corners, CCW seen from outside; uv is (u,v) in tile space. */
  readonly corners: readonly (readonly [number, number, number, number, number])[];
  /** Fixed directional shade (fake sun): top brightest, bottom darkest. */
  readonly shade: number;
}

const FACES: readonly FaceDef[] = [
  {
    dir: [1, 0, 0],
    shade: 0.8,
    corners: [
      [1, 0, 1, 0, 0],
      [1, 0, 0, 1, 0],
      [1, 1, 0, 1, 1],
      [1, 1, 1, 0, 1],
    ],
  },
  {
    dir: [-1, 0, 0],
    shade: 0.8,
    corners: [
      [0, 0, 0, 0, 0],
      [0, 0, 1, 1, 0],
      [0, 1, 1, 1, 1],
      [0, 1, 0, 0, 1],
    ],
  },
  {
    dir: [0, 1, 0],
    shade: 1,
    corners: [
      [0, 1, 1, 0, 0],
      [1, 1, 1, 1, 0],
      [1, 1, 0, 1, 1],
      [0, 1, 0, 0, 1],
    ],
  },
  {
    dir: [0, -1, 0],
    shade: 0.55,
    corners: [
      [0, 0, 0, 0, 1],
      [1, 0, 0, 1, 1],
      [1, 0, 1, 1, 0],
      [0, 0, 1, 0, 0],
    ],
  },
  {
    dir: [0, 0, 1],
    shade: 0.68,
    corners: [
      [0, 0, 1, 0, 0],
      [1, 0, 1, 1, 0],
      [1, 1, 1, 1, 1],
      [0, 1, 1, 0, 1],
    ],
  },
  {
    dir: [0, 0, -1],
    shade: 0.68,
    corners: [
      [1, 0, 0, 0, 0],
      [0, 0, 0, 1, 0],
      [0, 1, 0, 1, 1],
      [1, 1, 0, 0, 1],
    ],
  },
];

/** AO level 0..3 -> brightness. */
const AO_BRIGHTNESS = [0.42, 0.62, 0.8, 1] as const;

/** Warm daylight tint multiplied into every vertex colour. */
export const DAY_TINT = [1, 0.96, 0.88] as const;

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  quadCount = 0;

  addQuad(
    verts: readonly (readonly [number, number, number])[],
    normal: readonly [number, number, number],
    uvRect: { u0: number; v0: number; u1: number; v1: number },
    cornerUvs: readonly (readonly [number, number])[],
    brightness: readonly number[],
    flipDiagonal: boolean,
  ): void {
    const base = this.positions.length / 3;
    for (let i = 0; i < 4; i++) {
      const v = verts[i] ?? [0, 0, 0];
      const cuv = cornerUvs[i] ?? [0, 0];
      const b = brightness[i] ?? 1;
      this.positions.push(v[0], v[1], v[2]);
      this.normals.push(normal[0], normal[1], normal[2]);
      this.uvs.push(
        cuv[0] === 0 ? uvRect.u0 : uvRect.u1,
        cuv[1] === 0 ? uvRect.v0 : uvRect.v1,
      );
      this.colors.push(b * DAY_TINT[0], b * DAY_TINT[1], b * DAY_TINT[2]);
    }
    if (flipDiagonal) {
      this.indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    } else {
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    this.quadCount++;
  }

  build(): MeshData {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      colors: new Float32Array(this.colors),
      indices: new Uint32Array(this.indices),
      quadCount: this.quadCount,
    };
  }
}

/**
 * Ambient occlusion for one face vertex: look at the two edge
 * neighbours and the corner neighbour in the cell layer in front of
 * the face. Returns 0 (fully occluded) .. 3 (open).
 */
function vertexAo(
  world: VoxelWorld,
  nx: number,
  ny: number,
  nz: number,
  face: FaceDef,
  corner: readonly [number, number, number, number, number],
): number {
  // Tangent axes: the two axes the face normal does not use.
  const axes = [0, 1, 2].filter((a) => face.dir[a] === 0);
  const a0 = axes[0] ?? 0;
  const a1 = axes[1] ?? 1;
  const s0 = (corner[a0] ?? 0) === 1 ? 1 : -1;
  const s1 = (corner[a1] ?? 0) === 1 ? 1 : -1;
  const off = (axis: number, s: number): [number, number, number] =>
    axis === 0 ? [s, 0, 0] : axis === 1 ? [0, s, 0] : [0, 0, s];
  const o0 = off(a0, s0);
  const o1 = off(a1, s1);
  const occupied = (ox: number, oy: number, oz: number): number =>
    isOpaque(world.get(nx + ox, ny + oy, nz + oz)) ? 1 : 0;
  const side1 = occupied(o0[0], o0[1], o0[2]);
  const side2 = occupied(o1[0], o1[1], o1[2]);
  const cornerOcc = occupied(o0[0] + o1[0], o0[1] + o1[1], o0[2] + o1[2]);
  if (side1 === 1 && side2 === 1) return 0;
  return 3 - (side1 + side2 + cornerOcc);
}

function faceVisible(block: number, neighbour: number): boolean {
  if (neighbour === BLOCK.air) return true;
  if (isOpaque(neighbour)) return false;
  // Cutout/translucent neighbour: draw unless same material (water
  // surface stays single), except leaves, whose alpha holes would
  // otherwise see through the canopy.
  if (neighbour === block) return block === BLOCK.leaves;
  return true;
}

/** Mesh one chunk; chunk coords are in chunk units (0..2, 0, 0..2). */
export function meshChunk(world: VoxelWorld, cx: number, cz: number): ChunkMesh {
  const opaque = new MeshBuilder();
  const translucent = new MeshBuilder();
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;

  for (let y = 0; y < CHUNK; y++) {
    for (let z = oz; z < oz + CHUNK; z++) {
      for (let x = ox; x < ox + CHUNK; x++) {
        const block = world.get(x, y, z);
        if (block === BLOCK.air) continue;
        const builder = isTranslucent(block) ? translucent : opaque;
        for (const face of FACES) {
          const [dx, dy, dz] = face.dir;
          const neighbour = world.get(x + dx, y + dy, z + dz);
          if (!faceVisible(block, neighbour)) continue;
          const uvRect = tileUvRect(tileForFace(block, dy));
          const verts: [number, number, number][] = [];
          const cornerUvs: [number, number][] = [];
          const brightness: number[] = [];
          const aoLevels: number[] = [];
          for (const corner of face.corners) {
            const topDip = block === BLOCK.water && corner[1] === 1 ? 0.12 : 0;
            verts.push([x + corner[0], y + corner[1] - topDip, z + corner[2]]);
            cornerUvs.push([corner[3], corner[4]]);
            const ao =
              block === BLOCK.water
                ? 3
                : vertexAo(world, x + dx, y + dy, z + dz, face, corner);
            aoLevels.push(ao);
            brightness.push(face.shade * (AO_BRIGHTNESS[ao] ?? 1));
          }
          // Flip the quad diagonal so AO interpolates along the
          // brighter pair (standard voxel AO anisotropy fix).
          const flip = (aoLevels[0] ?? 0) + (aoLevels[2] ?? 0) < (aoLevels[1] ?? 0) + (aoLevels[3] ?? 0);
          builder.addQuad(verts, face.dir, uvRect, cornerUvs, brightness, flip);
        }
      }
    }
  }
  return { opaque: opaque.build(), translucent: translucent.build() };
}

export interface MeshAllResult {
  readonly chunks: readonly ChunkMesh[];
  /** Per-chunk meshing time in ms (Hermes timing evidence). */
  readonly chunkMs: readonly number[];
  readonly totalMs: number;
  readonly quadCount: number;
}

/** Mesh all 3x3 chunks, timing each with the injected clock. */
export function meshAllChunks(
  world: VoxelWorld,
  now: () => number = () => performance.now(),
): MeshAllResult {
  const chunks: ChunkMesh[] = [];
  const chunkMs: number[] = [];
  let quadCount = 0;
  const start = now();
  for (let cz = 0; cz < 3; cz++) {
    for (let cx = 0; cx < 3; cx++) {
      const t0 = now();
      const mesh = meshChunk(world, cx, cz);
      chunkMs.push(now() - t0);
      quadCount += mesh.opaque.quadCount + mesh.translucent.quadCount;
      chunks.push(mesh);
    }
  }
  return { chunks, chunkMs, totalMs: now() - start, quadCount };
}
