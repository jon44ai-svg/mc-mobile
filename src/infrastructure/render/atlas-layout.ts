// Texture-atlas geometry shared by mesher UVs and atlas upload.

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 8;
export const TILE_PX = 16;
/**
 * Edge-replicated gutter around each tile in the padded atlas image.
 * Without it, mip generation blends neighbouring tiles into each
 * other; with no mipmaps at all, minified tiles shimmer/flicker
 * under camera motion. The gutter keeps deep mips sampling only this
 * tile's edge colours. Logical atlas pixels (icons) stay unpadded
 * TILE_PX cells.
 */
export const TILE_GUTTER_PX = 8;
export const TILE_CELL_PX = TILE_PX + TILE_GUTTER_PX * 2;
export const ATLAS_TEXTURE_WIDTH = ATLAS_COLS * TILE_CELL_PX;
export const ATLAS_TEXTURE_HEIGHT = ATLAS_ROWS * TILE_CELL_PX;
/**
 * GPU upload upscale: each padded texel becomes a SCALE x SCALE
 * block. WebGPU only honours anisotropy when mag/min/mipmap filters
 * are ALL linear (three's WebGPU backend silently drops anisotropy
 * otherwise, and the spec forbids it), so crisp Nearest magnification
 * and anisotropic grazing-angle ground are mutually exclusive at
 * native texel size. Upscaling lets magnification be Linear while
 * the interpolation ramp spans only 1/SCALE of a logical texel —
 * visually near-nearest up close, full anisotropy at grazing angles.
 * UV rects are fractions, so they are invariant under the upscale.
 */
export const ATLAS_TEXEL_SCALE = 4;
export const ATLAS_GPU_TEXTURE_WIDTH = ATLAS_TEXTURE_WIDTH * ATLAS_TEXEL_SCALE;
export const ATLAS_GPU_TEXTURE_HEIGHT = ATLAS_TEXTURE_HEIGHT * ATLAS_TEXEL_SCALE;
