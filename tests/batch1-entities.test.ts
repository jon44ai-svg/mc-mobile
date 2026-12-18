import { describe, expect, it } from 'vitest';

import { BLOCK } from '../src/config/blocks';
import { BlockEntities, CHEST_SLOTS } from '../src/domain/block-entities';
import {
  canSleep,
  canSmelt,
  chestItemCount,
  climbVelocity,
  DAWN_WAKE_TIME,
  emptyChest,
  emptyFurnace,
  ensureChest,
  ensureFurnace,
  ensureOpenable,
  ensureSign,
  FUEL_SECONDS,
  fuelSeconds,
  furnaceBurnFraction,
  furnaceProgressFraction,
  getSignText,
  isBlockSolidWithState,
  isClimbing,
  isFurnaceLit,
  isOpenableBlock,
  isOpenableSolid,
  moveChestToPlayer,
  moveFurnaceSlotToPlayer,
  movePlayerToChest,
  movePlayerToFurnaceSlot,
  moveStackBetween,
  onBlockBroken,
  quickMoveChestToPlayer,
  quickMovePlayerToChest,
  sanitizeSignText,
  setOpenable,
  setSignText,
  SMELT_SECONDS,
  SMELTING,
  smeltResult,
  spillForState,
  tickFurnace,
  toggleOpenable,
  type FurnaceState,
} from '../src/domain/interact';
import { Inventory } from '../src/domain/inventory';
import { Player, type MoveOptions, type PlayerConfig } from '../src/domain/player';

const floorAndWall = (x: number, y: number): boolean => y < 0 || x >= 2;

function runClimbing(p: Player, seconds: number, opts: MoveOptions, jump = false): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) p.update(1 / 60, { x: 0, z: 0 }, jump, opts);
}

function makeSandFurnace(): FurnaceState {
  return {
    ...emptyFurnace(),
    input: { itemId: 'block:sand', count: 10 },
    fuel: { itemId: 'stick', count: 4 },
  };
}

describe('ensure* state factories', () => {
  it('creates defaults, returns existing, replaces mismatched kind', () => {
    const entities = new BlockEntities();
    const chest = ensureChest(entities, 1, 2, 3);
    expect(chest.slots).toHaveLength(CHEST_SLOTS);
    expect(chest.slots.every((s) => s === null)).toBe(true);
    chest.slots[0] = { itemId: 'coal', count: 5 };
    expect(ensureChest(entities, 1, 2, 3)).toBe(chest);

    const furnace = ensureFurnace(entities, 1, 2, 3);
    expect(furnace).toEqual(emptyFurnace());
    expect(entities.get(1, 2, 3)?.kind).toBe('furnace');

    expect(ensureOpenable(entities, 4, 0, 0)).toEqual({ kind: 'openable', open: false });
    expect(ensureSign(entities, 5, 0, 0)).toEqual({ kind: 'sign', text: '' });
    expect(emptyChest().slots).toHaveLength(27);
  });
});

describe('#2 chests', () => {
  it('moves, merges with remainder, and swaps whole stacks', () => {
    const inv = new Inventory();
    inv.slots[0] = { itemId: 'coal', count: 64 };
    inv.slots[1] = { itemId: 'iron', count: 10 };
    const chest = emptyChest();
    chest.slots[0] = { itemId: 'coal', count: 60 };

    // Merge: only 4 fit, 60 stay behind.
    expect(movePlayerToChest(inv, 0, chest, 0)).toBe(true);
    expect(chest.slots[0]?.count).toBe(64);
    expect(inv.slots[0]?.count).toBe(60);
    // Full destination refuses.
    expect(movePlayerToChest(inv, 0, chest, 0)).toBe(false);
    // Swap different items (whole stack).
    expect(movePlayerToChest(inv, 1, chest, 0)).toBe(true);
    expect(chest.slots[0]).toEqual({ itemId: 'iron', count: 10 });
    expect(inv.slots[1]).toEqual({ itemId: 'coal', count: 64 });
    // Partial move to empty slot splits; partial swap is refused.
    expect(moveChestToPlayer(chest, 0, inv, 5, 4)).toBe(true);
    expect(chest.slots[0]?.count).toBe(6);
    expect(inv.slots[5]).toEqual({ itemId: 'iron', count: 4 });
    expect(moveChestToPlayer(chest, 0, inv, 1, 2)).toBe(false);
    // Invalid indices / amounts are no-ops.
    expect(movePlayerToChest(inv, 99, chest, 0)).toBe(false);
    expect(movePlayerToChest(inv, 0, chest, 27)).toBe(false);
    expect(movePlayerToChest(inv, 0, chest, 1, 0)).toBe(false);
    expect(movePlayerToChest(inv, 0, chest, 1, 10_000)).toBe(false);
    expect(chestItemCount(chest)).toBe(6);
  });

  it('quick-move merges into partial stacks before empty slots', () => {
    const inv = new Inventory();
    inv.slots[0] = { itemId: 'stick', count: 50 };
    const chest = emptyChest();
    chest.slots[3] = { itemId: 'stick', count: 40 };
    chest.slots[0] = { itemId: 'coal', count: 1 };
    expect(quickMovePlayerToChest(inv, 0, chest)).toBe(true);
    expect(inv.slots[0]).toBeNull();
    expect(chest.slots[3]?.count).toBe(64);
    expect(chest.slots[1]).toEqual({ itemId: 'stick', count: 26 });

    // Back the other way, respecting a nearly-full inventory.
    const small = new Inventory(1);
    small.slots[0] = { itemId: 'stick', count: 60 };
    expect(quickMoveChestToPlayer(chest, 1, small)).toBe(true);
    expect(small.slots[0]?.count).toBe(64);
    expect(chest.slots[1]?.count).toBe(22);
    // Completely full: no change.
    expect(quickMoveChestToPlayer(chest, 1, small)).toBe(false);
    expect(chest.slots[1]?.count).toBe(22);
  });

  it('quick-move keeps tool durability intact and moveStackBetween is symmetric', () => {
    const inv = new Inventory();
    inv.slots[0] = { itemId: 'iron-pickaxe', count: 1, durability: 42 };
    const chest = emptyChest();
    chest.slots[0] = { itemId: 'iron-pickaxe', count: 1, durability: 7 };
    expect(quickMovePlayerToChest(inv, 0, chest)).toBe(true);
    expect(chest.slots[1]).toEqual({ itemId: 'iron-pickaxe', count: 1, durability: 42 });
    expect(moveStackBetween(chest.slots, 1, chest.slots, 1)).toBe(false);
  });
});

describe('#3 furnace & smelting', () => {
  it('has the full recipe and fuel tables, all resolving to items', () => {
    expect(SMELTING).toMatchObject({
      'raw-iron': 'iron',
      'raw-gold': 'gold',
      'block:sand': 'block:glass',
      'block:cobble': 'block:stone',
      meat: 'cooked-meat',
      potato: 'baked-potato',
      'block:log': 'charcoal',
      'block:jungle-log': 'charcoal',
      'block:acacia-log': 'charcoal',
      'block:clay': 'block:brick',
    });
    expect(FUEL_SECONDS['coal']).toBe(80);
    expect(FUEL_SECONDS['charcoal']).toBe(80);
    expect(fuelSeconds('block:log')).toBeLessThan(80);
    expect(fuelSeconds('block:planks')).toBeLessThan(80);
    expect(fuelSeconds('stick')).toBeLessThan(fuelSeconds('block:planks'));
    expect(fuelSeconds('iron')).toBe(0);
    expect(smeltResult('diamond')).toBeNull();
    expect(smeltResult('toString')).toBeNull();
  });

  it('smelts a full cycle: fuel consumed once, progress, output stacking', () => {
    const f: FurnaceState = {
      ...emptyFurnace(),
      input: { itemId: 'raw-iron', count: 3 },
      fuel: { itemId: 'coal', count: 1 },
    };
    expect(canSmelt(f)).toBe(true);
    const half = tickFurnace(f, 5);
    expect(half).toEqual({ smelted: 0, lit: true });
    expect(f.progress).toBe(5);
    expect(f.fuel).toBeNull(); // consumed when lit
    expect(f.burnLeft).toBe(75);
    expect(furnaceProgressFraction(f)).toBe(0.5);
    expect(furnaceBurnFraction(f)).toBeCloseTo(75 / 80);

    const rest = tickFurnace(f, 25);
    expect(rest.smelted).toBe(3);
    expect(f.input).toBeNull();
    expect(f.output).toEqual({ itemId: 'iron', count: 3 });
    expect(f.progress).toBe(0);
    expect(isFurnaceLit(f)).toBe(false); // nothing left to smelt
    expect(f.burnLeft).toBe(50); // remaining burn preserved, not drained
  });

  it('one big deterministic tick equals many small ticks', () => {
    const big = makeSandFurnace();
    const small = makeSandFurnace();
    expect(tickFurnace(big, 37).smelted).toBe(2); // 4 sticks = 20s burn
    let smelted = 0;
    for (let i = 0; i < 370; i++) smelted += tickFurnace(small, 0.1).smelted;
    expect(smelted).toBe(2);
    expect(small.output).toEqual(big.output);
    expect(small.input?.count).toBe(big.input?.count);
    expect(small.progress).toBeCloseTo(big.progress, 6);
  });

  it('never wastes fuel: empty, non-smeltable, or blocked output', () => {
    const empty: FurnaceState = { ...emptyFurnace(), fuel: { itemId: 'coal', count: 2 } };
    expect(tickFurnace(empty, 100)).toEqual({ smelted: 0, lit: false });
    expect(empty.fuel?.count).toBe(2);
    expect(empty.burnLeft).toBe(0);

    const junk: FurnaceState = {
      ...emptyFurnace(),
      input: { itemId: 'diamond', count: 1 },
      fuel: { itemId: 'coal', count: 1 },
      progress: 4,
    };
    tickFurnace(junk, 100);
    expect(junk.fuel?.count).toBe(1);
    expect(junk.progress).toBe(0); // reset for non-smeltable input

    const blocked: FurnaceState = {
      ...emptyFurnace(),
      input: { itemId: 'raw-gold', count: 5 },
      fuel: { itemId: 'coal', count: 1 },
      output: { itemId: 'iron', count: 64 },
      progress: 6,
    };
    expect(canSmelt(blocked)).toBe(false);
    tickFurnace(blocked, 100);
    expect(blocked.fuel?.count).toBe(1);
    expect(blocked.progress).toBe(6); // held while blocked
    // Unblock: resumes and finishes the held item first.
    blocked.output = { itemId: 'gold', count: 63 };
    expect(tickFurnace(blocked, 4).smelted).toBe(1);
    expect(blocked.output.count).toBe(64);
    // Now output is full: stops again without burning more fuel.
    const burnLeft = blocked.burnLeft;
    tickFurnace(blocked, 100);
    expect(blocked.burnLeft).toBe(burnLeft);
  });

  it('stops mid-item when fuel runs out and resumes with new fuel', () => {
    const f: FurnaceState = {
      ...emptyFurnace(),
      input: { itemId: 'potato', count: 2 },
      fuel: { itemId: 'stick', count: 1 }, // 5s < 10s item
    };
    expect(tickFurnace(f, 60).smelted).toBe(0);
    expect(f.progress).toBe(5);
    expect(f.burnLeft).toBe(0);
    f.fuel = { itemId: 'block:planks', count: 1 };
    expect(tickFurnace(f, 5).smelted).toBe(1);
    expect(f.output).toEqual({ itemId: 'baked-potato', count: 1 });
    expect(tickFurnace(f, Number.NaN).smelted).toBe(0);
    expect(tickFurnace(f, -5).smelted).toBe(0);
    expect(SMELT_SECONDS).toBe(10);
  });

  it('slot moves enforce fuel-only and take-only output', () => {
    const inv = new Inventory();
    inv.slots[0] = { itemId: 'coal', count: 10 };
    inv.slots[1] = { itemId: 'iron', count: 10 };
    inv.slots[2] = { itemId: 'raw-iron', count: 10 };
    const f = emptyFurnace();
    expect(movePlayerToFurnaceSlot(f, 'fuel', inv, 1)).toBe(false); // iron is not fuel
    expect(movePlayerToFurnaceSlot(f, 'fuel', inv, 0, 4)).toBe(true);
    expect(f.fuel).toEqual({ itemId: 'coal', count: 4 });
    expect(movePlayerToFurnaceSlot(f, 'output', inv, 2)).toBe(false);
    expect(movePlayerToFurnaceSlot(f, 'input', inv, 2)).toBe(true);
    tickFurnace(f, 10);
    expect(moveFurnaceSlotToPlayer(f, 'output', inv, 9)).toBe(true);
    expect(inv.slots[9]).toEqual({ itemId: 'iron', count: 1 });
    expect(f.output).toBeNull();
  });
});

describe('#5 doors, trapdoors & fence gates', () => {
  it('toggles state and drives solidity', () => {
    const entities = new BlockEntities();
    for (const id of [BLOCK.door, BLOCK.trapdoor, BLOCK.fenceGate]) {
      expect(isOpenableBlock(id)).toBe(true);
      // No state yet: closed, solid (trapdoor included).
      expect(isOpenableSolid(id, undefined)).toBe(true);
      expect(toggleOpenable(entities, id, 0, 0, id)).toBe(true);
      expect(isOpenableSolid(id, entities.get(id, 0, 0))).toBe(false);
      expect(toggleOpenable(entities, id, 0, 0, id)).toBe(false);
      expect(isOpenableSolid(id, entities.get(id, 0, 0))).toBe(true);
    }
    expect(setOpenable(entities, 0, 0, 0, true)).toBe(true);
    // Non-openable blocks: toggle refused, solidity defers to registry.
    expect(toggleOpenable(entities, 9, 9, 9, BLOCK.stone)).toBeNull();
    expect(entities.get(9, 9, 9)).toBeUndefined();
    expect(isBlockSolidWithState(BLOCK.stone, undefined)).toBe(true);
    expect(isBlockSolidWithState(BLOCK.ladder, undefined)).toBe(false);
    expect(isBlockSolidWithState(BLOCK.water, { kind: 'openable', open: false })).toBe(false);
    // Wrong-kind state on a door reads as closed/solid.
    expect(isOpenableSolid(BLOCK.door, { kind: 'sign', text: 'x' })).toBe(true);
  });
});

describe('#6 beds, sleep & spawn', () => {
  it('allows sleep at night/dusk, refuses day and monsters', () => {
    expect(canSleep({ phase: 'night' })).toEqual({ ok: true, wakeTime: DAWN_WAKE_TIME, setSpawn: true });
    expect(canSleep({ phase: 'dusk' }).ok).toBe(true);
    expect(canSleep({ isNight: true, nearbyHostiles: 0 }).ok).toBe(true);
    expect(canSleep({ time: 0.9 }).ok).toBe(true);
    expect(canSleep({ time: 0.1 }).ok).toBe(true);

    const day = canSleep({ phase: 'day' });
    expect(day).toMatchObject({ ok: false, reason: 'daytime' });
    expect(canSleep({ phase: 'dawn' })).toMatchObject({ ok: false, reason: 'daytime' });
    expect(canSleep({ time: 0.5 })).toMatchObject({ ok: false, reason: 'daytime' });
    expect(canSleep({})).toMatchObject({ ok: false, reason: 'daytime' });

    const monsters = canSleep({ phase: 'night', nearbyHostiles: 2 });
    expect(monsters).toMatchObject({ ok: false, reason: 'monsters-nearby' });
    expect(canSleep({ isNight: true, nearbyHostiles: true })).toMatchObject({
      ok: false,
      reason: 'monsters-nearby',
    });
    // Daytime refusal wins over monsters (vanilla message order).
    expect(canSleep({ phase: 'day', nearbyHostiles: 3 })).toMatchObject({ reason: 'daytime' });
    expect(day).toMatchObject({ message: expect.any(String) });
    expect(DAWN_WAKE_TIME).toBe(0.3);
  });
});

describe('#7 ladders & climbing', () => {
  it('detects ladder at feet or head and decides velocity', () => {
    expect(isClimbing(BLOCK.ladder)).toBe(true);
    expect(isClimbing(0, BLOCK.ladder)).toBe(true);
    expect(isClimbing(0, 0)).toBe(false);
    expect(isClimbing(BLOCK.stone, BLOCK.door)).toBe(false);

    expect(climbVelocity({ jump: true })).toBeGreaterThan(0);
    expect(climbVelocity({ down: true })).toBeLessThan(0);
    expect(climbVelocity({ jump: true, down: true })).toBe(0);
    expect(climbVelocity({})).toBe(0);
    expect(climbVelocity({ forward: true })).toBeGreaterThan(0);
    expect(climbVelocity({ forward: true })).toBeLessThan(climbVelocity({ jump: true }));
    expect(climbVelocity({ forward: -1 })).toBe(0);
  });

  it('Player climbs without gravity, hangs idle, descends, still collides', () => {
    const cfg: PlayerConfig = { width: 0.6, height: 1.8, eye: 1.62, speed: 4.5, jump: 8.2, gravity: 24 };

    const p = new Player(cfg, floorAndWall);
    p.pos = { x: 0.5, y: 1, z: 0.5 };
    runClimbing(p, 1, { climbing: true }, true); // jump held: climbs ~3.2 blocks
    expect(p.pos.y).toBeGreaterThan(3.5);
    expect(p.vel.y).toBeGreaterThan(0);

    const hangY = p.pos.y;
    runClimbing(p, 1, { climbing: true }); // idle: hangs, no gravity slide
    expect(p.pos.y).toBeCloseTo(hangY, 6);
    expect(p.vel.y).toBe(0);

    runClimbing(p, 0.5, { climbing: true, downHeld: true }); // descend
    expect(p.pos.y).toBeLessThan(hangY - 1);

    // Descend to the floor: lands grounded, no fall impact.
    runClimbing(p, 3, { climbing: true, downHeld: true });
    expect(p.pos.y).toBeGreaterThanOrEqual(0);
    expect(p.pos.y).toBeLessThan(0.1);
    expect(p.onGround).toBe(true);
    expect(p.lastLandingImpact).toBe(0);

    // Forward push climbs; horizontal movement still hits walls.
    const q = new Player(cfg, floorAndWall);
    q.pos = { x: 0.5, y: 1, z: 0.5 };
    q.yaw = 0;
    for (let i = 0; i < 60; i++) q.update(1 / 60, { x: 0, z: 1 }, false, { climbing: true });
    expect(q.pos.y).toBeGreaterThan(2.5);
    const r = new Player(cfg, floorAndWall);
    r.pos = { x: 0.5, y: 1, z: 0.5 };
    r.yaw = 0;
    for (let i = 0; i < 120; i++) r.update(1 / 60, { x: 1, z: 0 }, false, { climbing: true });
    expect(r.pos.x).toBeLessThan(2);
    expect(r.pos.x).toBeGreaterThan(1.2);
    expect(r.pos.y).toBeCloseTo(1, 6); // strafing does not climb or fall
  });
});

describe('#11 signs', () => {
  it('sanitises length, lines and control characters', () => {
    expect(sanitizeSignText('Base camp')).toBe('Base camp');
    expect(sanitizeSignText('a\r\nb\rc')).toBe('a\nb\nc');
    expect(sanitizeSignText('one\n\n\n\ntwo')).toBe('one\n\ntwo');
    expect(sanitizeSignText('\n\n  padded  \n')).toBe('  padded');
    expect(sanitizeSignText('l1\nl2\nl3\nl4\nl5\nl6')).toBe('l1\nl2\nl3\nl4');
    expect(sanitizeSignText('x'.repeat(500))).toHaveLength(120);
    expect(sanitizeSignText('a\u0000b\u0007c\u001Fd')).toBe('abcd');
    expect(sanitizeSignText('')).toBe('');
  });

  it('stores and reads sign text through the sidecar', () => {
    const entities = new BlockEntities();
    expect(getSignText(entities, 1, 1, 1)).toBe('');
    expect(setSignText(entities, 1, 1, 1, 'Home\nsweet home')).toBe('Home\nsweet home');
    expect(getSignText(entities, 1, 1, 1)).toBe('Home\nsweet home');
    expect(entities.get(1, 1, 1)).toEqual({ kind: 'sign', text: 'Home\nsweet home' });
  });
});

describe('onBlockBroken spill', () => {
  it('spills chest and furnace contents, clears state, copies stacks', () => {
    const entities = new BlockEntities();
    const chest = ensureChest(entities, 1, 0, 0);
    chest.slots[0] = { itemId: 'coal', count: 12 };
    chest.slots[26] = { itemId: 'iron-pickaxe', count: 1, durability: 9 };
    const spill = onBlockBroken(entities, 1, 0, 0);
    expect(spill).toEqual([
      { itemId: 'coal', count: 12 },
      { itemId: 'iron-pickaxe', count: 1, durability: 9 },
    ]);
    expect(entities.get(1, 0, 0)).toBeUndefined();
    const first = spill[0];
    if (first) first.count = 999;
    expect(chest.slots[0]?.count).toBe(12); // copy, not alias

    const furnace = ensureFurnace(entities, 2, 0, 0);
    furnace.input = { itemId: 'raw-iron', count: 2 };
    furnace.fuel = { itemId: 'coal', count: 3 };
    furnace.output = { itemId: 'iron', count: 1 };
    expect(onBlockBroken(entities, 2, 0, 0)).toHaveLength(3);

    ensureOpenable(entities, 3, 0, 0);
    expect(onBlockBroken(entities, 3, 0, 0)).toEqual([]);
    expect(entities.get(3, 0, 0)).toBeUndefined();
    expect(onBlockBroken(entities, 99, 99, 99)).toEqual([]);
    expect(spillForState(undefined)).toEqual([]);
    expect(spillForState({ kind: 'sign', text: 'x' })).toEqual([]);
  });
});
