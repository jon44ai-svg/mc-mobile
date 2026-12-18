// Atlas layout + block-table types shared by mesher, atlas and viewmodel.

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

// v1 = tile image top; texture rows are flipped to match (texture-atlas.ts).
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

// Unknown tile names fall back to tile 0; atlas test guards the registry.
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
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly table: BlockTable;
  // Whole-world light (0-15, same indexing as data); pass both or neither.
  readonly blockLight?: Uint8Array | undefined;
  readonly skyLight?: Uint8Array | undefined;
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
