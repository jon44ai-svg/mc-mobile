import type { WorldMeta } from '../../../application/ports';
import type { IWorldStore } from '../../../domain/contracts';
import { decodeSave, preMigrationBackupKey, quarantineKey } from '../../../domain/save';
import {
  LEGACY_META_INDEX_KEY,
  LEGACY_META_KEY_PREFIX,
  LEGACY_WORLD_KEY_PREFIX,
} from '../../../infrastructure/storage/world-store';
import { sanitizeWorldMeta } from './meta';

// Meta index is a cache; stored saves are truth. Recover orphan metas from
// snapshots (index cleared / quota loss / legacy keys) instead of orphaning.
export async function recoverOrphanMetas(store: IWorldStore, known: readonly WorldMeta[]): Promise<WorldMeta[]> {
  const knownIds = new Set(known.map((w) => w.id));
  let keys: readonly string[];
  try {
    keys = await store.list();
  } catch {
    return [];
  }
  const candidates: { key: string; id: string }[] = [];
  for (const key of keys) {
    const id = worldIdForStorageKey(key);
    if (id === null || knownIds.has(id)) continue;
    knownIds.add(id);
    candidates.push({ key, id });
  }
  const metas = await Promise.all(candidates.map(({ key, id }) => metaFromStoredSave(store, key, id)));
  return metas.filter((meta): meta is WorldMeta => meta !== null);
}

function worldIdForStorageKey(key: string): string | null {
  if (key === LEGACY_META_INDEX_KEY || key.startsWith(LEGACY_META_KEY_PREFIX)) return null;
  if (key.startsWith(LEGACY_WORLD_KEY_PREFIX)) return key.slice(LEGACY_WORLD_KEY_PREFIX.length);
  if (key.endsWith(':quarantine') || key.endsWith(':pre-migration-backup')) return null;
  return key;
}

async function metaFromStoredSave(store: IWorldStore, key: string, id: string): Promise<WorldMeta | null> {
  try {
    const raw = await store.load(key);
    if (raw === null) return null;
    const snapshot = decodeSave(raw);
    // Corrupt saves cannot yield a trustworthy meta; they stay quarantined
    // under their key rather than appearing as a fabricated world.
    if (!snapshot || snapshot.meta.id !== id) return null;
    return sanitizeWorldMeta(snapshot.meta);
  } catch {
    return null;
  }
}

/** Every key a world may occupy, canonical and legacy, for complete deletion. */
export function allStorageKeysForWorld(id: string): readonly string[] {
  return [id, quarantineKey(id), preMigrationBackupKey(id), LEGACY_WORLD_KEY_PREFIX + id, LEGACY_META_KEY_PREFIX + id];
}
