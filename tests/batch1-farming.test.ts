import { describe, expect, test } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import { BlockEntities, MAX_CROP_STAGE } from '../src/domain/block-entities';
import {
  canPlant,
  canTill,
  cropKindForBlock,
  cropKindForSeedItem,
  cropStage,
  growthChance,
  harvest,
  harvestDrops,
  isFarmlandHydrated,
  isHoe,
  isMature,
  isTillable,
  plant,
  seedDropForBreak,
  tickAllCrops,
  tickCrop,
  tickFarmland,
  till,
} from '../src/domain/farming';
import { Rng } from '../src/domain/rng';
import { World } from '../src/domain/world';

function makeWorld(): { world: World; entities: BlockEntities } {
  return { world: new World({ sizeX: 24, sizeY: 24, sizeZ: 24 }), entities: new BlockEntities() };
}

/** Grass plot at y=10 with optional water trench; returns soil y. */
function plot(world: World, water = false): number {
  for (let x = 4; x < 20; x++) {
    for (let z = 4; z < 20; z++) {
      world.set(x, 9, z, BLOCK.dirt);
      world.set(x, 10, z, BLOCK.grass);
    }
  }
  if (water) for (let z = 4; z < 20; z++) world.set(6, 10, z, BLOCK.water);
  return 10;
}

/** Growth events over 30 ticks for 40 crops, wet (trench) or dry. */
function growthRun(water: boolean): number {
  const { world, entities } = makeWorld();
  const y = plot(world, water);
  const rng = new Rng(99).stream('growth');
  let grown = 0;
  // x 7..10 is within hydration radius of the x=6 trench when wet.
  for (let i = 0; i < 40; i++) {
    const x = 7 + (i % 4);
    const z = 6 + Math.floor(i / 4);
    till(world, x, y, z, 'wood-hoe');
    plant(world, entities, x, y, z, 'wheat-seeds');
  }
  for (let tick = 0; tick < 30; tick++) {
    // Reset stages each round so maturity never caps the count.
    for (const [, state] of entities.entries()) {
      if (state.kind === 'crop') state.stage = 0;
    }
    grown += tickAllCrops(world, entities, () => rng.next()).grown;
  }
  return grown;
}

function carrotSetup(): { world: World; entities: BlockEntities; y: number } {
  const { world, entities } = makeWorld();
  const y = plot(world, true);
  till(world, 8, y, 10, 'wood-hoe');
  plant(world, entities, 8, y, 10, 'carrot');
  return { world, entities, y };
}

function seedRate(block: number): number {
  const rng = new Rng(1234);
  let hits = 0;
  for (let i = 0; i < 2000; i++) if (seedDropForBreak(block, () => rng.next())) hits++;
  return hits / 2000;
}

describe('farming: tilling', () => {
  test('hoe tills grass and dirt into farmland', () => {
    const { world } = makeWorld();
    const y = plot(world);
    expect(isHoe('wood-hoe')).toBe(true);
    expect(isHoe('iron-hoe')).toBe(true);
    expect(isHoe('wood-pickaxe')).toBe(false);
    expect(isHoe(null)).toBe(false);
    expect(isTillable(BLOCK.grass)).toBe(true);
    expect(isTillable(BLOCK.dirt)).toBe(true);
    expect(isTillable(BLOCK.farmland)).toBe(false);
    expect(isTillable(BLOCK.mud)).toBe(false);

    expect(till(world, 10, y, 10, 'stone-hoe')).toBe(true);
    expect(world.get(10, y, 10)).toBe(BLOCK.farmland);
    world.set(11, y, 10, BLOCK.dirt);
    expect(till(world, 11, y, 10, 'wood-hoe')).toBe(true);
    expect(world.get(11, y, 10)).toBe(BLOCK.farmland);
  });

  test('no hoe, wrong block, or covered soil cannot be tilled', () => {
    const { world } = makeWorld();
    const y = plot(world);
    expect(till(world, 10, y, 10, null)).toBe(false);
    expect(till(world, 10, y, 10, 'wheat-seeds')).toBe(false);
    world.set(12, y, 10, BLOCK.stone);
    expect(canTill(world, 12, y, 10, 'iron-hoe')).toBe(false);
    world.set(13, y + 1, 10, BLOCK.planks);
    expect(canTill(world, 13, y, 10, 'iron-hoe')).toBe(false);
    expect(world.get(10, y, 10)).toBe(BLOCK.grass); // untouched
  });
});

describe('farming: planting', () => {
  test('seeds, carrots and potatoes plant on farmland at stage 0', () => {
    const { world, entities } = makeWorld();
    const y = plot(world);
    const cases = [
      ['wheat-seeds', BLOCK.wheatCrop],
      ['carrot', BLOCK.carrotCrop],
      ['potato', BLOCK.potatoCrop],
    ] as const;
    cases.forEach(([item, crop], i) => {
      const x = 10 + i;
      expect(till(world, x, y, 10, 'wood-hoe')).toBe(true);
      expect(plant(world, entities, x, y, 10, item)).toBe(true);
      expect(world.get(x, y + 1, 10)).toBe(crop);
      expect(cropStage(entities, x, y + 1, 10)).toBe(0);
      expect(entities.get(x, y + 1, 10)).toEqual({ kind: 'crop', stage: 0 });
    });
    expect(cropKindForSeedItem('wheat-seeds')).toBe('wheat');
    expect(cropKindForSeedItem('bread')).toBeNull();
    expect(cropKindForBlock(BLOCK.carrotCrop)).toBe('carrot');
    expect(cropKindForBlock(BLOCK.grass)).toBeNull();
  });

  test('planting requires farmland, a seed item and a clear crop cell', () => {
    const { world, entities } = makeWorld();
    const y = plot(world);
    expect(plant(world, entities, 10, y, 10, 'wheat-seeds')).toBe(false); // grass, not farmland
    expect(till(world, 10, y, 10, 'wood-hoe')).toBe(true);
    expect(plant(world, entities, 10, y, 10, 'bread')).toBe(false);
    expect(plant(world, entities, 10, y, 10, null)).toBe(false);
    world.set(10, y + 1, 10, BLOCK.torch);
    expect(canPlant(world, 10, y, 10, 'wheat-seeds')).toBe(false);
    expect(entities.size).toBe(0);
  });
});

describe('farming: growth', () => {
  test('hydrated crops grow faster than dry ones (seeded statistics)', () => {
    const wet = growthRun(true);
    const dry = growthRun(false);
    expect(growthChance(true)).toBeGreaterThan(growthChance(false));
    expect(wet).toBeGreaterThan(dry * 1.8);
  });

  test('growth is deterministic with an injected rng and caps at mature', () => {
    const a = carrotSetup();
    const b = carrotSetup();
    const rngA = new Rng(7);
    const rngB = new Rng(7);
    for (let i = 0; i < 200; i++) {
      tickCrop(a.world, a.entities, 8, a.y + 1, 10, () => rngA.next());
      tickCrop(b.world, b.entities, 8, b.y + 1, 10, () => rngB.next());
      expect(cropStage(a.entities, 8, a.y + 1, 10)).toBe(cropStage(b.entities, 8, b.y + 1, 10));
    }
    expect(cropStage(a.entities, 8, a.y + 1, 10)).toBe(MAX_CROP_STAGE);
    expect(isMature(MAX_CROP_STAGE)).toBe(true);
    // Mature crops never advance further, even on a guaranteed roll.
    expect(tickCrop(a.world, a.entities, 8, a.y + 1, 10, () => 0)).toBe(false);
    expect(cropStage(a.entities, 8, a.y + 1, 10)).toBe(MAX_CROP_STAGE);
  });

  test('tickAllCrops cleans stale entities and counts mature crops', () => {
    const { world, entities } = makeWorld();
    const y = plot(world, true);
    till(world, 8, y, 10, 'wood-hoe');
    plant(world, entities, 8, y, 10, 'potato');
    entities.set(8, y + 1, 10, { kind: 'crop', stage: MAX_CROP_STAGE });
    entities.set(15, y + 1, 15, { kind: 'crop', stage: 1 }); // no crop block there
    const summary = tickAllCrops(world, entities, () => 0);
    expect(summary).toEqual({ grown: 0, mature: 1, cleaned: 1 });
    expect(entities.get(15, y + 1, 15)).toBeUndefined();
  });

  test('hydration radius is 4 blocks at farmland level or one above', () => {
    const { world } = makeWorld();
    const y = plot(world);
    world.set(6, y, 10, BLOCK.water);
    expect(isFarmlandHydrated(world, 10, y, 10)).toBe(true); // dx = 4
    expect(isFarmlandHydrated(world, 11, y, 10)).toBe(false); // dx = 5
    world.set(6, y, 10, BLOCK.grass);
    world.set(6, y + 1, 10, BLOCK.water);
    expect(isFarmlandHydrated(world, 10, y, 10)).toBe(true);
    world.set(6, y + 1, 10, AIR);
    world.set(6, y - 1, 10, BLOCK.water);
    expect(isFarmlandHydrated(world, 10, y, 10)).toBe(false); // below farmland does not count
  });
});

describe('farming: harvest', () => {
  test('mature wheat yields wheat plus seeds; carrot/potato yield multiples', () => {
    expect(harvestDrops(BLOCK.wheatCrop, 3, () => 0)).toEqual([
      { itemId: 'wheat', count: 1 },
      { itemId: 'wheat-seeds', count: 2 },
    ]);
    expect(harvestDrops(BLOCK.wheatCrop, 3, () => 0.9)).toEqual([
      { itemId: 'wheat', count: 1 },
      { itemId: 'wheat-seeds', count: 1 },
    ]);
    expect(harvestDrops(BLOCK.carrotCrop, 3, () => 0)).toEqual([{ itemId: 'carrot', count: 2 }]);
    expect(harvestDrops(BLOCK.carrotCrop, 3, () => 0.99)).toEqual([{ itemId: 'carrot', count: 4 }]);
    expect(harvestDrops(BLOCK.potatoCrop, 3, () => 0.5)).toEqual([{ itemId: 'potato', count: 3 }]);
  });

  test('immature harvest returns the seed; non-crops drop nothing here', () => {
    for (const stage of [0, 1, 2]) {
      expect(harvestDrops(BLOCK.wheatCrop, stage)).toEqual([{ itemId: 'wheat-seeds', count: 1 }]);
      expect(harvestDrops(BLOCK.carrotCrop, stage)).toEqual([{ itemId: 'carrot', count: 1 }]);
      expect(harvestDrops(BLOCK.potatoCrop, stage)).toEqual([{ itemId: 'potato', count: 1 }]);
    }
    expect(harvestDrops(BLOCK.grass, 3)).toEqual([]);
  });

  test('harvest clears crop and entity, leaves farmland ready to replant', () => {
    const { world, entities } = makeWorld();
    const y = plot(world, true);
    till(world, 8, y, 10, 'wood-hoe');
    plant(world, entities, 8, y, 10, 'wheat-seeds');
    entities.set(8, y + 1, 10, { kind: 'crop', stage: 3 });
    const drops = harvest(world, entities, 8, y + 1, 10, () => 0);
    expect(drops).toEqual([
      { itemId: 'wheat', count: 1 },
      { itemId: 'wheat-seeds', count: 2 },
    ]);
    expect(world.get(8, y + 1, 10)).toBe(AIR);
    expect(world.get(8, y, 10)).toBe(BLOCK.farmland);
    expect(entities.size).toBe(0);
    expect(harvest(world, entities, 8, y + 1, 10)).toBeNull();
    expect(plant(world, entities, 8, y, 10, 'wheat-seeds')).toBe(true); // replant loop
  });

  test('full loop: till -> plant -> grow to mature -> harvest -> bread inputs', () => {
    const { world, entities } = makeWorld();
    const y = plot(world, true);
    let wheat = 0;
    let seeds = 1;
    for (let season = 0; season < 3; season++) {
      expect(till(world, 8, y, 10, 'wood-hoe') || world.get(8, y, 10) === BLOCK.farmland).toBe(true);
      expect(plant(world, entities, 8, y, 10, 'wheat-seeds')).toBe(true);
      seeds--;
      for (let i = 0; i < 500 && !isMature(cropStage(entities, 8, y + 1, 10)); i++) {
        tickAllCrops(world, entities, () => 0); // guaranteed growth rolls
      }
      const drops = harvest(world, entities, 8, y + 1, 10, () => 0) ?? [];
      for (const d of drops) {
        if (d.itemId === 'wheat') wheat += d.count;
        if (d.itemId === 'wheat-seeds') seeds += d.count;
      }
    }
    expect(wheat).toBe(3); // enough for one bread (3 wheat)
    expect(seeds).toBeGreaterThan(1); // seed stock grows
  });
});

describe('farming: farmland reversion and seed drops', () => {
  test('dry empty farmland reverts to dirt; hydrated or cropped never does', () => {
    const { world, entities } = makeWorld();
    const y = plot(world);
    till(world, 15, y, 15, 'wood-hoe');
    expect(tickFarmland(world, 15, y, 15, () => 0.99)).toBe('dry');
    expect(world.get(15, y, 15)).toBe(BLOCK.farmland);
    expect(tickFarmland(world, 15, y, 15, () => 0)).toBe('reverted');
    expect(world.get(15, y, 15)).toBe(BLOCK.dirt);
    expect(tickFarmland(world, 15, y, 15, () => 0)).toBe('not-farmland');

    // Hydrated: water trench at x=6, farmland at x=8.
    const wet = makeWorld();
    const wy = plot(wet.world, true);
    till(wet.world, 8, wy, 10, 'wood-hoe');
    expect(tickFarmland(wet.world, 8, wy, 10, () => 0)).toBe('hydrated');
    expect(wet.world.get(8, wy, 10)).toBe(BLOCK.farmland);

    // Cropped but dry: crop protects the farmland.
    till(world, 16, y, 15, 'wood-hoe');
    plant(world, entities, 16, y, 15, 'carrot');
    expect(tickFarmland(world, 16, y, 15, () => 0)).toBe('cropped');
    expect(world.get(16, y, 15)).toBe(BLOCK.farmland);
  });

  test('grass and flowers drop wheat seeds by chance, other blocks never', () => {
    expect(seedDropForBreak(BLOCK.grass, () => 0)).toEqual({ itemId: 'wheat-seeds', count: 1 });
    expect(seedDropForBreak(BLOCK.grass, () => 0.99)).toBeNull();
    expect(seedDropForBreak(BLOCK.flower, () => 0)).toEqual({ itemId: 'wheat-seeds', count: 1 });
    expect(seedDropForBreak(BLOCK.flower, () => 0.99)).toBeNull();
    expect(seedDropForBreak(BLOCK.stone, () => 0)).toBeNull();
    expect(seedDropForBreak(BLOCK.dirt, () => 0)).toBeNull();

    // Seeded rate sanity: flowers are the richer seed source.
    expect(seedRate(BLOCK.grass)).toBeGreaterThan(0.07);
    expect(seedRate(BLOCK.grass)).toBeLessThan(0.18);
    expect(seedRate(BLOCK.flower)).toBeGreaterThan(seedRate(BLOCK.grass));
  });
});
