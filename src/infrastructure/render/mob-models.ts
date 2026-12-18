// Box-model specs per mob kind (pure data). Front faces +Z locally.
// Each box names a textured part; per-face detail (eyes, snouts,
// wool, ribs...) is painted in mob-textures*.ts, not extra geometry.

import type { MobKind } from '../../domain/entities';
import type { MobPartKey } from './mob-textures';

export interface MobBoxSpec {
  readonly size: readonly [number, number, number];
  readonly at: readonly [number, number, number];
  readonly part: MobPartKey;
}

/** [x, hipY, z, width, length, part] per limb. */
export type MobLimbSpec = readonly [number, number, number, number, number, MobPartKey];

export interface MobModelSpec {
  readonly boxes: readonly MobBoxSpec[];
  readonly legs: readonly MobLimbSpec[];
  readonly arms?: readonly MobLimbSpec[];
  /** Arm rest rotation.x (zombie arms reach forward). */
  readonly armPose?: number;
  /** Hop/bob amplitude while moving (bunny/chicken bounce, others sway). */
  readonly bob: number;
}

export const MOB_MODELS: Readonly<Record<MobKind, MobModelSpec>> = {
  pig: {
    bob: 0.03,
    boxes: [
      { size: [0.62, 0.5, 0.9], at: [0, 0.58, -0.05], part: 'pig.body' },
      { size: [0.5, 0.46, 0.42], at: [0, 0.66, 0.55], part: 'pig.head' },
      { size: [0.26, 0.18, 0.1], at: [0, 0.6, 0.8], part: 'pig.snout' },
      { size: [0.14, 0.14, 0.06], at: [-0.18, 0.94, 0.45], part: 'pig.ear' },
      { size: [0.14, 0.14, 0.06], at: [0.18, 0.94, 0.45], part: 'pig.ear' },
      { size: [0.08, 0.08, 0.16], at: [0, 0.72, -0.55], part: 'pig.tail' },
    ],
    legs: [
      [-0.2, 0.36, 0.3, 0.16, 0.36, 'pig.leg'],
      [0.2, 0.36, 0.3, 0.16, 0.36, 'pig.leg'],
      [-0.2, 0.36, -0.35, 0.16, 0.36, 'pig.leg'],
      [0.2, 0.36, -0.35, 0.16, 0.36, 'pig.leg'],
    ],
  },
  sheep: {
    bob: 0.03,
    boxes: [
      { size: [0.72, 0.62, 0.95], at: [0, 0.82, -0.05], part: 'sheep.wool' },
      { size: [0.62, 0.2, 0.8], at: [0, 1.18, -0.05], part: 'sheep.woolTop' },
      { size: [0.4, 0.42, 0.4], at: [0, 0.92, 0.58], part: 'sheep.face' },
      { size: [0.34, 0.16, 0.3], at: [0, 1.18, 0.55], part: 'sheep.cap' },
      { size: [0.16, 0.08, 0.08], at: [-0.28, 1.0, 0.55], part: 'sheep.ear' },
      { size: [0.16, 0.08, 0.08], at: [0.28, 1.0, 0.55], part: 'sheep.ear' },
    ],
    legs: [
      [-0.22, 0.52, 0.3, 0.15, 0.52, 'sheep.leg'],
      [0.22, 0.52, 0.3, 0.15, 0.52, 'sheep.leg'],
      [-0.22, 0.52, -0.38, 0.15, 0.52, 'sheep.leg'],
      [0.22, 0.52, -0.38, 0.15, 0.52, 'sheep.leg'],
    ],
  },
  bunny: {
    bob: 0.14,
    boxes: [
      { size: [0.42, 0.36, 0.55], at: [0, 0.34, -0.05], part: 'bunny.body' },
      { size: [0.36, 0.34, 0.34], at: [0, 0.48, 0.32], part: 'bunny.head' },
      { size: [0.1, 0.42, 0.05], at: [-0.1, 0.86, 0.28], part: 'bunny.ear' },
      { size: [0.1, 0.42, 0.05], at: [0.1, 0.86, 0.28], part: 'bunny.ear' },
      { size: [0.18, 0.18, 0.14], at: [0, 0.42, -0.38], part: 'bunny.tail' },
      { size: [0.08, 0.06, 0.04], at: [0, 0.44, 0.5], part: 'bunny.nose' },
    ],
    legs: [
      [-0.13, 0.2, 0.18, 0.1, 0.2, 'bunny.leg'],
      [0.13, 0.2, 0.18, 0.1, 0.2, 'bunny.leg'],
      [-0.15, 0.24, -0.22, 0.13, 0.24, 'bunny.leg'],
      [0.15, 0.24, -0.22, 0.13, 0.24, 'bunny.leg'],
    ],
  },
  chicken: {
    bob: 0.1,
    boxes: [
      { size: [0.42, 0.4, 0.52], at: [0, 0.42, -0.02], part: 'chicken.body' },
      { size: [0.3, 0.32, 0.3], at: [0, 0.72, 0.26], part: 'chicken.head' },
      { size: [0.16, 0.1, 0.16], at: [0, 0.68, 0.48], part: 'chicken.beak' },
      { size: [0.1, 0.14, 0.2], at: [0, 0.94, 0.24], part: 'chicken.comb' },
      { size: [0.1, 0.16, 0.06], at: [0, 0.54, 0.4], part: 'chicken.wattle' },
      { size: [0.08, 0.3, 0.4], at: [-0.26, 0.46, -0.05], part: 'chicken.wing' },
      { size: [0.08, 0.3, 0.4], at: [0.26, 0.46, -0.05], part: 'chicken.wing' },
      { size: [0.3, 0.24, 0.1], at: [0, 0.58, -0.32], part: 'chicken.tail' },
    ],
    legs: [
      [-0.11, 0.24, 0.05, 0.06, 0.24, 'chicken.leg'],
      [0.11, 0.24, 0.05, 0.06, 0.24, 'chicken.leg'],
    ],
  },
  zombie: {
    bob: 0.02,
    armPose: -Math.PI / 2, // arms reach forward
    boxes: [
      { size: [0.52, 0.72, 0.3], at: [0, 1.14, 0], part: 'zombie.torso' },
      { size: [0.44, 0.46, 0.42], at: [0, 1.72, 0], part: 'zombie.head' },
      { size: [0.46, 0.12, 0.44], at: [0, 1.98, 0], part: 'zombie.hair' },
    ],
    legs: [
      [-0.14, 0.78, 0, 0.2, 0.78, 'zombie.leg'],
      [0.14, 0.78, 0, 0.2, 0.78, 'zombie.leg'],
    ],
    arms: [
      [-0.36, 1.44, 0, 0.17, 0.66, 'zombie.arm'],
      [0.36, 1.44, 0, 0.17, 0.66, 'zombie.arm'],
    ],
  },
  skeleton: {
    bob: 0.02,
    armPose: -0.25,
    boxes: [
      { size: [0.46, 0.66, 0.24], at: [0, 1.12, 0], part: 'skeleton.ribcage' },
      { size: [0.42, 0.44, 0.4], at: [0, 1.68, 0], part: 'skeleton.skull' },
      { size: [0.3, 0.14, 0.3], at: [0, 1.42, 0.04], part: 'skeleton.jaw' },
    ],
    legs: [
      [-0.13, 0.8, 0, 0.15, 0.8, 'skeleton.leg'],
      [0.13, 0.8, 0, 0.15, 0.8, 'skeleton.leg'],
    ],
    arms: [
      [-0.33, 1.4, 0, 0.13, 0.64, 'skeleton.arm'],
      [0.33, 1.4, 0, 0.13, 0.64, 'skeleton.arm'],
    ],
  },
};
