import { CONFIG, WORLD_EXTENT } from '../config/config';
import { classifySave, quarantineSave, restoredDeadState } from '../domain/save';
import type { World } from '../domain/world';
import { logEvent, teleportToSpawn } from './events';
import type { GameState } from './game-state';
import { adoptMetaForLoad, migrateLegacySnapshot } from './load-migrate';
import { grantStarterKit, restoreSnapshot } from './load-restore';

export interface LoadResult {
  readonly wasLoadedFromSave: boolean;
  readonly wasRestoredDead: boolean;
  readonly isSaveBlocked: boolean;
}

/**
 * Read and apply the stored save. Until this settles the save gate
 * rejects every write, so nothing here can be overwritten mid-load.
 * Returns null when disposed mid-load (startup must abandon).
 */
export async function loadSave(state: GameState, world: World): Promise<LoadResult | null> {
  const { meta, callbacks, store } = state.args;
  let loadedFromSave = false;
  let restoredDead = false;
  let saveBlocked = false;
  let loadOutcome: 'success' | 'fresh' | 'failure' = 'fresh';
  let loadDetail: string | undefined;
  try {
    const text = await store.load(meta.id);
    if (state.session.isDisposed) return null;
    const classification = classifySave(text, { id: meta.id, size: WORLD_EXTENT, sizeY: CONFIG.world.sizeY });
    if (classification.status === 'invalid') {
      // Present but unloadable: quarantine a copy and block saving; the
      // generated world is in-memory only until the user chooses on the
      // Worlds screen (export/delete/start fresh).
      saveBlocked = true;
      if (text !== null) {
        try {
          await quarantineSave(store, meta.id, text);
        } catch {
          // Quarantine is best-effort; blocking saves protects the original.
        }
      }
      callbacks.onSaveRecovery?.({ worldId: meta.id, reason: classification.reason, detail: classification.detail });
      loadOutcome = 'failure';
      loadDetail = classification.detail;
    }
    let snapshot = classification.status === 'ok' ? classification.snapshot : null;
    adoptMetaForLoad(state, classification);
    if (classification.status === 'migratable') {
      snapshot = await migrateLegacySnapshot({
        state,
        snapshot: classification.snapshot,
        fromSize: classification.fromSize,
        rawText: text,
      });
      if (!snapshot) {
        saveBlocked = true;
        loadOutcome = 'failure';
        loadDetail = 'legacy save could not be migrated';
        callbacks.onSaveRecovery?.({ worldId: meta.id, reason: 'apply-failed', detail: loadDetail });
      }
    }
    if (snapshot && restoreSnapshot(state, world, snapshot)) {
      loadedFromSave = true;
      // Death survives quit/reload: restore the death screen instead of
      // a zero-health player who can walk around.
      restoredDead = restoredDeadState(snapshot, meta.mode);
      const player = state.player;
      if (!restoredDead && player?.embedded && !player.depenetrate()) teleportToSpawn(state, false);
      loadOutcome = 'success';
    } else if (snapshot) {
      // Decoded but unapplicable: block saving rather than letting the
      // fresh-world save at the end of startup overwrite it.
      loadOutcome = 'failure';
      loadDetail = 'save decoded but could not be applied';
      saveBlocked = true;
      callbacks.onSaveRecovery?.({ worldId: meta.id, reason: 'apply-failed', detail: loadDetail });
    }
  } catch (error) {
    loadOutcome = 'failure';
    loadDetail = error instanceof Error ? error.message : String(error);
    // Storage unavailable is not "absent": a save may exist that we
    // could not read, so block overwriting it this session too.
    if (!saveBlocked) {
      saveBlocked = true;
      callbacks.onSaveRecovery?.({ worldId: meta.id, reason: 'unavailable', detail: 'save storage could not be read' });
    }
    loadedFromSave = false;
  }
  logEvent(state, { kind: 'load', outcome: loadOutcome, ...(loadDetail === undefined ? {} : { detail: loadDetail }) });
  logEvent(state, {
    kind: 'world-start',
    seed: meta.seed,
    preset: meta.preset,
    size: state.worldMeta.size,
    mode: meta.mode,
    loadedFromSave,
  });
  if (!loadedFromSave && state.policy.starterKit) grantStarterKit(state);
  return { wasLoadedFromSave: loadedFromSave, wasRestoredDead: restoredDead, isSaveBlocked: saveBlocked };
}
