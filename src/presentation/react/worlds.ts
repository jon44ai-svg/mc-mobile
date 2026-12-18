import type { WorldMeta, WorldPreset } from '../../application/ports';
import { CONFIG } from '../../config/config';
import type { GameMode, IWorldStore } from '../../domain/contracts';
import {
  MAX_SAVE_CHARS,
  classifySave,
  decodeSave,
  deleteQuarantinedSave,
  discardSaveForFreshStart,
  encodeSave,
  exportCode,
  importCode,
  loadQuarantinedSave,
  quarantineKey,
  quarantineSave,
  type SaveClassification,
  type SaveSnapshot,
} from '../../domain/save';
import type { KeyValueStorage } from '../settings-store';

/**
 * World list / export-import for the shell.
 *
 * Split of ownership: world *metadata* (the list the shell renders) lives in
 * a small versioned localStorage index; world *save data* lives behind the
 * IWorldStore port (localStorage adapter below until the storage adapter
 * lands, then IndexedDB — the shell does not care).
 *
 * Export format (unified 2026-12-18): the canonical world code is the
 * domain `VOXEL1.` code (exportCode) for every export, including
 * never-played worlds (an edits-only snapshot). Import additionally
 * accepts the two legacy shapes — the shell JSON wrapper
 * ({kind:'voxel-sandbox-world',meta,data}) and a raw stored-save JSON —
 * so old codes keep working, but nothing new is written in those shapes.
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

/** Legacy shell export wrapper. Import-only; new exports are VOXEL1. codes. */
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

export interface ParsedWorldImport {
  readonly meta: WorldMeta;
  /** Null only for a legacy meta-only export (world never played). */
  readonly snapshot: SaveSnapshot | null;
}

function checkedMeta(meta: WorldMeta): WorldMeta | null {
  const clean = sanitizeWorldMeta(meta);
  // sanitizeWorldMeta coerces unsupported sizes to 48; an import whose size
  // had to be coerced would not match its voxel data, so reject instead.
  if (!clean || clean.size !== meta.size) return null;
  return { ...clean, createdAt: meta.createdAt, updatedAt: meta.updatedAt };
}

function checkedSnapshot(meta: WorldMeta, snapshot: SaveSnapshot): ParsedWorldImport | null {
  if (snapshot.meta.size !== meta.size) return null;
  const classification = classifySave(encodeSave(snapshot), { size: meta.size, sizeY: CONFIG.world.sizeY });
  return classification.status === 'ok' ? { meta, snapshot } : null;
}

/**
 * Parse any accepted world-import shape: canonical VOXEL1. code, legacy
 * shell JSON wrapper, or raw stored-save JSON. Null on corruption,
 * size mismatch, or input over the size cap — never a partial import.
 */
export function parseWorldImport(code: string): ParsedWorldImport | null {
  if (code.length > MAX_SAVE_CHARS) return null;
  const trimmed = code.trim();
  if (trimmed.replace(/\s+/g, '').startsWith('VOXEL1.')) {
    const snapshot = importCode(trimmed);
    if (!snapshot) return null;
    const meta = checkedMeta(snapshot.meta);
    return meta ? checkedSnapshot(meta, snapshot) : null;
  }
  const legacy = decodeWorldExport(trimmed);
  if (legacy) {
    const meta = checkedMeta(legacy.meta);
    if (!meta) return null;
    if (legacy.data === null) return { meta, snapshot: null };
    const snapshot = decodeSave(legacy.data);
    return snapshot ? checkedSnapshot(meta, snapshot) : null;
  }
  const snapshot = decodeSave(trimmed);
  if (!snapshot) return null;
  const meta = checkedMeta(snapshot.meta);
  return meta ? checkedSnapshot(meta, snapshot) : null;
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

  /**
   * Canonical VOXEL1. export code. A never-played world exports as an
   * edits-only snapshot (regenerated baseline on import). A present but
   * unloadable save is quarantined and reported, never silently exported
   * as an empty world.
   */
  async exportWorld(meta: WorldMeta): Promise<string> {
    const data = await this.#worldStore.load(meta.id);
    if (data === null) {
      const snapshot: SaveSnapshot = {
        version: 1,
        meta,
        player: { pos: { x: meta.size / 2, y: 20, z: meta.size / 2 }, yaw: 0.7, pitch: 0 },
        selectedSlot: 0,
        hotbar: Array.from({ length: 9 }, () => null),
        inventory: Array.from({ length: 36 }, () => null),
        health: 20,
        hunger: 20,
        timeOfDay: 0.32,
        edits: [],
      };
      return exportCode(snapshot);
    }
    const classification = classifySave(data, { id: meta.id, size: meta.size, sizeY: CONFIG.world.sizeY });
    if (classification.status !== 'ok') {
      if (classification.status === 'invalid') {
        try {
          await quarantineSave(this.#worldStore, meta.id, data);
        } catch {
          /* best-effort */
        }
        throw new Error(
          `This world's save could not be loaded (${classification.reason}) and was quarantined instead of exported.`,
        );
      }
      throw new Error("This world's save could not be read.");
    }
    // Shell meta is authoritative for name/timestamps.
    return exportCode({ ...classification.snapshot, meta });
  }

  /**
   * Import a world code (canonical or legacy; see parseWorldImport).
   * On id collision the copy gets a fresh id and the stored snapshot is
   * re-encoded under the final meta, so meta and save never disagree.
   */
  async importWorld(code: string, now: number = Date.now()): Promise<WorldMeta | null> {
    const parsed = parseWorldImport(code);
    if (!parsed) return null;
    const existing = new Set(this.listWorlds().map((w) => w.id));
    const meta: WorldMeta = existing.has(parsed.meta.id)
      ? { ...parsed.meta, id: newWorldId(now), name: `${parsed.meta.name} (imported)`, updatedAt: now }
      : { ...parsed.meta, updatedAt: now };
    if (parsed.snapshot) {
      await this.#worldStore.save(meta.id, encodeSave({ ...parsed.snapshot, meta }));
    }
    this.upsert(meta);
    return meta;
  }
}
