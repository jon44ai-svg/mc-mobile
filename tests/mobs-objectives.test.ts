import { expect, test } from 'vitest';

import { OBJECTIVES, ObjectiveTracker } from '../src/domain/objectives';

test('chain starts at chop-log with zero progress', () => {
  const tracker = new ObjectiveTracker();
  expect(tracker.all().length).toBe(OBJECTIVES.length);
  expect(tracker.current()).toEqual([
    expect.objectContaining({ id: 'chop-log', progress: 0, target: 3, complete: false, current: true }),
  ]);
  expect(tracker.completedCount).toBe(0);
  expect(tracker.isComplete).toBe(false);
});

test('block-broken only counts logs; completion event fires exactly once', () => {
  const tracker = new ObjectiveTracker();
  expect(tracker.consume({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 1 })).toEqual([]);
  for (let i = 0; i < 2; i++) {
    expect(tracker.consume({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 6 })).toEqual([]);
  }
  const completing = tracker.consume({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 6 });
  expect(completing).toEqual([{ type: 'objective', id: 'chop-log', text: 'Chop a log' }]);
  expect(tracker.consume({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 6 })).toEqual([]);
  expect(tracker.current()[0]?.id).toBe('craft-planks');
  expect(tracker.all()[0]?.progress).toBe(3); // clamped to target
});

test('crafted planks count by stack size; any pickaxe tier counts', () => {
  const tracker = new ObjectiveTracker();
  const events = tracker.consume({ type: 'crafted', itemId: 'block:planks', count: 4 });
  expect(events).toEqual([{ type: 'objective', id: 'craft-planks', text: 'Craft planks' }]);
  expect(tracker.consume({ type: 'crafted', itemId: 'stick', count: 4 })).toEqual([]);
  const pickaxe = tracker.consume({ type: 'crafted', itemId: 'stone-pickaxe', count: 1 });
  expect(pickaxe).toEqual([{ type: 'objective', id: 'craft-pickaxe', text: 'Craft a pickaxe' }]);
});

test('placing 20 blocks completes the build objective (parallel counting)', () => {
  const tracker = new ObjectiveTracker();
  let completions = 0;
  for (let i = 0; i < 25; i++) {
    completions += tracker.consume({ type: 'block-placed', x: i, y: 0, z: 0, blockId: 4 }).length;
  }
  expect(completions).toBe(1);
  expect(tracker.counters.blocksPlaced).toBe(25);
  expect(tracker.all().find((o) => o.id === 'place-blocks')?.complete).toBe(true);
  // Chain presentation still points at the first incomplete objective.
  expect(tracker.current()[0]?.id).toBe('chop-log');
  expect(tracker.current(3).map((o) => o.id)).toEqual(['chop-log', 'craft-planks', 'craft-pickaxe']);
});

test('survive-night needs a night followed by dawn/day', () => {
  const tracker = new ObjectiveTracker();
  expect(tracker.consume({ type: 'day-phase', phase: 'dawn' })).toEqual([]);
  expect(tracker.consume({ type: 'day-phase', phase: 'dusk' })).toEqual([]);
  expect(tracker.consume({ type: 'day-phase', phase: 'night' })).toEqual([]);
  expect(tracker.consume({ type: 'day-phase', phase: 'dawn' })).toEqual([
    { type: 'objective', id: 'survive-night', text: 'Survive the night' },
  ]);
  // A second dawn without an intervening night does not re-count.
  expect(tracker.consume({ type: 'day-phase', phase: 'day' })).toEqual([]);
  expect(tracker.counters.nightsSurvived).toBe(1);
});

test('only hostile mob deaths count; eating advances via addProgress', () => {
  const tracker = new ObjectiveTracker();
  expect(tracker.consume({ type: 'mob-died', kind: 'pig' })).toEqual([]);
  expect(tracker.consume({ type: 'mob-died', kind: 'skeleton' })).toEqual([
    { type: 'objective', id: 'kill-hostile', text: 'Defend yourself' },
  ]);
  expect(tracker.addProgress('foodEaten')).toEqual([{ type: 'objective', id: 'eat-food', text: 'Eat something' }]);
  expect(tracker.addProgress('foodEaten', 0)).toEqual([]);
});

test('full chain completion', () => {
  const tracker = new ObjectiveTracker();
  for (let i = 0; i < 3; i++) tracker.consume({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 6 });
  tracker.consume({ type: 'crafted', itemId: 'block:planks', count: 4 });
  tracker.consume({ type: 'crafted', itemId: 'wood-pickaxe', count: 1 });
  for (let i = 0; i < 20; i++) tracker.consume({ type: 'block-placed', x: i, y: 0, z: 0, blockId: 4 });
  tracker.consume({ type: 'day-phase', phase: 'night' });
  tracker.consume({ type: 'day-phase', phase: 'dawn' });
  tracker.consume({ type: 'mob-died', kind: 'zombie' });
  tracker.addProgress('foodEaten');
  expect(tracker.isComplete).toBe(true);
  expect(tracker.completedCount).toBe(OBJECTIVES.length);
  expect(tracker.current()).toEqual([]);
});

test('serialize/deserialize round-trips counters and night state', () => {
  const tracker = new ObjectiveTracker();
  tracker.consume({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 6 });
  tracker.consume({ type: 'day-phase', phase: 'night' });
  const restored = ObjectiveTracker.deserialize(JSON.parse(JSON.stringify(tracker.serialize())));
  expect(restored.counters).toEqual(tracker.counters);
  // sawNight survived the round-trip: dawn completes survive-night.
  expect(restored.consume({ type: 'day-phase', phase: 'dawn' })).toEqual([
    { type: 'objective', id: 'survive-night', text: 'Survive the night' },
  ]);
});

test('deserialize tolerates corrupt saves without emitting completions', () => {
  for (const bad of [null, undefined, 42, 'nope', {}, { counters: 'x' }, { counters: { logsChopped: -5 } }]) {
    const tracker = ObjectiveTracker.deserialize(bad);
    expect(tracker.completedCount).toBe(0);
    expect(tracker.current()[0]?.id).toBe('chop-log');
  }
  const partial = ObjectiveTracker.deserialize({
    version: 1,
    counters: { logsChopped: 99, bogus: 3 },
    sawNight: 'yes',
  });
  expect(partial.all()[0]?.complete).toBe(true);
  expect(partial.counters.logsChopped).toBe(99);
});
