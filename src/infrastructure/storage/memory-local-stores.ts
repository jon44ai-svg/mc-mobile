import type { IWorldStore } from '../../domain/contracts';

/** Minimal Storage surface (localStorage-compatible, injectable for tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  // Optional: the shell's settings-store shape omits enumeration.
  key?(index: number): string | null;
  readonly length?: number;
}

export function createMemoryWorldStore(): IWorldStore {
  const map = new Map<string, string>();
  return {
    load: (id) => Promise.resolve(map.get(id) ?? null),
    save: (id, data) => {
      map.set(id, data);
      return Promise.resolve();
    },
    remove: (id) => {
      map.delete(id);
      return Promise.resolve();
    },
    list: () => Promise.resolve(Array.from(map.keys())),
  };
}

export class MemoryWorldStore implements IWorldStore {
  readonly #inner = createMemoryWorldStore();
  load(id: string): Promise<string | null> {
    return this.#inner.load(id);
  }
  save(id: string, data: string): Promise<void> {
    return this.#inner.save(id, data);
  }
  remove(id: string): Promise<void> {
    return this.#inner.remove(id);
  }
  list(): Promise<readonly string[]> {
    return this.#inner.list();
  }
}

const LOCAL_PREFIX = 'voxel-sandbox:';
// Pre-unification shell adapter wrote saves under this prefix; read/migrate
// them so removing that duplicate stack does not orphan existing worlds.
const LEGACY_LOCAL_PREFIX = 'voxel-sandbox:world-data:';

function listLocalKeys(storage: KeyValueStorage, prefix: string): string[] {
  const keys: string[] = [];
  if (!storage.key || storage.length === undefined) return keys;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) keys.push(key.slice(prefix.length));
  }
  return keys;
}

export function createLocalStorageWorldStore(storage: KeyValueStorage): IWorldStore {
  if (!storage) throw new Error('LocalStorageWorldStore requires a storage backend');
  return {
    load: (id) => Promise.resolve(storage.getItem(LOCAL_PREFIX + id) ?? storage.getItem(LEGACY_LOCAL_PREFIX + id)),
    save: (id, data) => {
      storage.setItem(LOCAL_PREFIX + id, data);
      storage.removeItem(LEGACY_LOCAL_PREFIX + id);
      return Promise.resolve();
    },
    remove: (id) => {
      storage.removeItem(LOCAL_PREFIX + id);
      storage.removeItem(LEGACY_LOCAL_PREFIX + id);
      return Promise.resolve();
    },
    list: () =>
      Promise.resolve(
        [...new Set([...listLocalKeys(storage, LOCAL_PREFIX), ...listLocalKeys(storage, LEGACY_LOCAL_PREFIX)])].filter(
          (id) => !id.startsWith('world-data:'),
        ),
      ),
  };
}

export class LocalStorageWorldStore implements IWorldStore {
  readonly #inner: IWorldStore;
  constructor(storage: KeyValueStorage) {
    this.#inner = createLocalStorageWorldStore(storage);
  }
  load(id: string): Promise<string | null> {
    return this.#inner.load(id);
  }
  save(id: string, data: string): Promise<void> {
    return this.#inner.save(id, data);
  }
  remove(id: string): Promise<void> {
    return this.#inner.remove(id);
  }
  list(): Promise<readonly string[]> {
    return this.#inner.list();
  }
}
