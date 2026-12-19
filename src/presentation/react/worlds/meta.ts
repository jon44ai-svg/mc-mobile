import type { WorldMeta, WorldPreset } from '../../../application/ports';
import { DEFAULT_SEED } from '../../../config/config';
import type { GameMode } from '../../../domain/contracts';
import { CURRENT_WORLD_SIZE } from '../../../domain/save/types';

export const WORLDS_INDEX_KEY = 'voxel-sandbox:worlds-index';
export const WORLD_SIZES = [48, 72, 96] as const;
/** Sizes a stored meta may legitimately carry: legacy bounded + migrated extent. */
export const KNOWN_WORLD_SIZES: readonly number[] = [...WORLD_SIZES, CURRENT_WORLD_SIZE];
export const WORLD_PRESETS: readonly WorldPreset[] = ['normal', 'flat', 'island', 'mountains'];

let idSeq = 0;

/** Random source is injectable; the crypto default is the only DOM seam here. */
export function newWorldId(now: number = Date.now(), random: () => string = defaultRandom): string {
  idSeq += 1;
  return `w-${now.toString(36)}-${idSeq.toString(36)}-${random()}`;
}

function defaultRandom(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().slice(0, 8)
    : Math.floor(Math.random() * 0xffffffff).toString(36);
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
    seed: Math.trunc(Number.isFinite(input.seed) ? input.seed : DEFAULT_SEED),
    size: KNOWN_WORLD_SIZES.includes(input.size) ? input.size : CURRENT_WORLD_SIZE,
    preset: WORLD_PRESETS.includes(input.preset) ? input.preset : 'normal',
    mode: input.mode,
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
    Number.isFinite(m['createdAt']) &&
    typeof m['updatedAt'] === 'number' &&
    Number.isFinite(m['updatedAt']) &&
    (m['mode'] === 'creative' || m['mode'] === 'survival') &&
    typeof m['preset'] === 'string' &&
    (WORLD_PRESETS as readonly string[]).includes(m['preset'])
  );
}

export function sanitizeWorldMeta(raw: unknown): WorldMeta | null {
  if (!isWorldMeta(raw)) return null;
  const clean = createWorldMeta(
    { name: raw.name, seed: raw.seed, size: raw.size, preset: raw.preset, mode: raw.mode },
    raw.createdAt,
    raw.id,
  );
  // createWorldMeta only offers legacy sizes for NEW worlds; a stored meta
  // at the migrated 1024 extent must not coerce back to 48 (that silently
  // resized migrated worlds and broke import size matching).
  const size = KNOWN_WORLD_SIZES.includes(raw.size) ? raw.size : clean.size;
  return { ...clean, size, updatedAt: raw.updatedAt };
}

/**
 * A stale shell meta (captured before migration adopted 1024) must never
 * downgrade a migrated world's size back to legacy: that mismatch is
 * what re-broke saves in v0.4.0. Other fields still update.
 */
export function keepMigratedSize(existing: WorldMeta | undefined, incoming: WorldMeta): WorldMeta {
  return existing?.size === CURRENT_WORLD_SIZE && incoming.size !== CURRENT_WORLD_SIZE
    ? { ...incoming, size: CURRENT_WORLD_SIZE }
    : incoming;
}
