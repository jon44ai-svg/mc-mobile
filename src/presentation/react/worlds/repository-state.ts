import type { WorldMeta } from '../../../application/ports';
import type { IWorldStore } from '../../../domain/contracts';
import type { KeyValueStorage } from '../../settings-store';
import { WORLDS_INDEX_KEY, keepMigratedSize, sanitizeWorldMeta } from './meta';

export interface RepoState {
  readonly storage: KeyValueStorage | null;
  readonly worldStore: IWorldStore;
  memoryIndex: WorldMeta[];
  reconciling: Promise<WorldMeta[]> | null;
  reconcileAttempted: boolean;
}

export const byMostRecentlyUpdated = (a: WorldMeta, b: WorldMeta): number => b.updatedAt - a.updatedAt;

export function listWorlds(state: RepoState): WorldMeta[] {
  if (!state.storage) return [...state.memoryIndex];
  try {
    const text = state.storage.getItem(WORLDS_INDEX_KEY);
    if (!text) return [...state.memoryIndex];
    const raw: unknown = JSON.parse(text);
    const list = Array.isArray(raw)
      ? raw
      : raw !== null && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>)['worlds'])
        ? ((raw as Record<string, unknown>)['worlds'] as unknown[])
        : [];
    const worlds = list
      .map((entry) => sanitizeWorldMeta(entry))
      .filter((m): m is WorldMeta => m !== null)
      // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
      .sort(byMostRecentlyUpdated);
    // Merge session-recovered worlds the persisted index failed to keep.
    const ids = new Set(worlds.map((w) => w.id));
    // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
    return [...worlds, ...state.memoryIndex.filter((w) => !ids.has(w.id))].sort(byMostRecentlyUpdated);
  } catch {
    return [...state.memoryIndex];
  }
}

export function writeIndex(state: RepoState, worlds: readonly WorldMeta[]): void {
  state.memoryIndex = [...worlds];
  try {
    state.storage?.setItem(WORLDS_INDEX_KEY, JSON.stringify({ version: 1, worlds }));
  } catch {
    // Quota/private mode: memory index + reconcile-from-saves cover reloads.
  }
}

export function upsert(state: RepoState, incoming: WorldMeta): WorldMeta[] {
  const existing = listWorlds(state).find((w) => w.id === incoming.id);
  const meta = keepMigratedSize(existing, incoming);
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
  const worlds = [meta, ...listWorlds(state).filter((w) => w.id !== meta.id)].sort(byMostRecentlyUpdated);
  writeIndex(state, worlds);
  return worlds;
}
