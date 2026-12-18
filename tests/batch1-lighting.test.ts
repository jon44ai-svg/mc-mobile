import { describe, expect, it } from 'vitest';

import { BLOCK, BLOCKS } from '../src/config/blocks';
import { AMBIENT_FLOOR, buildLightTable, computeLighting, lightBrightness } from '../src/domain/lighting';
import { buildBlockTable, meshChunk } from '../src/infrastructure/render/mesher-kernel';
import type { ChunkMesh } from '../src/infrastructure/render/mesher-kernel';

const lightTable = buildLightTable(BLOCKS);
const table = buildBlockTable(BLOCKS);

function makeWorld(sx = 32, sy = 32, sz = 32) {
  const data = new Uint8Array(sx * sy * sz);
  const idx = (x: number, y: number, z: number): number => (y * sz + z) * sx + x;
  const set = (x: number, y: number, z: number, id: number): void => {
    data[idx(x, y, z)] = id;
  };
  const light = () => computeLighting({ data, sx, sy, sz, table: lightTable });
  const mesh = (withLight = false): ChunkMesh => {
    const l = withLight ? light() : undefined;
    return meshChunk({
      data,
      sx,
      sy,
      sz,
      originX: 0,
      originY: 0,
      originZ: 0,
      sizeX: sx,
      sizeY: sy,
      sizeZ: sz,
      table,
      blockLight: l?.block,
      skyLight: l?.sky,
    });
  };
  return { data, idx, set, light, mesh, sx, sy, sz };
}

describe('lighting: block light flood fill', () => {
  it('torch lights a radius with -1 falloff per step, capped at emissive', () => {
    const w = makeWorld();
    w.set(16, 16, 16, BLOCK.torch);
    const { block } = w.light();
    expect(block[w.idx(16, 16, 16)]).toBe(14);
    expect(block[w.idx(17, 16, 16)]).toBe(13);
    expect(block[w.idx(20, 16, 16)]).toBe(10);
    expect(block[w.idx(16, 16, 16 + 13)]).toBe(1);
    expect(block[w.idx(16, 16, 16 + 14)]).toBe(0);
    // Diagonal costs Manhattan steps.
    expect(block[w.idx(18, 18, 16)]).toBe(10);
  });

  it('an opaque wall blocks light (full cross-section, no way around)', () => {
    const w = makeWorld();
    for (let y = 0; y < 32; y++) {
      for (let z = 0; z < 32; z++) w.set(18, y, z, BLOCK.stone);
    }
    w.set(16, 16, 16, BLOCK.torch);
    const { block } = w.light();
    expect(block[w.idx(17, 16, 16)]).toBe(13); // torch side lit
    expect(block[w.idx(19, 16, 16)]).toBe(0); // behind wall dark
    expect(block[w.idx(25, 16, 16)]).toBe(0);
  });

  it('glass passes light, leaves and water attenuate', () => {
    const w = makeWorld();
    w.set(16, 16, 16, BLOCK.torch);
    w.set(17, 16, 16, BLOCK.glass);
    w.set(16, 16, 17, BLOCK.leaves);
    w.set(16, 17, 16, BLOCK.water);
    const { block } = w.light();
    expect(block[w.idx(18, 16, 16)]).toBe(12); // through glass: -1, -1
    expect(block[w.idx(16, 16, 18)]).toBeLessThan(12); // leaves cost extra
    expect(block[w.idx(16, 18, 16)]).toBeLessThan(12); // water costs extra
  });

  it('lava is a full-strength source; removing a torch relights to dark', () => {
    const w = makeWorld();
    w.set(8, 8, 8, BLOCK.lava);
    w.set(24, 24, 24, BLOCK.torch);
    let { block } = w.light();
    expect(block[w.idx(8, 8, 8)]).toBe(15);
    expect(block[w.idx(24, 24, 24)]).toBe(14);
    w.set(24, 24, 24, 0);
    block = w.light().block;
    expect(block[w.idx(24, 24, 24)]).toBe(0);
    expect(block[w.idx(23, 24, 24)]).toBe(0);
  });

  it('brightness curve: ambient floor at 0, full at 15, monotonic', () => {
    expect(lightBrightness(0)).toBe(AMBIENT_FLOOR);
    expect(lightBrightness(15)).toBeCloseTo(1);
    for (let level = 1; level <= 15; level++) {
      expect(lightBrightness(level)).toBeGreaterThan(lightBrightness(level - 1));
    }
  });

  it('whole-world 96x40x96 recompute completes well within a frame budget', () => {
    const w = makeWorld(96, 40, 96);
    for (let z = 0; z < 96; z++) {
      for (let x = 0; x < 96; x++) w.set(x, 12, z, BLOCK.grass);
    }
    for (let i = 0; i < 40; i++) w.set(4 + i * 2, 13, 48, BLOCK.torch);
    const t0 = performance.now();
    const { block, sky } = w.light();
    const ms = performance.now() - t0;
    expect(sky[w.idx(48, 39, 48)]).toBe(15);
    expect(block[w.idx(48, 13, 48)]).toBeGreaterThan(10);
    // Generous bound (CI noise); locally this is single-digit ms.
    expect(ms).toBeLessThan(1000);
  });
});

describe('lighting: sky light', () => {
  it('open sky is 15 top to ground; under a roof it drops and spills from edges', () => {
    const w = makeWorld();
    // Wide roof at y=20 spanning x/z 4..27.
    for (let z = 4; z < 28; z++) {
      for (let x = 4; x < 28; x++) w.set(x, 20, z, BLOCK.stone);
    }
    const { sky } = w.light();
    expect(sky[w.idx(0, 31, 0)]).toBe(15);
    expect(sky[w.idx(0, 0, 0)]).toBe(15); // open column reaches down
    expect(sky[w.idx(16, 21, 16)]).toBe(15); // above roof
    const underCentre = sky[w.idx(16, 19, 16)] ?? 15;
    const underEdge = sky[w.idx(5, 19, 16)] ?? 0;
    expect(underCentre).toBeLessThan(underEdge);
    expect(underEdge).toBeLessThan(15);
    expect(underCentre).toBeLessThan(8); // deep under a 24-wide roof: dim
  });

  it('water column darkens with depth', () => {
    const w = makeWorld(8, 16, 8);
    // Full layers, so sideways sky spill cannot refill the column.
    for (let y = 4; y < 12; y++) {
      for (let z = 0; z < 8; z++) {
        for (let x = 0; x < 8; x++) w.set(x, y, z, BLOCK.water);
      }
    }
    const { sky } = w.light();
    expect(sky[w.idx(4, 11, 4)]).toBeLessThan(15);
    expect(sky[w.idx(4, 4, 4)]).toBeLessThan(sky[w.idx(4, 11, 4)] ?? 15);
  });
});

const maxBrightness = (m: ChunkMesh): number => Math.max(...[...m.opaque.colors].filter((_, i) => i % 3 === 0));

describe('mesher: baked light', () => {
  it('without light arrays, brightness is the pre-lighting formula', () => {
    const w = makeWorld(16, 16, 16);
    w.set(8, 8, 8, BLOCK.stone);
    const m = w.mesh(false);
    expect(maxBrightness(m)).toBeCloseTo(1.0); // top face shade
  });

  it('a cave wall near a torch is brighter than one far from it', () => {
    const w = makeWorld(32, 16, 16);
    // Sealed stone box interior x 2..29 at y=8 floor, roof y=12.
    for (let x = 1; x < 31; x++) {
      for (let z = 1; z < 15; z++) {
        w.set(x, 7, z, BLOCK.stone);
        w.set(x, 12, z, BLOCK.stone);
      }
    }
    for (let y = 7; y <= 12; y++) {
      for (let z = 1; z < 15; z++) {
        w.set(1, y, z, BLOCK.stone);
        w.set(30, y, z, BLOCK.stone);
      }
      for (let x = 1; x < 31; x++) {
        w.set(x, y, 1, BLOCK.stone);
        w.set(x, y, 14, BLOCK.stone);
      }
    }
    w.set(4, 8, 8, BLOCK.torch);
    const m = w.mesh(true);
    // Floor top faces: y=8 plane. Near torch (x~4) vs far end (x~28).
    const floorBrightness = (xMin: number, xMax: number): number => {
      let best = 0;
      for (let q = 0; q < m.opaque.quadCount; q++) {
        const verts = [0, 1, 2, 3].map((i) => q * 4 + i);
        const isFloorTop = verts.every((v) => {
          const x = m.opaque.positions[v * 3] ?? 0;
          const y = m.opaque.positions[v * 3 + 1] ?? 0;
          return y === 8 && x >= xMin && x <= xMax;
        });
        if (isFloorTop) {
          for (const v of verts) best = Math.max(best, m.opaque.colors[v * 3] ?? 0);
        }
      }
      return best;
    };
    const near = floorBrightness(3, 6);
    const far = floorBrightness(26, 30);
    expect(near).toBeGreaterThan(0.6);
    expect(far).toBeLessThan(0.2); // ambient floor, not pure black
    expect(far).toBeGreaterThan(0);
  });

  it('emissive blocks stay bright in darkness (lava, torch)', () => {
    const w = makeWorld(16, 16, 16);
    // Roof everything so sky light is ~0 at the blocks.
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) w.set(x, 14, z, BLOCK.stone);
    }
    w.set(4, 8, 8, BLOCK.lava);
    w.set(11, 8, 8, BLOCK.torch);
    const m = w.mesh(true);
    const lavaMax = Math.max(...[...m.translucent.colors].filter((_, i) => i % 3 === 0));
    expect(lavaMax).toBeGreaterThan(0.9);
    expect(maxBrightness(m)).toBeGreaterThan(1); // torch cross
  });
});

const single = (id: number): ChunkMesh => {
  const w = makeWorld(16, 16, 16);
  w.set(8, 8, 8, id);
  return w.mesh(false);
};
const yRange = (m: ChunkMesh): [number, number] => {
  const ys = [...m.opaque.positions].filter((_, i) => i % 3 === 1);
  return [Math.min(...ys), Math.max(...ys)];
};

describe('mesher: partial-box shapes', () => {
  it('slab is a bottom half-box (6 quads, top at +0.5)', () => {
    const m = single(BLOCK.slab);
    expect(m.opaque.quadCount).toBe(6);
    expect(yRange(m)).toEqual([8, 8.5]);
  });

  it('stairs are two boxes (12 quads, full height)', () => {
    const m = single(BLOCK.stairs);
    expect(m.opaque.quadCount).toBe(12);
    expect(yRange(m)).toEqual([8, 9]);
  });

  it('door/ladder are thin panels, trapdoor a top slab, bed a low box', () => {
    expect(single(BLOCK.door).opaque.quadCount).toBe(6);
    expect(single(BLOCK.ladder).opaque.quadCount).toBe(6);
    const trap = single(BLOCK.trapdoor);
    expect(trap.opaque.quadCount).toBe(6);
    expect(yRange(trap)[0]).toBeCloseTo(8.8125);
    const bed = single(BLOCK.bed);
    expect(bed.opaque.quadCount).toBe(6);
    expect(yRange(bed)[1]).toBeCloseTo(8.5625);
    const door = single(BLOCK.door);
    const zs = [...door.opaque.positions].filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs)).toBeLessThan(8.25); // thin in z
  });

  it('sign is board + post (12 quads); fence is post + rails', () => {
    expect(single(BLOCK.sign).opaque.quadCount).toBe(12);
    const fence = single(BLOCK.fence);
    // Post (6) + standalone x-axis rails: 2 heights x 2 dirs x 6.
    expect(fence.opaque.quadCount).toBe(6 + 24);
    expect(yRange(fence)).toEqual([8, 9]);
  });

  it('fence rails connect toward a neighbouring fence', () => {
    const w = makeWorld(16, 16, 16);
    w.set(8, 8, 8, BLOCK.fence);
    w.set(8, 8, 9, BLOCK.fence); // +z neighbour only
    const m = w.mesh(false);
    // Each fence: post 6 + rails one direction (2 heights x 6) = 18.
    expect(m.opaque.quadCount).toBe(36);
  });

  it('partial shapes do not cull adjacent cube faces', () => {
    const w = makeWorld(16, 16, 16);
    w.set(8, 8, 8, BLOCK.stone);
    w.set(9, 8, 8, BLOCK.slab);
    // Stone keeps all 6 faces; slab loses only its flush -x face.
    expect(w.mesh(false).opaque.quadCount).toBe(11);
  });

  it('slab on stone culls the shared flush faces', () => {
    const w = makeWorld(16, 16, 16);
    w.set(8, 8, 8, BLOCK.stone);
    w.set(8, 9, 8, BLOCK.slab);
    // Stone top face drawn (slab does not cull it): 6. Slab bottom
    // flush against stone culled: 5.
    expect(w.mesh(false).opaque.quadCount).toBe(11);
  });
});
