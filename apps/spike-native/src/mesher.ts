/**
 * Streaming plan: the window's 128 sections in nearest-first order
 * (centre of the window first, like a player spawning in the middle),
 * plus halo extraction feeding the kernel. Pure code, bun-tested.
 */

import { HALO_SIZE, SECTION_SIZE } from './kernel';
import { HALO_BLOCKS, SECTION, WINDOW_BLOCKS, WINDOW_HEIGHT } from './world';
import type { VoxelWorld } from './world';

export interface SectionRef {
  /** Section origin in window block coords (0..112, 0/16, 0..112). */
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly key: string;
}

/** All window sections, sorted by horizontal distance from centre. */
export function buildSectionQueue(): SectionRef[] {
  const centre = WINDOW_BLOCKS / 2;
  const sections: SectionRef[] = [];
  for (let oy = 0; oy < WINDOW_HEIGHT; oy += SECTION) {
    for (let oz = 0; oz < WINDOW_BLOCKS; oz += SECTION) {
      for (let ox = 0; ox < WINDOW_BLOCKS; ox += SECTION) {
        sections.push({
          originX: ox,
          originY: oy,
          originZ: oz,
          key: `${ox},${oy},${oz}`,
        });
      }
    }
  }
  const dist2 = (s: SectionRef): number => {
    const dx = s.originX + SECTION_SIZE / 2 - centre;
    const dz = s.originZ + SECTION_SIZE / 2 - centre;
    // Upper sections (surface) before lower (mostly solid) at equal
    // distance, so the visible terrain appears first.
    return dx * dx + dz * dz - s.originY;
  };
  return sections.sort((a, b) => dist2(a) - dist2(b));
}

/**
 * Copy the 18^3 halo volume for one section out of the generated
 * world (window origin + halo offset). The copy is what crosses to
 * the worklet runtime in worklet mode; in JS mode it is also the
 * kernel input, keeping both modes identical.
 */
export function extractHalo(world: VoxelWorld, section: SectionRef): Uint8Array {
  const blocks = new Uint8Array(HALO_SIZE * HALO_SIZE * HALO_SIZE);
  const gx = section.originX + HALO_BLOCKS - 1;
  const gy = section.originY - 1;
  const gz = section.originZ + HALO_BLOCKS - 1;
  for (let y = 0; y < HALO_SIZE; y++) {
    for (let z = 0; z < HALO_SIZE; z++) {
      for (let x = 0; x < HALO_SIZE; x++) {
        blocks[(y * HALO_SIZE + z) * HALO_SIZE + x] = world.get(
          gx + x,
          gy + y,
          gz + z,
        );
      }
    }
  }
  return blocks;
}
