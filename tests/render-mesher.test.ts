import { describe, expect, it } from 'vitest';

import { BLOCK, BLOCKS } from '../src/config/blocks';
import {
  ATLAS_COLS,
  ATLAS_ROWS,
  LIQUID_SURFACE_HEIGHT,
  TILE_INDEX,
  TILE_NAMES,
  buildBlockTable,
  meshChunk,
  tileUvRect,
} from '../src/infrastructure/render/mesher-kernel';
import type { ChunkMesh, MeshBuffers } from '../src/infrastructure/render/mesher-kernel';
import { generateAtlasPixels, getTileIconDataUrl, tileUvByName } from '../src/infrastructure/render/texture-atlas';

const table = buildBlockTable(BLOCKS);

function makeWorld(sx = 16, sy = 16, sz = 16) {
  const data = new Uint8Array(sx * sy * sz);
  const set = (x: number, y: number, z: number, id: number): void => {
    data[(y * sz + z) * sx + x] = id;
  };
  const mesh = (originX = 0, originY = 0, originZ = 0, size = 16): ChunkMesh =>
    meshChunk({ data, sx, sy, sz, originX, originY, originZ, sizeX: size, sizeY: size, sizeZ: size, table });
  return { data, set, mesh, sx, sy, sz };
}

const brightnessAt = (buffers: MeshBuffers, vertex: number): number => buffers.colors[vertex * 3] ?? -1;

describe('mesher kernel: face culling', () => {
  it('single block emits 6 faces, empty world emits none', () => {
    const w = makeWorld();
    expect(w.mesh().opaque.quadCount).toBe(0);
    w.set(8, 8, 8, BLOCK.stone);
    const m = w.mesh();
    expect(m.opaque.quadCount).toBe(6);
    expect(m.translucent.quadCount).toBe(0);
    expect(m.opaque.positions.length).toBe(6 * 4 * 3);
    expect(m.opaque.indices.length).toBe(6 * 6);
  });

  it('adjacent opaque blocks cull the shared faces', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.stone);
    w.set(9, 8, 8, BLOCK.dirt);
    expect(w.mesh().opaque.quadCount).toBe(10);
  });

  it('solid 16^3 chunk only emits its shell', () => {
    const w = makeWorld();
    w.data.fill(BLOCK.stone);
    expect(w.mesh().opaque.quadCount).toBe(6 * 16 * 16);
  });

  it('positions are relative to the chunk origin', () => {
    const w = makeWorld(32, 16, 16);
    w.set(20, 4, 4, BLOCK.stone);
    const m = w.mesh(16, 0, 0);
    const xs = [...m.opaque.positions].filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBe(4);
    expect(Math.max(...xs)).toBe(5);
  });

  it('chunk borders cull against neighbours outside the chunk', () => {
    const w = makeWorld(32, 16, 16);
    w.set(15, 8, 8, BLOCK.stone); // last column of chunk 0
    w.set(16, 8, 8, BLOCK.stone); // first column of chunk 1
    // Each chunk sees one block with its border face culled: 5 faces.
    expect(w.mesh(0, 0, 0).opaque.quadCount).toBe(5);
    expect(w.mesh(16, 0, 0).opaque.quadCount).toBe(5);
  });

  it('unknown block ids are skipped, not crashed on', () => {
    const w = makeWorld();
    w.set(8, 8, 8, 250);
    expect(w.mesh().opaque.quadCount).toBe(0);
  });
});

describe('mesher kernel: transparency rules', () => {
  it('glass-glass and water-water interior faces cull; buckets split', () => {
    const w = makeWorld();
    w.set(4, 8, 8, BLOCK.glass);
    w.set(5, 8, 8, BLOCK.glass);
    w.set(10, 8, 8, BLOCK.water);
    w.set(11, 8, 8, BLOCK.water);
    const m = w.mesh();
    expect(m.opaque.quadCount).toBe(0);
    expect(m.translucent.quadCount).toBe(20);
  });

  it('opaque face against glass/water/leaves is drawn', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.stone);
    w.set(9, 8, 8, BLOCK.glass);
    w.set(7, 8, 8, BLOCK.leaves);
    const m = w.mesh();
    // Stone: 6 faces (glass/leaves don't occlude). Leaves: 5 (stone side
    // culled). Glass: 5 (stone side culled).
    expect(m.opaque.quadCount).toBe(11);
    expect(m.translucent.quadCount).toBe(5);
  });

  it('leaves-leaves draws (cutout holes), leaves against glass draws both sides', () => {
    const w = makeWorld();
    w.set(4, 8, 8, BLOCK.leaves);
    w.set(5, 8, 8, BLOCK.leaves);
    w.set(10, 8, 8, BLOCK.leaves);
    w.set(11, 8, 8, BLOCK.glass);
    const m = w.mesh();
    expect(m.opaque.quadCount).toBe(12 + 6);
    expect(m.translucent.quadCount).toBe(6);
  });

  it('glass against water draws both faces (different translucent ids)', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.glass);
    w.set(9, 8, 8, BLOCK.water);
    expect(w.mesh().translucent.quadCount).toBe(12);
  });
});

// Brightness of the four vertices of the top face of block (8,8,8):
// the quad whose vertices all sit at y=9 within x/z in [8,9].
const topFace = (m: ChunkMesh): { x: number; z: number; b: number }[] => {
  const out: { x: number; z: number; b: number }[] = [];
  for (let q = 0; q < m.opaque.quadCount; q++) {
    const verts = [0, 1, 2, 3].map((i) => q * 4 + i);
    const isTop = verts.every((v) => {
      const x = m.opaque.positions[v * 3] ?? 0;
      const y = m.opaque.positions[v * 3 + 1] ?? 0;
      const z = m.opaque.positions[v * 3 + 2] ?? 0;
      return y === 9 && x >= 8 && x <= 9 && z >= 8 && z <= 9;
    });
    if (isTop) {
      for (const v of verts) {
        out.push({
          x: m.opaque.positions[v * 3] ?? 0,
          z: m.opaque.positions[v * 3 + 2] ?? 0,
          b: brightnessAt(m.opaque, v),
        });
      }
    }
  }
  return out;
};

describe('mesher kernel: AO, shade, emissive', () => {
  it('top face is brighter than bottom face', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.stone);
    const m = w.mesh();
    const values = [...m.opaque.colors].filter((_, i) => i % 3 === 0);
    expect(Math.max(...values)).toBeCloseTo(1.0);
    expect(Math.min(...values)).toBeCloseTo(0.5);
  });

  it('a corner occluder darkens only the nearest top vertex', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.stone);
    expect(topFace(w.mesh()).every((v) => v.b === 1)).toBe(true);
    w.set(9, 9, 9, BLOCK.stone); // above the (+x,+z) corner
    const after = topFace(w.mesh());
    expect(after).toHaveLength(4);
    const nearest = after.find((v) => v.x === 9 && v.z === 9);
    expect(nearest?.b).toBeLessThan(1);
    expect(Math.min(...after.map((v) => v.b))).toBe(nearest?.b);
    expect(Math.max(...after.map((v) => v.b))).toBe(1);
  });

  it('side+side occlusion gives the darkest AO level', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.stone);
    w.set(9, 9, 8, BLOCK.stone); // side occluder for top face +x edge
    w.set(8, 9, 9, BLOCK.stone); // side occluder for top face +z edge
    const corner = topFace(w.mesh()).find((v) => v.x === 9 && v.z === 9);
    // Top shade 1.0 x AO level 0 curve value.
    expect(corner?.b).toBeCloseTo(0.45);
  });

  it('emissive blocks are boosted (torch cross, diamond ore)', () => {
    const w = makeWorld();
    w.set(4, 8, 8, BLOCK.torch);
    w.set(10, 8, 8, BLOCK.diamondOre);
    const m = w.mesh();
    const values = [...m.opaque.colors].filter((_, i) => i % 3 === 0);
    expect(Math.max(...values)).toBeGreaterThan(1);
  });
});

describe('mesher kernel: cross and liquid blocks', () => {
  it('flower/torch emit two double-wound diagonal quads in opaque bucket', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.flower);
    const m = w.mesh();
    expect(m.opaque.quadCount).toBe(4);
    expect(m.translucent.quadCount).toBe(0);
    const ys = [...m.opaque.positions].filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(8);
    expect(Math.max(...ys)).toBeCloseTo(8.92);
  });

  it('cross blocks do not occlude neighbouring faces', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.stone);
    w.set(9, 8, 8, BLOCK.flower);
    // Stone 6 + flower 4.
    expect(w.mesh().opaque.quadCount).toBe(10);
  });

  it('water surface is lowered unless water is above', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.water);
    const single = w.mesh();
    const ys = [...single.translucent.positions].filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(8 + LIQUID_SURFACE_HEIGHT);

    w.set(8, 9, 8, BLOCK.water);
    const stacked = w.mesh();
    const ys2 = [...stacked.translucent.positions].filter((_, i) => i % 3 === 1);
    // Lower block now reaches full height; upper surface still lowered.
    expect(ys2).toContain(9);
    expect(Math.max(...ys2)).toBeCloseTo(9 + LIQUID_SURFACE_HEIGHT);
  });
});

describe('atlas tile map', () => {
  it('every BLOCKS tile exists in TILE_INDEX and fits the atlas grid', () => {
    for (const def of Object.values(BLOCKS)) {
      for (const tile of [def.tiles.top, def.tiles.side, def.tiles.bottom]) {
        const index = TILE_INDEX[tile];
        expect(index, `tile ${tile}`).toBeDefined();
        expect(index ?? -1).toBeLessThan(ATLAS_COLS * ATLAS_ROWS);
      }
    }
    expect(TILE_NAMES.length).toBeLessThanOrEqual(ATLAS_COLS * ATLAS_ROWS);
  });

  it('tileUvRect maps index to the right cell with v1 above v0', () => {
    // Gutter-padded GPU atlas: tile 0 is inset 8px in its 32px cell
    // of the 256px texture (see atlas-layout.ts / flicker-atlas test).
    expect(tileUvRect(0)).toEqual({ u0: 8 / 256, v0: 1 - 24 / 256, u1: 24 / 256, v1: 1 - 8 / 256 });
    const last = tileUvRect(TILE_NAMES.length - 1);
    expect(last.u1).toBeLessThanOrEqual(1);
    expect(last.v0).toBeGreaterThanOrEqual(0);
    expect(tileUvByName('grass_top')).toEqual(tileUvRect(0));
    expect(tileUvByName('nope')).toBeUndefined();
  });

  it('grass side face uses grass_side tile, top uses grass_top', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.grass);
    const m = w.mesh();
    const us = new Set<number>();
    for (let i = 0; i < m.opaque.uvs.length; i += 2) us.add(Math.round((m.opaque.uvs[i] ?? 0) * 1000));
    // Gutter-padded cells (x1000): grass_top u0=31, grass_side u0=156,
    // dirt u0=281 (8px gutter in 32px cells of the 256px atlas).
    expect(us.has(31)).toBe(true);
    expect(us.has(156)).toBe(true);
    expect(us.has(281)).toBe(true);
  });

  it('atlas pixels are deterministic and sized to the grid', () => {
    const a = generateAtlasPixels();
    const b = generateAtlasPixels();
    expect(a.width).toBe(ATLAS_COLS * 16);
    expect(a.height).toBe(ATLAS_ROWS * 16);
    expect([...a.data]).toEqual([...b.data]);
    // Leaves have transparent holes; glass centre is mostly transparent.
    const leaves = TILE_INDEX['leaves'] ?? 0;
    const ox = (leaves % ATLAS_COLS) * 16;
    const oy = Math.floor(leaves / ATLAS_COLS) * 16;
    let transparent = 0;
    for (let py = 0; py < 16; py++) {
      for (let px = 0; px < 16; px++) {
        if (a.data[((oy + py) * a.width + ox + px) * 4 + 3] === 0) transparent++;
      }
    }
    expect(transparent).toBeGreaterThan(0);
    expect(transparent).toBeLessThan(256);
  });

  it('icon helper returns null without a DOM', () => {
    expect(getTileIconDataUrl('grass_top')).toBeNull();
    expect(getTileIconDataUrl('nope')).toBeNull();
  });
});
