import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { liquidSurfaceY } from '../src/application/aiming';
import {
  buildMobHealthInputs,
  pruneMobDamage,
  recordMobDamage,
  type MobDamageById,
} from '../src/application/mob-health-input';
import { BLOCK } from '../src/config/blocks';
import { MOB_HEALTH_BAR_VISIBLE_MS } from '../src/config/health';
import { SWIM } from '../src/config/swim';
import { MobSystem } from '../src/domain/entities';
import { Sky } from '../src/infrastructure/render/sky';

/** Glue the fd-health/fd-swim streams left for integration wiring. */

describe('mob health bar wiring', () => {
  it('projects the mob head, marks aimed, carries last-hit record', () => {
    const mobs = new MobSystem({ seed: 7 });
    const pig = mobs.spawn('pig', { x: 0, y: 0, z: -5 });
    const zombie = mobs.spawn('zombie', { x: 0, y: 0, z: 5 }); // behind
    const records: MobDamageById = new Map();
    recordMobDamage(records, { mobId: pig.id, amount: 4, nowMs: 1000 });
    const inputs = buildMobHealthInputs({
      mobs: mobs.all(),
      aimedMobId: pig.id,
      damageById: records,
      view: { eye: { x: 0, y: 1.62, z: 0 }, yaw: 0, pitch: 0, fovRad: Math.PI / 2, aspect: 0.5 },
      playerPos: { x: 0, y: 0, z: 0 },
    });
    const pigInput = inputs.find((input) => input.id === pig.id);
    expect(pigInput?.aimed).toBe(true);
    expect(pigInput?.screenX).toBeCloseTo(0.5);
    expect(pigInput?.lastDamagedAtMs).toBe(1000);
    expect(pigInput?.lastDamageAmount).toBe(4);
    expect(pigInput?.distanceBlocks).toBeGreaterThan(5);
    const zombieInput = inputs.find((input) => input.id === zombie.id);
    expect(zombieInput?.screenX).toBeNull(); // behind camera: stacked fallback
    expect(zombieInput?.lastDamagedAtMs).toBeNull();
  });

  it('record ignores non-positive damage; prune drops dead/stale records', () => {
    const records: MobDamageById = new Map();
    recordMobDamage(records, { mobId: 1, amount: 0, nowMs: 100 });
    recordMobDamage(records, { mobId: 2, amount: 3, nowMs: 100 });
    recordMobDamage(records, { mobId: 3, amount: 3, nowMs: 100 });
    expect(records.has(1)).toBe(false);
    pruneMobDamage(records, new Set([2]), 100 + MOB_HEALTH_BAR_VISIBLE_MS);
    expect([...records.keys()]).toEqual([2]); // 3 despawned
    pruneMobDamage(records, new Set([2]), 101 + MOB_HEALTH_BAR_VISIBLE_MS);
    expect(records.size).toBe(0); // past the visibility window
  });
});

describe('swim wiring', () => {
  const waterColumn = {
    get: (_x: number, y: number, _z: number): number => (y >= 10 && y <= 12 ? BLOCK.water : 0),
  };

  it('liquidSurfaceY is the top of the contiguous water column', () => {
    expect(liquidSurfaceY(waterColumn, { x: 0.5, y: 10.2, z: 0.5 })).toBe(13);
    expect(liquidSurfaceY(waterColumn, { x: 0.5, y: 12.9, z: 0.5 })).toBe(13);
    // Feet in an air pocket, eye submerged: still finds the surface.
    expect(liquidSurfaceY(waterColumn, { x: 0.5, y: 9.5, z: 0.5 })).toBe(13);
    expect(liquidSurfaceY(waterColumn, { x: 0.5, y: 20, z: 0.5 })).toBeNull();
    expect(liquidSurfaceY(null, { x: 0, y: 10, z: 0 })).toBeNull();
  });

  it('sky fog lerps to the swim constants underwater and back', () => {
    const scene = new THREE.Scene();
    const sky = new Sky(scene);
    const fog = scene.fog;
    if (!(fog instanceof THREE.Fog)) throw new Error('sky installs linear fog');
    sky.setUnderwaterFactor(1);
    sky.update(0.5, { x: 0, y: 20, z: 0 });
    expect(fog.near).toBeCloseTo(SWIM.underwaterFogNearBlocks);
    expect(fog.far).toBeCloseTo(SWIM.underwaterFogFarBlocks);
    expect(fog.color.getHex()).toBe(SWIM.underwaterFogColor);
    sky.setUnderwaterFactor(0);
    sky.update(0.5, { x: 0, y: 20, z: 0 });
    expect(fog.far).toBe(95);
    sky.dispose();
  });
});
