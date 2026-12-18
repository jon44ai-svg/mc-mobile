import type { WorldMeta } from '../../../application/ports';
import { CONFIG } from '../../../config/config';
import type { IWorldStore } from '../../../domain/contracts';
import { discardSaveForFreshStart, quarantineKey, type SaveClassification } from '../../../domain/save';
import type { KeyValueStorage } from '../../settings-store';
import { allStorageKeysForWorld, recoverOrphanMetas } from './reconcile';
import { exportWorld, importWorld, inspectWorldSave } from './repository-save-ops';
import { byMostRecentlyUpdated, listWorlds, upsert, writeIndex, type RepoState } from './repository-state';

/** Repository port the screens depend on; storage adapters stay behind it. */
export interface WorldsRepositoryPort {
  readonly worldStore: IWorldStore;
  listWorlds(): WorldMeta[];
  reconcileWorlds(): Promise<WorldMeta[]>;
  upsert(meta: WorldMeta): WorldMeta[];
  deleteWorld(id: string): Promise<WorldMeta[]>;
  inspectWorldSave(meta: WorldMeta): Promise<{ classification: SaveClassification; hasQuarantine: boolean }>;
  exportQuarantinedWorld(meta: WorldMeta): Promise<string | null>;
  deleteQuarantinedWorld(meta: WorldMeta): Promise<void>;
  startFreshWorld(meta: WorldMeta): Promise<SaveClassification>;
  exportWorld(meta: WorldMeta): Promise<string>;
  importWorld(code: string, now?: number): Promise<WorldMeta | null>;
}

async function reconcileWorlds(state: RepoState): Promise<WorldMeta[]> {
  if (!state.reconciling) {
    state.reconciling = (async () => {
      const known = listWorlds(state);
      const recovered = await recoverOrphanMetas(state.worldStore, known);
      if (recovered.length === 0) return known;
      // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
      const worlds = [...known, ...recovered].sort(byMostRecentlyUpdated);
      writeIndex(state, worlds);
      return worlds;
    })().finally(() => {
      state.reconciling = null;
    });
  }
  return state.reconciling;
}

async function deleteWorld(state: RepoState, id: string): Promise<WorldMeta[]> {
  const before = listWorlds(state);
  const worlds = before.filter((w) => w.id !== id);
  writeIndex(state, worlds);
  try {
    await Promise.all(allStorageKeysForWorld(id).map((key) => state.worldStore.remove(key)));
  } catch (error) {
    writeIndex(state, before);
    throw error;
  }
  return worlds;
}

export function createWorldsRepository(storage: KeyValueStorage | null, worldStore: IWorldStore): WorldsRepositoryPort {
  if (!worldStore) throw new Error('WorldsRepository requires a world store');
  const state: RepoState = { storage, worldStore, memoryIndex: [], reconciling: null, reconcileAttempted: false };
  return {
    worldStore,
    // Constructor stays side-effect-free; first list triggers one reconcile
    // so orphan saves surface on the next render without screens wiring it.
    listWorlds: () => {
      if (!state.reconcileAttempted) {
        state.reconcileAttempted = true;
        void reconcileWorlds(state).catch(() => undefined);
      }
      return listWorlds(state);
    },
    reconcileWorlds: () => reconcileWorlds(state),
    upsert: (meta) => upsert(state, meta),
    deleteWorld: (id) => deleteWorld(state, id),
    inspectWorldSave: (meta) => inspectWorldSave(state, meta),
    exportQuarantinedWorld: (meta) => state.worldStore.load(quarantineKey(meta.id)),
    deleteQuarantinedWorld: (meta) => state.worldStore.remove(quarantineKey(meta.id)),
    startFreshWorld: (meta) =>
      discardSaveForFreshStart(state.worldStore, meta.id, { size: meta.size, sizeY: CONFIG.world.sizeY }),
    exportWorld: (meta) => exportWorld(state, meta),
    importWorld: (code, now = Date.now()) => importWorld(state, code, now),
  };
}

export class WorldsRepository implements WorldsRepositoryPort {
  readonly #inner: WorldsRepositoryPort;
  constructor(storage: KeyValueStorage | null, worldStore: IWorldStore) {
    this.#inner = createWorldsRepository(storage, worldStore);
  }
  get worldStore(): IWorldStore {
    return this.#inner.worldStore;
  }
  listWorlds(): WorldMeta[] {
    return this.#inner.listWorlds();
  }
  reconcileWorlds(): Promise<WorldMeta[]> {
    return this.#inner.reconcileWorlds();
  }
  upsert(meta: WorldMeta): WorldMeta[] {
    return this.#inner.upsert(meta);
  }
  deleteWorld(id: string): Promise<WorldMeta[]> {
    return this.#inner.deleteWorld(id);
  }
  inspectWorldSave(meta: WorldMeta): Promise<{ classification: SaveClassification; hasQuarantine: boolean }> {
    return this.#inner.inspectWorldSave(meta);
  }
  exportQuarantinedWorld(meta: WorldMeta): Promise<string | null> {
    return this.#inner.exportQuarantinedWorld(meta);
  }
  deleteQuarantinedWorld(meta: WorldMeta): Promise<void> {
    return this.#inner.deleteQuarantinedWorld(meta);
  }
  startFreshWorld(meta: WorldMeta): Promise<SaveClassification> {
    return this.#inner.startFreshWorld(meta);
  }
  exportWorld(meta: WorldMeta): Promise<string> {
    return this.#inner.exportWorld(meta);
  }
  importWorld(code: string, now?: number): Promise<WorldMeta | null> {
    return this.#inner.importWorld(code, now);
  }
}
