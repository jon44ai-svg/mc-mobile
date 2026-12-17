import { describe, expect, test } from 'vitest';

import type { WorldMeta } from '../src/application/ports';
import type { IWorldStore } from '../src/domain/contracts';
import { snapshotFromWorld } from '../src/domain/save';
import { World } from '../src/domain/world';
import {
  FallbackWorldStore,
  LocalStorageWorldStore,
  MemoryWorldStore,
  createWorldStore,
  deleteWorld,
  listMetas,
  loadMeta,
  loadWorld,
  saveMeta,
  saveWorld,
  type KeyValueStorage,
} from '../src/infrastructure/storage/world-store';

const meta = (id: string, updatedAt: number): WorldMeta => ({
  id,
  name: `World ${id}`,
  seed: 42,
  size: 48,
  preset: 'normal',
  mode: 'creative',
  createdAt: 100,
  updatedAt,
});

class FakeStorage implements KeyValueStorage {
  readonly #map = new Map<string, string>();
  get length(): number {
    return this.#map.size;
  }
  getItem(key: string): string | null {
    return this.#map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.#map.set(key, value);
  }
  removeItem(key: string): void {
    this.#map.delete(key);
  }
  key(index: number): string | null {
    return Array.from(this.#map.keys())[index] ?? null;
  }
}

const brokenStore: IWorldStore = {
  load: () => Promise.reject(new Error('down')),
  save: () => Promise.reject(new Error('down')),
  remove: () => Promise.reject(new Error('down')),
  list: () => Promise.reject(new Error('down')),
};

describe('world store adapters', () => {
  test('memory store CRUD + list', async () => {
    const store = new MemoryWorldStore();
    expect(await store.load('a')).toBeNull();
    await store.save('a', '1');
    await store.save('b', '2');
    expect(await store.load('a')).toBe('1');
    expect(new Set(await store.list())).toEqual(new Set(['a', 'b']));
    await store.remove('a');
    expect(await store.load('a')).toBeNull();
  });

  test('localStorage adapter namespaces keys', async () => {
    const backing = new FakeStorage();
    backing.setItem('unrelated', 'keep me');
    const store = new LocalStorageWorldStore(backing);
    await store.save('world:x', 'data');
    expect(await store.load('world:x')).toBe('data');
    expect(await store.list()).toEqual(['world:x']); // unrelated key hidden
    await store.remove('world:x');
    expect(backing.getItem('unrelated')).toBe('keep me');
  });

  test('fallback store survives a broken primary', async () => {
    const fallback = new MemoryWorldStore();
    const store = new FallbackWorldStore(brokenStore, fallback);
    await store.save('k', 'v');
    expect(await store.load('k')).toBe('v');
    expect(await store.list()).toEqual(['k']);
    await store.remove('k');
    expect(await store.load('k')).toBeNull();
  });

  test('fallback load finds data written while primary was down', async () => {
    const primary = new MemoryWorldStore();
    const fallback = new MemoryWorldStore();
    await fallback.save('k', 'from-fallback');
    const store = new FallbackWorldStore(primary, fallback);
    expect(await store.load('k')).toBe('from-fallback');
    await store.save('k2', 'to-primary');
    expect(await primary.load('k2')).toBe('to-primary');
  });

  test('createWorldStore works without IndexedDB/localStorage (node)', async () => {
    const store = createWorldStore();
    await store.save('probe', 'ok');
    expect(await store.load('probe')).toBe('ok');
  });
});

describe('world index helpers', () => {
  test('saveMeta/listMetas sorted by updatedAt, deleteWorld cleans up', async () => {
    const store = new MemoryWorldStore();
    await saveMeta(store, meta('a', 100));
    await saveMeta(store, meta('b', 300));
    await saveMeta(store, meta('c', 200));
    expect((await listMetas(store)).map((m) => m.id)).toEqual(['b', 'c', 'a']);
    expect((await loadMeta(store, 'a'))?.name).toBe('World a');

    const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
    const snapshot = snapshotFromWorld(world, {
      meta: meta('b', 300),
      player: { pos: { x: 1, y: 2, z: 3 }, yaw: 0, pitch: 0 },
      selectedSlot: 0,
      hotbar: [],
      inventory: [],
      health: 20,
      hunger: 20,
      timeOfDay: 0.3,
    });
    await saveWorld(store, snapshot);
    expect((await loadWorld(store, 'b'))?.meta.id).toBe('b');

    await deleteWorld(store, 'b');
    expect(await loadWorld(store, 'b')).toBeNull();
    expect(await loadMeta(store, 'b')).toBeNull();
    expect((await listMetas(store)).map((m) => m.id)).toEqual(['c', 'a']);
  });

  test('corrupt metadata entries are skipped, not fatal', async () => {
    const store = new MemoryWorldStore();
    await saveMeta(store, meta('good', 100));
    await store.save('meta:bad', '{not json');
    await store.save('meta:index', JSON.stringify(['good', 'bad', 'missing']));
    expect((await listMetas(store)).map((m) => m.id)).toEqual(['good']);
    expect(await loadWorld(store, 'missing')).toBeNull();
  });
});
