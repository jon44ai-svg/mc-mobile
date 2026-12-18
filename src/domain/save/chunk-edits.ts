import type { WorldMeta } from '../../application/ports';
import { isKnownBlockId } from '../../config/blocks';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../config/config';
import type { ChunkEdits } from './types';

// Mirrors ChunkedWorld.loadEdits caps/seed rules; keep in sync or saves quarantine.
const MAX_EDIT_CHUNKS = 100_000;
const MAX_TOTAL_EDITS = 2_000_000;
const CHUNK_VOLUME = CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE;
const MAX_COORDINATE = 30_000;
const CHUNK_SPAN = CHUNK_SIZE;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseChunkEdits(
  entry: unknown,
  seenChunks: Set<string>,
): { chunk: ChunkEdits['chunks'][number]; editCount: number } | null {
  if (!isRecord(entry)) return null;
  const { cx, cz, edits } = entry;
  if (!Number.isInteger(cx) || !Number.isInteger(cz)) return null;
  const chunkX = cx as number;
  const chunkZ = cz as number;
  if (Math.abs(chunkX * CHUNK_SPAN) > MAX_COORDINATE || Math.abs(chunkZ * CHUNK_SPAN) > MAX_COORDINATE) return null;
  // Duplicate chunk entries used to silently overwrite earlier edits in
  // loadEdits (Map.set); reject so the save is quarantined, not truncated.
  const key = `${chunkX},${chunkZ}`;
  if (seenChunks.has(key)) return null;
  seenChunks.add(key);
  if (!Array.isArray(edits) || edits.length > CHUNK_VOLUME) return null;
  const seenIndexes = new Set<number>();
  const pairs: [number, number][] = [];
  for (const pair of edits) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [index, id] = pair as [unknown, unknown];
    if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= CHUNK_VOLUME) return null;
    if (!Number.isInteger(id) || !isKnownBlockId(id as number)) return null;
    if (seenIndexes.has(index as number)) return null;
    seenIndexes.add(index as number);
    pairs.push([index as number, id as number]);
  }
  return { chunk: { cx: chunkX, cz: chunkZ, edits: pairs }, editCount: pairs.length };
}

/**
 * Strict chunkEdits validation against the owning meta. Seed/preset mismatch
 * means the diffs were recorded against different generated terrain, so
 * applying them would silently corrupt the world; reject instead.
 */
export function validateChunkEdits(value: unknown, meta: WorldMeta): ChunkEdits | null {
  if (!isRecord(value)) return null;
  if (value['version'] !== 1 || value['seed'] !== meta.seed || value['preset'] !== meta.preset) return null;
  const rawChunks = value['chunks'];
  if (!Array.isArray(rawChunks) || rawChunks.length > MAX_EDIT_CHUNKS) return null;
  const seenChunks = new Set<string>();
  const chunks: ChunkEdits['chunks'][number][] = [];
  let total = 0;
  for (const entry of rawChunks) {
    const parsed = parseChunkEdits(entry, seenChunks);
    if (!parsed) return null;
    total += parsed.editCount;
    if (total > MAX_TOTAL_EDITS) return null;
    chunks.push(parsed.chunk);
  }
  return { version: 1, seed: meta.seed, preset: meta.preset, chunks };
}
