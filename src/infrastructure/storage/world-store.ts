import type { WorldMeta } from '../../application/ports';
import type { IWorldStore } from '../../domain/contracts';
import { decodeSave, encodeSave, type SaveSnapshot } from '../../domain/save';

/**
 * World persistence adapters implementing the IWorldStore port.
 *
 * Primary: IndexedDB (async, large quota, structured storage of the encoded
 * save string). Fallback: localStorage (some private modes block IDB), then
 * an in-memory store (tests, SSR, locked-down browsers) so saving never
 * crashes gameplay - it just stops surviving reloads.
 *
 * Key scheme (all adapters share it, so a world written via one fallback
 * layer is found by the next):
 *   `world:<id>`  encoded SaveSnapshot JSON (see domain/save)
 *   `meta:<id>`   WorldMeta JSON, for listing worlds without decoding saves
 *   `meta:index`  JSON array of world ids
 * Raw IWorldStore callers may also use arbitrary keys; list() returns all.
 */

export const WORLD_KEY_PREFIX = 'world:';
export const META_KEY_PREFIX = 'meta:';
const INDEX_KEY = 'meta:index';
const LOCAL_PREFIX = 'voxel-sandbox:';

/** In-memory adapter: tests and last-resort fallback. */
export class MemoryWorldStore implements IWorldStore {
  readonly #map = new Map<string, string>();

  load(id: string): Promise<string | null> {
    return Promise.resolve(this.#map.get(id) ?? null);
  }

  save(id: string, data: string): Promise<void> {
    this.#map.set(id, data);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.#map.delete(id);
    return Promise.resolve();
  }

  list(): Promise<readonly string[]> {
    return Promise.resolve(Array.from(this.#map.keys()));
  }
}

/** Minimal Storage surface (localStorage-compatible, injectable for tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export class LocalStorageWorldStore implements IWorldStore {
  readonly #storage: KeyValueStorage;

  constructor(storage?: KeyValueStorage) {
    const fallback = typeof localStorage !== 'undefined' ? localStorage : undefined;
    const resolved = storage ?? fallback;
    if (!resolved) throw new Error('localStorage is not available');
    this.#storage = resolved;
  }

  load(id: string): Promise<string | null> {
    return Promise.resolve(this.#storage.getItem(LOCAL_PREFIX + id));
  }

  save(id: string, data: string): Promise<void> {
    this.#storage.setItem(LOCAL_PREFIX + id, data);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.#storage.removeItem(LOCAL_PREFIX + id);
    return Promise.resolve();
  }

  list(): Promise<readonly string[]> {
    const keys: string[] = [];
    for (let i = 0; i < this.#storage.length; i++) {
      const key = this.#storage.key(i);
      if (key?.startsWith(LOCAL_PREFIX)) keys.push(key.slice(LOCAL_PREFIX.length));
    }
    return Promise.resolve(keys);
  }
}

const DB_NAME = 'voxel-sandbox';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';

/** IndexedDB adapter. Opens lazily; one cached connection per instance. */
export class IndexedDbWorldStore implements IWorldStore {
  #db: Promise<IDBDatabase> | null = null;

  #open(): Promise<IDBDatabase> {
    if (!this.#db) {
      this.#db = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB is not available'));
          return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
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
      this.#db.catch(() => {
        this.#db = null;
      });
    }
    return this.#db;
  }

  async #run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.#open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = op(tx.objectStore(STORE_NAME));
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(request.error ?? new Error('IndexedDB request failed')));
      tx.addEventListener('error', () => reject(tx.error ?? new Error('IndexedDB transaction failed')));
      tx.addEventListener('abort', () => reject(tx.error ?? new Error('IndexedDB transaction aborted')));
    });
  }

  async load(id: string): Promise<string | null> {
    const value = await this.#run<unknown>('readonly', (store) => store.get(id));
    return typeof value === 'string' ? value : null;
  }

  async save(id: string, data: string): Promise<void> {
    await this.#run('readwrite', (store) => store.put(data, id));
  }

  async remove(id: string): Promise<void> {
    await this.#run('readwrite', (store) => store.delete(id));
  }

  async list(): Promise<readonly string[]> {
    const keys = await this.#run<IDBValidKey[]>('readonly', (store) => store.getAllKeys());
    return keys.filter((k): k is string => typeof k === 'string');
  }
}

/**
 * Tries the primary store, falls back on error (and on load-miss, so data
 * written while the primary was down is still found). Writes go to the
 * primary when possible, else the fallback. Removes clear both.
 */
export class FallbackWorldStore implements IWorldStore {
  readonly #primary: IWorldStore;
  readonly #fallback: IWorldStore;

  constructor(primary: IWorldStore, fallback: IWorldStore) {
    this.#primary = primary;
    this.#fallback = fallback;
  }

  async load(id: string): Promise<string | null> {
    try {
      const value = await this.#primary.load(id);
      if (value !== null) return value;
    } catch {
      // fall through to fallback
    }
    return this.#fallback.load(id);
  }

  async save(id: string, data: string): Promise<void> {
    // Write through to both layers so a later primary outage cannot
    // resurrect a stale fallback copy. Fail only if both fail.
    const results = await Promise.allSettled([this.#primary.save(id, data), this.#fallback.save(id, data)]);
    if (results.every((r) => r.status === 'rejected')) {
      throw new Error('world store save failed on primary and fallback');
    }
  }

  async remove(id: string): Promise<void> {
    await Promise.allSettled([this.#primary.remove(id), this.#fallback.remove(id)]);
  }

  async list(): Promise<readonly string[]> {
    const [primary, fallback] = await Promise.allSettled([this.#primary.list(), this.#fallback.list()]);
    const keys = new Set<string>();
    if (primary.status === 'fulfilled') for (const k of primary.value) keys.add(k);
    if (fallback.status === 'fulfilled') for (const k of fallback.value) keys.add(k);
    return Array.from(keys);
  }
}

/**
 * Default store for the running game: IndexedDB -> localStorage -> memory.
 * Never throws; worst case saves live for the session only.
 */
export function createWorldStore(): IWorldStore {
  let local: IWorldStore;
  try {
    local = new LocalStorageWorldStore();
  } catch {
    local = new MemoryWorldStore();
  }
  return new FallbackWorldStore(new IndexedDbWorldStore(), local);
}

// --- world index helpers -----------------------------------------------------

async function readIndex(store: IWorldStore): Promise<string[]> {
  try {
    const raw = await store.load(INDEX_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    // Corrupt index: rebuilt from key scan in listMetas.
  }
  const keys = await store.list();
  return keys
    .filter((k) => k.startsWith(META_KEY_PREFIX) && k !== INDEX_KEY)
    .map((k) => k.slice(META_KEY_PREFIX.length));
}

async function writeIndex(store: IWorldStore, ids: readonly string[]): Promise<void> {
  await store.save(INDEX_KEY, JSON.stringify(Array.from(new Set(ids))));
}

/** Persist world metadata under `meta:<id>` and register it in the index. */
export async function saveMeta(store: IWorldStore, meta: WorldMeta): Promise<void> {
  await store.save(META_KEY_PREFIX + meta.id, JSON.stringify(meta));
  const ids = await readIndex(store);
  if (!ids.includes(meta.id)) await writeIndex(store, [...ids, meta.id]);
}

/** Load one world's metadata, or null when missing/corrupt. */
export async function loadMeta(store: IWorldStore, id: string): Promise<WorldMeta | null> {
  const raw = await store.load(META_KEY_PREFIX + id);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const meta = parsed as Partial<WorldMeta>;
    if (
      typeof meta.id !== 'string' ||
      typeof meta.name !== 'string' ||
      typeof meta.seed !== 'number' ||
      !Number.isFinite(meta.seed) ||
      typeof meta.size !== 'number' ||
      typeof meta.updatedAt !== 'number' ||
      !Number.isFinite(meta.updatedAt)
    )
      return null;
    return meta as WorldMeta;
  } catch {
    return null;
  }
}

/** All known worlds, most recently updated first. Corrupt entries skipped. */
export async function listMetas(store: IWorldStore): Promise<WorldMeta[]> {
  const ids = await readIndex(store);
  const loaded = await Promise.all(ids.map((id) => loadMeta(store, id)));
  const metas = loaded.filter((meta): meta is WorldMeta => meta !== null);
  metas.sort((a, b) => b.updatedAt - a.updatedAt);
  return metas;
}

/** Delete a world's save + metadata and unregister it from the index. */
export async function deleteWorld(store: IWorldStore, id: string): Promise<void> {
  await store.remove(WORLD_KEY_PREFIX + id);
  await store.remove(META_KEY_PREFIX + id);
  const ids = await readIndex(store);
  await writeIndex(
    store,
    ids.filter((existing) => existing !== id),
  );
}

/** Save a snapshot under `world:<meta.id>` and refresh its metadata. */
export async function saveWorld(store: IWorldStore, snapshot: SaveSnapshot): Promise<void> {
  await store.save(WORLD_KEY_PREFIX + snapshot.meta.id, encodeSave(snapshot));
  await saveMeta(store, snapshot.meta);
}

/** Load + validate a world's snapshot, or null when missing/corrupt. */
export async function loadWorld(store: IWorldStore, id: string): Promise<SaveSnapshot | null> {
  const raw = await store.load(WORLD_KEY_PREFIX + id);
  return raw ? decodeSave(raw) : null;
}
