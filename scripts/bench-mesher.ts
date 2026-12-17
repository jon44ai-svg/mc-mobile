/**
 * Mesher kernel bench: 16^3 vs 32^3 chunk remesh on terrain-like data.
 * Run: bun scripts/bench-mesher.ts
 *
 * Decision context (docs/DECISIONS.md): Rust/WASM meshing is revisited
 * only if p95 remesh exceeds ~4ms/chunk on a target phone after the
 * optimized-JS + worker path. Desktop numbers here are the baseline;
 * expect roughly 3-5x slower on a mid-range phone.
 */
import { BLOCK, BLOCKS } from '../src/config/blocks';
import { buildBlockTable, meshChunk } from '../src/infrastructure/render/mesher-kernel';

const table = buildBlockTable(BLOCKS);

/** Deterministic rolling terrain with trees, water and caves-ish noise. */
function makeTerrain(sx: number, sy: number, sz: number): Uint8Array {
  const data = new Uint8Array(sx * sy * sz);
  const set = (x: number, y: number, z: number, id: number): void => {
    if (x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz) data[(y * sz + z) * sx + x] = id;
  };
  const height = (x: number, z: number): number =>
    Math.floor(sy * 0.45 + Math.sin(x * 0.31) * 4 + Math.cos(z * 0.27) * 4 + Math.sin((x + z) * 0.11) * 3);
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      const h = height(x, z);
      for (let y = 0; y <= h; y++) {
        const id = y === 0 ? BLOCK.bedrock : y === h ? BLOCK.grass : y > h - 3 ? BLOCK.dirt : BLOCK.stone;
        set(x, y, z, id);
      }
      const waterLevel = Math.floor(sy * 0.42);
      for (let y = h + 1; y <= waterLevel; y++) set(x, y, z, BLOCK.water);
      // Sparse trees + flowers so cutout/cross paths are exercised.
      if ((x * 31 + z * 17) % 61 === 0 && h > waterLevel) {
        for (let y = h + 1; y <= h + 4; y++) set(x, y, z, BLOCK.log);
        for (let dy = 3; dy <= 5; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
              if (dx !== 0 || dz !== 0 || dy === 5) set(x + dx, h + dy, z + dz, BLOCK.leaves);
            }
          }
        }
      } else if ((x * 13 + z * 7) % 37 === 0 && h > waterLevel) {
        set(x, h + 1, z, BLOCK.flower);
      }
    }
  }
  return data;
}

interface BenchResult {
  readonly label: string;
  readonly quads: number;
  readonly meanMs: number;
  readonly p95Ms: number;
  readonly medianMs: number;
  readonly minMs: number;
}

function bench(label: string, size: number, iterations: number): BenchResult {
  const sx = 64;
  const sy = 48;
  const sz = 64;
  const data = makeTerrain(sx, sy, sz);
  const origin = { originX: 16, originY: 8, originZ: 16 };
  const run = (): number => {
    const m = meshChunk({
      data,
      sx,
      sy,
      sz,
      ...origin,
      sizeX: size,
      sizeY: size,
      sizeZ: size,
      table,
    });
    return m.opaque.quadCount + m.translucent.quadCount;
  };
  let quads = 0;
  for (let i = 0; i < 10; i++) quads = run(); // warm up JIT
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    quads = run();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  return {
    label,
    quads,
    meanMs: mean,
    p95Ms: times[Math.floor(times.length * 0.95)] ?? mean,
    medianMs: times[Math.floor(times.length / 2)] ?? mean,
    minMs: times[0] ?? mean,
  };
}

const results = [bench('16^3 chunk', 16, 200), bench('32^3 chunk', 32, 60)];
for (const r of results) {
  console.log(
    `${r.label}: quads=${r.quads} mean=${r.meanMs.toFixed(3)}ms p95=${r.p95Ms.toFixed(3)}ms min=${r.minMs.toFixed(3)}ms`,
  );
}
const [a, b] = results;
if (a && b) {
  console.log(
    `32^3 covers 8x the voxels of 16^3 for ${(b.meanMs / a.meanMs).toFixed(2)}x the mean remesh time; ` +
      `per-16^3-equivalent ${(b.meanMs / 8).toFixed(3)}ms vs ${a.meanMs.toFixed(3)}ms.`,
  );
}
