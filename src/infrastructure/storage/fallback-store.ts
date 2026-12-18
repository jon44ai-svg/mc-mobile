import type { IWorldStore } from '../../domain/contracts';

// Loads fall through on miss/error; writes/removes hit both (no stale resurrection).
export function createFallbackWorldStore(primary: IWorldStore, fallback: IWorldStore): IWorldStore {
  if (!primary || !fallback) throw new Error('FallbackWorldStore requires primary and fallback stores');
  return {
    load: async (id) => {
      try {
        const value = await primary.load(id);
        if (value !== null) return value;
      } catch {
        // fall through to fallback
      }
      return fallback.load(id);
    },
    save: async (id, data) => {
      const results = await Promise.allSettled([primary.save(id, data), fallback.save(id, data)]);
      if (results.every((r) => r.status === 'rejected')) {
        throw new Error('world store save failed on primary and fallback');
      }
    },
    remove: async (id) => {
      const results = await Promise.allSettled([primary.remove(id), fallback.remove(id)]);
      if (results.every((r) => r.status === 'rejected')) {
        throw new Error('world store remove failed on primary and fallback');
      }
    },
    list: async () => {
      const [primaryKeys, fallbackKeys] = await Promise.allSettled([primary.list(), fallback.list()]);
      const keys = new Set<string>();
      if (primaryKeys.status === 'fulfilled') for (const k of primaryKeys.value) keys.add(k);
      if (fallbackKeys.status === 'fulfilled') for (const k of fallbackKeys.value) keys.add(k);
      return Array.from(keys);
    },
  };
}

export class FallbackWorldStore implements IWorldStore {
  readonly #inner: IWorldStore;
  constructor(primary: IWorldStore, fallback: IWorldStore) {
    this.#inner = createFallbackWorldStore(primary, fallback);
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
