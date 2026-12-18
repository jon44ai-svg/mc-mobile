import { describe, expect, it } from 'vitest';

import { decodeSave, encodeSave, snapshotFromWorld } from '../src/domain/save';
import { World } from '../src/domain/world';

const meta = {
  id: 'w1',
  name: 'Test',
  seed: 42,
  size: 48,
  preset: 'normal' as const,
  mode: 'survival' as const,
  createdAt: 1,
  updatedAt: 2,
};

function baseInput() {
  return {
    meta,
    player: { pos: { x: 1, y: 20, z: 1 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: Array.from({ length: 9 }, () => null),
    inventory: Array.from({ length: 36 }, () => null),
    health: 20,
    hunger: 20,
    timeOfDay: 0.3,
  };
}

describe('Batch 1 save fields', () => {
  it('round-trips entities/armor/bedSpawn/chunkEdits without dataRle', () => {
    const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
    const snapshot = snapshotFromWorld(world, {
      ...baseInput(),
      entities: { '1,2,3': { kind: 'sign', text: 'hi' } },
      armor: [{ itemId: 'iron-helmet', count: 1 }, null, null, null],
      bedSpawn: { x: 5.5, y: 12, z: 6.5, yaw: 1 },
      chunkEdits: { version: 1, seed: 42, preset: 'normal', chunks: [{ cx: 0, cz: 0, edits: [[0, 3]] }] },
      omitDataRle: true,
    });
    expect(snapshot.dataRle).toBeUndefined();
    const decoded = decodeSave(encodeSave(snapshot));
    expect(decoded?.entities).toEqual({ '1,2,3': { kind: 'sign', text: 'hi' } });
    expect(decoded?.armor?.[0]?.itemId).toBe('iron-helmet');
    expect(decoded?.bedSpawn?.x).toBe(5.5);
    expect(decoded?.chunkEdits).toEqual({
      version: 1,
      seed: 42,
      preset: 'normal',
      chunks: [{ cx: 0, cz: 0, edits: [[0, 3]] }],
    });
  });

  it('legacy saves without Batch 1 fields still decode', () => {
    const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
    const decoded = decodeSave(encodeSave(snapshotFromWorld(world, baseInput())));
    expect(decoded).not.toBeNull();
    expect(decoded?.entities).toBeUndefined();
  });
});
