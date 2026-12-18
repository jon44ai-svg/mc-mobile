import { describe, expect, test } from 'bun:test';

import {
  MAX_ORBIT_DISTANCE,
  MIN_ORBIT_DISTANCE,
  applyPinch,
  endPinch,
  pinchSeparation,
} from '../src/pinch';
import type { PinchState } from '../src/pinch';

const START: PinchState = { distance: 62, separation: 0 };

describe('pinchSeparation', () => {
  test('is the Euclidean distance between the two fingers', () => {
    expect(pinchSeparation({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(pinchSeparation({ x: 10, y: 10 }, { x: 10, y: 10 })).toBe(0);
  });
});

describe('applyPinch', () => {
  test('first two-touch move seeds the baseline without zooming (the 2026-12-19 bug)', () => {
    // PanResponder grants on finger one, so the baseline can only be
    // seeded here, in a move — never at grant time.
    const seeded = applyPinch(START, 200);
    expect(seeded.distance).toBe(62);
    expect(seeded.separation).toBe(200);
  });

  test('spreading fingers zooms in, closing them zooms out', () => {
    const seeded = applyPinch(START, 200);
    expect(applyPinch(seeded, 400).distance).toBe(31);
    // Halving the spread would double 62 to 124, past the max clamp.
    expect(applyPinch(seeded, 100).distance).toBe(MAX_ORBIT_DISTANCE);
  });

  test('distance clamps to the orbit range', () => {
    const near: PinchState = { distance: MIN_ORBIT_DISTANCE, separation: 100 };
    expect(applyPinch(near, 10000).distance).toBe(MIN_ORBIT_DISTANCE);
    const far: PinchState = { distance: MAX_ORBIT_DISTANCE, separation: 100 };
    expect(applyPinch(far, 1).distance).toBe(MAX_ORBIT_DISTANCE);
  });

  test('degenerate separation drops the baseline instead of dividing by it', () => {
    const seeded = applyPinch(START, 200);
    expect(applyPinch(seeded, 0)).toEqual({ distance: 62, separation: 0 });
    expect(applyPinch(seeded, Number.NaN)).toEqual({ distance: 62, separation: 0 });
  });

  test('endPinch keeps the zoom but forces a re-seed next pinch', () => {
    const zoomed = applyPinch(applyPinch(START, 200), 400);
    const ended = endPinch(zoomed);
    expect(ended).toEqual({ distance: 31, separation: 0 });
    // A new pinch starting at a different finger spread must not jump.
    expect(applyPinch(ended, 50).distance).toBe(31);
  });
});
