import { describe, expect, it } from 'vitest';

import { buildHud, type HudMobInput, type HudSnapshotInput } from '../src/application/hud-builder';
import { GAME_MODE_POLICY, type GameMode } from '../src/config/game-mode';
import { emptyArmorSet } from '../src/domain/combat';
import { Inventory } from '../src/domain/inventory';
import { ObjectiveTracker } from '../src/domain/objectives';

function hudInput(mode: GameMode, extra: Partial<HudSnapshotInput> = {}): HudSnapshotInput {
  return {
    policy: GAME_MODE_POLICY[mode],
    selectedSlot: 0,
    hotbar: [null, null, null, null, null, null, null, null, null],
    inventory: new Inventory(),
    health: 13,
    hunger: 17.5,
    fps: 60,
    backend: 'webgpu',
    playerPos: { x: 0, y: 64, z: 0 },
    yaw: 0,
    timeOfDay: 0.3,
    target: null,
    crackProgress: 0,
    isFlying: false,
    isPaused: false,
    isDead: false,
    hasSaveFailed: false,
    objectives: new ObjectiveTracker(),
    panel: null,
    armor: emptyArmorSet(),
    bowDrawStart: null,
    keepInventory: false,
    now: 10_000,
    ...extra,
  };
}

const mob = (extra: Partial<HudMobInput>): HudMobInput => ({
  id: 1,
  kind: 'zombie',
  health: 14,
  maxHealth: 20,
  hostile: true,
  aimed: false,
  screenX: 0.5,
  screenY: 0.4,
  distanceBlocks: 5,
  lastDamagedAtMs: null,
  lastDamageAmount: null,
  ...extra,
});

describe('hud builder health exposure', () => {
  it('defaults: maxes present, no damage/death/mobs pre-wiring', () => {
    const hud = buildHud(hudInput('survival'));
    expect(hud.maxHealth).toBe(20);
    expect(hud.maxHunger).toBe(20);
    expect(hud.lastDamage).toBeNull();
    expect(hud.deathCause).toBeNull();
    expect(hud.mobHealth).toEqual([]);
  });

  it('derives damage bearing from source pos + yaw; directionless stays null', () => {
    const fromRight = buildHud(
      hudInput('survival', {
        lastDamage: { amount: 3, cause: 'zombie', sourcePos: { x: 4, y: 64, z: 0 }, atMs: 9_900 },
      }),
    );
    expect(fromRight.lastDamage?.directionRad).toBeCloseTo(Math.PI / 2);
    const fall = buildHud(
      hudInput('survival', { lastDamage: { amount: 5, cause: 'fall', sourcePos: null, atMs: 9_900 } }),
    );
    expect(fall.lastDamage).toMatchObject({ amount: 5, cause: 'fall', directionRad: null });
  });

  it('creative exemption: no damage flash data (takesDamage false)', () => {
    const hud = buildHud(
      hudInput('creative', {
        lastDamage: { amount: 3, cause: 'zombie', sourcePos: { x: 4, y: 64, z: 0 }, atMs: 9_900 },
      }),
    );
    expect(hud.lastDamage).toBeNull();
    expect(GAME_MODE_POLICY.creative.showVitals).toBe(false);
  });

  it('death cause only while dead', () => {
    expect(buildHud(hudInput('survival', { deathCause: 'lava' })).deathCause).toBeNull();
    expect(buildHud(hudInput('survival', { isDead: true, deathCause: 'lava' })).deathCause).toBe('lava');
  });

  it('mob bars: aimed or recently damaged only, nearest first, named', () => {
    const hud = buildHud(
      hudInput('survival', {
        mobs: [
          mob({ id: 1, kind: 'pig', hostile: false, distanceBlocks: 3 }),
          mob({ id: 2, aimed: true, distanceBlocks: 8 }),
          mob({ id: 3, kind: 'skeleton', lastDamagedAtMs: 9_000, lastDamageAmount: 4, distanceBlocks: 6 }),
          mob({ id: 4, health: 0, aimed: true, distanceBlocks: 1 }),
          mob({ id: 5, lastDamagedAtMs: 1_000, distanceBlocks: 2 }),
        ],
      }),
    );
    expect(hud.mobHealth?.map((entry) => entry.id)).toEqual([3, 2]);
    expect(hud.mobHealth?.[0]).toMatchObject({ name: 'Skeleton', lastDamageAmount: 4 });
  });

  it('mob bars still show in creative (aim feedback, not vitals clutter)', () => {
    const hud = buildHud(hudInput('creative', { mobs: [mob({ aimed: true })] }));
    expect(hud.mobHealth).toHaveLength(1);
  });
});
