import { idAt, occludes, prepareMeshContext } from './mesher-context';
import { emitCubeFaces } from './mesher-emit-cube';
import { emitBox, emitCross } from './mesher-emit-partial';
import { finishSink } from './mesher-quad-sink';
import { SHAPE_CROSS, SHAPE_CUBE, SHAPE_FENCE, shapeBoxes } from './mesher-shapes';
import { TRANSPARENCY } from './mesher-tiles';
import type { ChunkMesh, MeshChunkInput } from './mesher-tiles';

export {
  ATLAS_COLS,
  ATLAS_ROWS,
  LIQUID_SURFACE_HEIGHT,
  TILE_INDEX,
  TILE_NAMES,
  TILE_PX,
  TRANSPARENCY,
  buildBlockTable,
  tileUvRect,
} from './mesher-tiles';
export type {
  BlockRenderInfo,
  BlockTable,
  BlockTableSource,
  ChunkMesh,
  MeshBuffers,
  MeshChunkInput,
  TileName,
  TileUvRect,
  TransparencyClass,
} from './mesher-tiles';

/**
 * Pure voxel mesher: whole-world snapshot in, chunk geometry out.
 * Neighbour/AO sampling reads outside the chunk from the snapshot, so
 * border faces cull/shade like interior faces. Positions are relative
 * to the chunk origin. No Three/DOM imports: this is the worker (and
 * future Rust/WASM) seam.
 */
export function meshChunk(input: MeshChunkInput): ChunkMesh {
  const ctx = prepareMeshContext(input);
  for (let y = ctx.y0; y < ctx.y1; y++) {
    for (let z = ctx.z0; z < ctx.z1; z++) {
      const rowBase = y * ctx.strideY + z * ctx.strideZ;
      for (let x = ctx.x0; x < ctx.x1; x++) {
        const id = ctx.data[rowBase + x] ?? 0;
        if (id === 0) continue;
        const flag = ctx.flags[id] ?? 0;
        if ((flag & 4) === 0) continue; // unknown id
        const transp = ctx.transparency[id] ?? 0;
        if (transp === TRANSPARENCY.invisible) continue;
        const sink = transp === TRANSPARENCY.translucent ? ctx.translucent : ctx.opaque;
        // Emissive blocks glow through face shade/AO.
        const emissiveBoost = ((ctx.emissive[id] ?? 0) / 15) * 0.95;

        if ((flag & 2) !== 0) {
          emitCross(ctx, sink, id, x, y, z, emissiveBoost);
          continue;
        }
        const code = ctx.shapeCode[id] ?? SHAPE_CUBE;
        if (code !== SHAPE_CUBE && code !== SHAPE_CROSS) {
          // Fence rails connect to fence/gate and full opaque neighbours.
          const connect =
            code === SHAPE_FENCE
              ? [
                  [-1, 0],
                  [1, 0],
                  [0, -1],
                  [0, 1],
                ].map(([dx, dz]) => {
                  const n = idAt(ctx, x + (dx ?? 0), y, z + (dz ?? 0));
                  return (ctx.shapeCode[n] ?? 0) === SHAPE_FENCE || occludes(ctx, x + (dx ?? 0), y, z + (dz ?? 0));
                })
              : [false, false, false, false];
          for (const box of shapeBoxes(code, connect)) emitBox(ctx, sink, id, x, y, z, box, emissiveBoost);
          continue;
        }
        emitCubeFaces(ctx, sink, id, x, y, z, transp, emissiveBoost);
      }
    }
  }
  return { opaque: finishSink(ctx.opaque), translucent: finishSink(ctx.translucent) };
}
