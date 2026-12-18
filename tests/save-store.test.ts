import { describe, expect, test } from 'vitest';

import type { WorldMeta } from '../src/application/ports';
import type { IWorldStore } from '../src/domain/contracts';
import { snapshotFromWorld } from '../src/domain/save';
import { World } from '../src/domain/world';
import {
  FallbackWorldStore,
  LocalStorageWorldStore,
  MemoryWorldStore,
  createSaveCoordinator,
  createWorldStore,
  loadWorld,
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

describe('canonical save keys', () => {
  test('saveWorld/loadWorld use the bare world id (single key scheme)', async () => {
    const store = new MemoryWorldStore();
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
    expect(await store.list()).toEqual(['b']);
    expect((await loadWorld(store, 'b'))?.meta.id).toBe('b');
    expect(await loadWorld(store, 'missing')).toBeNull();
  });

  test('legacy shell localStorage prefix is read, migrated, and removed', async () => {
    const backing = new FakeStorage();
    backing.setItem('voxel-sandbox:world-data:w-old', 'legacy-save');
    const store = new LocalStorageWorldStore(backing);
    expect(await store.load('w-old')).toBe('legacy-save');
    expect(await store.list()).toEqual(['w-old']);
    await store.save('w-old', 'new-save');
    expect(backing.getItem('voxel-sandbox:w-old')).toBe('new-save');
    expect(backing.getItem('voxel-sandbox:world-data:w-old')).toBeNull();
    backing.setItem('voxel-sandbox:world-data:w-old', 'legacy-again');
    await store.remove('w-old');
    expect(await store.load('w-old')).toBeNull();
  });
});

describe('save coordinator', () => {
  test('a throwing save does not poison later saves', async () => {
    const coordinator = createSaveCoordinator();
    coordinator.markDirty();
    await expect(coordinator.requestSave(() => Promise.reject(new Error('disk full')))).resolves.toBe(false);
    expect(coordinator.dirty).toBe(true);
    await expect(coordinator.requestSave(() => Promise.resolve(true))).resolves.toBe(true);
    expect(coordinator.dirty).toBe(false);
  });

  test('edits during an in-flight save stay dirty (no lost-edit race)', async () => {
    const coordinator = createSaveCoordinator();
    coordinator.markDirty();
    const gate: { release: ((ok: boolean) => void) | null } = { release: null };
    const pending = coordinator.requestSave(
      () =>
        new Promise<boolean>((resolve) => {
          gate.release = resolve;
        }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    coordinator.markDirty();
    gate.release?.(true);
    await expect(pending).resolves.toBe(true);
    expect(coordinator.dirty).toBe(true);
    await expect(coordinator.requestSave(() => Promise.resolve(true))).resolves.toBe(true);
    expect(coordinator.dirty).toBe(false);
  });
});

describe('IndexedDB transaction commit', () => {
  test('save resolves only after tx complete, not request success', async () => {
    const { createIndexedDbWorldStore } = await import('../src/infrastructure/storage/world-store');
    type Handler = () => void;
    class FakeRequest {
      result: unknown;
      error: Error | null = null;
      readonly #handlers = new Map<string, Handler[]>();
      addEventListener(type: string, handler: Handler): void {
        this.#handlers.set(type, [...(this.#handlers.get(type) ?? []), handler]);
      }
      fire(type: string): void {
        for (const handler of this.#handlers.get(type) ?? []) handler();
      }
    }
    class FakeTx extends FakeRequest {
      readonly request = new FakeRequest();
      objectStore(): { put: () => FakeRequest } {
        return { put: () => this.request };
      }
    }
    const tx = new FakeTx();
    const db = {
      objectStoreNames: { contains: () => true },
      createObjectStore: () => undefined,
      transaction: () => tx,
    };
    const openRequest = new FakeRequest();
    openRequest.result = db;
    const factory = {
      open: () => {
        queueMicrotask(() => openRequest.fire('success'));
        return openRequest;
      },
    };
    const store = createIndexedDbWorldStore(factory as unknown as IDBFactory);
    let resolved = false;
    const pending = store.save('w1', 'data').then(() => {
      resolved = true;
      return true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    tx.request.fire('success');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(resolved).toBe(false);
    tx.fire('complete');
    await pending;
    expect(resolved).toBe(true);
  });
});
