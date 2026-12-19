import { describe, expect, it } from 'vitest';

import { AdaptiveDpr } from '../src/infrastructure/render/adaptive-dpr';

interface FakeRenderer {
  pixelRatios: number[];
  sizes: number;
  setPixelRatio: (ratio: number) => void;
  setSize: (width: number, height: number, updateStyle: boolean) => void;
}

function fakeRenderer(): FakeRenderer {
  const fake: FakeRenderer = {
    pixelRatios: [],
    sizes: 0,
    setPixelRatio: (ratio) => {
      fake.pixelRatios.push(ratio);
    },
    setSize: () => {
      fake.sizes++;
    },
  };
  return fake;
}

function makeController(fake: FakeRenderer): AdaptiveDpr {
  // Phone-like display: DPR cap 2. AdaptiveDpr only calls
  // setPixelRatio/setSize on the renderer, hence the narrow fake.
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true });
  return new AdaptiveDpr(fake as never, 'auto');
}

/**
 * Borderline GPU load at 60Hz vsync: DPR 2 and 1.75 miss vsync
 * (33.4ms frames), DPR 1.5 fits (16.7ms). The old controller
 * limit-cycled 1.5 <-> 1.75 every 45-frame cooldown forever,
 * resizing the canvas each time — visible resolution flicker.
 */
function borderlineFrameMs(dpr: number): number {
  return dpr > 1.5 ? 33.4 : 16.7;
}

describe('flicker: adaptive DPR oscillation', () => {
  it('settles under borderline load instead of limit-cycling', () => {
    const fake = fakeRenderer();
    const controller = makeController(fake);
    controller.resize(360, 640);
    const changes: number[] = [];
    let previous = controller.current;
    for (let frame = 0; frame < 3600; frame++) {
      const current = controller.update(borderlineFrameMs(controller.current));
      if (current !== previous) changes.push(current);
      previous = current;
    }
    // Down 2 -> 1.75 -> 1.5, then stable for a full minute of frames.
    expect(changes).toEqual([1.75, 1.5]);
    expect(controller.current).toBe(1.5);
  });

  it('probes back up at most once after the learned ceiling expires', () => {
    const fake = fakeRenderer();
    const controller = makeController(fake);
    controller.resize(360, 640);
    const changes: number[] = [];
    let previous = controller.current;
    for (let frame = 0; frame < 6000; frame++) {
      const current = controller.update(borderlineFrameMs(controller.current));
      if (current !== previous) changes.push(current);
      previous = current;
    }
    // One probe to 1.75 after ~60s, immediate step back, no cycling.
    expect(changes).toEqual([1.75, 1.5, 1.75, 1.5]);
  });

  it('still steps up when load genuinely disappears', () => {
    const fake = fakeRenderer();
    const controller = makeController(fake);
    controller.resize(360, 640);
    for (let frame = 0; frame < 200; frame++) controller.update(borderlineFrameMs(controller.current));
    expect(controller.current).toBe(1.5);
    // Scene becomes cheap at every DPR; explicit quality re-apply
    // clears the learned ceiling, then sustained headroom steps up.
    controller.setQuality('auto');
    for (let frame = 0; frame < 2000; frame++) controller.update(16.7);
    expect(controller.current).toBe(controller.max);
  });

  it('alternating >60Hz frame times do not read as overload', () => {
    // Regression (v0.4.0 flicker): on a 120/144Hz display, vsync-
    // quantized alternating frame times (8.3/16.7ms, EMA 12.5ms =
    // 80fps) sat above baseline*1.35 with no headroom, so DPR stepped
    // 2 -> 0.75 within ~225 frames and never recovered: permanently
    // soft/shimmering. Already beating the 60fps target must not
    // step down.
    for (const [fastMs, slowMs] of [
      [8.3, 16.7],
      [6.9, 13.9],
    ] as const) {
      const fake = fakeRenderer();
      const controller = makeController(fake);
      controller.resize(360, 640);
      for (let frame = 0; frame < 7200; frame++) {
        controller.update(frame % 2 === 0 ? fastMs : slowMs);
      }
      expect(controller.current).toBe(controller.max);
    }
  });

  it('recovers upward when frame times settle at the 60fps target', () => {
    const fake = fakeRenderer();
    const controller = makeController(fake);
    controller.resize(360, 640);
    // Genuine overload first: step down to 1.5.
    for (let frame = 0; frame < 200; frame++) controller.update(borderlineFrameMs(controller.current));
    expect(controller.current).toBe(1.5);
    // Load disappears but frames stay vsync-quantized alternating
    // (120Hz): absolute headroom must let it probe back up once the
    // learned ceiling expires, not strand it at 1.5 forever.
    for (let frame = 0; frame < 7200; frame++) {
      controller.update(frame % 2 === 0 ? 8.3 : 16.7);
    }
    expect(controller.current).toBe(controller.max);
  });

  it('sustained overload cannot drift the baseline up and mask itself', () => {
    const fake = fakeRenderer();
    const controller = makeController(fake);
    controller.resize(360, 640);
    // One fast frame establishes the vsync baseline, then permanent
    // 33.4ms frames at every DPR (CPU-bound): must reach the floor
    // and stay there, never step back up into the overload.
    controller.update(16.7);
    const changes: number[] = [];
    let previous = controller.current;
    for (let frame = 0; frame < 7200; frame++) {
      const current = controller.update(33.4);
      if (current !== previous) changes.push(current);
      previous = current;
    }
    expect(controller.current).toBe(0.75);
    expect(changes).toEqual([1.75, 1.5, 1.25, 1, 0.75]);
  });
});
