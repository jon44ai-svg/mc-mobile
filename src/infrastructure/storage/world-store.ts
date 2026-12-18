import type { IWorldStore } from '../../domain/contracts';
import { decodeSave, encodeSave, type SaveSnapshot } from '../../domain/save';
import { createFallbackWorldStore } from './fallback-store';
import { createIndexedDbWorldStore } from './indexed-db-store';
import { createLocalStorageWorldStore, createMemoryWorldStore, type KeyValueStorage } from './memory-local-stores';

// The one storage stack. Keys: bare world id, `<id>:quarantine`. No second meta store.
export { FallbackWorldStore, createFallbackWorldStore } from './fallback-store';
export { IndexedDbWorldStore, createIndexedDbWorldStore } from './indexed-db-store';
export {
  LocalStorageWorldStore,
  MemoryWorldStore,
  createLocalStorageWorldStore,
  createMemoryWorldStore,
} from './memory-local-stores';
export type { KeyValueStorage } from './memory-local-stores';
export { createSaveCoordinator, type SaveCoordinator } from './save-coordinator';

/** Legacy keys from the removed parallel stack; reconciled/deleted, never written. */
export const LEGACY_WORLD_KEY_PREFIX = 'world:';
export const LEGACY_META_KEY_PREFIX = 'meta:';
export const LEGACY_META_INDEX_KEY = 'meta:index';

function browserLocalStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** IndexedDB -> localStorage -> memory. Never throws. */
export function createWorldStore(): IWorldStore {
  const local = browserLocalStorage();
  const fallback = local ? createLocalStorageWorldStore(local) : createMemoryWorldStore();
  return createFallbackWorldStore(createIndexedDbWorldStore(), fallback);
}

export async function saveWorld(store: IWorldStore, snapshot: SaveSnapshot): Promise<void> {
  await store.save(snapshot.meta.id, encodeSave(snapshot));
}

export async function loadWorld(store: IWorldStore, id: string): Promise<SaveSnapshot | null> {
  const raw = await store.load(id);
  return raw ? decodeSave(raw) : null;
}
