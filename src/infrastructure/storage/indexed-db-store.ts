import type { IWorldStore } from '../../domain/contracts';

const DB_NAME = 'voxel-sandbox';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';

interface DbState {
  readonly factory: IDBFactory | null;
  db: Promise<IDBDatabase> | null;
}

function openDb(state: DbState): Promise<IDBDatabase> {
  if (!state.db) {
    state.db = new Promise((resolve, reject) => {
      if (!state.factory) {
        reject(new Error('IndexedDB is not available'));
        return;
      }
      const request = state.factory.open(DB_NAME, DB_VERSION);
      request.addEventListener('upgradeneeded', () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME);
        }
      });
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(request.error ?? new Error('IndexedDB open failed')));
      request.addEventListener('blocked', () => reject(new Error('IndexedDB open blocked')));
    });
    // A failed open must not poison later attempts.
    state.db.catch(() => {
      state.db = null;
    });
  }
  return state.db;
}

/**
 * Resolve only on transaction commit, not request success: a request can
 * succeed and the transaction still abort (quota, IO), which would report a
 * save as durable when it was rolled back.
 */
async function runIdbTransaction<T>(
  state: DbState,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb(state);
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = op(tx.objectStore(STORE_NAME));
    let result: T;
    let settled = false;
    const fail = (error: unknown): void => {
      if (!settled) {
        settled = true;
        reject(error instanceof Error ? error : new Error('IndexedDB transaction failed'));
      }
    };
    request.addEventListener('success', () => {
      result = request.result;
    });
    request.addEventListener('error', () => fail(request.error ?? new Error('IndexedDB request failed')));
    tx.addEventListener('complete', () => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    });
    tx.addEventListener('error', () => fail(tx.error ?? new Error('IndexedDB transaction failed')));
    tx.addEventListener('abort', () => fail(tx.error ?? new Error('IndexedDB transaction aborted')));
  });
}

export function createIndexedDbWorldStore(
  factory: IDBFactory | null = typeof indexedDB === 'undefined' ? null : indexedDB,
): IWorldStore {
  const state: DbState = { factory, db: null };
  return {
    load: async (id) => {
      const value = await runIdbTransaction<unknown>(state, 'readonly', (store) => store.get(id));
      return typeof value === 'string' ? value : null;
    },
    save: async (id, data) => {
      await runIdbTransaction(state, 'readwrite', (store) => store.put(data, id));
    },
    remove: async (id) => {
      await runIdbTransaction(state, 'readwrite', (store) => store.delete(id));
    },
    list: async () => {
      const keys = await runIdbTransaction<IDBValidKey[]>(state, 'readonly', (store) => store.getAllKeys());
      return keys.filter((k): k is string => typeof k === 'string');
    },
  };
}

export class IndexedDbWorldStore implements IWorldStore {
  readonly #inner: IWorldStore;
  constructor(factory?: IDBFactory | null) {
    this.#inner = factory === undefined ? createIndexedDbWorldStore() : createIndexedDbWorldStore(factory);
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
