import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/domain/world.js';
import { AIR } from '../src/config/blocks.js';

test('world reports bounds correctly', () => {
  const w = new World({ sizeX: 4, sizeY: 3, sizeZ: 2 });
  assert.equal(w.inBounds(0, 0, 0), true);
  assert.equal(w.inBounds(3, 2, 1), true);
  assert.equal(w.inBounds(4, 0, 0), false);
  assert.equal(w.inBounds(-1, 0, 0), false);
  assert.equal(w.inBounds(0, 3, 0), false);
  assert.equal(w.inBounds(0, 0, 2), false);
});

test('out-of-bounds get returns AIR', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  assert.equal(w.get(-1, 0, 0), AIR);
  assert.equal(w.get(0, 99, 0), AIR);
});

test('set/get round-trips and notifies subscribers', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  let calls = 0;
  w.onChange(() => calls++);
  w.set(1, 1, 1, 3);
  assert.equal(w.get(1, 1, 1), 3);
  assert.equal(calls, 1);
});

test('writing the same id twice does not notify', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  w.set(0, 0, 0, 2);
  let calls = 0;
  w.onChange(() => calls++);
  w.set(0, 0, 0, 2);
  assert.equal(calls, 0);
});

test('out-of-bounds set is a no-op', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  w.set(5, 5, 5, 1);
  assert.equal(w.get(5, 5, 5), AIR);
});

test('unsubscribe stops notifications', () => {
  const w = new World({ sizeX: 2, sizeY: 2, sizeZ: 2 });
  let calls = 0;
  const off = w.onChange(() => calls++);
  w.set(0, 0, 0, 1);
  off();
  w.set(1, 0, 0, 1);
  assert.equal(calls, 1);
});
