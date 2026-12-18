/**
 * Pure typed-array voxel mesher kernel.
 *
 * No Three.js, no DOM, no imports at all: this is the seam a future
 * Rust/WASM mesher would replace behind the same signature (see
 * docs/DECISIONS.md — JS first, Rust only if bench triggers fire).
 * It is also what runs inside mesher-worker.ts, so everything crossing
 * the boundary is plain data / transferable typed arrays.
 *
 * Input is a whole-world snapshot (flat Uint8Array, index
 * `(y*sz+z)*sx+x`, matching domain/world.ts) plus a chunk origin/size.
 * Neighbour/AO sampling reads outside the chunk from that snapshot, so
 * chunk-border faces cull and shade exactly as interior faces do.
 * Emitted positions are relative to the chunk origin; the caller places
 * the mesh at the origin (frustum culling + float precision).
 */

/** Atlas layout shared with texture-atlas.ts. Tiles are 16x16 px. */
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 8;
export const TILE_PX = 16;

/** Every atlas tile, in atlas order (row-major from the top-left). */
export const TILE_NAMES = [
  'grass_top',
  'grass_side',
  'dirt',
  'stone',
  'planks',
  'sand',
  'log_top',
  'log_side',
  'leaves',
  'cobble',
  'brick',
  'snow',
  'glass',
  'water',
  'gravel',
  'coal_ore',
  'iron_ore',
  'gold_ore',
  'diamond_ore',
  'flower',
  'torch',
  'bedrock',
  'sandstone_top',
  'sandstone_side',
  'clay',
  'chest',
  'furnace',
  'door',
  'bed',
  'ladder',
  'crafting_table',
  'farmland',
  'wheat',
  'carrot_crop',
  'potato_crop',
  'lava',
  'sign',
  'mud',
  'jungle_log',
  'jungle_leaves',
  'acacia_log',
  'acacia_leaves',
] as const;

export type TileName = (typeof TILE_NAMES)[number];

export const TILE_INDEX: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(TILE_NAMES.map((name, i) => [name, i])),
);

export interface TileUvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

/**
 * UV rect for a tile index. `v1` is the top edge of the tile image and
 * `v0` the bottom, assuming a texture whose v=1 is the image top
 * (CanvasTexture default flipY, or the row-flipped DataTexture built by
 * texture-atlas.ts).
 */
export function tileUvRect(tileIndex: number): TileUvRect {
  const col = ((tileIndex % ATLAS_COLS) + ATLAS_COLS) % ATLAS_COLS;
  const row = Math.floor(tileIndex / ATLAS_COLS);
  const u0 = col / ATLAS_COLS;
  const v1 = 1 - row / ATLAS_ROWS;
  return { u0, v0: v1 - 1 / ATLAS_ROWS, u1: u0 + 1 / ATLAS_COLS, v1 };
}

/** Numeric transparency classes (typed-array friendly). */
export const TRANSPARENCY = Object.freeze({
  invisible: 0,
  opaque: 1,
  cutout: 2,
  translucent: 3,
} as const);

export type TransparencyClass = (typeof TRANSPARENCY)[keyof typeof TRANSPARENCY];

/** Renderer-relevant slice of a block definition, resolved to numbers. */
export interface BlockRenderInfo {
  readonly transparency: TransparencyClass;
  readonly tileTop: number;
  readonly tileSide: number;
  readonly tileBottom: number;
  /** 0-15 fake emissive level. */
  readonly emissive: number;
  readonly liquid: boolean;
  readonly cross: boolean;
  readonly shape: string;
}

/** Indexed by block id; index 0 (air) and unknown ids are undefined. */
export type BlockTable = readonly (BlockRenderInfo | undefined)[];

/** Structural subset of config/blocks.ts BlockDef the table builder needs. */
export interface BlockTableSource {
  readonly tiles: { readonly top: string; readonly side: string; readonly bottom: string };
  readonly transparency: 'opaque' | 'cutout' | 'translucent' | 'invisible';
  readonly emissive: number;
  readonly liquid: boolean;
  readonly cross: boolean;
  readonly shape?: string;
}

/**
 * Derive the numeric block table from the block registry. Unknown tile
 * names fall back to tile 0 rather than crashing the mesher; the atlas
 * completeness test guards the registry against that happening.
 */
export function buildBlockTable(blocks: Readonly<Record<number, BlockTableSource>>): BlockTable {
  const table: (BlockRenderInfo | undefined)[] = [];
  for (const [key, def] of Object.entries(blocks)) {
    const id = Number(key);
    table[id] = Object.freeze({
      transparency: TRANSPARENCY[def.transparency],
      tileTop: TILE_INDEX[def.tiles.top] ?? 0,
      tileSide: TILE_INDEX[def.tiles.side] ?? 0,
      tileBottom: TILE_INDEX[def.tiles.bottom] ?? 0,
      emissive: def.emissive,
      liquid: def.liquid,
      cross: def.cross,
      shape: def.shape ?? (def.cross ? 'cross' : 'cube'),
    });
  }
  return Object.freeze(table);
}

export interface MeshChunkInput {
  /** Whole-world voxels, index `(y*sz+z)*sx+x`. */
  readonly data: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  /** Chunk origin in world voxel coordinates. */
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  /** Chunk size in voxels (clamped to the world at the edges). */
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly table: BlockTable;
}

export interface MeshBuffers {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  /** Per-vertex baked brightness (face shade x AO x emissive), rgb. */
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
  readonly quadCount: number;
}

export interface ChunkMesh {
  /** Opaque + cutout blocks (render with alphaTest). */
  readonly opaque: MeshBuffers;
  /** Translucent blocks (render transparent, depthWrite off). */
  readonly translucent: MeshBuffers;
}

/** Water surface height when the cell above is not the same liquid. */
export const LIQUID_SURFACE_HEIGHT = 0.875;

/** AO level 0 (fully occluded) .. 3 (open) -> brightness multiplier. */
const AO_CURVE: readonly number[] = [0.45, 0.65, 0.83, 1.0];

type Vec3Tuple = readonly [number, number, number];

interface FaceDef {
  readonly dir: Vec3Tuple;
  readonly shade: number;
  /** Which tile slot: 0 top, 1 side, 2 bottom. */
  readonly slot: 0 | 1 | 2;
  readonly corners: readonly Vec3Tuple[];
}

// Corner order + winding carried over from the original whole-world
// mesher (verified outward-facing); indices are (0,1,2)(2,1,3) unless
// the AO diagonal flip swaps them.
const FACES: readonly FaceDef[] = [
  {
    dir: [-1, 0, 0],
    shade: 0.72,
    slot: 1,
    corners: [
      [0, 1, 0],
      [0, 0, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
  },
  {
    dir: [1, 0, 0],
    shade: 0.72,
    slot: 1,
    corners: [
      [1, 1, 1],
      [1, 0, 1],
      [1, 1, 0],
      [1, 0, 0],
    ],
  },
  {
    dir: [0, -1, 0],
    shade: 0.5,
    slot: 2,
    corners: [
      [1, 0, 1],
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 0],
    ],
  },
  {
    dir: [0, 1, 0],
    shade: 1.0,
    slot: 0,
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [0, 1, 0],
      [1, 1, 0],
    ],
  },
  {
    dir: [0, 0, -1],
    shade: 0.85,
    slot: 1,
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
  },
  {
    dir: [0, 0, 1],
    shade: 0.85,
    slot: 1,
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ],
  },
];

/** Growable typed-array quad sink; avoids JS number[] churn per remesh. */
class BufferBuilder {
  #positions = new Float32Array(1024 * 3);
  #uvs = new Float32Array(1024 * 2);
  #colors = new Float32Array(1024 * 3);
  #indices = new Uint32Array(1024 * 6);
  #verts = 0;
  #indexCount = 0;
  quadCount = 0;

  #ensureVerts(extra: number): void {
    if (this.#verts + extra <= this.#positions.length / 3) return;
    let cap = this.#positions.length / 3;
    while (cap < this.#verts + extra) cap *= 2;
    const grow = <T extends Float32Array | Uint32Array>(arr: T, itemSize: number): T => {
      const next = new (arr.constructor as new (n: number) => T)(cap * itemSize);
      next.set(arr);
      return next;
    };
    this.#positions = grow(this.#positions, 3);
    this.#uvs = grow(this.#uvs, 2);
    this.#colors = grow(this.#colors, 3);
    this.#indices = grow(this.#indices, 6);
  }

  /**
   * Append one quad. `verts` is 4 corners x (x,y,z,u,v,brightness);
   * `flip` swaps the triangulation diagonal (AO interpolation).
   */
  quad(verts: readonly number[], flip: boolean): void {
    this.#ensureVerts(4);
    const base = this.#verts;
    for (let i = 0; i < 4; i++) {
      const o = i * 6;
      const p = (base + i) * 3;
      this.#positions[p] = verts[o] ?? 0;
      this.#positions[p + 1] = verts[o + 1] ?? 0;
      this.#positions[p + 2] = verts[o + 2] ?? 0;
      this.#colors[p] = verts[o + 5] ?? 1;
      this.#colors[p + 1] = verts[o + 5] ?? 1;
      this.#colors[p + 2] = verts[o + 5] ?? 1;
      const t = (base + i) * 2;
      this.#uvs[t] = verts[o + 3] ?? 0;
      this.#uvs[t + 1] = verts[o + 4] ?? 0;
    }
    const idx = this.#indexCount;
    if (flip) {
      this.#indices[idx] = base;
      this.#indices[idx + 1] = base + 1;
      this.#indices[idx + 2] = base + 3;
      this.#indices[idx + 3] = base;
      this.#indices[idx + 4] = base + 3;
      this.#indices[idx + 5] = base + 2;
    } else {
      this.#indices[idx] = base;
      this.#indices[idx + 1] = base + 1;
      this.#indices[idx + 2] = base + 2;
      this.#indices[idx + 3] = base + 2;
      this.#indices[idx + 4] = base + 1;
      this.#indices[idx + 5] = base + 3;
    }
    this.#verts += 4;
    this.#indexCount += 6;
    this.quadCount++;
  }

  finish(): MeshBuffers {
    return {
      positions: this.#positions.slice(0, this.#verts * 3),
      uvs: this.#uvs.slice(0, this.#verts * 2),
      colors: this.#colors.slice(0, this.#verts * 3),
      indices: this.#indices.slice(0, this.#indexCount),
      quadCount: this.quadCount,
    };
  }
}

export function meshChunk(input: MeshChunkInput): ChunkMesh {
  const { data, table } = input;
  const sx = Math.max(0, Math.floor(input.sx) || 0);
  const sy = Math.max(0, Math.floor(input.sy) || 0);
  const sz = Math.max(0, Math.floor(input.sz) || 0);
  const originX = Math.floor(input.originX) || 0;
  const originY = Math.floor(input.originY) || 0;
  const originZ = Math.floor(input.originZ) || 0;
  const sizeX = Math.max(0, Math.floor(input.sizeX) || 0);
  const sizeY = Math.max(0, Math.floor(input.sizeY) || 0);
  const sizeZ = Math.max(0, Math.floor(input.sizeZ) || 0);
  const x0 = Math.max(0, originX);
  const y0 = Math.max(0, originY);
  const z0 = Math.max(0, originZ);
  const x1 = Math.min(sx, originX + sizeX);
  const y1 = Math.min(sy, originY + sizeY);
  const z1 = Math.min(sz, originZ + sizeZ);
  const strideZ = sx;
  const strideY = sz * sx;

  // Flatten the block table into typed arrays once per call: the inner
  // loop then does no object property lookups or allocations. This is
  // the hot path the bench script measures; keep it that way.
  const transparency = new Uint8Array(256);
  const tileTop = new Uint8Array(256);
  const tileSide = new Uint8Array(256);
  const tileBottom = new Uint8Array(256);
  const emissive = new Uint8Array(256);
  const flags = new Uint8Array(256); // bit0 liquid, bit1 cross, bit2 known
  for (let id = 0; id < table.length && id < 256; id++) {
    const info = table[id];
    if (info === undefined) continue;
    transparency[id] = info.transparency;
    const clampTile = (t: number): number =>
      Number.isFinite(t) ? Math.min(ATLAS_COLS * ATLAS_ROWS - 1, Math.max(0, Math.floor(t))) : 0;
    tileTop[id] = clampTile(info.tileTop);
    tileSide[id] = clampTile(info.tileSide);
    tileBottom[id] = clampTile(info.tileBottom);
    emissive[id] = Number.isFinite(info.emissive) ? Math.min(15, Math.max(0, info.emissive)) : 0;
    flags[id] = 4 | (info.liquid ? 1 : 0) | (info.cross ? 2 : 0);
  }
  // Precomputed UV rects per tile: [u0, v0, u1, v1] x 256.
  const uvRects = new Float32Array(256 * 4);
  for (let t = 0; t < 256; t++) {
    const r = tileUvRect(t);
    uvRects[t * 4] = r.u0;
    uvRects[t * 4 + 1] = r.v0;
    uvRects[t * 4 + 2] = r.u1;
    uvRects[t * 4 + 3] = r.v1;
  }

  const opaque = new BufferBuilder();
  const translucent = new BufferBuilder();
  const verts: number[] = Array.from({ length: 24 }, () => 0);
  const aoLevels: number[] = [3, 3, 3, 3];

  const idAt = (x: number, y: number, z: number): number =>
    x < 0 || x >= sx || y < 0 || y >= sy || z < 0 || z >= sz ? 0 : (data[y * strideY + z * strideZ + x] ?? 0);
  /** AO occluders are full opaque cubes only (leaves/glass/cross don't occlude). */
  const occludes = (x: number, y: number, z: number): boolean => {
    const id = idAt(x, y, z);
    return transparency[id] === TRANSPARENCY.opaque && ((flags[id] ?? 0) & 2) === 0;
  };

  for (let y = y0; y < y1; y++) {
    for (let z = z0; z < z1; z++) {
      const rowBase = y * strideY + z * strideZ;
      for (let x = x0; x < x1; x++) {
        const id = data[rowBase + x] ?? 0;
        if (id === 0) continue;
        const flag = flags[id] ?? 0;
        if ((flag & 4) === 0) continue; // unknown id
        const transp = transparency[id] ?? 0;
        if (transp === TRANSPARENCY.invisible) continue;

        const lx = x - originX;
        const ly = y - originY;
        const lz = z - originZ;
        const sink = transp === TRANSPARENCY.translucent ? translucent : opaque;
        // Emissive blocks glow through face shade/AO (torch, diamond ore).
        const emissiveBoost = ((emissive[id] ?? 0) / 15) * 0.95;

        if ((flag & 2) !== 0) {
          const enclosed = [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, -1, 0],
            [0, 0, 1],
            [0, 0, -1],
          ].every(([dx, dy, dz]) => {
            const n = idAt(x + (dx ?? 0), y + (dy ?? 0), z + (dz ?? 0));
            return n !== 0 && transparency[n] === TRANSPARENCY.opaque && ((flags[n] ?? 0) & 2) === 0;
          });
          if (enclosed) continue;
          // Cross block: two diagonal quads, each emitted double-wound
          // so the opaque material can stay FrontSide.
          const t = (tileSide[id] ?? 0) * 4;
          const u0 = uvRects[t] ?? 0;
          const v0 = uvRects[t + 1] ?? 0;
          const u1 = uvRects[t + 2] ?? 1;
          const v1 = uvRects[t + 3] ?? 1;
          const bright = Math.min(1.15, 0.95 + emissiveBoost);
          const inset = 0.14;
          const height = (emissive[id] ?? 0) > 0 ? 0.72 : 0.92;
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
            sink.quad(quad, false);
            // Reverse winding: swap corners 1<->2.
            sink.quad(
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
          continue;
        }

        const lowered = (flag & 1) !== 0 && idAt(x, y + 1, z) !== id;
        const withAo = transp !== TRANSPARENCY.translucent;

        for (const face of FACES) {
          const dx = face.dir[0];
          const dy = face.dir[1];
          const dz = face.dir[2];
          // Face visibility: drawn when the neighbour is air/unknown/
          // invisible/cross, or non-opaque and not the same block
          // (glass-glass, water-water cull; leaves-leaves draws; glass
          // against water or leaves still draws).
          const nId = idAt(x + dx, y + dy, z + dz);
          if (nId !== 0) {
            const nFlag = flags[nId] ?? 0;
            if ((nFlag & 4) !== 0 && (nFlag & 2) === 0) {
              const nTransp = transparency[nId] ?? 0;
              if (nTransp === TRANSPARENCY.opaque) continue;
              // Cutout (leaves) same-id faces draw: alpha holes must not
              // see through the canopy. Translucent same-id still culls.
              if (nTransp === TRANSPARENCY.translucent && nId === id) continue;
            }
          }

          const tile =
            face.slot === 0 ? (tileTop[id] ?? 0) : face.slot === 2 ? (tileBottom[id] ?? 0) : (tileSide[id] ?? 0);
          const t = tile * 4;
          const u0 = uvRects[t] ?? 0;
          const v0 = uvRects[t + 1] ?? 0;
          const du = (uvRects[t + 2] ?? 1) - u0;
          const dv = (uvRects[t + 3] ?? 1) - v0;
          const bx = x + dx;
          const by = y + dy;
          const bz = z + dz;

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
              let t1z = 0;
              let t2x = 0;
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
              const side1 = occludes(bx + t1x, by + t1y, bz + t1z) ? 1 : 0;
              const side2 = occludes(bx + t2x, by + t2y, bz + t2z) ? 1 : 0;
              const cornerOcc = occludes(bx + t1x + t2x, by + t1y + t2y, bz + t1z + t2z) ? 1 : 0;
              ao = side1 === 1 && side2 === 1 ? 0 : 3 - (side1 + side2 + cornerOcc);
            }
            aoLevels[i] = ao;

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
            verts[o] = lx + cx;
            verts[o + 1] = ly + vy;
            verts[o + 2] = lz + cz;
            verts[o + 3] = u0 + tu * du;
            verts[o + 4] = v0 + tv * dv;
            verts[o + 5] = Math.min(1.15, face.shade * (AO_CURVE[ao] ?? 1) + emissiveBoost);
          }

          // Flip the diagonal when the other pairing interpolates AO
          // more smoothly (classic 0fps voxel AO rule).
          const flip = (aoLevels[0] ?? 3) + (aoLevels[3] ?? 3) > (aoLevels[1] ?? 3) + (aoLevels[2] ?? 3);
          sink.quad(verts, flip);
        }
      }
    }
  }

  return { opaque: opaque.finish(), translucent: translucent.finish() };
}
