import { expect, test, vi } from 'vitest';

import type { ActionHooks } from '../src/domain/contracts';
import {
  DesktopControls,
  type DesktopControlsOptions,
  type DesktopDocument,
  type DesktopEventLike,
  type DesktopLayer,
} from '../src/presentation/desktop-controls';
import { InputState } from '../src/presentation/input-state';

class FakeTarget {
  readonly #listeners = new Map<string, Set<(e: DesktopEventLike) => void>>();

  addEventListener(type: string, listener: (e: DesktopEventLike) => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (e: DesktopEventLike) => void): void {
    this.#listeners.get(type)?.delete(listener);
  }

  listenerCount(): number {
    let n = 0;
    for (const set of this.#listeners.values()) n += set.size;
    return n;
  }

  dispatch(type: string, partial: Partial<DesktopEventLike> = {}): { prevented: boolean } {
    let prevented = false;
    const e: DesktopEventLike = {
      ...partial,
      preventDefault: () => {
        prevented = true;
      },
    };
    for (const fn of this.#listeners.get(type) ?? []) fn(e);
    return { prevented };
  }
}

class FakeLayer extends FakeTarget implements DesktopLayer {
  lockRequests = 0;
  lockResult: Promise<void> | void = undefined;

  requestPointerLock(): Promise<void> | void {
    this.lockRequests++;
    return this.lockResult;
  }
}

class FakeDocument extends FakeTarget implements DesktopDocument {
  pointerLockElement: unknown = null;
  hidden = false;
  exitCalls = 0;

  exitPointerLock(): void {
    this.exitCalls++;
    this.pointerLockElement = null;
  }
}

interface Harness {
  layer: FakeLayer;
  doc: FakeDocument;
  win: FakeTarget;
  state: InputState;
  calls: string[];
  controls: DesktopControls;
  lock(): void;
  unlock(): void;
}

function harness(options: DesktopControlsOptions = {}): Harness {
  const layer = new FakeLayer();
  const doc = new FakeDocument();
  const win = new FakeTarget();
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
  const controls = new DesktopControls(
    layer,
    state,
    actions,
    { lookSens: 0.002 },
    {
      document: doc,
      window: win,
      onPause: () => calls.push('onPause'),
      onToggleFly: () => calls.push('onToggleFly'),
      onInventory: () => calls.push('onInventory'),
      ...options,
    },
  );
  return {
    layer,
    doc,
    win,
    state,
    calls,
    controls,
    lock: () => {
      doc.pointerLockElement = layer;
      doc.dispatch('pointerlockchange');
    },
    unlock: () => {
      doc.pointerLockElement = null;
      doc.dispatch('pointerlockchange');
    },
  };
}

test('WASD/arrows move without double-counting; Space/Shift/Ctrl map to slice', () => {
  const h = harness();
  h.doc.dispatch('keydown', { code: 'KeyW' });
  h.doc.dispatch('keydown', { code: 'ArrowUp' });
  expect(h.state.move).toEqual({ x: 0, z: 1 }); // not z=2
  h.doc.dispatch('keyup', { code: 'KeyW' });
  expect(h.state.move).toEqual({ x: 0, z: 1 }); // ArrowUp still held
  h.doc.dispatch('keydown', { code: 'KeyD' });
  h.doc.dispatch('keydown', { code: 'Space' });
  h.doc.dispatch('keydown', { code: 'ShiftLeft' });
  expect(h.state.source('desktop').move).toEqual({ x: 1, z: 1 });
  expect(h.state.jumpHeld).toBe(true);
  expect(h.state.sprintHeld).toBe(true);
  expect(h.state.downHeld).toBe(true); // Shift doubles as fly-down
  h.doc.dispatch('keyup', { code: 'ShiftLeft' });
  h.doc.dispatch('keydown', { code: 'ControlLeft' });
  expect(h.state.sprintHeld).toBe(true);
  expect(h.state.downHeld).toBe(false);
  h.controls.dispose();
});

test('digit keys select slots, repeats ignored; F/E callbacks, Escape shell-owned', () => {
  const h = harness();
  h.doc.dispatch('keydown', { code: 'Digit3' });
  h.doc.dispatch('keydown', { code: 'Digit9' });
  h.doc.dispatch('keydown', { code: 'Numpad1' });
  h.doc.dispatch('keydown', { code: 'Digit3', repeat: true });
  h.doc.dispatch('keydown', { code: 'KeyF' });
  h.doc.dispatch('keydown', { code: 'KeyF', repeat: true });
  h.doc.dispatch('keydown', { code: 'KeyE' });
  // Escape must NOT fire onPause here: the shell owns overlay keys, and a
  // second handler double-fired (open-then-close in one keydown). Lock
  // exit still pauses (covered below).
  h.doc.dispatch('keydown', { code: 'Escape' });
  expect(h.calls).toEqual(['selectSlot:2', 'selectSlot:8', 'selectSlot:0', 'onToggleFly', 'onInventory']);
  h.controls.dispose();
});

test('wheel cycles slots with accumulation, only while locked', () => {
  const h = harness();
  h.layer.dispatch('wheel', { deltaY: 120 }); // unlocked: not hijacked
  expect(h.calls).toEqual([]);
  h.lock();
  const first = h.layer.dispatch('wheel', { deltaY: 20 });
  expect(first.prevented).toBe(true);
  h.layer.dispatch('wheel', { deltaY: 20 }); // 40 accumulated -> one step
  expect(h.calls).toEqual(['cycleSlot:1']);
  h.layer.dispatch('wheel', { deltaY: 20 }); // 20 retained, no step
  expect(h.calls).toEqual(['cycleSlot:1']);
  h.layer.dispatch('wheel', { deltaY: -120 }); // 20 - 120 = -100 -> two steps up, -20 retained
  expect(h.calls).toEqual(['cycleSlot:1', 'cycleSlot:-1', 'cycleSlot:-1']);
  h.layer.dispatch('wheel', { deltaY: 3, deltaMode: 1 }); // 3 lines = 48px; -20 + 48 = 28, no step
  expect(h.calls).toHaveLength(3);
  h.layer.dispatch('wheel', { deltaY: 1, deltaMode: 1 }); // +16 = 44 -> step
  expect(h.calls).toEqual(['cycleSlot:1', 'cycleSlot:-1', 'cycleSlot:-1', 'cycleSlot:1']);
  h.controls.dispose();
});

test('RMB capture click places immediately; LMB capture only requests lock', () => {
  const h = harness();
  // Regression (Jo: "placing blocks doesn't work"): the first right-click
  // used to be swallowed as a pointer-lock capture click.
  h.layer.dispatch('mousedown', { button: 2, clientX: 10, clientY: 10 });
  expect(h.layer.lockRequests).toBe(1);
  expect(h.calls).toEqual(['setPlaceHeld:true']);
  h.doc.dispatch('mouseup', { button: 2 });
  expect(h.calls).toEqual(['setPlaceHeld:true', 'setPlaceHeld:false']);
  h.controls.dispose();
});

test('silent pointer-lock failure engages drag-look fallback on the next click', () => {
  let now = 1_000;
  const h = harness({ now: () => now });
  h.layer.dispatch('mousedown', { button: 0, clientX: 100, clientY: 100 }); // capture, lock never arrives
  expect(h.calls).toEqual([]);
  h.doc.dispatch('mouseup', { button: 0 });
  now += 600; // still unlocked past the grace period
  h.layer.dispatch('mousedown', { button: 0, clientX: 100, clientY: 100 });
  expect(h.calls).toEqual(['setBreakHeld:true']); // break works without lock
  h.doc.dispatch('mouseup', { button: 0 });
  h.layer.dispatch('mousedown', { button: 2, clientX: 100, clientY: 100 });
  expect(h.calls.at(-1)).toBe('setPlaceHeld:true');
  h.controls.dispose();
});

test('click while unlocked requests lock and fires no action; locked LMB/RMB are held state', () => {
  const h = harness();
  h.layer.dispatch('mousedown', { button: 0, clientX: 10, clientY: 10 });
  expect(h.layer.lockRequests).toBe(1);
  expect(h.calls).toEqual([]);
  h.lock();
  h.layer.dispatch('mousedown', { button: 0 });
  h.layer.dispatch('mousedown', { button: 2 });
  expect(h.calls).toEqual(['setBreakHeld:true', 'setPlaceHeld:true']);
  h.doc.dispatch('mouseup', { button: 0 }); // button-specific: place stays held
  expect(h.calls).toEqual(['setBreakHeld:true', 'setPlaceHeld:true', 'setBreakHeld:false']);
  h.doc.dispatch('mouseup', { button: 2 });
  expect(h.calls.at(-1)).toBe('setPlaceHeld:false');
  const ctx = h.doc.dispatch('contextmenu');
  expect(ctx.prevented).toBe(true);
  h.controls.dispose();
});

test('mouse look only while locked, with sensitivity and invertY', () => {
  const h = harness({ settings: () => ({ sensitivity: 2, invertY: true, leftHanded: false }) });
  h.doc.dispatch('mousemove', { movementX: 100, movementY: 50 });
  expect(h.state.consumeLook()).toEqual({ dx: 0, dy: 0 });
  h.lock();
  h.doc.dispatch('mousemove', { movementX: 100, movementY: 50 });
  const look = h.state.consumeLook();
  expect(look.dx).toBeCloseTo(100 * 0.002 * 2);
  expect(look.dy).toBeCloseTo(-50 * 0.002 * 2);
  h.controls.dispose();
});

test('pointer-lock rejection is swallowed and drag-look fallback engages', async () => {
  const h = harness();
  h.layer.lockResult = Promise.reject(new Error('NotAllowedError'));
  const unhandled = vi.fn<() => void>();
  process.on('unhandledRejection', unhandled);
  try {
    h.layer.dispatch('mousedown', { button: 0, clientX: 100, clientY: 100 });
    await Promise.resolve();
    await Promise.resolve();
    expect(unhandled).not.toHaveBeenCalled();
    expect(h.calls).toEqual([]); // no break from the capturing click

    // Drag-look: past threshold, then deltas apply.
    h.doc.dispatch('mousemove', { clientX: 120, clientY: 100 });
    expect(h.state.consumeLook()).toEqual({ dx: 0, dy: 0 }); // activation point, no jump
    h.doc.dispatch('mousemove', { clientX: 170, clientY: 90 });
    const look = h.state.consumeLook();
    expect(look.dx).toBeCloseTo(50 * 0.002);
    expect(look.dy).toBeCloseTo(-10 * 0.002);
    h.doc.dispatch('mouseup', { button: 0 });
    h.doc.dispatch('mousemove', { clientX: 300, clientY: 90 });
    expect(h.state.consumeLook()).toEqual({ dx: 0, dy: 0 });

    // Wheel works in fallback mode too.
    h.layer.dispatch('wheel', { deltaY: 60 });
    expect(h.calls).toEqual(['cycleSlot:1']);
  } finally {
    process.off('unhandledRejection', unhandled);
    h.controls.dispose();
  }
});

test('blur resets stuck keys and held buttons (B08)', () => {
  const h = harness();
  h.lock();
  h.doc.dispatch('keydown', { code: 'KeyW' });
  h.doc.dispatch('keydown', { code: 'Space' });
  h.layer.dispatch('mousedown', { button: 0 });
  expect(h.state.move).toEqual({ x: 0, z: 1 });
  h.win.dispatch('blur'); // Alt-Tab: keyup will never arrive
  expect(h.state.move).toEqual({ x: 0, z: 0 });
  expect(h.state.jumpHeld).toBe(false);
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.controls.dispose();
});

test('visibility hidden and pointer-lock exit reset; lock exit requests pause', () => {
  const h = harness();
  h.lock();
  h.doc.dispatch('keydown', { code: 'KeyW' });
  h.layer.dispatch('mousedown', { button: 2 });
  h.doc.hidden = true;
  h.doc.dispatch('visibilitychange');
  expect(h.state.move).toEqual({ x: 0, z: 0 });
  expect(h.calls).toEqual(['setPlaceHeld:true', 'setPlaceHeld:false']);

  h.doc.hidden = false;
  h.doc.dispatch('keydown', { code: 'KeyW' });
  h.layer.dispatch('mousedown', { button: 0 });
  h.unlock(); // Esc while locked
  expect(h.state.move).toEqual({ x: 0, z: 0 });
  expect(h.calls).toEqual([
    'setPlaceHeld:true',
    'setPlaceHeld:false',
    'setBreakHeld:true',
    'setBreakHeld:false',
    'onPause',
  ]);
  h.controls.dispose();
});

test('reset does not touch other sources', () => {
  const h = harness();
  h.state.source('hud').jumpHeld = true;
  h.doc.dispatch('keydown', { code: 'Space' });
  h.win.dispatch('blur');
  expect(h.state.jumpHeld).toBe(true); // HUD button still held
  h.controls.dispose();
});

test('dispose removes all listeners and releases held state', () => {
  const h = harness();
  h.lock();
  h.layer.dispatch('mousedown', { button: 0 });
  h.controls.dispose();
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  expect(h.layer.listenerCount()).toBe(0);
  expect(h.doc.listenerCount()).toBe(0);
  expect(h.win.listenerCount()).toBe(0);
  h.doc.dispatch('keydown', { code: 'KeyW' });
  expect(h.state.move).toEqual({ x: 0, z: 0 });
  h.controls.dispose(); // idempotent
});

test('keys targeted at overlay form controls are not captured by the game', () => {
  const h = harness();
  h.doc.dispatch('keydown', { code: 'Space', target: { tagName: 'BUTTON' } });
  expect(h.state.jumpHeld).toBe(false);
  h.doc.dispatch('keydown', { code: 'ArrowRight', target: { tagName: 'INPUT' } });
  expect(h.state.move.x).toBe(0);
  h.doc.dispatch('keydown', { code: 'Digit3', target: { tagName: 'INPUT' } });
  expect(h.calls).toEqual([]);
  // Escape is shell-owned (no onPause from here); body-targeted keys work.
  h.doc.dispatch('keydown', { code: 'Escape', target: { tagName: 'BUTTON' } });
  expect(h.calls).toEqual([]);
  h.doc.dispatch('keydown', { code: 'KeyW', target: { tagName: 'BODY' } });
  expect(h.state.move.z).toBe(1);
});

test('drag-look fallback: hold breaks/places, drag turns it into look', async () => {
  const h = harness();
  h.layer.lockResult = Promise.reject(new Error('denied'));
  h.layer.dispatch('mousedown', { button: 0, clientX: 100, clientY: 100 });
  expect(h.calls).toEqual([]); // capture click never fires
  await Promise.resolve();
  await Promise.resolve();
  h.doc.dispatch('mouseup', { button: 0 });
  h.layer.dispatch('mousedown', { button: 0, clientX: 100, clientY: 100 });
  expect(h.calls).toEqual(['setBreakHeld:true']);
  h.doc.dispatch('mousemove', { clientX: 130, clientY: 100 });
  expect(h.calls).toEqual(['setBreakHeld:true', 'setBreakHeld:false']);
  h.doc.dispatch('mouseup', { button: 0 });
  h.layer.dispatch('mousedown', { button: 2, clientX: 100, clientY: 100 });
  expect(h.calls.at(-1)).toBe('setPlaceHeld:true');
  h.doc.dispatch('mouseup', { button: 2 });
  expect(h.calls.at(-1)).toBe('setPlaceHeld:false');
});

test('wheel: one Firefox line-mode notch cycles one slot', async () => {
  const h = harness();
  h.layer.lockResult = Promise.reject(new Error('denied'));
  h.layer.dispatch('mousedown', { button: 0, clientX: 0, clientY: 0 });
  await Promise.resolve();
  await Promise.resolve();
  h.layer.dispatch('wheel', { deltaY: 3, deltaMode: 1 });
  expect(h.calls).toEqual(['cycleSlot:1']);
});

test('releasePointerLock exits lock without triggering pause', () => {
  const h = harness();
  h.lock();
  h.controls.releasePointerLock();
  expect(h.doc.exitCalls).toBe(1);
  h.doc.dispatch('pointerlockchange');
  expect(h.calls).toEqual([]);
  h.controls.releasePointerLock(); // unlocked: no-op
  expect(h.doc.exitCalls).toBe(1);
});
