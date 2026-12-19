import { expect, test } from 'vitest';

import { CONFIG } from '../src/config/config';
import type { ISolidityProbe, Vec2 } from '../src/domain/contracts';
import { Player, type MoveOptions } from '../src/domain/player';
import { joystickVector } from '../src/presentation/touch-types';

/**
 * Movement feel (v0.4.2 stream D): auto-step must glide the camera
 * eye instead of snapping it 1.01 blocks in one frame, slopes must
 * not oscillate, walls/jump/swim/fly must be unaffected, and the
 * joystick + acceleration curve must give walk-to-run control.
 */

const DT = 1 / 60;
/** Staircase rising east: tread top at y = floor(x) for x >= 0. */
const stairs: ISolidityProbe = (x, y) => y < Math.max(0, Math.floor(x));
const flat: ISolidityProbe = (_x, y) => y < 0;
/** Single step at x >= 2 (top y=1), flat before and after. */
const oneStep: ISolidityProbe = (x, y) => y < (x >= 2 ? 1 : 0);
const twoBlockWall: ISolidityProbe = (x, y) => y < 0 || (x >= 2 && y < 2);

interface Trace {
  readonly eyeY: number[];
  readonly feetY: number[];
  readonly player: Player;
}

function trace(
  solid: ISolidityProbe,
  start: { x: number; y: number; z: number },
  move: Vec2,
  seconds: number,
  options: MoveOptions = {},
  jump = false,
): Trace {
  const player = new Player(CONFIG.player, solid);
  player.pos = { ...start };
  player.yaw = -Math.PI / 2; // forward (+z input) faces +x
  const eyeY: number[] = [player.eyePosition.y];
  const feetY: number[] = [player.pos.y];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    player.update(DT, move, jump, options);
    eyeY.push(player.eyePosition.y);
    feetY.push(player.pos.y);
  }
  return { eyeY, feetY, player };
}

function maxFrameDelta(values: number[]): number {
  let max = 0;
  let previous: number | undefined;
  for (const value of values) {
    if (previous !== undefined) max = Math.max(max, Math.abs(value - previous));
    previous = value;
  }
  return max;
}

function expectMonotonic(values: number[], direction: 'rising' | 'falling'): void {
  let worstViolation = 0;
  let previous: number | undefined;
  for (const value of values) {
    if (previous !== undefined) {
      const violation = direction === 'rising' ? previous - value : value - previous;
      worstViolation = Math.max(worstViolation, violation);
    }
    previous = value;
  }
  expect(worstViolation).toBeLessThanOrEqual(1e-9);
}

test('single 1-block step-up: eye glides, bounded per-frame delta, reaches the top', () => {
  const { eyeY, player } = trace(oneStep, { x: 0.5, y: 0, z: 0.5 }, { x: 0, z: 1 }, 2);
  expect(player.pos.y).toBeCloseTo(1, 1);
  // Was 1.01 blocks in a single frame before smoothing.
  expect(maxFrameDelta(eyeY)).toBeLessThan(0.13);
  // Eye settles exactly at feet + eye height on top of the step.
  expect(player.eyePosition.y).toBeCloseTo(player.pos.y + CONFIG.player.eye, 2);
  // Monotonic rise: no bounce back down.
  expectMonotonic(eyeY, 'rising');
});

test('walking up a slope: no hop oscillation, bounded eye delta', () => {
  const { eyeY, player } = trace(stairs, { x: -2.5, y: 0, z: 0.5 }, { x: 0, z: 1 }, 3);
  expect(player.pos.y).toBeGreaterThan(8);
  expect(maxFrameDelta(eyeY)).toBeLessThan(0.13);
  expectMonotonic(eyeY, 'rising');
});

test('sprinting up a slope: eye stays above the feet and bounded', () => {
  const { eyeY, feetY, player } = trace(stairs, { x: -2.5, y: 0, z: 0.5 }, { x: 0, z: 1 }, 2, { sprint: true });
  expect(player.pos.y).toBeGreaterThan(8);
  expect(maxFrameDelta(eyeY)).toBeLessThan(0.16);
  const minEyeClearance = Math.min(...eyeY.map((eye, i) => eye - (feetY[i] ?? eye)));
  expect(minEyeClearance).toBeGreaterThan(0);
});

test('walking down a slope: eye descent is capped, no plunge on landing', () => {
  const { eyeY, player } = trace(stairs, { x: 8.5, y: 8, z: 0.5 }, { x: 0, z: -1 }, 3);
  expect(player.pos.y).toBeLessThan(1);
  // Body fall speed reaches ~9.6 blocks/s (0.16/frame) unsmoothed.
  expect(maxFrameDelta(eyeY)).toBeLessThan(0.11);
  expectMonotonic(eyeY, 'falling');
});

test('a 2-block wall does not auto-step', () => {
  const { player } = trace(twoBlockWall, { x: 0.5, y: 0, z: 0.5 }, { x: 0, z: 1 }, 1.5);
  expect(player.pos.x).toBeLessThan(2);
  expect(player.pos.y).toBeCloseTo(0, 1);
});

test('deliberate jump is not smoothed: eye tracks feet + eye height', () => {
  const player = new Player(CONFIG.player, flat);
  player.pos = { x: 0.5, y: 0, z: 0.5 };
  player.onGround = true;
  let peakFeetY = 0;
  for (let i = 0; i < 60; i++) {
    player.update(DT, { x: 0, z: 0 }, i === 0);
    peakFeetY = Math.max(peakFeetY, player.pos.y);
    expect(player.eyePosition.y).toBeCloseTo(player.pos.y + CONFIG.player.eye, 6);
  }
  expect(peakFeetY).toBeGreaterThan(1);
});

test('flying into a step does not auto-step or offset the eye', () => {
  const { player } = trace(stairs, { x: 0.5, y: 0, z: 0.5 }, { x: 0, z: 1 }, 1, { fly: true });
  expect(player.pos.x).toBeLessThan(1); // blocked by the tread face
  expect(player.eyePosition.y).toBeCloseTo(player.pos.y + CONFIG.player.eye, 6);
});

test('swimming into a bank does not auto-step', () => {
  const { player } = trace(stairs, { x: 0.5, y: 0, z: 0.5 }, { x: 0, z: 1 }, 1, {
    inLiquid: true,
    liquidSurfaceY: 1,
  });
  expect(player.pos.x).toBeLessThan(1);
});

test('ground acceleration: starts smooth, reaches full speed, stops without snap', () => {
  const player = new Player(CONFIG.player, flat);
  player.pos = { x: 0.5, y: 0, z: 0.5 };
  player.yaw = -Math.PI / 2;
  player.update(DT, { x: 0, z: 1 }, false);
  const firstFrameSpeed = Math.hypot(player.vel.x, player.vel.z);
  expect(firstFrameSpeed).toBeGreaterThan(0);
  expect(firstFrameSpeed).toBeLessThan(CONFIG.player.speed * 0.5); // no instant full speed
  for (let i = 0; i < 60; i++) player.update(DT, { x: 0, z: 1 }, false);
  expect(Math.hypot(player.vel.x, player.vel.z)).toBeCloseTo(CONFIG.player.speed, 1);
  const stopX = player.pos.x;
  for (let i = 0; i < 60; i++) player.update(DT, { x: 0, z: 0 }, false);
  expect(Math.hypot(player.vel.x, player.vel.z)).toBeLessThan(0.05);
  expect(player.pos.x - stopX).toBeLessThan(0.6); // short glide, not a slide
});

test('direction reversal arcs instead of snapping velocity', () => {
  const player = new Player(CONFIG.player, flat);
  player.pos = { x: 0.5, y: 0, z: 0.5 };
  player.yaw = -Math.PI / 2;
  for (let i = 0; i < 60; i++) player.update(DT, { x: 0, z: 1 }, false);
  const beforeX = player.vel.x;
  player.update(DT, { x: 0, z: -1 }, false);
  expect(player.vel.x).toBeLessThan(beforeX);
  expect(player.vel.x).toBeGreaterThan(0); // still moving forward one frame after reversal
});

test('joystick curve: deadzone, creep, walk, run, sprint only near the rim', () => {
  const radius = 52;
  const deadzone = 0.12;
  const at = (fraction: number) => joystickVector(0, -radius * fraction, radius, deadzone).magnitude;
  expect(at(0.1)).toBe(0); // inside deadzone
  expect(at(0.25)).toBeGreaterThan(0);
  expect(at(0.25)).toBeLessThan(0.1); // small push creeps
  expect(at(0.5)).toBeGreaterThan(0.25);
  expect(at(0.5)).toBeLessThan(0.4); // half push walks, below linear
  expect(at(0.9)).toBeLessThan(0.92); // below sprint threshold
  expect(at(1)).toBe(1); // full push runs/sprints
  // Monotonic across the whole range.
  let previous = 0;
  for (let f = 0; f <= 1.001; f += 0.05) {
    const magnitude = at(Math.min(f, 1));
    expect(magnitude).toBeGreaterThanOrEqual(previous);
    previous = magnitude;
  }
});
