import type { WorldMeta } from '../../../application/ports';
import { CONFIG } from '../../../config/config';
import {
  DEFAULT_TIME_OF_DAY,
  HOTBAR_SLOT_COUNT,
  INVENTORY_SLOT_COUNT,
  MAX_VITAL_POINTS,
  CHUNK_EDITS_VERSION,
  classifySave,
  encodeSave,
  exportCode,
  isLegacyWorldSize,
  migrateSnapshot,
  quarantineKey,
  quarantineSave,
  type SaveClassification,
  type SaveSnapshot,
} from '../../../domain/save';
import { parseWorldImport } from './import-export';
import { newWorldId } from './meta';
import { listWorlds, upsert, type RepoState } from './repository-state';

export async function inspectWorldSave(
  state: RepoState,
  meta: WorldMeta,
): Promise<{ classification: SaveClassification; hasQuarantine: boolean }> {
  const raw = await state.worldStore.load(meta.id);
  const classification = classifySave(raw, { id: meta.id, size: meta.size, sizeY: CONFIG.world.sizeY });
  if (classification.status === 'invalid' && raw !== null) {
    try {
      await quarantineSave(state.worldStore, meta.id, raw);
    } catch {
      // Best-effort: the game's save block still protects the original.
    }
  }
  const hasQuarantine = (await state.worldStore.load(quarantineKey(meta.id))) !== null;
  return { classification, hasQuarantine };
}

export async function exportWorld(state: RepoState, meta: WorldMeta): Promise<string> {
  const data = await state.worldStore.load(meta.id);
  if (data === null) {
    const snapshot: SaveSnapshot = {
      version: 1,
      meta,
      player: { pos: { x: meta.size / 2, y: 20, z: meta.size / 2 }, yaw: 0.7, pitch: 0 },
      selectedSlot: 0,
      hotbar: Array.from({ length: HOTBAR_SLOT_COUNT }, () => null),
      inventory: Array.from({ length: INVENTORY_SLOT_COUNT }, () => null),
      health: MAX_VITAL_POINTS,
      hunger: MAX_VITAL_POINTS,
      timeOfDay: DEFAULT_TIME_OF_DAY,
      edits: [],
    };
    return exportCode(snapshot);
  }
  const classification = classifySave(data, { id: meta.id, size: meta.size, sizeY: CONFIG.world.sizeY });
  // Legacy saves export as-is; importing/loading migrates them. The
  // snapshot meta wins on size/sizeY: overwriting it with a stale legacy
  // shell meta manufactures the broken legacy-size + chunkEdits-v2 shape.
  if (classification.status === 'migratable') {
    return exportCode({
      ...classification.snapshot,
      meta: { ...classification.snapshot.meta, name: meta.name, updatedAt: meta.updatedAt },
    });
  }
  if (classification.status !== 'ok') {
    if (classification.status === 'invalid') {
      try {
        await quarantineSave(state.worldStore, meta.id, data);
      } catch {
        // Best-effort quarantine; the error below is the user-visible part.
      }
      throw new Error(
        `This world's save could not be loaded (${classification.reason}) and was quarantined instead of exported.`,
      );
    }
    throw new Error("This world's save could not be read.");
  }
  return exportCode({
    ...classification.snapshot,
    meta: { ...classification.snapshot.meta, name: meta.name, updatedAt: meta.updatedAt },
  });
}

export async function importWorld(state: RepoState, code: string, now: number): Promise<WorldMeta | null> {
  const parsed = parseWorldImport(code);
  if (!parsed) return null;
  const existing = new Set(listWorlds(state).map((w) => w.id));
  let meta: WorldMeta = existing.has(parsed.meta.id)
    ? { ...parsed.meta, id: newWorldId(now), name: `${parsed.meta.name} (imported)`, updatedAt: now }
    : { ...parsed.meta, updatedAt: now };
  let snapshot = parsed.snapshot;
  if (snapshot?.chunkEdits?.version === CHUNK_EDITS_VERSION && isLegacyWorldSize(meta.size)) {
    // Broken v0.4.0 export (legacy size + v2): repair the meta on import
    // instead of storing the shape that used to brick the world.
    const repaired = migrateSnapshot(snapshot);
    if (repaired.status === 'migrated') {
      snapshot = repaired.snapshot;
      meta = { ...meta, size: repaired.snapshot.meta.size };
    }
  }
  if (snapshot) {
    await state.worldStore.save(
      meta.id,
      encodeSave({ ...snapshot, meta: { ...snapshot.meta, id: meta.id, name: meta.name, updatedAt: now } }),
    );
  }
  upsert(state, meta);
  return meta;
}
