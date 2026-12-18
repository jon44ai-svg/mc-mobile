import { FLUID_HORIZONTAL, FLUID_SPREAD_DECREMENT, fluidAt, isFluidSupport, type FluidKind } from './cells';
import type { FluidSimState } from './state';

export function strongestFluidContribution(
  state: FluidSimState,
  x: number,
  y: number,
  z: number,
  only: FluidKind | null,
): { kind: FluidKind; level: number } | null {
  const world = state.world;
  const entities = state.entities;
  let best: { kind: FluidKind; level: number } | null = null;
  const consider = (kind: FluidKind, level: number): void => {
    if (level < 0 || (only !== null && kind !== only)) return;
    if (!best || level > best.level || (level === best.level && kind === 'water' && best.kind === 'lava')) {
      best = { kind, level };
    }
  };

  const above = fluidAt(world, entities, x, y + 1, z);
  if (above) consider(above.kind, above.level);

  for (const d of FLUID_HORIZONTAL) {
    const nx = x + d.x;
    const nz = z + d.z;
    const n = fluidAt(world, entities, nx, y, nz);
    if (!n) continue;
    // Down-first: unsupported cells fall instead of spreading sideways.
    // Supported = solid below, world floor, or same-kind source below
    // (pool surface); air/cross/open-door/falling column do not count.
    if (!isFluidSupport(world, entities, nx, y - 1, nz, n.kind)) continue;
    consider(n.kind, n.level - FLUID_SPREAD_DECREMENT[n.kind]);
  }
  return best;
}
