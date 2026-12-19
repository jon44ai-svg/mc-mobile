import { describe, expect, test } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import {
  TERRAIN_GEN_VERSION,
  classifySave,
  decodeSave,
  encodeRle,
  encodeSave,
  migrateSnapshot,
  needsMigration,
  type SaveSnapshot,
} from '../src/domain/save';
import { sanitizeWorldMeta } from '../src/presentation/react/worlds/meta';

/**
 * World-size wave stream C: legacy 48/72/96x40 saves migrate to the
 * 1024x96x1024 extent (centre stamp / xz-kept streaming, y += 18,
 * chunkEdits v2 + genVersion, drops beyond +/-512 counted + logged).
 */

const chunkIndex = (lx: number, y: number, lz: number): number => (y * 16 + lz) * 16 + lx;

function legacySnapshot(overrides: Partial<SaveSnapshot>): SaveSnapshot {
  return {
    version: 1,
    meta: {
      id: 'w-legacy',
      name: 'Legacy',
      seed: 42,
      size: 48,
      preset: 'normal',
      mode: 'survival',
      createdAt: 10,
      updatedAt: 20,
    },
    player: { pos: { x: 10, y: 15, z: 10 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: [],
    inventory: [],
    health: 20,
    hunger: 20,
    timeOfDay: 0.3,
    ...overrides,
  };
}

function editAt(snapshot: SaveSnapshot, x: number, y: number, z: number): number | undefined {
  const cx = Math.floor(x / 16);
  const cz = Math.floor(z / 16);
  const chunk = snapshot.chunkEdits?.chunks.find((c) => c.cx === cx && c.cz === cz);
  return chunk?.edits.find(([index]) => index === chunkIndex(x - cx * 16, y, z - cz * 16))?.[1];
}

describe('streaming chunkEdits v1 migration', () => {
  const legacy = legacySnapshot({
    bedSpawn: { x: 1, y: 14, z: 1, yaw: 0 },
    entities: {
      '3,14,5': { kind: 'chest', slots: [] },
      '600,14,0': { kind: 'chest', slots: [] },
      bogus: { kind: 'sign', text: 'kept' },
    },
    chunkEdits: {
      version: 1,
      seed: 42,
      preset: 'normal',
      chunks: [
        { cx: 0, cz: 0, edits: [[chunkIndex(3, 14, 5), BLOCK.planks]] },
        { cx: -32, cz: -32, edits: [[chunkIndex(0, 0, 0), BLOCK.stone]] },
        { cx: 32, cz: 0, edits: [[chunkIndex(0, 14, 0), BLOCK.glass]] },
        { cx: 0, cz: -33, edits: [[chunkIndex(0, 14, 0), BLOCK.glass]] },
      ],
    },
  });

  test('xz kept, y += 18, beyond +/-512 dropped + logged, meta/chunkEdits upgraded', () => {
    const logs: string[] = [];
    const result = migrateSnapshot(legacy, { log: (m) => logs.push(m) });
    expect(result.status).toBe('migrated');
    if (result.status !== 'migrated') return;
    const { snapshot, report } = result;
    expect(snapshot.meta).toMatchObject({ size: 1024, sizeY: 96, seed: 42, preset: 'normal' });
    expect(snapshot.chunkEdits).toMatchObject({ version: 2, genVersion: TERRAIN_GEN_VERSION });
    expect(editAt(snapshot, 3, 32, 5)).toBe(BLOCK.planks);
    expect(editAt(snapshot, -512, 18, -512)).toBe(BLOCK.stone);
    expect(report).toMatchObject({
      source: 'streaming-chunk-edits',
      keptEdits: 2,
      droppedEdits: 2,
      droppedChunks: 2,
      droppedEntities: 1,
    });
    expect(logs.join('\n')).toContain('dropped 2 edits in 2 chunks');
    expect(snapshot.player.pos).toEqual({ x: 10, y: 33, z: 10 });
    expect(snapshot.bedSpawn).toEqual({ x: 1, y: 32, z: 1, yaw: 0 });
    expect(snapshot.entities).toEqual({
      '3,32,5': { kind: 'chest', slots: [] },
      bogus: { kind: 'sign', text: 'kept' },
    });
    // Migrated save round-trips and classifies ok at the new extent.
    const text = encodeSave(snapshot);
    expect(decodeSave(text)?.chunkEdits?.version).toBe(2);
    expect(classifySave(text, { id: 'w-legacy', size: 1024, sizeY: 96 }).status).toBe('ok');
    expect(needsMigration(snapshot)).toBe(false);
  });

  test('legacy save classifies migratable (not quarantine) for new-extent callers only', () => {
    const text = encodeSave(legacy);
    expect(classifySave(text, { id: 'w-legacy', size: 1024, sizeY: 96 })).toMatchObject({
      status: 'migratable',
      fromSize: 48,
    });
    expect(classifySave(text, { sizeY: 96 }).status).toBe('migratable');
    // Legacy expectations keep legacy behaviour.
    expect(classifySave(text, { id: 'w-legacy', size: 48, sizeY: 40 }).status).toBe('ok');
    expect(classifySave(text, { size: 72 })).toMatchObject({ status: 'invalid', reason: 'size-mismatch' });
  });
});

function boundedData(size: number): Uint8Array {
  const data = new Uint8Array(size * size * 40);
  for (let ly = 0; ly < 14; ly++) data.fill(BLOCK.stone, ly * size * size, (ly + 1) * size * size);
  // Glass block at the centre column, ly 20 -> world (0, 38, 0) for size 48.
  data[(20 * size + size / 2) * size + size / 2] = BLOCK.glass;
  // Air pocket carved at ly 10, corner -> world (-size/2, 28, -size/2).
  data[10 * size * size] = AIR;
  return data;
}

// New base: stone below y32, air above — old ground (y18..31) matches it.
const baseBlockAt = (_x: number, y: number, _z: number): number => (y < 32 ? BLOCK.stone : AIR);

describe('bounded dataRle stamp migration', () => {
  test('48x40 flat world stamps centred and diffs vs the new base', () => {
    const legacy = legacySnapshot({
      meta: {
        id: 'w-flat',
        name: 'Flat',
        seed: 7,
        size: 48,
        preset: 'flat',
        mode: 'creative',
        createdAt: 10,
        updatedAt: 20,
      },
      player: { pos: { x: 24, y: 15, z: 24 }, yaw: 0, pitch: 0 },
      entities: { '24,14,24': { kind: 'chest', slots: [] } },
      dataRle: encodeRle(boundedData(48)),
    });
    const result = migrateSnapshot(legacy, { baseBlockAt });
    expect(result.status).toBe('migrated');
    if (result.status !== 'migrated') return;
    const { snapshot, report } = result;
    expect(report).toMatchObject({ source: 'bounded-data-rle', fromSize: 48, keptEdits: 2, droppedEdits: 0 });
    expect(editAt(snapshot, 0, 38, 0)).toBe(BLOCK.glass);
    expect(editAt(snapshot, -24, 28, -24)).toBe(AIR);
    expect(snapshot.dataRle).toBeUndefined();
    expect(snapshot.chunkEdits).toMatchObject({ version: 2, genVersion: TERRAIN_GEN_VERSION, preset: 'flat' });
    expect(snapshot.player.pos).toEqual({ x: 0, y: 33, z: 0 });
    expect(snapshot.entities).toEqual({ '0,32,0': { kind: 'chest', slots: [] } });
    expect(classifySave(encodeSave(snapshot), { size: 1024, sizeY: 96 }).status).toBe('ok');
  });

  test.each([72, 96])('%ix40 bounded world migrates (all-air stamp, centred player)', (size) => {
    const legacy = legacySnapshot({
      meta: {
        id: `w-${size}`,
        name: 'B',
        seed: 7,
        size,
        preset: 'island',
        mode: 'creative',
        createdAt: 10,
        updatedAt: 20,
      },
      player: { pos: { x: size / 2, y: 15, z: size / 2 }, yaw: 0, pitch: 0 },
      dataRle: encodeRle(new Uint8Array(size * size * 40)),
    });
    const result = migrateSnapshot(legacy, { baseBlockAt: () => AIR });
    expect(result.status).toBe('migrated');
    if (result.status !== 'migrated') return;
    expect(result.report).toMatchObject({ fromSize: size, keptEdits: 0 });
    expect(result.snapshot.player.pos).toEqual({ x: 0, y: 33, z: 0 });
    expect(result.snapshot.meta).toMatchObject({ size: 1024, sizeY: 96 });
  });

  test('bounded stamp without a base sampler is not-migratable, never guessed', () => {
    const legacy = legacySnapshot({ dataRle: encodeRle(boundedData(48)) });
    expect(migrateSnapshot(legacy)).toMatchObject({ status: 'not-migratable' });
  });

  test('voxel data of the wrong length is not-migratable', () => {
    const legacy = legacySnapshot({ dataRle: encodeRle(new Uint8Array(10)) });
    expect(migrateSnapshot(legacy, { baseBlockAt })).toMatchObject({ status: 'not-migratable' });
  });
});

describe('bounded edits[] migration', () => {
  test('explicit edits re-address centred + y18 without a base sampler', () => {
    const size = 72;
    const index = (14 * size + 36) * size + 36; // lx/lz 36, ly 14 -> world (0, 32, 0)
    const legacy = legacySnapshot({
      meta: {
        id: 'w-edits',
        name: 'E',
        seed: 7,
        size,
        preset: 'mountains',
        mode: 'survival',
        createdAt: 10,
        updatedAt: 20,
      },
      player: { pos: { x: 36, y: 15, z: 36 }, yaw: 0, pitch: 0 },
      edits: [[index, BLOCK.planks]],
    });
    const result = migrateSnapshot(legacy);
    expect(result.status).toBe('migrated');
    if (result.status !== 'migrated') return;
    expect(result.report).toMatchObject({ source: 'bounded-edits', keptEdits: 1 });
    expect(editAt(result.snapshot, 0, 32, 0)).toBe(BLOCK.planks);
    expect(result.snapshot.edits).toBeUndefined();
    expect(result.snapshot.player.pos).toEqual({ x: 0, y: 33, z: 0 });
  });
});

describe('migration guards', () => {
  test('already-current 1024 save is a no-op', () => {
    const current = legacySnapshot({
      meta: {
        id: 'w-new',
        name: 'N',
        seed: 42,
        size: 1024,
        sizeY: 96,
        preset: 'normal',
        mode: 'survival',
        createdAt: 10,
        updatedAt: 20,
      },
      chunkEdits: { version: 2, genVersion: TERRAIN_GEN_VERSION, seed: 42, preset: 'normal', chunks: [] },
    });
    const result = migrateSnapshot(current);
    expect(result.status).toBe('already-current');
    expect(needsMigration(current)).toBe(false);
  });

  test('unsupported size is not-migratable', () => {
    const odd = legacySnapshot({
      meta: {
        id: 'w-odd',
        name: 'O',
        seed: 42,
        size: 200,
        preset: 'normal',
        mode: 'survival',
        createdAt: 10,
        updatedAt: 20,
      },
      edits: [],
    });
    expect(migrateSnapshot(odd)).toMatchObject({ status: 'not-migratable' });
  });

  test('chunkEdits v2 genVersion mismatch quarantines; v1 index space is 40-high', () => {
    const wrongGen = legacySnapshot({
      meta: {
        id: 'w-gen',
        name: 'G',
        seed: 42,
        size: 1024,
        sizeY: 96,
        preset: 'normal',
        mode: 'survival',
        createdAt: 10,
        updatedAt: 20,
      },
      chunkEdits: { version: 2, genVersion: TERRAIN_GEN_VERSION + 1, seed: 42, preset: 'normal', chunks: [] },
    });
    expect(decodeSave(encodeSave(wrongGen))).toBeNull();

    const v1TooHigh = legacySnapshot({
      chunkEdits: {
        version: 1,
        seed: 42,
        preset: 'normal',
        chunks: [{ cx: 0, cz: 0, edits: [[chunkIndex(0, 40, 0), BLOCK.stone]] }],
      },
    });
    expect(decodeSave(encodeSave(v1TooHigh))).toBeNull();

    const v2Top = legacySnapshot({
      meta: {
        id: 'w-top',
        name: 'T',
        seed: 42,
        size: 1024,
        sizeY: 96,
        preset: 'normal',
        mode: 'survival',
        createdAt: 10,
        updatedAt: 20,
      },
      chunkEdits: {
        version: 2,
        genVersion: TERRAIN_GEN_VERSION,
        seed: 42,
        preset: 'normal',
        chunks: [{ cx: 0, cz: 0, edits: [[chunkIndex(0, 95, 0), BLOCK.stone]] }],
      },
    });
    expect(decodeSave(encodeSave(v2Top))?.chunkEdits?.version).toBe(2);
  });

  test('sanitizeWorldMeta preserves the migrated 1024 size, still coerces unknown sizes', () => {
    const base = { id: 'w1', name: 'W', seed: 1, preset: 'normal', mode: 'creative', createdAt: 1, updatedAt: 2 };
    expect(sanitizeWorldMeta({ ...base, size: 1024 })?.size).toBe(1024);
    expect(sanitizeWorldMeta({ ...base, size: 72 })?.size).toBe(72);
    expect(sanitizeWorldMeta({ ...base, size: 999 })?.size).toBe(1024);
  });
});
