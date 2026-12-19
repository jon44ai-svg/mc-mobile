/**
 * Single source of truth for compass heading math: the HUD label and
 * the minimap needle both derive from `compassBearingRadians`, so they
 * cannot mirror east/west against each other.
 *
 * Game facing is forward = (-sin yaw, -cos yaw) in (x, z), with
 * north = -Z and east = +X. A compass bearing runs clockwise from
 * north (N -> E -> S -> W), which is opposite to yaw: yaw 0 = N,
 * yaw -PI/2 = E, yaw +PI/2 = W. Bearing is therefore -yaw.
 */

const COMPASS_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export type CompassDirection = (typeof COMPASS_DIRECTIONS)[number];

/** Bearing clockwise from north, in radians, normalized to [0, 2*PI). */
export function compassBearingRadians(yawRadians: number): number {
  const fullTurnRadians = Math.PI * 2;
  return ((-yawRadians % fullTurnRadians) + fullTurnRadians) % fullTurnRadians;
}

/** Eight-point compass label for a yaw in radians. */
export function compassLabel(yawRadians: number): CompassDirection {
  const sectorRadians = (Math.PI * 2) / COMPASS_DIRECTIONS.length;
  const index = Math.round(compassBearingRadians(yawRadians) / sectorRadians) % COMPASS_DIRECTIONS.length;
  return COMPASS_DIRECTIONS[index] ?? 'N';
}

/**
 * Minimap needle direction in canvas space: x right (east), y down
 * (south), north up. This is exactly the facing vector mapped onto
 * the map — (forward.x, forward.z) — so heading SE (forward +x, +z)
 * points the needle down-right, never down-left.
 */
export interface CompassNeedleVector {
  readonly x: number;
  readonly y: number;
}

export function compassNeedleVector(yawRadians: number): CompassNeedleVector {
  const bearingRadians = compassBearingRadians(yawRadians);
  return { x: Math.sin(bearingRadians), y: -Math.cos(bearingRadians) };
}
