/**
 * Pure pinch-to-zoom math for the orbit camera.
 *
 * The state machine exists because PanResponder grants the gesture on
 * the FIRST finger down, so the second finger only ever appears in a
 * later move event. A separation of 0 therefore means "no baseline
 * yet": the first two-touch move seeds the baseline without zooming,
 * and only subsequent moves scale the distance. (Seeding only in
 * onPanResponderGrant — where touches.length is 1 — left the baseline
 * at 0 forever and pinch silently did nothing; Jo, 2026-12-19.)
 */

export interface PinchPoint {
  readonly x: number;
  readonly y: number;
}

export interface PinchState {
  /** Orbit camera distance, clamped to [MIN, MAX] on every update. */
  readonly distance: number;
  /** Last two-touch separation in px; 0 = no baseline (seed next). */
  readonly separation: number;
}

export const MIN_ORBIT_DISTANCE = 20;
export const MAX_ORBIT_DISTANCE = 300;

export function pinchSeparation(a: PinchPoint, b: PinchPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Fold one two-touch move (current finger separation) into the state. */
export function applyPinch(state: PinchState, separation: number): PinchState {
  if (!Number.isFinite(separation) || separation <= 0) {
    return { distance: state.distance, separation: 0 };
  }
  if (state.separation <= 0) {
    // First two-touch move of this pinch: seed the baseline, no zoom.
    return { distance: state.distance, separation };
  }
  const scaled = state.distance * (state.separation / separation);
  const distance = Math.min(MAX_ORBIT_DISTANCE, Math.max(MIN_ORBIT_DISTANCE, scaled));
  return { distance, separation };
}

/** Pinch ended (finger lifted / gesture released): drop the baseline. */
export function endPinch(state: PinchState): PinchState {
  return { distance: state.distance, separation: 0 };
}
