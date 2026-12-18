import { isKnownBlockId } from '../config/blocks';
import { CHUNK_VOLUME, CHUNK_X, CHUNK_Z, type ChunkPreset } from './terrain/chunk-generator';

/** Serializable player-edit diffs; the save layer stores this verbatim. */
export interface ChunkEditSnapshot {
  readonly version: 1;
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
 * overwriting earlier edits.
 */
export function parseEditSnapshot(snapshot: unknown, expect: EditSnapshotExpectation): Map<string, EditMap> | null {
  if (!isRecord(snapshot)) return null;
  if (snapshot['version'] !== 1 || snapshot['seed'] !== expect.seed) return null;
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
  return { version: 1, seed, preset, chunks };
}
