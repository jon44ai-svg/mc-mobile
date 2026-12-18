import { describe, expect, it } from 'vitest';

import { fillWindow } from '../src/application/world-window';
import { BLOCK, BLOCKS } from '../src/config/blocks';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../src/config/config';
import { ChunkedWorld } from '../src/domain/chunked-world';
import { buildLightTable, computeLighting, MAX_LIGHT } from '../src/domain/lighting';
import type { LightingResult } from '../src/domain/lighting';
import { World } from '../src/domain/world';
import { chunkKeysWithChangedLight } from '../src/infrastructure/render/chunk-lighting';

const WORLD_X = CHUNK_SIZE * 2;
const WORLD_Z = CHUNK_SIZE;
const indexOf = (x: number, y: number, z: number): number => (y * WORLD_Z + z) * WORLD_X + x;

function lightingWithSkyAt(x: number, y: number, z: number, level: number): LightingResult {
  const sky = new Uint8Array(WORLD_X * WORLD_HEIGHT * WORLD_Z);
  sky[indexOf(x, y, z)] = level;
  return { block: new Uint8Array(sky.length), sky };
}

function changedKeys(x: number, y: number, z: number): string[] {
  const previous = lightingWithSkyAt(x, y, z, 0);
  const next = lightingWithSkyAt(x, y, z, MAX_LIGHT);
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; toSorted is ES2023, lib is ES2022
  return [...chunkKeysWithChangedLight(previous, next, { sx: WORLD_X, sz: WORLD_Z }, CHUNK_SIZE)].sort();
}

describe('chunkKeysWithChangedLight: border cells dirty face-sampling neighbours', () => {
  it('a changed cell just across a chunk border dirties the chunk whose faces sample it', () => {
    // Mesher samples face light in the cell the face opens onto, so a
    // block at x=15 (chunk 0) is lit by cell x=16 (chunk 1). Changing
    // only x=16 must remesh chunk 0 or its border wall stays black.
    expect(changedKeys(CHUNK_SIZE, 8, 8)).toEqual(['0,0,0', '1,0,0']);
    expect(changedKeys(CHUNK_SIZE - 1, 8, 8)).toEqual(['0,0,0', '1,0,0']);
  });

  it('border cells on y and z dirty their axis neighbours too', () => {
    expect(changedKeys(8, CHUNK_SIZE, 8)).toContain('0,0,0');
    expect(changedKeys(8, CHUNK_SIZE, 8)).toContain('0,1,0');
    expect(changedKeys(8, 8, CHUNK_SIZE - 1)).toContain('0,0,1');
  });

  it('an interior changed cell dirties only its own chunk', () => {
    expect(changedKeys(8, 8, 8)).toEqual(['0,0,0']);
  });

  it('opening a roof over the border column relights and dirties both chunks', () => {
    const data = new Uint8Array(WORLD_X * WORLD_HEIGHT * WORLD_Z);
    const table = buildLightTable(BLOCKS);
    const light = (): LightingResult => computeLighting({ data, sx: WORLD_X, sy: WORLD_HEIGHT, sz: WORLD_Z, table });
    // Stone wall plane on the chunk-0 border; roof over all of chunk 1
    // so no sideways sky spill reaches the x=16 column.
    for (let y = 0; y < WORLD_HEIGHT; y++)
      for (let z = 0; z < WORLD_Z; z++) data[indexOf(CHUNK_SIZE - 1, y, z)] = BLOCK.stone;
    for (let x = CHUNK_SIZE; x < WORLD_X; x++) for (let z = 0; z < WORLD_Z; z++) data[indexOf(x, 20, z)] = BLOCK.stone;
    const roofed = light();
    expect(roofed.sky[indexOf(CHUNK_SIZE, 8, 8)]).toBe(0);
    data[indexOf(CHUNK_SIZE, 20, 8)] = 0;
    const opened = light();
    expect(opened.sky[indexOf(CHUNK_SIZE, 8, 8)]).toBe(MAX_LIGHT);
    const keys = chunkKeysWithChangedLight(roofed, opened, { sx: WORLD_X, sz: WORLD_Z }, CHUNK_SIZE);
    expect(keys).toContain('0,0,0');
    expect(keys).toContain('1,0,0');
  });
});

describe('sky light in a streamed window at negative coordinates', () => {
  it('surface air at chunk borders is fully sky-lit in daylight', () => {
    const chunked = new ChunkedWorld({ seed: 1337, preset: 'normal' });
    const world = new World({ sizeX: 48, sizeY: WORLD_HEIGHT, sizeZ: 48 });
    // Window covering the screenshot position (-9, 10, 8).
    fillWindow(world, chunked, { x: -48, z: -16 });
    const { sky } = computeLighting({
      data: world.data,
      sx: world.sx,
      sy: world.sy,
      sz: world.sz,
      table: buildLightTable(BLOCKS),
    });
    const at = (x: number, y: number, z: number): number => sky[(y * world.sz + z) * world.sx + x] ?? 0;
    let borderSurfaceCells = 0;
    for (let z = 0; z < world.sz; z++) {
      for (let x = 0; x < world.sx; x++) {
        if (x % CHUNK_SIZE !== 0 && z % CHUNK_SIZE !== 0) continue;
        for (let y = world.sy - 1; y > 0; y--) {
          const id = world.data[(y * world.sz + z) * world.sx + x] ?? 0;
          if (id === 0) continue;
          // First solid from the top: the air above it faces open sky
          // unless a canopy shades it, so it must never be pitch black.
          expect(at(x, y + 1, z)).toBeGreaterThan(0);
          borderSurfaceCells++;
          break;
        }
      }
    }
    expect(borderSurfaceCells).toBeGreaterThan(0);
  });
});
