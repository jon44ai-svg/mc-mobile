import { expect, test } from 'vitest';

import type { ISolidityProbe, Vec2 } from '../src/domain/contracts';
import { Player, type PlayerConfig } from '../src/domain/player';

const CFG: PlayerConfig = Object.freeze({
  width: 0.6,
  height: 1.8,
  eye: 1.62,
  speed: 4.5,
  jump: 8.2,
  gravity: 24,
});

const floorOnly: ISolidityProbe = (_x, y, _z) => y < 0;
const wallAtX2: ISolidityProbe = (x, y, _z) => y < 0 || x >= 2;

function run(player: Player, seconds: number, move: Vec2 = { x: 0, z: 0 }, jump = false): void {
  const dt = 1 / 60;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) player.update(dt, move, jump);
}

test('falls and lands on the floor without sinking', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 0.5, y: 3, z: 0.5 };
  run(p, 2);
  expect(p.onGround).toBe(true);
  expect(p.pos.y, `y=${p.pos.y} rests on the surface`).toBeGreaterThanOrEqual(0);
  expect(p.pos.y, `y=${p.pos.y} rests on the surface`).toBeLessThan(0.5);
});

test('never tunnels through the floor at high fall speed', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 0.5, y: 20, z: 0.5 };
  let minY = Infinity;
  const dt = 1 / 30;
  for (let i = 0; i < 300; i++) {
    p.update(dt, { x: 0, z: 0 }, false);
    minY = Math.min(minY, p.pos.y);
  }
  expect(minY, `lowest y=${minY} never below floor`).toBeGreaterThanOrEqual(-0.001);
});

test('a wall stops horizontal movement', () => {
  const p = new Player(CFG, wallAtX2);
  p.pos = { x: 0.5, y: 0, z: 0.5 };
  p.yaw = 0;
  run(p, 1.5, { x: 1, z: 0 }); // strafe +x
  expect(p.pos.x, `blocked before the wall (x=${p.pos.x})`).toBeLessThan(2);
  expect(p.pos.x, `actually moved toward it (x=${p.pos.x})`).toBeGreaterThan(1.2);
});

test('jump only fires when grounded and lifts the player', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 0.5, y: 0, z: 0.5 };
  p.onGround = true;
  run(p, 0.1, { x: 0, z: 0 }, true);
  expect(p.pos.y, 'player left the ground').toBeGreaterThan(0.1);
  expect(p.onGround).toBe(false);
});

test('overlapsBlock catches the player body, not distant cells', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 5.5, y: 1, z: 5.5 };
  expect(p.overlapsBlock(5, 1, 5), 'feet voxel overlaps').toBe(true);
  expect(p.overlapsBlock(5, 0, 5), 'voxel below feet is not overlapped').toBe(false);
  expect(p.overlapsBlock(7, 1, 5), 'two cells away is clear').toBe(false);
  expect(p.overlapsBlock(5, 2, 5), 'head voxel overlaps').toBe(true);
});

test('eye position sits cfg.eye above the feet', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 1, y: 2, z: 3 };
  const eye = p.eyePosition;
  expect(eye.y).toBe(2 + CFG.eye);
  expect(eye.x).toBe(1);
  expect(eye.z).toBe(3);
});
