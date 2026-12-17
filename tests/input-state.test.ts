import { expect, test } from 'vitest';

import { InputState } from '../src/presentation/input-state';

test('per-source merge: releasing one source never zeroes another', () => {
  const s = new InputState();
  s.source('desktop').move.z = 1;
  s.source('desktop').jumpHeld = true;
  s.source('touch').move.x = 0.5;
  s.source('hud').jumpHeld = true;

  // Joystick release: touch slice cleared, keyboard movement + jump survive.
  s.reset('touch');
  expect(s.move).toEqual({ x: 0, z: 1 });
  expect(s.jumpHeld).toBe(true);

  // Space release: HUD-held jump survives.
  s.source('desktop').jumpHeld = false;
  expect(s.jumpHeld).toBe(true);
  s.source('hud').jumpHeld = false;
  expect(s.jumpHeld).toBe(false);
});

test('merged move is dominant-source with magnitude clamped to 1', () => {
  const s = new InputState();
  s.source('desktop').move = { x: 1, z: 1 }; // magnitude sqrt(2), clamped
  const m = s.move;
  expect(Math.hypot(m.x, m.z)).toBeCloseTo(1);
  expect(m.x).toBeCloseTo(Math.SQRT1_2);

  // Analog touch magnitude is preserved when it is the only/dominant source.
  s.reset('desktop');
  s.source('touch').move = { x: 0.3, z: 0.4 };
  expect(s.move).toEqual({ x: 0.3, z: 0.4 });

  // Tie-break: touch wins over desktop at equal magnitude.
  s.source('desktop').move = { x: -0.5, z: 0 };
  s.source('touch').move = { x: 0.5, z: 0 };
  expect(s.move).toEqual({ x: 0.5, z: 0 });
});

test('booleans OR across sources; down/sprint included', () => {
  const s = new InputState();
  s.source('touch').sprintHeld = true;
  s.source('hud').downHeld = true;
  expect(s.sprintHeld).toBe(true);
  expect(s.downHeld).toBe(true);
  expect(s.jumpHeld).toBe(false);
  s.reset('touch');
  expect(s.sprintHeld).toBe(false);
  expect(s.downHeld).toBe(true);
});

test('look accumulates across sources and consumes once', () => {
  const s = new InputState();
  s.addLook(0.1, -0.2);
  s.addLook(0.3, 0.05);
  const look = s.consumeLook();
  expect(look.dx).toBeCloseTo(0.4);
  expect(look.dy).toBeCloseTo(-0.15);
  expect(s.consumeLook()).toEqual({ dx: 0, dy: 0 });
});

test('reset() / resetAll() clear every slice and pending look', () => {
  const s = new InputState();
  s.source('touch').move.x = 1;
  s.source('desktop').jumpHeld = true;
  s.source('hud').sprintHeld = true;
  s.addLook(1, 1);
  s.resetAll();
  expect(s.move).toEqual({ x: 0, z: 0 });
  expect(s.jumpHeld).toBe(false);
  expect(s.sprintHeld).toBe(false);
  expect(s.consumeLook()).toEqual({ dx: 0, dy: 0 });

  s.source('desktop').move.z = 1;
  s.reset();
  expect(s.move).toEqual({ x: 0, z: 0 });
});

test('legacy merged-field assignment writes only the hud slice', () => {
  const s = new InputState();
  s.source('desktop').jumpHeld = true;
  s.jumpHeld = false; // old DOM HUD release must not cancel Space
  expect(s.jumpHeld).toBe(true);
  s.jumpHeld = true;
  s.source('desktop').jumpHeld = false;
  expect(s.jumpHeld).toBe(true);
  expect(s.source('hud').jumpHeld).toBe(true);
});
