import { describe, expect, test } from 'vitest';

import type { WorldMeta } from '../src/application/ports';
import { BLOCK } from '../src/config/blocks';
import {
  applySaveToWorld,
  base64UrlToBytes,
  bytesToBase64Url,
  decodeRle,
  decodeSave,
  encodeRle,
  encodeSave,
  exportCode,
  importCode,
  snapshotFromWorld,
  type SaveSnapshot,
} from '../src/domain/save';
import { TerrainGenerator } from '../src/domain/terrain/terrain-generator';
import { World } from '../src/domain/world';

const META: WorldMeta = {
  id: 'world-1',
  name: 'Test World',
  seed: 1337,
  size: 48,
  preset: 'normal',
  mode: 'survival',
  createdAt: 1000,
  updatedAt: 2000,
};

function fixture(size = 48): { world: World; snapshot: SaveSnapshot } {
  const world = new World({ sizeX: size, sizeY: 40, sizeZ: size });
  new TerrainGenerator({ seed: META.seed, preset: 'normal', waterLevel: 11, size }).generate(world);
  world.set(24, 30, 24, BLOCK.brick); // a player edit the save must keep
  const inventory: ({ itemId: string; count: number } | null)[] = Array.from({ length: 36 }, () => null);
  inventory[0] = { itemId: 'block:dirt', count: 12 };
  inventory[1] = { itemId: 'wood-pickaxe', count: 1 };
  const snapshot = snapshotFromWorld(world, {
    meta: { ...META, size },
    player: { pos: { x: 24.5, y: 15, z: 24.5 }, yaw: 0.7, pitch: -0.2 },
    selectedSlot: 2,
    hotbar: ['block:grass', 'block:dirt', 'block:stone', null, null, null, null, null, 'block:torch'],
    inventory,
    health: 17,
    hunger: 13,
    timeOfDay: 0.45,
    savedAt: 3000,
  });
  return { world, snapshot };
}

describe('RLE + base64url codecs', () => {
  test('base64url round-trips all byte values and rejects junk', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(base64UrlToBytes(bytesToBase64Url(bytes))).toEqual(bytes);
    expect(base64UrlToBytes('not valid!!')).toBeNull();
    expect(base64UrlToBytes('a')).toBeNull();
  });

  test('RLE round-trips and rejects corruption', () => {
    const data = Uint8Array.from([0, 0, 0, 1, 1, 20, 12, 12, 12, 12]);
    expect(decodeRle(encodeRle(data), data.length)).toEqual(data);
    expect(decodeRle(encodeRle(data), data.length + 1)).toBeNull(); // wrong length
    expect(decodeRle(encodeRle(Uint8Array.from([99])))).toBeNull(); // unknown block id
    expect(decodeRle('!!!')).toBeNull();
    expect(decodeRle(encodeRle(data).slice(0, 2), data.length)).toBeNull(); // truncated
  });
});

describe('SaveSnapshot encode/decode', () => {
  test('round-trip preserves meta/player/inventory/vitals and voxels', () => {
    const { world, snapshot } = fixture();
    const decoded = decodeSave(encodeSave(snapshot));
    expect(decoded).not.toBeNull();
    expect(decoded?.meta).toEqual(META);
    expect(decoded?.player).toEqual(snapshot.player);
    expect(decoded?.selectedSlot).toBe(2);
    expect(decoded?.hotbar).toEqual(snapshot.hotbar);
    expect(decoded?.inventory[0]).toEqual({ itemId: 'block:dirt', count: 12 });
    expect(decoded?.health).toBe(17);
    expect(decoded?.hunger).toBe(13);
    expect(decoded?.timeOfDay).toBeCloseTo(0.45);

    const restored = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
    expect(decoded && applySaveToWorld(restored, decoded)).toBe(true);
    expect(Array.from(restored.data)).toEqual(Array.from(world.data));
    expect(restored.get(24, 30, 24)).toBe(BLOCK.brick);
  });

  test('export/import world code round-trips, whitespace tolerant', () => {
    const { snapshot } = fixture();
    const code = exportCode(snapshot);
    expect(code.startsWith('VOXEL1.')).toBe(true);
    expect(importCode(code)?.meta).toEqual(META);
    expect(importCode(`  ${code.slice(0, 20)}\n${code.slice(20)}  `)?.meta).toEqual(META);
    expect(importCode(code.slice('VOXEL1.'.length))).toBeNull(); // prefix required
    expect(importCode('VOXEL1.!!!')).toBeNull();
    expect(importCode(code.slice(0, code.length - 12))).toBeNull(); // truncated
  });

  test('96^2 RLE snapshot size is reasonable', () => {
    const { snapshot } = fixture(96);
    // Full data is 368,640 voxels; RLE+base64url code must be far smaller.
    expect(snapshot.dataRle?.length ?? Infinity).toBeLessThan(110_000);
    expect(exportCode(snapshot).length).toBeLessThan(140_000);
    const small = fixture(48).snapshot;
    expect(small.dataRle?.length ?? Infinity).toBeLessThan(30_000);
  });

  test('corruption decodes to null, never throws', () => {
    const { snapshot } = fixture();
    expect(decodeSave('not json')).toBeNull();
    expect(decodeSave('')).toBeNull();
    expect(decodeSave('{}')).toBeNull();
    const parsed = JSON.parse(encodeSave(snapshot)) as Record<string, unknown>;
    expect(decodeSave(JSON.stringify({ ...parsed, version: 2 }))).toBeNull(); // newer version
    expect(decodeSave(JSON.stringify({ ...parsed, version: 0 }))).toBeNull();
    expect(decodeSave(JSON.stringify({ ...parsed, health: 1 }))).toBeNull(); // checksum mismatch
    const { dataRle: _dropped, ...noData } = parsed;
    expect(decodeSave(JSON.stringify(noData))).toBeNull(); // no voxels at all
    const badMeta = { ...parsed, meta: { ...(parsed['meta'] as object), preset: 'lava' } };
    expect(decodeSave(JSON.stringify(badMeta))).toBeNull();
  });

  test('recoverable fields are clamped/dropped instead of rejecting', () => {
    const { snapshot } = fixture();
    const { checksum: _ignored, ...rest } = snapshot;
    const messy = {
      ...rest,
      health: 999,
      hunger: -5,
      selectedSlot: 99,
      timeOfDay: 1.25,
      hotbar: ['block:grass', 'item:does-not-exist', null],
      player: { pos: { x: 1, y: 2, z: 3 }, yaw: 0, pitch: 99 },
    };
    const decoded = decodeSave(JSON.stringify(messy));
    expect(decoded?.health).toBe(20);
    expect(decoded?.hunger).toBe(0);
    expect(decoded?.selectedSlot).toBe(8);
    expect(decoded?.timeOfDay).toBeCloseTo(0.25);
    expect(decoded?.hotbar).toHaveLength(9);
    expect(decoded?.hotbar[1]).toBeNull();
    expect(decoded?.player.pitch).toBeCloseTo(1.55);
  });

  test('edits-only snapshots apply onto a regenerated baseline', () => {
    const { snapshot } = fixture();
    const { dataRle: _dropped, checksum: _c, ...rest } = snapshot;
    const index = (30 * 48 + 24) * 48 + 24;
    // Bounded preset: streaming (normal) worlds apply chunkEdits, not edits.
    const diff: SaveSnapshot = {
      ...rest,
      meta: { ...rest.meta, preset: 'flat' },
      edits: [
        [index, BLOCK.glass],
        [999_999, BLOCK.brick],
        [5, 99],
      ],
    };
    const decoded = decodeSave(JSON.stringify(diff));
    expect(decoded?.edits).toEqual([
      [index, BLOCK.glass],
      [999_999, BLOCK.brick],
    ]); // unknown block id edit dropped
    const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
    new TerrainGenerator({ seed: META.seed, preset: 'normal', waterLevel: 11, size: 48 }).generate(world);
    expect(decoded && applySaveToWorld(world, decoded)).toBe(true);
    expect(world.get(24, 30, 24)).toBe(BLOCK.glass);
  });

  test('applying to a mismatched world fails without mutating', () => {
    const { snapshot } = fixture(48);
    const wrong = new World({ sizeX: 72, sizeY: 40, sizeZ: 72 });
    expect(applySaveToWorld(wrong, snapshot)).toBe(false);
    expect(wrong.data.every((v) => v === 0)).toBe(true);
  });
});
