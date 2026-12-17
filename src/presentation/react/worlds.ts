import type { WorldMeta, WorldPreset } from '../../application/ports';
import { CONFIG } from '../../config/config';
import type { GameMode, IWorldStore } from '../../domain/contracts';
import {
  classifySave,
  decodeSave,
  deleteQuarantinedSave,
  discardSaveForFreshStart,
  loadQuarantinedSave,
  quarantineKey,
  quarantineSave,
  type SaveClassification,
} from '../../domain/save';
import type { KeyValueStorage } from '../settings-store';

/**
 * World list / export-import for the shell.
 *
 * Split of ownership: world *metadata* (the list the shell renders) lives in
 * a small versioned localStorage index; world *save data* lives behind the
 * IWorldStore port (localStorage adapter below until the storage adapter
 * lands, then IndexedDB — the shell does not care). Export codes bundle
 * meta + save data so a world can move between devices by copy/paste.
 */

export const WORLDS_INDEX_KEY = 'voxel-sandbox:worlds-index';
export const WORLD_SIZES = [48, 72, 96] as const;
export const WORLD_PRESETS: readonly WorldPreset[] = ['normal', 'flat', 'island', 'mountains'];

let idSeq = 0;

export function newWorldId(now: number = Date.now()): string {
  idSeq += 1;
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 0xffffffff).toString(36);
  return `w-${now.toString(36)}-${idSeq.toString(36)}-${random}`;
}

export interface NewWorldInput {
  readonly name: string;
  readonly seed: number;
  readonly size: number;
  readonly preset: WorldPreset;
  readonly mode: GameMode;
}

export function createWorldMeta(
  input: NewWorldInput,
  now: number = Date.now(),
  id: string = newWorldId(now),
): WorldMeta {
  return {
    id,
    name: input.name.trim() || 'New World',
    seed: Math.trunc(Number.isFinite(input.seed) ? input.seed : 1337),
    size: (WORLD_SIZES as readonly number[]).includes(input.size) ? input.size : 48,
    preset: WORLD_PRESETS.includes(input.preset) ? input.preset : 'normal',
    mode: input.mode === 'survival' ? 'survival' : 'creative',
    createdAt: now,
    updatedAt: now,
  };
}

export function isWorldMeta(raw: unknown): raw is WorldMeta {
  if (raw === null || typeof raw !== 'object') return false;
  const m = raw as Record<string, unknown>;
  return (
    typeof m['id'] === 'string' &&
    m['id'].length > 0 &&
    typeof m['name'] === 'string' &&
    typeof m['seed'] === 'number' &&
    Number.isFinite(m['seed']) &&
    typeof m['size'] === 'number' &&
    typeof m['createdAt'] === 'number' &&
    typeof m['updatedAt'] === 'number' &&
    (m['mode'] === 'creative' || m['mode'] === 'survival') &&
    typeof m['preset'] === 'string' &&
    (WORLD_PRESETS as readonly string[]).includes(m['preset'])
  );
}

/** Normalize an untrusted meta (import / old index) or return null. */
export function sanitizeWorldMeta(raw: unknown): WorldMeta | null {
  if (!isWorldMeta(raw)) return null;
  return createWorldMeta(
    { name: raw.name, seed: raw.seed, size: raw.size, preset: raw.preset, mode: raw.mode },
    raw.createdAt,
    raw.id,
  );
}

export interface WorldExport {
  readonly kind: 'voxel-sandbox-world';
  readonly version: 1;
  readonly meta: WorldMeta;
  readonly data: string | null;
}

export function encodeWorldExport(meta: WorldMeta, data: string | null): string {
  const payload: WorldExport = { kind: 'voxel-sandbox-world', version: 1, meta, data };
  return JSON.stringify(payload);
}

export function decodeWorldExport(code: string): WorldExport | null {
  try {
    const raw = JSON.parse(code.trim()) as unknown;
    if (raw === null || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (obj['kind'] !== 'voxel-sandbox-world') return null;
    const meta = sanitizeWorldMeta(obj['meta']);
    if (!meta) return null;
    const data = typeof obj['data'] === 'string' ? obj['data'] : null;
    // Preserve original timestamps from a valid export.
    const rawMeta = obj['meta'] as WorldMeta;
    return { kind: 'voxel-sandbox-world', version: 1, meta: { ...meta, updatedAt: rawMeta.updatedAt }, data };
  } catch {
    return null;
  }
}

/** Default IWorldStore: one localStorage entry per world save. */
export class LocalStorageWorldStore implements IWorldStore {
  readonly #storage: KeyValueStorage;
  readonly #prefix: string;

  constructor(storage: KeyValueStorage, prefix = 'voxel-sandbox:world-data:') {
    this.#storage = storage;
    this.#prefix = prefix;
  }

  load(id: string): Promise<string | null> {
    try {
      return Promise.resolve(this.#storage.getItem(this.#prefix + id));
    } catch {
      return Promise.resolve(null);
    }
  }

  save(id: string, data: string): Promise<void> {
    this.#storage.setItem(this.#prefix + id, data);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    try {
      this.#storage.removeItem(this.#prefix + id);
    } catch {
      /* best-effort */
    }
    return Promise.resolve();
  }

  list(): Promise<readonly string[]> {
    return Promise.resolve([]);
  }
}

/** In-memory IWorldStore for tests / no-storage fallback. */
export class MemoryWorldStore implements IWorldStore {
  readonly #data = new Map<string, string>();

  load(id: string): Promise<string | null> {
    return Promise.resolve(this.#data.get(id) ?? null);
  }

  save(id: string, data: string): Promise<void> {
    this.#data.set(id, data);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.#data.delete(id);
    return Promise.resolve();
  }

  list(): Promise<readonly string[]> {
    return Promise.resolve([...this.#data.keys()]);
  }
}

/**
 * Repository the screens talk to: meta index + save-data port.
 * `storage` may be null (private mode) — then the index is memory-only.
 */
export class WorldsRepository {
  readonly #storage: KeyValueStorage | null;
  readonly #worldStore: IWorldStore;
  #memoryIndex: WorldMeta[] = [];

  constructor(storage: KeyValueStorage | null, worldStore: IWorldStore) {
    this.#storage = storage;
    this.#worldStore = worldStore;
  }

  get worldStore(): IWorldStore {
    return this.#worldStore;
  }

  listWorlds(): WorldMeta[] {
    if (!this.#storage) return [...this.#memoryIndex];
    try {
      const text = this.#storage.getItem(WORLDS_INDEX_KEY);
      if (!text) return [];
      const raw = JSON.parse(text) as unknown;
      const list = Array.isArray(raw)
        ? raw
        : raw !== null && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>)['worlds'])
          ? ((raw as Record<string, unknown>)['worlds'] as unknown[])
          : [];
      return (
        list
          .map((entry) => sanitizeWorldMeta(entry))
          .filter((m): m is WorldMeta => m !== null)
          // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
          .sort((a, b) => b.updatedAt - a.updatedAt)
      );
    } catch {
      return [];
    }
  }

  #writeIndex(worlds: readonly WorldMeta[]): void {
    this.#memoryIndex = [...worlds];
    try {
      this.#storage?.setItem(WORLDS_INDEX_KEY, JSON.stringify({ version: 1, worlds }));
    } catch {
      /* quota/private mode: memory index still serves this session */
    }
  }

  /** Note: index payload is `{version, worlds}`; listWorlds also accepts a bare array (legacy). */
  upsert(meta: WorldMeta): WorldMeta[] {
    // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
    const worlds = [meta, ...this.listWorlds().filter((w) => w.id !== meta.id)].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
    this.#writeIndex(worlds);
    return worlds;
  }

  async deleteWorld(id: string): Promise<WorldMeta[]> {
    const worlds = this.listWorlds().filter((w) => w.id !== id);
    this.#writeIndex(worlds);
    await this.#worldStore.remove(id);
    await this.#worldStore.remove(quarantineKey(id));
    return worlds;
  }

  /**
   * Inspect a world's stored save without mutating anything. Invalid saves
   * are quarantined (copy kept, original untouched) so the recovery UI can
   * offer export/delete/start-fresh; absent and ok saves pass through.
   */
  async inspectWorldSave(meta: WorldMeta): Promise<{ classification: SaveClassification; hasQuarantine: boolean }> {
    const raw = await this.#worldStore.load(meta.id);
    const classification = classifySave(raw, { id: meta.id, size: meta.size, sizeY: CONFIG.world.sizeY });
    if (classification.status === 'invalid' && raw !== null) {
      try {
        await quarantineSave(this.#worldStore, meta.id, raw);
      } catch {
        /* best-effort: original still protected by the game's save block */
      }
    }
    const hasQuarantine = (await loadQuarantinedSave(this.#worldStore, meta.id)) !== null;
    return { classification, hasQuarantine };
  }

  /** Raw quarantined save text for export, or null when none is kept. */
  exportQuarantinedWorld(meta: WorldMeta): Promise<string | null> {
    return loadQuarantinedSave(this.#worldStore, meta.id);
  }

  /** Delete only the quarantined copy; the (invalid) original stays. */
  async deleteQuarantinedWorld(meta: WorldMeta): Promise<void> {
    await deleteQuarantinedSave(this.#worldStore, meta.id);
  }

  /**
   * User chose a fresh world: quarantine the unloadable save, remove the
   * original, keep the quarantine until explicitly deleted.
   */
  async startFreshWorld(meta: WorldMeta): Promise<SaveClassification> {
    return discardSaveForFreshStart(this.#worldStore, meta.id, {
      size: meta.size,
      sizeY: CONFIG.world.sizeY,
    });
  }

  async exportWorld(meta: WorldMeta): Promise<string> {
    const data = await this.#worldStore.load(meta.id);
    return encodeWorldExport(meta, data);
  }

  /** Import an export code; on id collision the copy gets a fresh id. */
  async importWorld(code: string, now: number = Date.now()): Promise<WorldMeta | null> {
    const decoded = decodeWorldExport(code);
    if (!decoded) return null;
    const existing = new Set(this.listWorlds().map((w) => w.id));
    const meta: WorldMeta = existing.has(decoded.meta.id)
      ? { ...decoded.meta, id: newWorldId(now), name: `${decoded.meta.name} (imported)`, updatedAt: now }
      : { ...decoded.meta, updatedAt: now };
    if (decoded.data !== null) {
      if (!decodeSave(decoded.data)) return null; // corrupt payload: reject import
      await this.#worldStore.save(meta.id, decoded.data);
    }
    this.upsert(meta);
    return meta;
  }
}
