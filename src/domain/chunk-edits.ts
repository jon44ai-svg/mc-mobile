import { isKnownBlockId } from '../config/blocks';
import { CHUNK_EDITS_VERSION, TERRAIN_GEN_VERSION } from './save/types';
import { CHUNK_VOLUME, CHUNK_X, CHUNK_Z, type ChunkPreset } from './terrain/chunk-generator';

/**
 * Serializable player-edit diffs; the save layer stores this verbatim.
 * v2 (world-size wave): indices address the 96-high base terrain and
 * genVersion pins the generation algorithm the diffs apply against.
 * Legacy v1 snapshots remain loadable only via save migration, which
 * rewrites them to v2 before they reach loadEdits.
 */
export interface ChunkEditSnapshot {
  readonly version: typeof CHUNK_EDITS_VERSION;
  readonly genVersion: number;
  readonly seed: number;
  readonly preset: ChunkPreset;
  readonly chunks: readonly {
    readonly cx: number;
    readonly cz: number;
    readonly edits: readonly (readonly [number, number])[];
  }[];
}

export type EditMap = Map<number, number>;
export const MAX_EDIT_CHUNKS = 100_000;
export const MAX_TOTAL_EDITS = 2_000_000;

export const chunkKey = (cx: number, cz: number): string => `${cx},${cz}`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => Number.isInteger(v);

export interface EditSnapshotExpectation {
  readonly seed: number;
  readonly preset: ChunkPreset;
  readonly maxCoordinate: number;
  /** Generation version diffs must target; defaults to the current one. */
  readonly genVersion?: number;
}

function parseChunkEdits(edits: unknown): EditMap | null {
  if (!Array.isArray(edits) || edits.length > CHUNK_VOLUME) return null;
  const map: EditMap = new Map();
  for (const pair of edits) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [idx, id] = pair;
    if (!isInt(idx) || idx < 0 || idx >= CHUNK_VOLUME) return null;
    if (!isInt(id) || !isKnownBlockId(id)) return null;
    if (map.has(idx)) return null; // duplicate index: ambiguous, reject
    map.set(idx, id);
  }
  return map;
}

/**
 * Validate a save snapshot atomically. Seed AND preset must match the
 * world (edits are diffs against that preset's base terrain), and
 * duplicate chunk entries / voxel indices reject instead of silently
 * overwriting earlier edits. v1 snapshots are rejected here on purpose:
 * their indices address the legacy 40-high base, so the save layer must
 * migrate them to v2 (y += 18) first — applying them raw would bury
 * every edit 18 blocks under the new terrain.
 */
export function parseEditSnapshot(snapshot: unknown, expect: EditSnapshotExpectation): Map<string, EditMap> | null {
  if (!isRecord(snapshot)) return null;
  if (snapshot['version'] !== CHUNK_EDITS_VERSION || snapshot['seed'] !== expect.seed) return null;
  if (snapshot['genVersion'] !== (expect.genVersion ?? TERRAIN_GEN_VERSION)) return null;
  if (snapshot['preset'] !== expect.preset) return null;
  const chunks = snapshot['chunks'];
  if (!Array.isArray(chunks) || chunks.length > MAX_EDIT_CHUNKS) return null;
  const out = new Map<string, EditMap>();
  const seen = new Set<string>();
  let total = 0;
  for (const entry of chunks) {
    if (!isRecord(entry)) return null;
    const { cx, cz, edits } = entry;
    if (!isInt(cx) || !isInt(cz)) return null;
    if (Math.abs(cx * CHUNK_X) > expect.maxCoordinate || Math.abs(cz * CHUNK_Z) > expect.maxCoordinate) return null;
    const key = chunkKey(cx, cz);
    if (seen.has(key)) return null; // duplicate chunk entry
    seen.add(key);
    const map = parseChunkEdits(edits);
    if (map === null) return null;
    total += map.size;
    if (total > MAX_TOTAL_EDITS) return null;
    if (map.size > 0) out.set(key, map);
  }
  return out;
}

export function serializeEdits(
  diffs: ReadonlyMap<string, EditMap>,
  seed: number,
  preset: ChunkPreset,
): ChunkEditSnapshot {
  const chunks: ChunkEditSnapshot['chunks'][number][] = [];
  for (const [key, edits] of diffs) {
    if (edits.size === 0) continue;
    const [cxRaw, czRaw] = key.split(',');
    const pairs: [number, number][] = [];
    for (let idx = 0; idx < CHUNK_VOLUME; idx++) {
      const id = edits.get(idx);
      if (id !== undefined) pairs.push([idx, id]);
    }
    chunks.push({ cx: Number(cxRaw), cz: Number(czRaw), edits: pairs });
  }
  chunks.sort((a, b) => a.cx - b.cx || a.cz - b.cz);
  return { version: CHUNK_EDITS_VERSION, genVersion: TERRAIN_GEN_VERSION, seed, preset, chunks };
}
