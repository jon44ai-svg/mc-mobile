import { describe, expect, it } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import { BlockEntities } from '../src/domain/block-entities';
import { FluidSim, emptyBucket, fillBucket, fluidAt } from '../src/domain/fluids';
import { World } from '../src/domain/world';

function setup(sizeX = 24, sizeY = 14, sizeZ = 24) {
  const world = new World({ sizeX, sizeY, sizeZ });
  const entities = new BlockEntities();
  const sim = new FluidSim(world, entities);
  const floor = (y = 0): void => {
    for (let x = 0; x < sizeX; x++) for (let z = 0; z < sizeZ; z++) world.set(x, y, z, BLOCK.stone);
  };
  const settle = (maxTicks = 200): number => {
    let ticks = 0;
    while (sim.pending > 0 && ticks < maxTicks) {
      sim.tick();
      ticks++;
    }
    return ticks;
  };
  return { world, entities, sim, floor, settle };
}

function determinismScenario(): string {
  const { world, entities, sim, floor, settle } = setup();
  floor();
  sim.emptyBucket({ x: 8, y: 5, z: 8 }, 'water');
  sim.emptyBucket({ x: 16, y: 1, z: 16 }, 'lava');
  settle(400);
  return JSON.stringify({ data: Array.from(world.data), entities: entities.serialize() });
}

describe('flowing water (#4)', () => {
  it('spreads on a floor with level falloff to 7 cells, then stops', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    expect(sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water')).toBe(true);
    const first = sim.tick();
    expect(first.changed.length).toBeGreaterThan(0);
    settle();
    expect(sim.pending).toBe(0);
    expect(fluidAt(world, entities, 12, 1, 12)).toMatchObject({ kind: 'water', level: 7, source: true });
    for (let d = 1; d <= 7; d++) {
      expect(fluidAt(world, entities, 12 + d, 1, 12)).toMatchObject({ kind: 'water', level: 7 - d, source: false });
    }
    expect(world.get(20, 1, 12)).toBe(AIR); // 8 cells out: dry
    expect(world.get(12, 2, 12)).toBe(AIR); // never flows up
  });

  it('flows down first: waterfall column does not spray sideways mid-air', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 8, z: 12 }, 'water');
    settle();
    for (let y = 1; y < 8; y++) {
      expect(fluidAt(world, entities, 12, y, 12)).toMatchObject({ kind: 'water', level: 7, source: false });
    }
    for (let y = 2; y < 8; y++) {
      // No sideways spray from the falling column (pool row y=1 excluded).
      expect(world.get(13, y, 12)).toBe(AIR);
      expect(world.get(12, y, 13)).toBe(AIR);
    }
    // But it pools at the base like a source.
    expect(fluidAt(world, entities, 13, 1, 12)).toMatchObject({ level: 6, source: false });
    expect(fluidAt(world, entities, 19, 1, 12)).toMatchObject({ level: 0, source: false });
  });

  it('drains flowing cells over ticks when the source is scooped', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    settle();
    expect(world.get(15, 1, 12)).toBe(BLOCK.water);
    expect(sim.fillBucket({ x: 12, y: 1, z: 12 })).toBe('water-bucket');
    settle();
    for (let x = 5; x <= 19; x++) expect(world.get(x, 1, 12)).toBe(AIR);
    expect(entities.size).toBe(0);
  });

  it('does not flow through solid blocks or out of bounds', () => {
    const { world, sim, floor, settle } = setup(12, 8, 12);
    floor();
    for (let z = 0; z < 12; z++) world.set(4, 1, z, BLOCK.stone); // wall
    sim.emptyBucket({ x: 0, y: 1, z: 6 }, 'water'); // corner source
    settle();
    expect(world.get(3, 1, 6)).toBe(BLOCK.water);
    expect(world.get(5, 1, 6)).toBe(AIR); // behind the wall stays dry
    expect(world.get(0, 1, 0)).toBe(BLOCK.water); // spread along the edge, no wrap
  });

  it('treats worldgen water (no sidecar entry) as a source and refills scoops', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    // 3x3 lake surface, no entities: implicit sources.
    for (let x = 11; x <= 13; x++) for (let z = 11; z <= 13; z++) world.set(x, 1, z, BLOCK.water);
    expect(fluidAt(world, entities, 12, 1, 12)).toMatchObject({ source: true, level: 7 });
    expect(sim.fillBucket({ x: 12, y: 1, z: 12 })).toBe('water-bucket');
    settle();
    // Two+ source neighbours promote the gap back to a source.
    expect(fluidAt(world, entities, 12, 1, 12)).toMatchObject({ source: true, level: 7 });
  });

  it('respects the per-tick cell budget and reports pending work', () => {
    const { sim, floor } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    const result = sim.tick(2);
    expect(result.processed).toBeLessThanOrEqual(2);
    expect(result.pending).toBeGreaterThan(0);
  });

  it('update(dt) accumulates whole steps and ignores invalid dt', () => {
    const { world, sim, floor } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    expect(sim.update(0).steps).toBe(0);
    expect(sim.update(Number.NaN).steps).toBe(0);
    const stepped = sim.update(0.2);
    expect(stepped.steps).toBe(1);
    expect(stepped.changed.length).toBeGreaterThan(0);
    expect(world.get(13, 1, 12)).toBe(BLOCK.water);
    // A huge frame is capped, not spiralled.
    expect(sim.update(60).steps).toBeLessThanOrEqual(5);
  });

  it('is deterministic: identical setups settle to identical state', () => {
    expect(determinismScenario()).toBe(determinismScenario());
  });
});

describe('flowing lava + water contact (#4)', () => {
  it('lava spreads only 3 cells with steeper falloff', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'lava');
    settle(400); // lava ticks every 3rd step
    expect(fluidAt(world, entities, 13, 1, 12)).toMatchObject({ kind: 'lava', level: 5, source: false });
    expect(fluidAt(world, entities, 14, 1, 12)).toMatchObject({ kind: 'lava', level: 3, source: false });
    expect(fluidAt(world, entities, 15, 1, 12)).toMatchObject({ kind: 'lava', level: 1, source: false });
    expect(world.get(16, 1, 12)).toBe(AIR);
  });

  it('water touching lava turns the lava cell into cobblestone', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 10, y: 1, z: 12 }, 'lava');
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    settle(400);
    // The lava source itself is eventually reached by water flow... or
    // the flowing lava front solidifies first; either way cobble forms
    // between them and no lava survives adjacent to water.
    let cobble = 0;
    for (let x = 8; x <= 14; x++) {
      if (world.get(x, 1, 12) === BLOCK.cobble) cobble++;
      const cell = fluidAt(world, entities, x, 1, 12);
      const neighbourKinds = [
        fluidAt(world, entities, x + 1, 1, 12)?.kind,
        fluidAt(world, entities, x - 1, 1, 12)?.kind,
      ];
      expect(cell?.kind === 'lava' && neighbourKinds.includes('water')).toBe(false);
    }
    expect(cobble).toBeGreaterThan(0);
  });

  it('adjacent water and lava sources solidify the lava source', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 11, y: 1, z: 12 }, 'lava');
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    settle(400);
    expect(world.get(11, 1, 12)).toBe(BLOCK.cobble);
    expect(fluidAt(world, entities, 12, 1, 12)).toMatchObject({ kind: 'water', source: true });
  });
});

describe('buckets (#14)', () => {
  it('fillBucket only scoops sources, never flowing cells', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    settle();
    expect(fillBucket(world, entities, { x: 14, y: 1, z: 12 })).toBeNull(); // flowing
    expect(fillBucket(world, entities, { x: 12, y: 3, z: 12 })).toBeNull(); // air
    expect(fillBucket(world, entities, { x: -1, y: 1, z: 12 })).toBeNull(); // out of bounds
    expect(fillBucket(world, entities, { x: 12, y: 1, z: 12 })).toBe('water-bucket');
    expect(world.get(12, 1, 12)).toBe(AIR);
    expect(entities.get(12, 1, 12)).toBeUndefined();
  });

  it('emptyBucket places sources and refuses solid/other-fluid/source cells', () => {
    const { world, entities, floor } = setup();
    floor();
    expect(emptyBucket(world, entities, { x: 5, y: 1, z: 5 }, 'lava')).toBe(true);
    expect(fluidAt(world, entities, 5, 1, 5)).toMatchObject({ kind: 'lava', source: true, level: 7 });
    expect(emptyBucket(world, entities, { x: 5, y: 1, z: 5 }, 'lava')).toBe(false); // already source
    expect(emptyBucket(world, entities, { x: 5, y: 1, z: 5 }, 'water')).toBe(false); // other fluid
    expect(emptyBucket(world, entities, { x: 5, y: 0, z: 5 }, 'water')).toBe(false); // solid floor
    expect(emptyBucket(world, entities, { x: 99, y: 1, z: 5 }, 'water')).toBe(false); // out of bounds
    expect(fillBucket(world, entities, { x: 5, y: 1, z: 5 })).toBe('lava-bucket');
  });

  it('emptyBucket upgrades a same-kind flowing cell to a source', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    sim.emptyBucket({ x: 12, y: 1, z: 12 }, 'water');
    settle();
    expect(fluidAt(world, entities, 14, 1, 12)).toMatchObject({ source: false });
    expect(emptyBucket(world, entities, { x: 14, y: 1, z: 12 }, 'water')).toBe(true);
    expect(fluidAt(world, entities, 14, 1, 12)).toMatchObject({ source: true, level: 7 });
  });

  it('seedFromEntities re-queues saved flowing cells after load', () => {
    const { world, entities, sim, floor, settle } = setup();
    floor();
    // Simulate a loaded save: source + one flowing cell, no queue yet.
    world.set(12, 1, 12, BLOCK.water);
    entities.set(12, 1, 12, { kind: 'fluid', level: 7, source: true });
    world.set(13, 1, 12, BLOCK.water);
    entities.set(13, 1, 12, { kind: 'fluid', level: 6, source: false });
    expect(sim.pending).toBe(0);
    expect(sim.seedFromEntities()).toBe(2);
    settle();
    expect(fluidAt(world, entities, 19, 1, 12)).toMatchObject({ level: 0, source: false });
  });
});
