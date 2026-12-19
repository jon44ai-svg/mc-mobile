import { describe, expect, test } from 'vitest';

import { BLOCK } from '../src/config/blocks';
import {
  TERRAIN_GEN_VERSION,
  classifySave,
  decodeSave,
  encodeSave,
  migrateSnapshot,
  needsMigration,
  type SaveSnapshot,
} from '../src/domain/save';

/**
 * v0.4.1 critical fix: v0.4.0 migrated legacy worlds in the save but left
 * the shell meta at the legacy size, so the first autosave wrote legacy
 * size + chunkEdits v2 and the next load was not-migratable (fresh world).
 * Legacy size + v2 is therefore a recoverable shape: voxels/positions are
 * already in 1024x96 coordinates, only the meta is wrong — repair the
 * meta, never re-shift.
 */

const chunkIndex = (lx: number, y: number, lz: number): number => (y * 16 + lz) * 16 + lx;

function snapshot(overrides: Partial<SaveSnapshot>): SaveSnapshot {
  return {
    version: 1,
    meta: {
      id: 'w-broken',
      name: 'Broken',
      seed: 42,
      size: 48,
      preset: 'normal',
      mode: 'survival',
      createdAt: 10,
      updatedAt: 20,
    },
    player: { pos: { x: 583, y: 33, z: 10 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: [],
    inventory: [],
    health: 20,
    hunger: 20,
    timeOfDay: 0.3,
    ...overrides,
  };
}

/** Exactly what a v0.4.0 autosave wrote after migrating a legacy world. */
const brokenSave = snapshot({
  bedSpawn: { x: 1, y: 32, z: 1, yaw: 0 },
  entities: { '3,32,5': { kind: 'chest', slots: [] } },
  chunkEdits: {
    version: 2,
    genVersion: TERRAIN_GEN_VERSION,
    seed: 42,
    preset: 'normal',
    chunks: [
      { cx: 0, cz: 0, edits: [[chunkIndex(3, 32, 5), BLOCK.planks]] },
      { cx: 32, cz: 0, edits: [[chunkIndex(0, 32, 0), BLOCK.glass]] },
    ],
  },
});

describe('broken v0.4.0 save (legacy size + chunkEdits v2) recovery', () => {
  test('classifies migratable, repairs meta only: no y re-shift, player clamped in', () => {
    const text = encodeSave(brokenSave);
    expect(needsMigration(brokenSave)).toBe(true);
    expect(classifySave(text, { id: 'w-broken', size: 1024, sizeY: 96 }).status).toBe('migratable');

    const result = migrateSnapshot(brokenSave);
    expect(result.status).toBe('migrated');
    if (result.status !== 'migrated') return;
    expect(result.snapshot.meta).toMatchObject({ size: 1024, sizeY: 96 });
    // Already-migrated coordinates must not shift again (y stays 33, bed/entities stay).
    expect(result.snapshot.player.pos).toEqual({ x: 511.5, y: 33, z: 10 });
    expect(result.snapshot.bedSpawn).toEqual({ x: 1, y: 32, z: 1, yaw: 0 });
    expect(result.snapshot.entities).toEqual({ '3,32,5': { kind: 'chest', slots: [] } });
    // Inside edit kept verbatim; the beyond-+512 chunk drops counted.
    expect(result.report).toMatchObject({ keptEdits: 1, droppedEdits: 1, droppedChunks: 1 });
    expect(result.snapshot.chunkEdits?.chunks).toEqual([
      { cx: 0, cz: 0, edits: [[chunkIndex(3, 32, 5), BLOCK.planks]] },
    ]);
    // Repaired save is current: reloads ok, needs no further migration.
    expect(needsMigration(result.snapshot)).toBe(false);
    expect(classifySave(encodeSave(result.snapshot), { size: 1024, sizeY: 96 }).status).toBe('ok');
    expect(migrateSnapshot(result.snapshot).status).toBe('already-current');
  });

  test('bounded-preset broken save decodes instead of quarantining as corrupt', () => {
    const bounded = snapshot({
      meta: { ...brokenSave.meta, preset: 'flat' },
      chunkEdits: {
        version: 2,
        genVersion: TERRAIN_GEN_VERSION,
        seed: 42,
        preset: 'flat',
        chunks: [{ cx: 0, cz: 0, edits: [[chunkIndex(3, 32, 5), BLOCK.planks]] }],
      },
    });
    const text = encodeSave(bounded);
    expect(decodeSave(text)).not.toBeNull();
    expect(classifySave(text, { size: 1024, sizeY: 96 }).status).toBe('migratable');
    expect(migrateSnapshot(bounded).status).toBe('migrated');
  });

  test('legacy streaming player beyond the border (x=583) clamps on migration', () => {
    const legacy = snapshot({
      player: { pos: { x: 583, y: 15, z: -700 }, yaw: 0, pitch: 0 },
      chunkEdits: {
        version: 1,
        seed: 42,
        preset: 'normal',
        chunks: [{ cx: 0, cz: 0, edits: [[chunkIndex(3, 14, 5), BLOCK.planks]] }],
      },
    });
    const result = migrateSnapshot(legacy);
    expect(result.status).toBe('migrated');
    if (result.status !== 'migrated') return;
    expect(result.snapshot.player.pos).toEqual({ x: 511.5, y: 33, z: -511.5 });
  });
});
