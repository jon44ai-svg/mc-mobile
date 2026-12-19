import { clampToWorldExtent, CONFIG, PLAYER_HALF_WIDTH_BLOCKS, WORLD_EXTENT } from '../config/config';
import { INVENTORY_CAPACITY } from '../config/config';
import { Inventory } from '../domain/inventory';
import { classifySave, quarantineSave, restoredDeadState, type SaveSnapshot } from '../domain/save';
import { Vitals } from '../domain/vitals';
import type { World } from '../domain/world';
import { logEvent, teleportToSpawn } from './events';
import type { GameState } from './game-state';
import { STARTER_APPLE_COUNT } from './game-tuning';
import { migrateLegacySnapshot } from './load-migrate';
import { applySnapshot } from './world-window';

export interface LoadResult {
  readonly wasLoadedFromSave: boolean;
  readonly wasRestoredDead: boolean;
  readonly isSaveBlocked: boolean;
}

function restoreSnapshot(state: GameState, world: World, snapshot: SaveSnapshot): boolean {
  const player = state.player;
  if (!player) return false;
  const origin = applySnapshot(world, state.chunked, snapshot);
  if (!origin) return false;
  state.windowOrigin = origin;
  player.pos = {
    // Legacy streaming saves may sit beyond the 1024 extent; clamp in.
    x: state.chunked
      ? clampToWorldExtent(snapshot.player.pos.x, PLAYER_HALF_WIDTH_BLOCKS)
      : Math.min(world.sx - 0.5, Math.max(0.5, snapshot.player.pos.x)),
    y: Math.min(world.sy + 8, Math.max(1, snapshot.player.pos.y)),
    z: state.chunked
      ? clampToWorldExtent(snapshot.player.pos.z, PLAYER_HALF_WIDTH_BLOCKS)
      : Math.min(world.sz - 0.5, Math.max(0.5, snapshot.player.pos.z)),
  };
  player.yaw = snapshot.player.yaw;
  player.pitch = snapshot.player.pitch;
  state.bag.selectedSlot = snapshot.selectedSlot;
  state.bag.hotbar = [...snapshot.hotbar];
  state.bag.inventory = Inventory.deserialize(snapshot.inventory, INVENTORY_CAPACITY);
  state.vitals = new Vitals(snapshot.health, snapshot.hunger);
  state.clock.setTime(snapshot.timeOfDay);
  if (snapshot.objectives !== undefined) state.objectives.restore(snapshot.objectives);
  if (snapshot.entities !== undefined) state.entities.load(snapshot.entities);
  if (snapshot.armor) {
    const slots = ['helmet', 'chestplate', 'leggings', 'boots'] as const;
    slots.forEach((slot, i) => {
      const stack = snapshot.armor?.[i];
      if (stack) state.armor = { ...state.armor, [slot]: { ...stack } };
    });
  }
  if (snapshot.bedSpawn) state.bedSpawn = { ...snapshot.bedSpawn };
  state.fluids?.seedFromEntities();
  // Settings captured with the save (sanitized by the codec) restore
  // before renderer/audio are built from them; the shell adopts them
  // so its settings UI/store agree with the game.
  if (snapshot.settings) {
    state.settings = snapshot.settings;
    state.args.callbacks.onSettingsRestored?.(snapshot.settings);
  }
  return true;
}

function grantStarterKit(state: GameState): void {
  state.bag.inventory.add('apple', STARTER_APPLE_COUNT);
  state.bag.inventory.add('wood-pickaxe', 1);
  state.bag.hotbar = ['wood-pickaxe', 'apple', null, null, null, null, null, null, null];
  state.bag.selectedSlot = 0;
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
    if (classification.status === 'migratable') {
      snapshot = await migrateLegacySnapshot(state, classification.snapshot, classification.fromSize);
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
    size: meta.size,
    mode: meta.mode,
    loadedFromSave,
  });
  if (!loadedFromSave && state.policy.starterKit) grantStarterKit(state);
  return { wasLoadedFromSave: loadedFromSave, wasRestoredDead: restoredDead, isSaveBlocked: saveBlocked };
}
