import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../src/domain/player.js';

const CFG = Object.freeze({
  width: 0.6, height: 1.8, eye: 1.62, speed: 4.5, jump: 8.2, gravity: 24,
});

const floorOnly = (x, y, z) => y < 0;

function run(player, seconds, move = { x: 0, z: 0 }, jump = false) {
  const dt = 1 / 60;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) player.update(dt, move, jump);
}

test('falls and lands on the floor without sinking', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 0.5, y: 3, z: 0.5 };
  run(p, 2);
  assert.equal(p.onGround, true);
  assert.ok(p.pos.y >= 0 && p.pos.y < 0.5, `y=${p.pos.y} rests on the surface`);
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
  assert.ok(minY >= -0.001, `lowest y=${minY} never below floor`);
});

test('a wall stops horizontal movement', () => {
  const wallAtX2 = (x, y, z) => y < 0 || x >= 2;
  const p = new Player(CFG, wallAtX2);
  p.pos = { x: 0.5, y: 0, z: 0.5 };
  p.yaw = 0;
  run(p, 1.5, { x: 1, z: 0 }); // strafe +x
  assert.ok(p.pos.x < 2, `blocked before the wall (x=${p.pos.x})`);
  assert.ok(p.pos.x > 1.2, `actually moved toward it (x=${p.pos.x})`);
});

test('jump only fires when grounded and lifts the player', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 0.5, y: 0, z: 0.5 };
  p.onGround = true;
  run(p, 0.1, { x: 0, z: 0 }, true);
  assert.ok(p.pos.y > 0.1, 'player left the ground');
  assert.equal(p.onGround, false);
});

test('overlapsBlock catches the player body, not distant cells', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 5.5, y: 1, z: 5.5 };
  assert.equal(p.overlapsBlock(5, 1, 5), true, 'feet voxel overlaps');
  assert.equal(p.overlapsBlock(5, 0, 5), false, 'voxel below feet is not overlapped');
  assert.equal(p.overlapsBlock(7, 1, 5), false, 'two cells away is clear');
  assert.equal(p.overlapsBlock(5, 2, 5), true, 'head voxel overlaps');
});

test('eye position sits cfg.eye above the feet', () => {
  const p = new Player(CFG, floorOnly);
  p.pos = { x: 1, y: 2, z: 3 };
  const eye = p.eyePosition;
  assert.equal(eye.y, 2 + CFG.eye);
  assert.equal(eye.x, 1);
  assert.equal(eye.z, 3);
});
