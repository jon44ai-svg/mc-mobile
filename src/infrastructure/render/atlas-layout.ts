// Texture-atlas geometry shared by mesher UVs and atlas upload.

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 8;
export const TILE_PX = 16;
/**
 * Edge-replicated gutter around each tile in the GPU texture. Without
 * it, mip generation blends neighbouring tiles into each other; with
 * no mipmaps at all, minified tiles shimmer/flicker under camera
 * motion. The gutter keeps deep mips sampling only this tile's edge
 * colours. Logical atlas pixels (icons) stay unpadded TILE_PX cells.
 */
export const TILE_GUTTER_PX = 8;
export const TILE_CELL_PX = TILE_PX + TILE_GUTTER_PX * 2;
export const ATLAS_TEXTURE_WIDTH = ATLAS_COLS * TILE_CELL_PX;
export const ATLAS_TEXTURE_HEIGHT = ATLAS_ROWS * TILE_CELL_PX;
