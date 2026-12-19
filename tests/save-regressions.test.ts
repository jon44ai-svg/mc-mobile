import { describe, expect, test } from 'vitest';

import type { WorldMeta } from '../src/application/ports';
import { gameModePolicy } from '../src/config/game-mode';
import {
  MAX_SAVE_CHARS,
  classifySave,
  decodeSave,
  encodeSave,
  restoredDeadState,
  snapshotFromWorld,
  type ChunkEdits,
  type ChunkEditsV1,
  type SaveSnapshot,
} from '../src/domain/save';
import { World } from '../src/domain/world';
import { MemoryWorldStore } from '../src/infrastructure/storage/world-store';
import { WorldsRepository, createWorldMeta } from '../src/presentation/react/worlds';

/**
 * Code-quality wave stream B regressions (2026-12-18): decoded-but-
 * unapplicable saves, streaming size cap, split-brain meta index.
 */

const meta = (preset: WorldMeta['preset'] = 'normal'): WorldMeta =>
  createWorldMeta({ name: 'R', seed: 42, size: 48, preset, mode: 'survival' }, 10, 'wr');

function snapshotWith(overrides: Partial<SaveSnapshot>, preset: WorldMeta['preset'] = 'normal'): SaveSnapshot {
  const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
  const base = snapshotFromWorld(world, {
    meta: meta(preset),
    player: { pos: { x: 1, y: 20, z: 1 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: [],
    inventory: [],
    health: 20,
    hunger: 20,
    timeOfDay: 0.3,
    omitDataRle: true,
    chunkEdits: { version: 1, seed: 42, preset, chunks: [{ cx: 0, cz: 0, edits: [[0, 3]] }] },
  });
  const { checksum: _ignored, ...rest } = base;
  return { ...rest, ...overrides };
}

const chunkEdits = (overrides: Partial<ChunkEditsV1> = {}): ChunkEditsV1 => ({
  version: 1,
  seed: 42,
  preset: 'normal',
  chunks: [{ cx: 0, cz: 0, edits: [[0, 3]] }],
  ...overrides,
});

describe('decoded-but-unapplicable saves classify invalid (quarantine, not overwrite)', () => {
  test('valid streaming save is ok', () => {
    expect(classifySave(encodeSave(snapshotWith({})), { id: 'wr', size: 48, sizeY: 40 }).status).toBe('ok');
  });

  test('malformed chunkEdits shape is invalid', () => {
    const bad = snapshotWith({ chunkEdits: { '0,0': [[0, 3]] } as unknown as ChunkEdits });
    expect(classifySave(encodeSave(bad))).toMatchObject({ status: 'invalid', reason: 'corrupt' });
  });

  test('chunkEdits seed mismatch is invalid', () => {
    const bad = snapshotWith({ chunkEdits: chunkEdits({ seed: 7 }) });
    expect(classifySave(encodeSave(bad))).toMatchObject({ status: 'invalid', reason: 'corrupt' });
  });

  test('chunkEdits preset mismatch is invalid', () => {
    const bad = snapshotWith({ chunkEdits: chunkEdits({ preset: 'flat' }) });
    expect(classifySave(encodeSave(bad))).toMatchObject({ status: 'invalid', reason: 'corrupt' });
  });

  test('duplicate chunk entries and duplicate edit indexes are invalid', () => {
    const dupChunk = snapshotWith({
      chunkEdits: chunkEdits({
        chunks: [
          { cx: 0, cz: 0, edits: [[0, 3]] },
          { cx: 0, cz: 0, edits: [[1, 3]] },
        ],
      }),
    });
    expect(classifySave(encodeSave(dupChunk)).status).toBe('invalid');
    const dupEdit = snapshotWith({
      chunkEdits: chunkEdits({
        chunks: [
          {
            cx: 0,
            cz: 0,
            edits: [
              [0, 3],
              [0, 4],
            ],
          },
        ],
      }),
    });
    expect(classifySave(encodeSave(dupEdit)).status).toBe('invalid');
  });

  test('chunkEdits-only save for a bounded preset is invalid', () => {
    const bad = snapshotWith({ chunkEdits: chunkEdits({ preset: 'flat' }) }, 'flat');
    expect(classifySave(encodeSave(bad))).toMatchObject({ status: 'invalid', reason: 'corrupt' });
  });

  test('non-empty bounded edits for a streaming world are invalid; empty edits stay ok', () => {
    const { chunkEdits: _c, ...noChunks } = snapshotWith({});
    expect(classifySave(encodeSave({ ...noChunks, edits: [[0, 3]] })).status).toBe('invalid');
    expect(classifySave(encodeSave({ ...noChunks, edits: [] })).status).toBe('ok');
  });

  test('no payload at all is invalid', () => {
    const { chunkEdits: _c, ...noChunks } = snapshotWith({});
    expect(classifySave(encodeSave(noChunks)).status).toBe('invalid');
  });
});

describe('streaming saves outgrowing the old 1M cap', () => {
  test('a >1M-char chunkEdits save round-trips and classifies ok', () => {
    const chunks: ChunkEdits['chunks'][number][] = [];
    for (let c = 0; c < 12; c++) {
      const edits: [number, number][] = [];
      for (let i = 0; i < 10_240; i++) edits.push([i, 3]);
      chunks.push({ cx: c, cz: 0, edits });
    }
    const text = encodeSave(snapshotWith({ chunkEdits: chunkEdits({ chunks }) }));
    expect(text.length).toBeGreaterThan(1_000_000);
    expect(text.length).toBeLessThan(MAX_SAVE_CHARS);
    expect(classifySave(text, { id: 'wr', size: 48, sizeY: 40 }).status).toBe('ok');
    expect(decodeSave(text)?.chunkEdits?.chunks).toHaveLength(12);
  });

  test('encodeSave refuses to emit text over the load cap', () => {
    const huge = snapshotWith({ objectives: 'x'.repeat(MAX_SAVE_CHARS + 1) });
    expect(() => encodeSave(huge)).toThrow(/over the .* cap/);
  });
});

describe('split-brain meta index reconciliation', () => {
  test('orphan save in the store is recovered into the world list', async () => {
    const store = new MemoryWorldStore();
    await store.save('wr', encodeSave(snapshotWith({})));
    const repo = new WorldsRepository(null, store);
    const worlds = await repo.reconcileWorlds();
    expect(worlds.map((w) => w.id)).toEqual(['wr']);
    expect(repo.listWorlds().map((w) => w.id)).toEqual(['wr']);
  });

  test('legacy world:/meta: keys recover and delete cleanly', async () => {
    const store = new MemoryWorldStore();
    await store.save('world:wr', encodeSave(snapshotWith({})));
    await store.save('meta:wr', JSON.stringify(meta()));
    await store.save('meta:index', JSON.stringify(['wr']));
    const repo = new WorldsRepository(null, store);
    expect((await repo.reconcileWorlds()).map((w) => w.id)).toEqual(['wr']);
    await repo.deleteWorld('wr');
    expect(await store.load('world:wr')).toBeNull();
    expect(await store.load('meta:wr')).toBeNull();
    expect((await repo.reconcileWorlds()).map((w) => w.id)).toEqual([]);
  });

  test('corrupt orphan save does not fabricate a world', async () => {
    const store = new MemoryWorldStore();
    await store.save('w-corrupt', '{not json');
    const repo = new WorldsRepository(null, store);
    expect(await repo.reconcileWorlds()).toEqual([]);
    expect(await store.load('w-corrupt')).toBe('{not json');
  });
});

describe('mode policy snapshot', () => {
  test('creative cannot die; survival restores explicit/legacy death', () => {
    expect(gameModePolicy('creative')).toMatchObject({
      mode: 'creative',
      takesDamage: false,
      consumesInventory: false,
    });
    expect(gameModePolicy('survival')).toMatchObject({ mode: 'survival', takesDamage: true, consumesInventory: true });
    const dead = snapshotWith({ dead: true, health: 0 });
    expect(restoredDeadState(dead, 'creative')).toBe(false);
    expect(restoredDeadState(dead, 'survival')).toBe(true);
    expect(restoredDeadState(snapshotWith({ health: 0 }), 'survival')).toBe(true);
  });
});
