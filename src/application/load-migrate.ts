import { encodeSave, migrateSnapshot, type SaveSnapshot } from '../domain/save';
import { logEvent } from './events';
import type { GameState } from './game-state';

/** Migrate a legacy snapshot to 1024x96 and persist; null = blocked. */
export async function migrateLegacySnapshot(
  state: GameState,
  snapshot: SaveSnapshot,
  fromSize: number,
): Promise<SaveSnapshot | null> {
  const chunked = state.chunked;
  const migrated = migrateSnapshot(snapshot, {
    ...(chunked ? { baseBlockAt: (x: number, y: number, z: number) => chunked.get(x, y, z) } : {}),
    log: (message) => logEvent(state, { kind: 'note', message }),
  });
  if (migrated.status !== 'migrated' && migrated.status !== 'already-current') return null;
  try {
    await state.args.store.save(state.args.meta.id, encodeSave(migrated.snapshot));
  } catch {
    // Best-effort; next autosave writes the new format.
  }
  logEvent(state, { kind: 'note', message: `migrated legacy world size ${fromSize} to 1024x96` });
  return migrated.snapshot;
}
