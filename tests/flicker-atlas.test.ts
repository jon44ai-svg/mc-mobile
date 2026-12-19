import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  ATLAS_COLS,
  ATLAS_GPU_TEXTURE_HEIGHT,
  ATLAS_GPU_TEXTURE_WIDTH,
  ATLAS_TEXTURE_HEIGHT,
  ATLAS_TEXTURE_WIDTH,
  ATLAS_TEXEL_SCALE,
  TILE_CELL_PX,
  TILE_GUTTER_PX,
  TILE_PX,
} from '../src/infrastructure/render/atlas-layout';
import { buildPaddedAtlasPixels, upscalePixelsNearest } from '../src/infrastructure/render/atlas-padding';
import { TILE_INDEX, TILE_NAMES, tileUvRect } from '../src/infrastructure/render/mesher-tiles';
import { createMobAtlasTexture } from '../src/infrastructure/render/mob-textures';
import { createAtlasTexture, generateAtlasPixels } from '../src/infrastructure/render/texture-atlas';

function spread(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

function texel(data: Uint8ClampedArray, width: number, x: number, y: number): number[] {
  const offset = (y * width + x) * 4;
  return [data[offset] ?? -1, data[offset + 1] ?? -1, data[offset + 2] ?? -1, data[offset + 3] ?? -1];
}

describe('flicker: atlas minification', () => {
  it('texture uses mipmapped minification, not point sampling', () => {
    const texture = createAtlasTexture();
    // Regression: NearestFilter + generateMipmaps=false made every
    // minified tile shimmer/flicker under camera motion.
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(texture.anisotropy).toBeGreaterThan(1);
    texture.dispose();
  });

  it('sampler is all-linear so WebGPU actually applies anisotropy', () => {
    const texture = createAtlasTexture();
    // Regression (v0.4.0 flicker): magFilter=Nearest made three's
    // WebGPU backend silently drop anisotropy (WebGPU forbids it
    // unless mag/min/mipmap are all linear), so grazing-angle ground
    // shimmered despite anisotropy=8. The texel upscale keeps Linear
    // magnification near-crisp.
    expect(texture.magFilter).toBe(THREE.LinearFilter);
    expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(texture.image.width).toBe(ATLAS_GPU_TEXTURE_WIDTH);
    expect(texture.image.height).toBe(ATLAS_GPU_TEXTURE_HEIGHT);
    expect(ATLAS_GPU_TEXTURE_WIDTH).toBe(ATLAS_TEXTURE_WIDTH * ATLAS_TEXEL_SCALE);
    texture.dispose();
  });

  it('texel upscale replicates each texel into a scale x scale block', () => {
    const source = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 128]);
    const scaled = upscalePixelsNearest({ pixels: source, width: 2, height: 1 }, 3);
    expect(scaled.length).toBe(6 * 3 * 4);
    // Every texel in the left 3x3 block equals source texel 0, right
    // block equals source texel 1 (no interpolation baked in).
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 6; x++) {
        expect(texel(scaled, 6, x, y)).toEqual(x < 3 ? [10, 20, 30, 255] : [40, 50, 60, 128]);
      }
    }
  });

  it('mob atlas minifies with mipmaps, not point sampling', () => {
    const texture = createMobAtlasTexture();
    // Regression: Nearest minification + no mipmaps made distant
    // mobs (wool/face noise) sparkle under camera motion.
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(texture.magFilter).toBe(THREE.NearestFilter);
    texture.dispose();
  });

  it('tile UV rects are inset by the gutter inside each padded cell', () => {
    for (let tile = 0; tile < TILE_NAMES.length; tile++) {
      const rect = tileUvRect(tile);
      const col = tile % ATLAS_COLS;
      const row = Math.floor(tile / ATLAS_COLS);
      expect(rect.u0 * ATLAS_TEXTURE_WIDTH).toBeCloseTo(col * TILE_CELL_PX + TILE_GUTTER_PX);
      expect(rect.u1 * ATLAS_TEXTURE_WIDTH).toBeCloseTo(col * TILE_CELL_PX + TILE_GUTTER_PX + TILE_PX);
      expect((1 - rect.v1) * ATLAS_TEXTURE_HEIGHT).toBeCloseTo(row * TILE_CELL_PX + TILE_GUTTER_PX);
      expect((1 - rect.v0) * ATLAS_TEXTURE_HEIGHT).toBeCloseTo(row * TILE_CELL_PX + TILE_GUTTER_PX + TILE_PX);
    }
  });

  it('padded atlas replicates edge texels into the gutter, never neighbours', () => {
    const source = generateAtlasPixels();
    const padded = buildPaddedAtlasPixels(source.data);
    const sand = TILE_INDEX['sand'] ?? 0;
    const col = sand % ATLAS_COLS;
    const row = Math.floor(sand / ATLAS_COLS);
    const cellX = col * TILE_CELL_PX;
    const cellY = row * TILE_CELL_PX;
    // Tile interior matches the logical atlas exactly.
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        expect(texel(padded, ATLAS_TEXTURE_WIDTH, cellX + TILE_GUTTER_PX + x, cellY + TILE_GUTTER_PX + y)).toEqual(
          texel(source.data, source.width, col * TILE_PX + x, row * TILE_PX + y),
        );
      }
    }
    // Every gutter texel equals the nearest edge texel of the same tile.
    for (let cellOffsetY = 0; cellOffsetY < TILE_CELL_PX; cellOffsetY++) {
      for (let cellOffsetX = 0; cellOffsetX < TILE_CELL_PX; cellOffsetX++) {
        const edgeX = Math.min(TILE_PX - 1, Math.max(0, cellOffsetX - TILE_GUTTER_PX));
        const edgeY = Math.min(TILE_PX - 1, Math.max(0, cellOffsetY - TILE_GUTTER_PX));
        expect(texel(padded, ATLAS_TEXTURE_WIDTH, cellX + cellOffsetX, cellY + cellOffsetY)).toEqual(
          texel(source.data, source.width, col * TILE_PX + edgeX, row * TILE_PX + edgeY),
        );
      }
    }
  });

  it('mip averaging is stable under sub-texel shifts where point sampling flickers', () => {
    // Deterministic mechanism proof: one screen pixel covering a whole
    // noisy tile (deep minification). Point sampling (old behaviour)
    // jumps between unrelated texels as the camera drifts; the mip
    // average (new behaviour) is the tile mean regardless of shift.
    const source = generateAtlasPixels();
    const grass = TILE_INDEX['grass_top'] ?? 0;
    const originX = (grass % ATLAS_COLS) * TILE_PX;
    const originY = Math.floor(grass / ATLAS_COLS) * TILE_PX;
    const greenAt = (x: number, y: number): number =>
      texel(source.data, source.width, originX + x, originY + y)[1] ?? 0;
    // One screen pixel with a 4x4-texel footprint drifting by 1 texel
    // per frame (slow camera move at distance).
    const footprint = 4;
    const pointSamples: number[] = [];
    const mipSamples: number[] = [];
    for (let shift = 0; shift <= TILE_PX - footprint; shift++) {
      pointSamples.push(greenAt(shift + footprint / 2, TILE_PX / 2));
      let sum = 0;
      for (let y = 0; y < footprint; y++) {
        for (let x = 0; x < footprint; x++) sum += greenAt(shift + x, TILE_PX / 2 - footprint / 2 + y);
      }
      mipSamples.push(sum / (footprint * footprint));
    }
    // Old point sampling swings hard frame-to-frame (flicker); the
    // box-filtered mip sample the GPU now takes barely moves.
    expect(spread(pointSamples)).toBeGreaterThan(20);
    expect(spread(mipSamples)).toBeLessThan(spread(pointSamples) / 2);
  });
});
