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

const RGBA_CHANNELS = 4;

/** RGBA image, row-major, first row = top. */
export interface RgbaImage {
  readonly pixels: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/**
 * Nearest-replication upscale for GPU upload (see ATLAS_TEXEL_SCALE
 * in atlas-layout.ts): every source texel becomes a scale x scale
 * block of identical texels, so Linear magnification interpolates
 * only across a 1/scale-texel ramp at texel borders and mip levels
 * above the scale factor reproduce the source image exactly.
 * Row order is preserved (caller flips for upload as before).
 */
export function upscalePixelsNearest(image: RgbaImage, scale: number): Uint8ClampedArray {
  const { pixels: source, width, height } = image;
  const scaledWidth = width * scale;
  const scaled = new Uint8ClampedArray(scaledWidth * height * scale * RGBA_CHANNELS);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      copyTexelBlock({ source, scaled, scaledWidth, scale, x, y, sourceWidth: width });
    }
  }
  return scaled;
}

interface TexelBlockCopy {
  readonly source: Uint8ClampedArray;
  readonly scaled: Uint8ClampedArray;
  readonly scaledWidth: number;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly sourceWidth: number;
}

function copyTexelBlock(copy: TexelBlockCopy): void {
  const { source, scaled, scaledWidth, scale, x, y, sourceWidth } = copy;
  const sourceOffset = (y * sourceWidth + x) * RGBA_CHANNELS;
  for (let blockY = 0; blockY < scale; blockY++) {
    let destOffset = ((y * scale + blockY) * scaledWidth + x * scale) * RGBA_CHANNELS;
    for (let blockX = 0; blockX < scale; blockX++) {
      for (let channel = 0; channel < RGBA_CHANNELS; channel++) {
        scaled[destOffset + channel] = source[sourceOffset + channel] ?? 0;
      }
      destOffset += RGBA_CHANNELS;
    }
  }
}

/**
 * Flip image rows for GPU upload: kernel UVs use v=1 = image top
 * and WebGPU ignores flipY for data textures, so upload bottom-first.
 */
export function flipRowsForUpload(image: RgbaImage): Uint8Array {
  const { pixels, width, height } = image;
  const flipped = new Uint8Array(width * height * RGBA_CHANNELS);
  const rowBytes = width * RGBA_CHANNELS;
  for (let row = 0; row < height; row++) {
    flipped.set(pixels.subarray(row * rowBytes, (row + 1) * rowBytes), (height - 1 - row) * rowBytes);
  }
  return flipped;
}
