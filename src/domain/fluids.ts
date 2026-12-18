/**
 * Flowing water/lava + buckets: cellular sim over block source/sink ports
 * plus the block-entity sidecar. Level 0-7 spread strength; sources are 7,
 * and a fluid block with no sidecar entry is an implicit (static) source.
 * Down-first flow, infinite-water promotion, water+lava -> cobblestone.
 * Scheduling is budgeted wavefront ticks; see fluids/sim.ts.
 */
export * from './fluids/cells';
export * from './fluids/sim';
export * from './fluids/state';
