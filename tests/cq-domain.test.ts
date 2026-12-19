import { describe, expect, it } from 'vitest';

import { computeLighting } from '../src/domain/lighting';

describe('cq-domain regressions', () => {
  it('lighting flood is not dropped when the queue holds every voxel', () => {
    // Alternating bright/dim emitters seed all 64 cells: the old
    // head===tail ring read a full queue as empty and never spread,
    // leaving dim cells at 2 instead of 14 (bright neighbour - 1).
    const data = new Uint8Array(64);
    for (let i = 0; i < 64; i++) data[i] = i % 2 === 0 ? 1 : 2;
    const table = [undefined, { emissive: 15, opacity: 0 }, { emissive: 2, opacity: 0 }];
    const { block } = computeLighting({ data, sx: 4, sy: 4, sz: 4, table });
    expect(Math.min(...block)).toBe(14);
  });
});

import { RECIPES } from '../src/config/items';
import { GRID_RECIPES, gridRecipeInputs, matchGrid } from '../src/domain/grid-crafting';

describe('recipe registries', () => {
  it('every tap recipe is grid-craftable with identical output/count/inputs', () => {
    for (const tap of RECIPES) {
      const grid = GRID_RECIPES.find((r) => r.id === tap.id);
      expect(grid).toBeDefined();
      expect(grid?.output).toBe(tap.output);
      expect(grid?.count).toBe(tap.count);
      expect(grid === undefined ? {} : gridRecipeInputs(grid)).toEqual(tap.inputs);
    }
  });

  it('iron axe and shovel match on the grid', () => {
    const axe = ['iron', 'iron', null, 'iron', 'stick', null, null, 'stick', null];
    expect(matchGrid(axe)?.output).toBe('iron-axe');
    const shovel = ['iron', null, null, 'stick', null, null, 'stick', null, null];
    expect(matchGrid(shovel)?.output).toBe('iron-shovel');
  });
});

import { consumeDirtyOverflow, createDirtyState, drainDirty, markDirty } from '../src/domain/chunk-dirty';
import { ChunkedWorld, MAX_DIRTY_CHUNKS } from '../src/domain/chunked-world';

const snap = (chunks: unknown, preset = 'normal') => ({ version: 2, genVersion: 2, seed: 42, preset, chunks });

describe('ChunkedWorld.loadEdits validation', () => {
  it('rejects preset mismatch atomically', () => {
    const w = new ChunkedWorld({ seed: 42, preset: 'normal' });
    expect(w.loadEdits(snap([{ cx: 0, cz: 0, edits: [[0, 3]] }], 'flat'))).toBe(false);
    expect(w.serializeEdits().chunks).toEqual([]);
  });

  it('rejects duplicate chunk entries and duplicate voxel indices', () => {
    const w = new ChunkedWorld({ seed: 42 });
    expect(
      w.loadEdits(
        snap([
          { cx: 0, cz: 0, edits: [[0, 3]] },
          { cx: 0, cz: 0, edits: [[1, 4]] },
        ]),
      ),
    ).toBe(false);
    expect(
      w.loadEdits(
        snap([
          {
            cx: 0,
            cz: 0,
            edits: [
              [0, 3],
              [0, 4],
            ],
          },
        ]),
      ),
    ).toBe(false);
    expect(w.serializeEdits().chunks).toEqual([]);
  });

  it('dirty set is bounded and overflow is observable', () => {
    const state = createDirtyState();
    for (let cx = 0; cx < MAX_DIRTY_CHUNKS + 50; cx++) markDirty(state, cx, 0, false);
    expect(state.map.size).toBe(MAX_DIRTY_CHUNKS);
    expect(consumeDirtyOverflow(state)).toBe(true);
    expect(consumeDirtyOverflow(state)).toBe(false);
    expect(drainDirty(state).length).toBe(MAX_DIRTY_CHUNKS);
  });
});

import { GAME_MODE_POLICY } from '../src/config/game-mode';
import { WorldClock } from '../src/domain/clock';
import { Inventory } from '../src/domain/inventory';
import { planPlacement } from '../src/domain/placement';

describe('placement policy + constructor invariants', () => {
  const input = {
    itemId: 'block:dirt',
    item: { blockId: 2, food: 0 },
    ownedCount: 0,
    hit: { x: 0, y: 10, z: 0, nx: 0, ny: 1, nz: 0, blockId: 3, distance: 1 },
    existing: 0,
    destinationInBounds: true,
    overlapsPlayer: false,
  };
  it('policy capabilities replace mode checks', () => {
    expect(planPlacement({ ...input, policy: GAME_MODE_POLICY.survival })).toEqual({
      ok: false,
      reason: 'out-of-stock',
    });
    expect(planPlacement({ ...input, policy: GAME_MODE_POLICY.creative })).toMatchObject({ ok: true, consume: false });
  });
  it('constructors reject invalid invariants at birth', () => {
    expect(() => new Inventory(0)).toThrow(RangeError);
    expect(() => new WorldClock(Number.NaN)).toThrow(RangeError);
  });
});
