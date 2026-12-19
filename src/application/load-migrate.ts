import {
  CURRENT_WORLD_HEIGHT,
  CURRENT_WORLD_SIZE,
  backupSaveBeforeMigration,
  encodeSave,
  migrateSnapshot,
  type SaveClassification,
  type SaveMeta,
  type SaveSnapshot,
} from '../domain/save';
import { logEvent } from './events';
import type { GameState } from './game-state';
import type { WorldMeta } from './ports';

interface AdoptionReport {
  readonly fromSize: number;
  readonly droppedEdits: number;
  readonly droppedChunks: number;
  readonly backupKept: boolean;
}

/**
 * Adopt the current-extent meta for this session and tell the shell to
 * adopt it into its index/session. Without this, saves keep writing the
 * legacy shell size next to chunkEdits v2 (the v0.4.0 breakage).
 */
function adoptWorldMeta(state: GameState, saveMeta: SaveMeta, report: AdoptionReport): void {
  state.worldMeta = saveMeta;
  const { sizeY: _sizeY, ...meta } = saveMeta;
  const shellMeta: WorldMeta = meta;
  state.args.callbacks.onWorldMigrated?.({ meta: shellMeta, ...report });
}

/**
 * Migrate (or meta-repair) a legacy snapshot to 1024x96 and persist it;
 * null = blocked. The untouched original is backed up first (never
 * overwritten) so a bad migration stays recoverable.
 */
export async function migrateLegacySnapshot(input: {
  readonly state: GameState;
  readonly snapshot: SaveSnapshot;
  readonly fromSize: number;
  readonly rawText: string | null;
}): Promise<SaveSnapshot | null> {
  const { state, snapshot, fromSize, rawText } = input;
  const chunked = state.chunked;
  const migrated = migrateSnapshot(snapshot, {
    ...(chunked ? { baseBlockAt: (x: number, y: number, z: number) => chunked.get(x, y, z) } : {}),
    log: (message) => logEvent(state, { kind: 'note', message }),
  });
  if (migrated.status !== 'migrated' && migrated.status !== 'already-current') return null;
  let backupKept = false;
  if (rawText !== null) {
    try {
      backupKept = await backupSaveBeforeMigration(state.args.store, state.args.meta.id, rawText);
    } catch {
      // Best-effort like quarantine; blocking the session would lose more.
      logEvent(state, { kind: 'note', message: 'pre-migration backup could not be written' });
    }
  }
  try {
    await state.args.store.save(state.args.meta.id, encodeSave(migrated.snapshot));
  } catch {
    // Best-effort; next autosave writes the new format (worldMeta adopted).
  }
  adoptWorldMeta(state, migrated.snapshot.meta, {
    fromSize,
    droppedEdits: migrated.report.droppedEdits,
    droppedChunks: migrated.report.droppedChunks,
    backupKept,
  });
  logEvent(state, { kind: 'note', message: `migrated legacy world size ${fromSize} to 1024x96` });
  return migrated.snapshot;
}

const NO_DROPS = { droppedEdits: 0, droppedChunks: 0, backupKept: false } as const;

/**
 * Non-migratable loads can still need meta adoption: an ok save whose
 * extent disagrees with a stale shell meta, and a never-played
 * legacy-meta world (plays at the current extent from birth, so its
 * first save must not carry the legacy size).
 */
export function adoptMetaForLoad(state: GameState, classification: SaveClassification): void {
  const { meta } = state.args;
  if (classification.status === 'ok' && classification.snapshot.meta.size !== meta.size) {
    adoptWorldMeta(state, classification.snapshot.meta, { fromSize: meta.size, ...NO_DROPS });
  }
  if (classification.status === 'absent' && meta.size !== CURRENT_WORLD_SIZE) {
    adoptWorldMeta(
      state,
      { ...meta, size: CURRENT_WORLD_SIZE, sizeY: CURRENT_WORLD_HEIGHT },
      { fromSize: meta.size, ...NO_DROPS },
    );
  }
}
