import { expect, test } from 'vitest';

import { MobSystem, type MobKind } from '../src/domain/entities';
import { MobRenderer } from '../src/infrastructure/render/mob-renderer';

const KINDS: readonly MobKind[] = ['pig', 'sheep', 'bunny', 'chicken', 'zombie', 'skeleton'];

test('sync builds one pooled group per mob for every kind', () => {
  const system = new MobSystem();
  const mobs = KINDS.map((kind, i) => system.spawn(kind, { x: i * 2, y: 0, z: 0 }));
  const renderer = new MobRenderer();
  renderer.sync(mobs);
  expect(renderer.size).toBe(KINDS.length);
  expect(renderer.group.children.length).toBe(KINDS.length);
  for (const [i, child] of renderer.group.children.entries()) {
    expect(child.position.x).toBe(i * 2);
    // Torso + legs (+ arms): every rig has multiple box parts.
    expect(child.children.length).toBeGreaterThan(1);
  }
  renderer.dispose();
});

test('sync follows mob position/yaw and removes vanished mobs', () => {
  const system = new MobSystem();
  const pig = system.spawn('pig', { x: 1, y: 2, z: 3 });
  pig.faceYaw(0.5);
  const renderer = new MobRenderer();
  renderer.sync([pig]);
  const rig = renderer.group.children[0];
  expect(rig?.position.toArray()).toEqual([1, 2, 3]);
  expect(rig?.rotation.y).toBeCloseTo(0.5 + Math.PI);

  pig.pos.x = 9;
  renderer.sync([pig]);
  expect(renderer.group.children[0]?.position.x).toBe(9);

  renderer.sync([]);
  expect(renderer.size).toBe(0);
  expect(renderer.group.children.length).toBe(0);

  // Pooled rig is reused for the next pig rather than rebuilt.
  const pig2 = system.spawn('pig', { x: 0, y: 0, z: 0 });
  renderer.sync([pig2]);
  expect(renderer.group.children[0]).toBe(rig);
  renderer.dispose();
});

test('legs swing while the mob moves', () => {
  const system = new MobSystem();
  const sheep = system.spawn('sheep', { x: 0, y: 0, z: 0 });
  sheep.body.state.onGround = true;
  sheep.body.vel.x = 2.2;
  const renderer = new MobRenderer();
  for (let i = 0; i < 30; i++) renderer.sync([sheep], 1 / 60);
  const rig = renderer.group.children[0];
  const legRotations = (rig?.children ?? []).slice(1).map((leg) => leg.rotation.x);
  expect(legRotations.length).toBe(4);
  expect(legRotations.some((r) => Math.abs(r) > 0.1)).toBe(true);
  renderer.dispose();
});

test('dispose clears the group and makes sync a no-op', () => {
  const system = new MobSystem();
  const zombie = system.spawn('zombie', { x: 0, y: 0, z: 0 });
  const renderer = new MobRenderer();
  renderer.sync([zombie]);
  renderer.dispose();
  expect(renderer.group.children.length).toBe(0);
  renderer.sync([zombie]);
  expect(renderer.size).toBe(0);
  renderer.dispose(); // idempotent
});
