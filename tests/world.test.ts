import { expect, test } from 'vitest';

import { AIR } from '../src/config/blocks';
import { World } from '../src/domain/world';

test('world reports bounds correctly', () => {
  const w = new World({ sizeX: 4, sizeY: 3, sizeZ: 2 });
  expect(w.inBounds(0, 0, 0)).toBe(true);
  expect(w.inBounds(3, 2, 1)).toBe(true);
  expect(w.inBounds(4, 0, 0)).toBe(false);
  expect(w.inBounds(-1, 0, 0)).toBe(false);
  expect(w.inBounds(0, 3, 0)).toBe(false);
  expect(w.inBounds(0, 0, 2)).toBe(false);
});

test('out-of-bounds get returns AIR', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  expect(w.get(-1, 0, 0)).toBe(AIR);
  expect(w.get(0, 99, 0)).toBe(AIR);
});

test('set/get round-trips and notifies subscribers', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  let calls = 0;
  w.onChange(() => calls++);
  w.set(1, 1, 1, 3);
  expect(w.get(1, 1, 1)).toBe(3);
  expect(calls).toBe(1);
});

test('writing the same id twice does not notify', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  w.set(0, 0, 0, 2);
  let calls = 0;
  w.onChange(() => calls++);
  w.set(0, 0, 0, 2);
  expect(calls).toBe(0);
});

test('out-of-bounds set is a no-op', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  w.set(5, 5, 5, 1);
  expect(w.get(5, 5, 5)).toBe(AIR);
});

test('unsubscribe stops notifications', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  let calls = 0;
  const off = w.onChange(() => calls++);
  w.set(0, 0, 0, 1);
  off();
  w.set(1, 0, 0, 1);
  expect(calls).toBe(1);
});
