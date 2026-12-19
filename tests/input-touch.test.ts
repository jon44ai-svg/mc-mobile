import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { ActionHooks } from '../src/domain/contracts';
import { InputState } from '../src/presentation/input-state';
import {
  TouchControls,
  joystickVector,
  type JoystickElement,
  type TouchControlsOptions,
  type TouchEventLike,
  type TouchPointLike,
} from '../src/presentation/touch-controls';

class FakeLayer {
  readonly #listeners = new Map<string, Set<(e: TouchEventLike) => void>>();

  addEventListener(type: string, listener: (e: TouchEventLike) => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (e: TouchEventLike) => void): void {
    this.#listeners.get(type)?.delete(listener);
  }

  listenerCount(): number {
    let n = 0;
    for (const set of this.#listeners.values()) n += set.size;
    return n;
  }

  dispatch(type: string, changed: TouchPointLike[], total = changed.length, timeStamp?: number): void {
    const e: TouchEventLike = {
      changedTouches: changed,
      touches: { length: total },
      ...(timeStamp !== undefined ? { timeStamp } : {}),
      preventDefault: () => undefined,
    };
    for (const fn of this.#listeners.get(type) ?? []) fn(e);
  }
}

function fakeElement(): JoystickElement {
  return { style: { display: '', left: '', top: '', transform: '' } };
}

interface Harness {
  layer: FakeLayer;
  state: InputState;
  calls: string[];
  controls: TouchControls;
  base: JoystickElement;
  knob: JoystickElement;
}

function harness(options: TouchControlsOptions = {}): Harness {
  const layer = new FakeLayer();
  const state = new InputState();
  const calls: string[] = [];
  const actions: ActionHooks = {
    breakBlock: () => calls.push('breakBlock'),
    placeBlock: () => calls.push('placeBlock'),
    setBreakHeld: (held) => calls.push(`setBreakHeld:${held}`),
    setPlaceHeld: (held) => calls.push(`setPlaceHeld:${held}`),
    selectSlot: (i) => calls.push(`selectSlot:${i}`),
    cycleSlot: (d) => calls.push(`cycleSlot:${d}`),
    attack: () => calls.push('attack'),
  };
  const base = fakeElement();
  const knob = fakeElement();
  const controls = new TouchControls(
    layer,
    state,
    actions,
    { breakDelay: 350, tapTime: 220, tapMove: 12, lookSens: 0.004 },
    { viewportWidth: () => 400, devicePixelRatio: () => 3, joystickBase: base, joystickKnob: knob, ...options },
  );
  return { layer, state, calls, controls, base, knob };
}

const touch = (identifier: number, clientX: number, clientY: number): TouchPointLike => ({
  identifier,
  clientX,
  clientY,
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('joystickVector: deadzone, rescale, clamp, direction', () => {
  expect(joystickVector(3, 0, 52, 0.12)).toEqual({ x: 0, z: 0, magnitude: 0 }); // inside deadzone
  const half = joystickVector(26, 0, 52, 0.12);
  // Response curve: half deflection maps below the linear rescale,
  // giving fine walk control; full deflection still reaches 1.
  expect(half.x).toBeCloseTo(((0.5 - 0.12) / 0.88) ** 1.4);
  expect(half.x).toBeLessThan((0.5 - 0.12) / 0.88);
  expect(half.z).toBe(0);
  expect(joystickVector(52, 0, 52, 0.12)).toEqual({ x: 1, z: 0, magnitude: 1 });
  const diag = joystickVector(52, -52, 52, 0.12); // up-right, beyond radius
  expect(diag.magnitude).toBe(1);
  expect(diag.x).toBeCloseTo(Math.SQRT1_2);
  expect(diag.z).toBeCloseTo(Math.SQRT1_2); // knob up = forward
  expect(joystickVector(0, 52, 52, 0.12).z).toBe(-1); // knob down = backward
});

test('floating joystick: deadzone creep is zero, full tilt sprints, release only clears touch', () => {
  const h = harness();
  h.state.source('desktop').move.z = 1; // W held on a hybrid device
  h.layer.dispatch('touchstart', [touch(1, 100, 300)]);
  expect(h.base.style.display).toBe('block');
  expect(h.base.style.left).toBe('36px');

  h.layer.dispatch('touchmove', [touch(1, 103, 300)]); // 3px: inside deadzone
  expect(h.state.source('touch').move).toEqual({ x: 0, z: 0 });

  h.layer.dispatch('touchmove', [touch(1, 100, 248)]); // full tilt up
  expect(h.state.source('touch').move).toEqual({ x: 0, z: 1 });
  expect(h.state.sprintHeld).toBe(true);

  h.layer.dispatch('touchend', [touch(1, 100, 248)]);
  expect(h.base.style.display).toBe('none');
  expect(h.state.sprintHeld).toBe(false);
  expect(h.state.move).toEqual({ x: 0, z: 1 }); // keyboard movement survives
  h.controls.dispose();
});

test('second touch in joystick zone is ignored, not reinterpreted as look', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 100, 300)], 1);
  h.layer.dispatch('touchstart', [touch(2, 120, 300)], 2);
  h.layer.dispatch('touchmove', [touch(2, 170, 300)], 2);
  expect(h.state.consumeLook()).toEqual({ dx: 0, dy: 0 });
  expect(h.state.source('touch').move).toEqual({ x: 0, z: 0 });
  h.layer.dispatch('touchmove', [touch(1, 152, 300)], 2); // first finger still drives
  expect(h.state.source('touch').move.x).toBe(1);
  h.controls.dispose();
});

test('leftHanded mirrors the joystick zone to the right side', () => {
  const h = harness({ settings: () => ({ sensitivity: 1, invertY: false, leftHanded: true }) });
  h.layer.dispatch('touchstart', [touch(1, 350, 300)]); // right 45% of 400
  h.layer.dispatch('touchmove', [touch(1, 350, 248)]);
  expect(h.state.source('touch').move).toEqual({ x: 0, z: 1 });
  h.controls.dispose();
});

test('tap released before break engages places (no tap/break dead zone)', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  vi.advanceTimersByTime(100);
  h.layer.dispatch('touchend', [touch(1, 302, 201)]);
  expect(h.calls).toEqual(['placeBlock']);

  // Regression (Jo: "placing blocks doesn't work"): a natural ~300ms tap
  // used to fall between tapTime (220) and breakDelay (350) and do nothing.
  h.layer.dispatch('touchstart', [touch(2, 300, 200)]);
  vi.advanceTimersByTime(300);
  h.layer.dispatch('touchend', [touch(2, 300, 200)]);
  expect(h.calls).toEqual(['placeBlock', 'placeBlock']);

  // Held past breakDelay: breaks, and release does not also place.
  h.layer.dispatch('touchstart', [touch(3, 300, 200)]);
  vi.advanceTimersByTime(350);
  h.layer.dispatch('touchend', [touch(3, 300, 200)]);
  expect(h.calls).toEqual(['placeBlock', 'placeBlock', 'setBreakHeld:true', 'setBreakHeld:false']);
  h.controls.dispose();
});

test('jank-delayed touchend still places when the physical tap was quick (event timestamps)', () => {
  const h = harness();
  // Physical tap 1000 -> 1300 (300ms), but the touchend handler only runs
  // after the 350ms break timer already engaged on a busy main thread.
  h.layer.dispatch('touchstart', [touch(1, 300, 200)], 1, 1000);
  vi.advanceTimersByTime(400);
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.layer.dispatch('touchend', [touch(1, 300, 200)], 1, 1300);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false', 'placeBlock']);
  h.controls.dispose();
});

test('quick tap in the joystick zone places; joystick drag still moves and does not place', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 100, 300)]); // left 45% of 400
  vi.advanceTimersByTime(150);
  h.layer.dispatch('touchend', [touch(1, 101, 301)]);
  expect(h.calls).toEqual(['placeBlock']);

  h.layer.dispatch('touchstart', [touch(2, 100, 300)]);
  h.layer.dispatch('touchmove', [touch(2, 100, 248)]); // full tilt up
  expect(h.state.source('touch').move).toEqual({ x: 0, z: 1 });
  vi.advanceTimersByTime(100);
  h.layer.dispatch('touchend', [touch(2, 100, 248)]);
  expect(h.calls).toEqual(['placeBlock']); // drag release does not place
  h.controls.dispose();
});

test('touchcancel is cleanup only and NEVER places (B07)', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  vi.advanceTimersByTime(100); // would be a tap if it ended normally
  h.layer.dispatch('touchcancel', [touch(1, 300, 200)]);
  expect(h.calls).toEqual([]);

  // Cancel during an engaged break hold releases it, still no place.
  h.layer.dispatch('touchstart', [touch(2, 300, 200)]);
  vi.advanceTimersByTime(350);
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.layer.dispatch('touchcancel', [touch(2, 300, 200)]);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.controls.dispose();
});

test('hold engages break after delay; release ends it without placing', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  vi.advanceTimersByTime(349);
  expect(h.calls).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.layer.dispatch('touchend', [touch(1, 300, 200)]);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.controls.dispose();
});

test('drag beyond threshold cancels pending and engaged break holds (B10)', () => {
  const h = harness();
  // Drag before the delay: break never engages.
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  vi.advanceTimersByTime(100);
  h.layer.dispatch('touchmove', [touch(1, 330, 200)]); // 30px > 12px threshold at DPR 3
  vi.advanceTimersByTime(1000);
  expect(h.calls).toEqual([]);
  h.layer.dispatch('touchend', [touch(1, 330, 200)]);
  expect(h.calls).toEqual([]); // dragged release does not place

  // Drag after engagement: hold released immediately, no place on release.
  h.layer.dispatch('touchstart', [touch(2, 300, 200)]);
  vi.advanceTimersByTime(350);
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.layer.dispatch('touchmove', [touch(2, 305, 200)]); // jitter within threshold: hold continues
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.layer.dispatch('touchmove', [touch(2, 330, 200)]);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.layer.dispatch('touchend', [touch(2, 330, 200)]);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.controls.dispose();
});

test('tap threshold is DPR-scaled (B11)', () => {
  const h = harness({ devicePixelRatio: () => 1 }); // threshold clamps to 20 CSS px
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  h.layer.dispatch('touchmove', [touch(1, 319, 200)]); // 19px: still a tap at DPR 1
  vi.advanceTimersByTime(50);
  h.layer.dispatch('touchend', [touch(1, 319, 200)]);
  expect(h.calls).toEqual(['placeBlock']);

  h.layer.dispatch('touchstart', [touch(2, 300, 200)]);
  h.layer.dispatch('touchmove', [touch(2, 321, 200)]); // 21px: drag
  vi.advanceTimersByTime(50);
  h.layer.dispatch('touchend', [touch(2, 321, 200)]);
  expect(h.calls).toEqual(['placeBlock']);
  h.controls.dispose();
});

test('look drag applies sensitivity and invertY', () => {
  const h = harness({ settings: () => ({ sensitivity: 2, invertY: true, leftHanded: false }) });
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  h.layer.dispatch('touchmove', [touch(1, 310, 220)]);
  const look = h.state.consumeLook();
  expect(look.dx).toBeCloseTo(10 * 0.004 * 2);
  expect(look.dy).toBeCloseTo(-20 * 0.004 * 2);
  h.controls.dispose();
});

test('pinch guard: second look touch cancels gesture, blocks look until all lift', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 300, 200)], 1);
  vi.advanceTimersByTime(350);
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.layer.dispatch('touchstart', [touch(2, 340, 200)], 2); // pinch begins
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.layer.dispatch('touchmove', [touch(1, 280, 200), touch(2, 360, 200)], 2);
  expect(h.state.consumeLook()).toEqual({ dx: 0, dy: 0 });
  h.layer.dispatch('touchend', [touch(1, 280, 200)], 1);
  h.layer.dispatch('touchend', [touch(2, 360, 200)], 0);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']); // no place from pinch

  // Look works again after every pinch finger lifted.
  h.layer.dispatch('touchstart', [touch(3, 300, 200)], 1);
  vi.advanceTimersByTime(50);
  h.layer.dispatch('touchend', [touch(3, 300, 200)], 0);
  expect(h.calls).toContain('placeBlock');
  h.controls.dispose();
});

test('joystick + look simultaneously (core scheme) keeps working', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 100, 300)], 1);
  h.layer.dispatch('touchstart', [touch(2, 300, 200)], 2);
  h.layer.dispatch('touchmove', [touch(1, 100, 248), touch(2, 320, 200)], 2);
  expect(h.state.source('touch').move).toEqual({ x: 0, z: 1 });
  expect(h.state.consumeLook().dx).toBeCloseTo(20 * 0.004);
  h.controls.dispose();
});

test('dispose removes listeners, clears timers and held break', () => {
  const h = harness();
  h.layer.dispatch('touchstart', [touch(1, 300, 200)]);
  vi.advanceTimersByTime(350);
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.controls.dispose();
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  expect(h.layer.listenerCount()).toBe(0);
  h.layer.dispatch('touchstart', [touch(2, 300, 200)]);
  vi.advanceTimersByTime(1000);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.controls.dispose(); // idempotent
});
