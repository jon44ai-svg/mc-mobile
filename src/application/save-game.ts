import { CURRENT_WORLD_HEIGHT, CURRENT_WORLD_SIZE, encodeSave, snapshotFromWorld } from '../domain/save';
import { emitEvent, emitHud, logEvent } from './events';
import type { GameState } from './game-state';

/**
 * Serialized save: concurrent autosave/pause/quit writes must not land
 * out of order and resurrect an older snapshot. Resolves false when
 * the write failed or the load-settled gate rejected it, so quit
 * flows can warn instead of silently discarding progress.
 */
export function saveNow(state: GameState): Promise<boolean> {
  // A throwing snapshot/encode resolves false without poisoning the
  // chain: the next save still runs (SaveMachine keeps it dirty).
  state.saveChain = state.saveChain.then(
    () => saveOnce(state),
    () => saveOnce(state),
  );
  return state.saveChain;
}

async function saveOnce(state: GameState): Promise<boolean> {
  const begin = state.save.beginSave();
  if (begin.kind === 'nothing-to-save') return true;
  // Loading (existing save not yet read) or quarantined: never write.
  if (begin.kind === 'rejected') return false;
  const { world, player } = state;
  if (!world || !player) {
    state.save.completeSave(begin.generation, true, state.save.dirtySeq);
    return true;
  }
  const dirtySeq = state.save.dirtySeq;
  // The chunked world always lives at the current extent and serializes
  // chunkEdits v2, so the meta must say so too — a legacy size here is
  // exactly the v0.4.0 shape the loader could not migrate back.
  state.worldMeta = { ...state.worldMeta, size: CURRENT_WORLD_SIZE, sizeY: CURRENT_WORLD_HEIGHT };
  const snapshot = snapshotFromWorld(world, {
    meta: { ...state.worldMeta, updatedAt: Date.now() },
    player: { pos: { ...player.pos }, yaw: player.yaw, pitch: player.pitch },
    selectedSlot: state.bag.selectedSlot,
    hotbar: state.bag.hotbar,
    inventory: state.bag.inventory.serialize(),
    health: state.vitals.health,
    hunger: state.vitals.hunger,
    dead: state.session.isDead,
    timeOfDay: state.clock.time,
    settings: state.settings,
    objectives: state.objectives.serialize(),
    savedAt: Date.now(),
    entities: state.entities.serialize(),
    armor: [state.armor.helmet, state.armor.chestplate, state.armor.leggings, state.armor.boots],
    ...(state.bedSpawn ? { bedSpawn: state.bedSpawn } : {}),
    ...(state.chunked ? { chunkEdits: state.chunked.serializeEdits(), omitDataRle: true } : {}),
  });
  try {
    await state.args.store.save(state.args.meta.id, encodeSave(snapshot));
    state.save.completeSave(begin.generation, true, dirtySeq);
    logEvent(state, { kind: 'save', outcome: 'success' });
    emitEvent(state, { type: 'saved' });
    emitHud(state);
    return true;
  } catch (error) {
    // Storage full/unavailable: keep playing and retry on the next
    // autosave, but surface it — silent failure loses progress on quit.
    state.save.completeSave(begin.generation, false, dirtySeq);
    state.save.markDirty();
    logEvent(state, {
      kind: 'save',
      outcome: 'failure',
      detail: error instanceof Error ? error.message : String(error),
    });
    emitEvent(state, {
      type: 'save-failed',
      message: error instanceof Error ? error.message : String(error),
    });
    emitHud(state);
    return false;
  }
}
