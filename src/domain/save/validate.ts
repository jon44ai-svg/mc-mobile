import { sanitizeSettings } from '../../application/ports';
import { checksumOf } from './checksum';
import { validateChunkEdits } from './chunk-edits';
import { decodeRle } from './rle';
import {
  CHUNK_EDITS_VERSION,
  CURRENT_WORLD_SIZE,
  DEFAULT_TIME_OF_DAY,
  MAX_VITAL_POINTS,
  SAVE_VERSION,
  STREAMING_PRESET,
  type ChunkEdits,
  type SaveMeta,
  type SaveSnapshot,
} from './types';
import {
  clamp,
  finiteNumber,
  isRecord,
  validateArmor,
  validateBedSpawn,
  validateEdits,
  validateHotbar,
  validateInventory,
  validateMeta,
  validatePlayer,
} from './validate-fields';

// Decoded must imply applicable, else fresh-world autosave overwrites it
// (quarantine bypass). Normal: chunkEdits/legacy dataRle. Bounded legacy:
// dataRle/edits; bounded migrated to the 1024 extent: chunkEdits (the stamp
// diff) — including the v0.4.0 broken shape (legacy meta size + chunkEdits
// v2), which must decode so migration can repair the meta instead of the
// save quarantining as corrupt. Empty edits = never-played export.
function hasApplicablePayload(
  meta: SaveMeta,
  payload: { dataRle: string | undefined; edits: readonly unknown[] | undefined; chunkEdits: ChunkEdits | undefined },
): boolean {
  if (payload.edits !== undefined && payload.edits.length === 0) return true;
  if (payload.chunkEdits?.version === CHUNK_EDITS_VERSION) return true;
  if (meta.preset === STREAMING_PRESET) return payload.chunkEdits !== undefined || payload.dataRle !== undefined;
  if (meta.size === CURRENT_WORLD_SIZE) return payload.chunkEdits !== undefined || payload.dataRle !== undefined;
  return payload.dataRle !== undefined || payload.edits !== undefined;
}

// Corruption/unapplicable/checksum mismatch -> null; recoverable fields clamp/drop.
export function validateSnapshot(value: unknown): SaveSnapshot | null {
  if (!isRecord(value) || value['version'] !== SAVE_VERSION) return null;
  const meta = validateMeta(value['meta']);
  const player = validatePlayer(value['player']);
  if (!meta || !player) return null;

  const hotbar = validateHotbar(value['hotbar']);
  const selectedSlot = clamp(Math.floor(finiteNumber(value['selectedSlot']) ?? 0), 0, hotbar.length - 1);
  const dead = typeof value['dead'] === 'boolean' ? value['dead'] : undefined;
  const health = dead === true ? 0 : clamp(finiteNumber(value['health']) ?? MAX_VITAL_POINTS, 0, MAX_VITAL_POINTS);
  const timeRaw = finiteNumber(value['timeOfDay']) ?? DEFAULT_TIME_OF_DAY;

  let edits: [number, number][] | undefined;
  if (value['edits'] !== undefined) {
    const parsed = validateEdits(value['edits']);
    if (parsed === null) return null;
    edits = parsed;
  }
  let dataRle: string | undefined;
  if (value['dataRle'] !== undefined) {
    if (typeof value['dataRle'] !== 'string' || decodeRle(value['dataRle']) === null) return null;
    dataRle = value['dataRle'];
  }
  let chunkEdits: ChunkEdits | undefined;
  if (value['chunkEdits'] !== undefined) {
    const parsed = validateChunkEdits(value['chunkEdits'], meta);
    if (parsed === null) return null;
    chunkEdits = parsed;
  }
  if (!hasApplicablePayload(meta, { dataRle, edits, chunkEdits })) return null;

  const settings = isRecord(value['settings']) ? sanitizeSettings(value['settings']) : undefined;
  const armor = validateArmor(value['armor']);
  const bedSpawn = validateBedSpawn(value['bedSpawn']);
  const savedAt = finiteNumber(value['savedAt']) ?? undefined;

  const snapshot: Omit<SaveSnapshot, 'checksum'> = {
    version: SAVE_VERSION,
    meta,
    player,
    selectedSlot,
    hotbar,
    inventory: [...validateInventory(value['inventory'])],
    health,
    hunger: clamp(finiteNumber(value['hunger']) ?? MAX_VITAL_POINTS, 0, MAX_VITAL_POINTS),
    ...(dead !== undefined ? { dead } : {}),
    timeOfDay: ((timeRaw % 1) + 1) % 1,
    ...(settings ? { settings } : {}),
    ...(value['objectives'] !== undefined ? { objectives: value['objectives'] } : {}),
    ...(edits ? { edits } : {}),
    ...(dataRle !== undefined ? { dataRle } : {}),
    ...(value['entities'] !== undefined ? { entities: value['entities'] } : {}),
    ...(armor !== undefined ? { armor } : {}),
    ...(bedSpawn !== undefined ? { bedSpawn } : {}),
    ...(chunkEdits !== undefined ? { chunkEdits } : {}),
    ...(savedAt !== undefined ? { savedAt } : {}),
  };

  const checksum = value['checksum'];
  if (checksum === undefined) return snapshot;
  if (typeof checksum !== 'string') return null;
  if (checksum !== checksumOf(snapshot) && checksum !== checksumOf(snapshot, true)) return null;
  return { ...snapshot, checksum };
}
