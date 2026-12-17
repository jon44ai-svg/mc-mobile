import { describe, expect, test } from 'vitest';

import type { WorldMeta } from '../src/application/ports';
import { decodeSave, encodeSave, restoredDeadState, snapshotFromWorld } from '../src/domain/save';
import { World } from '../src/domain/world';

/**
 * Wave-2 residuals group B (shell/PWA/HUD) regression tests.
 * Item 3: death-state reload consistency.
 */

const META: WorldMeta = {
  id: 'world-dead',
  name: 'Death Test',
  seed: 42,
  size: 48,
  preset: 'normal',
  mode: 'survival',
  createdAt: 1000,
  updatedAt: 2000,
};

function snapshotWith(overrides: { health: number; dead?: boolean }) {
  return snapshotFromWorld(new World({ sizeX: 48, sizeY: 40, sizeZ: 48 }), {
    meta: META,
    player: { pos: { x: 24.5, y: 15, z: 24.5 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: [],
    inventory: [],
    health: overrides.health,
    hunger: 20,
    ...(overrides.dead !== undefined ? { dead: overrides.dead } : {}),
    timeOfDay: 0.3,
  });
}

describe('death-state persistence (item 3)', () => {
  test('dead=true round-trips and restores the death state in survival', () => {
    const decoded = decodeSave(encodeSave(snapshotWith({ health: 0, dead: true })));
    expect(decoded?.dead).toBe(true);
    expect(decoded?.health).toBe(0);
    expect(decoded && restoredDeadState(decoded, 'survival')).toBe(true);
    // Creative never dies, even with a dead flag in an imported save.
    expect(decoded && restoredDeadState(decoded, 'creative')).toBe(false);
  });

  test('dead=true with positive health normalises health to 0', () => {
    const decoded = decodeSave(encodeSave(snapshotWith({ health: 12, dead: true })));
    expect(decoded?.dead).toBe(true);
    expect(decoded?.health).toBe(0);
  });

  test('respawned save (dead=false, full health) restores alive', () => {
    const decoded = decodeSave(encodeSave(snapshotWith({ health: 20, dead: false })));
    expect(decoded?.dead).toBe(false);
    expect(decoded && restoredDeadState(decoded, 'survival')).toBe(false);
  });

  test('legacy save without dead field: health 0 infers death, checksum still verifies', () => {
    // snapshotWith omits `dead` exactly like pre-2026-12-18 saves; its
    // checksum must keep verifying (dead only enters the checksum when
    // present), and health 0 must not reload as zero-health-alive.
    const decoded = decodeSave(encodeSave(snapshotWith({ health: 0 })));
    expect(decoded).not.toBeNull();
    expect(decoded?.dead).toBeUndefined();
    expect(decoded && restoredDeadState(decoded, 'survival')).toBe(true);
    const alive = decodeSave(encodeSave(snapshotWith({ health: 5 })));
    expect(alive && restoredDeadState(alive, 'survival')).toBe(false);
  });

  test('tampering with the dead field breaks the checksum', () => {
    const encoded = encodeSave(snapshotWith({ health: 0, dead: true }));
    const tampered = encoded.replace('"dead":true', '"dead":false');
    expect(tampered).not.toBe(encoded);
    expect(decodeSave(tampered)).toBeNull();
    const stripped = encoded.replace('"dead":true,', '');
    expect(decodeSave(stripped)).toBeNull();
  });
});
