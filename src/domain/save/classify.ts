import type { IWorldStore } from '../contracts';
import { decodeSave } from './codec';
import { needsMigration } from './migrate';
import { decodeRle } from './rle';
import { CURRENT_WORLD_HEIGHT, CURRENT_WORLD_SIZE, MAX_SAVE_CHARS, SAVE_VERSION, type SaveSnapshot } from './types';
import { isRecord } from './validate-fields';

export type SaveInvalidReason = 'corrupt' | 'newer-version' | 'size-mismatch' | 'id-mismatch' | 'too-large';

export type SaveClassification =
  | { readonly status: 'absent' }
  | { readonly status: 'ok'; readonly snapshot: SaveSnapshot }
  /**
   * Valid legacy save (meta.size 48/72/96 and/or chunkEdits v1) seen by a
   * caller expecting the 1024x96 extent — including the v0.4.0 broken
   * shape (legacy size + chunkEdits v2). Not quarantine: back up the
   * original, run migrateSnapshot, persist the result. Only reported when
   * the expectation signals the new extent, so legacy-expectation callers
   * keep their old behaviour.
   */
  | { readonly status: 'migratable'; readonly snapshot: SaveSnapshot; readonly fromSize: number }
  | { readonly status: 'invalid'; readonly reason: SaveInvalidReason; readonly detail: string };

export interface SaveExpectation {
  readonly id?: string;
  readonly size?: number;
  readonly sizeY?: number;
}

// Absent = generate fresh; invalid = quarantine + ask. Never conflate them:
// present-but-unusable payloads classify invalid, never absent/ok.
export function classifySave(text: string | null | undefined, expected: SaveExpectation = {}): SaveClassification {
  if (text === null || text === undefined) return { status: 'absent' };
  if (text.length > MAX_SAVE_CHARS) {
    return { status: 'invalid', reason: 'too-large', detail: `save is ${text.length} chars (cap ${MAX_SAVE_CHARS})` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 'invalid', reason: 'corrupt', detail: 'save is not valid JSON' };
  }
  if (isRecord(parsed) && typeof parsed['version'] === 'number' && parsed['version'] > SAVE_VERSION) {
    return {
      status: 'invalid',
      reason: 'newer-version',
      detail: `save version ${parsed['version']} is newer than supported version ${SAVE_VERSION}`,
    };
  }
  const snapshot = decodeSave(text);
  if (!snapshot) return { status: 'invalid', reason: 'corrupt', detail: 'save failed validation/checksum' };
  return checkExpectation(snapshot, expected) ?? { status: 'ok', snapshot };
}

/** Non-ok classification for a decoded snapshot, or null when it matches. */
function checkExpectation(snapshot: SaveSnapshot, expected: SaveExpectation): SaveClassification | null {
  if (expected.id !== undefined && snapshot.meta.id !== expected.id) {
    return {
      status: 'invalid',
      reason: 'id-mismatch',
      detail: `save belongs to world ${snapshot.meta.id}, not ${expected.id}`,
    };
  }
  const expectsCurrentExtent = expected.size === CURRENT_WORLD_SIZE || expected.sizeY === CURRENT_WORLD_HEIGHT;
  if (expectsCurrentExtent && needsMigration(snapshot)) {
    return { status: 'migratable', snapshot, fromSize: snapshot.meta.size };
  }
  if (expected.size !== undefined && snapshot.meta.size !== expected.size) {
    return {
      status: 'invalid',
      reason: 'size-mismatch',
      detail: `save is for a ${snapshot.meta.size}x${snapshot.meta.size} world, not ${expected.size}x${expected.size}`,
    };
  }
  if (expected.sizeY !== undefined) {
    const voxels = snapshot.meta.size * snapshot.meta.size * expected.sizeY;
    if (snapshot.dataRle !== undefined && decodeRle(snapshot.dataRle, voxels) === null) {
      return {
        status: 'invalid',
        reason: 'size-mismatch',
        detail: `voxel data does not match ${snapshot.meta.size}x${expected.sizeY}x${snapshot.meta.size}`,
      };
    }
    if (snapshot.edits?.some(([index]) => index >= voxels)) {
      return { status: 'invalid', reason: 'size-mismatch', detail: 'edit index outside the world' };
    }
  }
  return null;
}

export function quarantineKey(worldId: string): string {
  return `${worldId}:quarantine`;
}

export function preMigrationBackupKey(worldId: string): string {
  return `${worldId}:pre-migration-backup`;
}

/**
 * Keep the untouched pre-migration original under its own key so a bad
 * migration stays recoverable. First backup wins: an existing backup is
 * never overwritten (later loads may only see already-migrated data).
 * Returns true when a backup copy is present afterwards.
 */
export async function backupSaveBeforeMigration(store: IWorldStore, worldId: string, raw: string): Promise<boolean> {
  const key = preMigrationBackupKey(worldId);
  if ((await store.load(key)) !== null) return true;
  await store.save(key, raw);
  return true;
}

/** Copy an unloadable save aside; the original is left untouched. */
export async function quarantineSave(store: IWorldStore, worldId: string, raw: string): Promise<void> {
  await store.save(quarantineKey(worldId), raw);
}

/**
 * User chose "start fresh": quarantine the unloadable original, then remove
 * only the original. The quarantined copy survives until explicitly deleted.
 */
export async function discardSaveForFreshStart(
  store: IWorldStore,
  worldId: string,
  expected: SaveExpectation = {},
): Promise<SaveClassification> {
  const raw = await store.load(worldId);
  const classification = classifySave(raw, { ...expected, id: worldId });
  if (classification.status === 'invalid' && raw !== null) await quarantineSave(store, worldId, raw);
  if (classification.status !== 'absent') await store.remove(worldId);
  return classification;
}
