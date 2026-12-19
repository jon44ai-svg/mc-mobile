import { describe, expect, it } from 'vitest';

import { AIR, BLOCK, isSolidBlock } from '../src/config/blocks';
import { DEFAULT_SEED } from '../src/config/config';
import {
  CHUNK_WATER_LEVEL,
  CHUNK_X,
  CHUNK_Y,
  CHUNK_Z,
  chunkHeightAt,
  chunkIndex,
  generateChunk,
  type ChunkPreset,
} from '../src/domain/terrain/chunk-generator';
import { TREE_CANOPY_RADIUS, chunkParams, treeOriginsNear } from '../src/domain/terrain/chunk-trees';

/**
 * Screenshot-bug invariants (2026-12-19, v0.3.0 at -9,10,8): no floating
 * flowers, sliced trunks or floating terrain in generated chunk data; if
 * these hold, the screenshots are render/streaming holes, not worldgen.
 * "Floating terrain" = non-solid surface roof (h, h-1, h-2; caves carve
 * only y <= h-3) or a terrain block above max(h+1, waterLevel).
 */
const LOG_IDS: ReadonlySet<number> = new Set([BLOCK.log, BLOCK.jungleLog, BLOCK.acaciaLog]);
const LEAF_IDS: ReadonlySet<number> = new Set([BLOCK.leaves, BLOCK.jungleLeaves, BLOCK.acaciaLeaves]);
const ABOVE_SURFACE_IDS: ReadonlySet<number> = new Set([
  ...LOG_IDS,
  ...LEAF_IDS,
  BLOCK.flower,
  BLOCK.cobble,
  BLOCK.sandstone,
]);
// Assembled 4x4 chunks around origin; assertions scan the inner 2x2
// chunks so border trees/canopies are checked with neighbours present.
const CHUNK_MIN = -2;
const CHUNK_COUNT = 4;
const SCAN_MIN = -CHUNK_X;
const SCAN_MAX = CHUNK_X - 1;
const MAX_EXAMPLES = 8;
function assemble(seed: number, preset: ChunkPreset): (x: number, y: number, z: number) => number {
  const chunks = new Map<string, Uint8Array>();
  for (let cx = CHUNK_MIN; cx < CHUNK_MIN + CHUNK_COUNT; cx++)
    for (let cz = CHUNK_MIN; cz < CHUNK_MIN + CHUNK_COUNT; cz++)
      chunks.set(`${cx},${cz}`, generateChunk(seed, cx, cz, preset));
  return (x, y, z) => {
    if (y < 0 || y >= CHUNK_Y) return AIR;
    const cx = Math.floor(x / CHUNK_X);
    const cz = Math.floor(z / CHUNK_Z);
    const data = chunks.get(`${cx},${cz}`);
    if (data === undefined) return AIR;
    return data[chunkIndex(x - cx * CHUNK_X, y, z - cz * CHUNK_Z)] ?? AIR;
  };
}
function scanWorld(seed: number, preset: ChunkPreset) {
  const get = assemble(seed, preset);
  const result = { flowers: 0, logs: 0, borderTrees: 0, violations: new Array<string>() };
  const fail = (message: string): void => {
    if (result.violations.length < MAX_EXAMPLES) result.violations.push(message);
    else result.violations[MAX_EXAMPLES] = '...more violations omitted';
  };
  const hasLogNear = (x: number, y: number, z: number): boolean => {
    for (let dx = -TREE_CANOPY_RADIUS; dx <= TREE_CANOPY_RADIUS; dx++)
      for (let dy = -TREE_CANOPY_RADIUS; dy <= TREE_CANOPY_RADIUS; dy++)
        for (let dz = -TREE_CANOPY_RADIUS; dz <= TREE_CANOPY_RADIUS; dz++)
          if (LOG_IDS.has(get(x + dx, y + dy, z + dz))) return true;
    return false;
  };
  for (let x = SCAN_MIN; x <= SCAN_MAX; x++)
    for (let z = SCAN_MIN; z <= SCAN_MAX; z++) {
      const h = chunkHeightAt(seed, x, z, preset);
      if (get(x, 0, z) !== BLOCK.bedrock) fail(`bedrock missing at ${x},0,${z}`);
      for (const y of [h, h - 1, h - 2])
        if (!isSolidBlock(get(x, y, z))) fail(`surface roof not solid at ${x},${y},${z} h=${h}`);
      for (let y = 1; y < CHUNK_Y; y++) {
        const id = get(x, y, z);
        if (y > Math.max(h + 1, CHUNK_WATER_LEVEL) && id !== AIR && !ABOVE_SURFACE_IDS.has(id))
          fail(`terrain block above surface at ${x},${y},${z} id=${id} h=${h}`);
        if (id === BLOCK.flower) {
          result.flowers++;
          const below = get(x, y - 1, z);
          const lilyOnWater = below === BLOCK.water && isSolidBlock(get(x, y - 2, z));
          if (!isSolidBlock(below) && !lilyOnWater) fail(`flower without support at ${x},${y},${z}`);
        }
        if (LOG_IDS.has(id)) {
          result.logs++;
          const below = get(x, y - 1, z);
          const branch = LOG_IDS.has(get(x + 1, y, z)) || LOG_IDS.has(get(x - 1, y, z));
          if (!LOG_IDS.has(below) && !isSolidBlock(below) && !branch)
            fail(`log without support or trunk neighbour at ${x},${y},${z}`);
        }
        if (LEAF_IDS.has(id) && !hasLogNear(x, y, z)) fail(`leaf with no log within canopy radius at ${x},${y},${z}`);
      }
    }
  const origins = treeOriginsNear(chunkParams(seed, preset, CHUNK_WATER_LEVEL), SCAN_MIN, SCAN_MIN, SCAN_MAX, SCAN_MAX);
  for (const tree of origins) {
    const localX = ((tree.x % CHUNK_X) + CHUNK_X) % CHUNK_X;
    const localZ = ((tree.z % CHUNK_Z) + CHUNK_Z) % CHUNK_Z;
    const nearBorder =
      localX < TREE_CANOPY_RADIUS ||
      localX >= CHUNK_X - TREE_CANOPY_RADIUS ||
      localZ < TREE_CANOPY_RADIUS ||
      localZ >= CHUNK_Z - TREE_CANOPY_RADIUS;
    if (!nearBorder) continue;
    result.borderTrees++;
    if (!isSolidBlock(get(tree.x, tree.groundY, tree.z)))
      fail(`border tree ground not solid at ${tree.x},${tree.groundY},${tree.z}`);
    for (let y = tree.groundY + 1; y <= tree.groundY + tree.trunk; y++)
      if (!LOG_IDS.has(get(tree.x, y, tree.z))) fail(`border tree trunk sliced at ${tree.x},${y},${tree.z}`);
  }
  return result;
}
describe('worldgen invariants: no floating flowers/terrain, no sliced trunks', () => {
  it('holds around origin (incl. screenshot column -9,8) across seeds and presets', () => {
    const worlds: { seed: number; preset: ChunkPreset }[] = [DEFAULT_SEED, 0, 42, -7, 777, 20261219].map((seed) => ({
      seed,
      preset: 'normal',
    }));
    worlds.push({ seed: DEFAULT_SEED, preset: 'flat' }, { seed: DEFAULT_SEED, preset: 'mountains' });
    let flowers = 0;
    let logs = 0;
    let borderTrees = 0;
    for (const { seed, preset } of worlds) {
      const scan = scanWorld(seed, preset);
      flowers += scan.flowers;
      logs += scan.logs;
      borderTrees += scan.borderTrees;
      expect(scan.violations, `seed=${seed} preset=${preset}`).toEqual([]);
    }
    // Non-vacuous: the scans really saw flowers, trunks and border trees.
    expect(flowers).toBeGreaterThan(50);
    expect(logs).toBeGreaterThan(500);
    expect(borderTrees).toBeGreaterThan(20);
    // 128 chunks at 96 tall: generation alone exceeds the 5s default
    // on a loaded machine.
  }, 60_000);

  it('screenshot column: default-seed terrain at (-9,8) has a solid surface roof', () => {
    // HUD showed the player at -9,10,8 inside generated solid terrain in
    // the old 40-tall world: the screenshot slices cannot be the
    // generated surface. At 96 tall the same column's surface is y=36.
    const get = assemble(DEFAULT_SEED, 'normal');
    const h = chunkHeightAt(DEFAULT_SEED, -9, 8);
    expect(h).toBeGreaterThan(CHUNK_WATER_LEVEL);
    for (const y of [h, h - 1, h - 2]) expect(isSolidBlock(get(-9, y, 8))).toBe(true);
  });
});
