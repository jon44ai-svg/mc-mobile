import {
  ATLAS_COLS,
  ATLAS_ROWS,
  ATLAS_TEXTURE_HEIGHT,
  ATLAS_TEXTURE_WIDTH,
  TILE_CELL_PX,
  TILE_GUTTER_PX,
  TILE_PX,
} from './atlas-layout';

/**
 * Build the GPU atlas image: each TILE_PX tile centred in a
 * TILE_CELL_PX cell, gutter filled by replicating the tile's edge
 * texels (clamp-to-edge per tile). Mip levels then average a tile
 * with its own edge colours instead of the neighbouring tile, which
 * is what makes mipmapped minification flicker-free without bleed.
 * Input is the logical unpadded atlas (row-major, first row = top);
 * output keeps that orientation (caller flips for upload).
 */
export function buildPaddedAtlasPixels(source: Uint8ClampedArray): Uint8ClampedArray {
  const sourceWidth = ATLAS_COLS * TILE_PX;
  const padded = new Uint8ClampedArray(ATLAS_TEXTURE_WIDTH * ATLAS_TEXTURE_HEIGHT * 4);
  for (let tileRow = 0; tileRow < ATLAS_ROWS; tileRow++) {
    for (let tileCol = 0; tileCol < ATLAS_COLS; tileCol++) {
      copyTileWithGutter(source, sourceWidth, padded, tileCol, tileRow);
    }
  }
  return padded;
}

function copyTileWithGutter(
  source: Uint8ClampedArray,
  sourceWidth: number,
  padded: Uint8ClampedArray,
  tileCol: number,
  tileRow: number,
): void {
  for (let cellY = 0; cellY < TILE_CELL_PX; cellY++) {
    const tileY = clampToTile(cellY - TILE_GUTTER_PX);
    const sourceY = tileRow * TILE_PX + tileY;
    const destY = tileRow * TILE_CELL_PX + cellY;
    for (let cellX = 0; cellX < TILE_CELL_PX; cellX++) {
      const tileX = clampToTile(cellX - TILE_GUTTER_PX);
      const sourceOffset = (sourceY * sourceWidth + tileCol * TILE_PX + tileX) * 4;
      const destOffset = (destY * ATLAS_TEXTURE_WIDTH + tileCol * TILE_CELL_PX + cellX) * 4;
      padded[destOffset] = source[sourceOffset] ?? 0;
      padded[destOffset + 1] = source[sourceOffset + 1] ?? 0;
      padded[destOffset + 2] = source[sourceOffset + 2] ?? 0;
      padded[destOffset + 3] = source[sourceOffset + 3] ?? 0;
    }
  }
}

function clampToTile(value: number): number {
  return Math.min(TILE_PX - 1, Math.max(0, value));
}
