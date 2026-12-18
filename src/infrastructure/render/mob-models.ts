// Box-model specs per mob kind (pure data). Front faces +Z locally.

import type { MobKind } from '../../domain/entities';

export interface MobBoxSpec {
  readonly size: readonly [number, number, number];
  readonly at: readonly [number, number, number];
  readonly color: number;
}

const EYE = 0x1a1a1a;

function eyes(headZ: number, y: number, spread: number, size = 0.07): MobBoxSpec[] {
  return [
    { size: [size, size, 0.02], at: [-spread, y, headZ], color: EYE },
    { size: [size, size, 0.02], at: [spread, y, headZ], color: EYE },
  ];
}

export interface MobModelSpec {
  readonly boxes: readonly MobBoxSpec[];
  /** [x, hipY, z, width, length, color] per leg. */
  readonly legs: readonly (readonly [number, number, number, number, number, number])[];
  readonly arms?: readonly (readonly [number, number, number, number, number, number])[];
  /** Arm rest rotation.x (zombie arms reach forward). */
  readonly armPose?: number;
  /** Hop/bob amplitude while moving (bunny/chicken bounce, others sway). */
  readonly bob: number;
}

export const MOB_MODELS: Readonly<Record<MobKind, MobModelSpec>> = {
  pig: {
    bob: 0.03,
    boxes: [
      { size: [0.62, 0.5, 0.9], at: [0, 0.58, -0.05], color: 0xf2a7b8 }, // body
      { size: [0.5, 0.46, 0.42], at: [0, 0.66, 0.55], color: 0xf6b3c4 }, // head
      { size: [0.26, 0.18, 0.1], at: [0, 0.6, 0.8], color: 0xe87f9c }, // snout
      { size: [0.14, 0.14, 0.06], at: [-0.18, 0.94, 0.45], color: 0xe87f9c }, // ears
      { size: [0.14, 0.14, 0.06], at: [0.18, 0.94, 0.45], color: 0xe87f9c },
      { size: [0.08, 0.08, 0.16], at: [0, 0.72, -0.55], color: 0xe87f9c }, // tail
      ...eyes(0.77, 0.74, 0.14),
    ],
    legs: [
      [-0.2, 0.36, 0.3, 0.16, 0.36, 0xe87f9c],
      [0.2, 0.36, 0.3, 0.16, 0.36, 0xe87f9c],
      [-0.2, 0.36, -0.35, 0.16, 0.36, 0xe87f9c],
      [0.2, 0.36, -0.35, 0.16, 0.36, 0xe87f9c],
    ],
  },
  sheep: {
    bob: 0.03,
    boxes: [
      { size: [0.72, 0.62, 0.95], at: [0, 0.82, -0.05], color: 0xf2f0e8 }, // wool
      { size: [0.62, 0.2, 0.8], at: [0, 1.18, -0.05], color: 0xe6e2d4 }, // wool top
      { size: [0.4, 0.42, 0.4], at: [0, 0.92, 0.58], color: 0x5a4a3f }, // face
      { size: [0.34, 0.16, 0.3], at: [0, 1.18, 0.55], color: 0xf2f0e8 }, // wool cap
      { size: [0.16, 0.08, 0.08], at: [-0.28, 1.0, 0.55], color: 0x5a4a3f }, // ears
      { size: [0.16, 0.08, 0.08], at: [0.28, 1.0, 0.55], color: 0x5a4a3f },
      ...eyes(0.79, 0.98, 0.11),
    ],
    legs: [
      [-0.22, 0.52, 0.3, 0.15, 0.52, 0x5a4a3f],
      [0.22, 0.52, 0.3, 0.15, 0.52, 0x5a4a3f],
      [-0.22, 0.52, -0.38, 0.15, 0.52, 0x5a4a3f],
      [0.22, 0.52, -0.38, 0.15, 0.52, 0x5a4a3f],
    ],
  },
  bunny: {
    bob: 0.14,
    boxes: [
      { size: [0.42, 0.36, 0.55], at: [0, 0.34, -0.05], color: 0xc9b8a3 }, // body
      { size: [0.36, 0.34, 0.34], at: [0, 0.48, 0.32], color: 0xd8c8b4 }, // head
      { size: [0.1, 0.42, 0.05], at: [-0.1, 0.86, 0.28], color: 0xc9b8a3 }, // ears
      { size: [0.1, 0.42, 0.05], at: [0.1, 0.86, 0.28], color: 0xc9b8a3 },
      { size: [0.05, 0.3, 0.02], at: [-0.1, 0.86, 0.31], color: 0xf2a7b8 }, // inner ears
      { size: [0.05, 0.3, 0.02], at: [0.1, 0.86, 0.31], color: 0xf2a7b8 },
      { size: [0.18, 0.18, 0.14], at: [0, 0.42, -0.38], color: 0xf6f2ea }, // tail puff
      { size: [0.08, 0.06, 0.04], at: [0, 0.44, 0.5], color: 0xe87f9c }, // nose
      ...eyes(0.5, 0.54, 0.1, 0.06),
    ],
    legs: [
      [-0.13, 0.2, 0.18, 0.1, 0.2, 0xb8a48c],
      [0.13, 0.2, 0.18, 0.1, 0.2, 0xb8a48c],
      [-0.15, 0.24, -0.22, 0.13, 0.24, 0xb8a48c],
      [0.15, 0.24, -0.22, 0.13, 0.24, 0xb8a48c],
    ],
  },
  chicken: {
    bob: 0.1,
    boxes: [
      { size: [0.42, 0.4, 0.52], at: [0, 0.42, -0.02], color: 0xf6f2ea }, // body
      { size: [0.3, 0.32, 0.3], at: [0, 0.72, 0.26], color: 0xffffff }, // head
      { size: [0.16, 0.1, 0.16], at: [0, 0.68, 0.48], color: 0xf2992e }, // beak
      { size: [0.1, 0.14, 0.2], at: [0, 0.94, 0.24], color: 0xd63a2f }, // comb
      { size: [0.08, 0.3, 0.4], at: [-0.26, 0.46, -0.05], color: 0xe6e0d0 }, // wings
      { size: [0.08, 0.3, 0.4], at: [0.26, 0.46, -0.05], color: 0xe6e0d0 },
      { size: [0.3, 0.24, 0.1], at: [0, 0.58, -0.32], color: 0xe6e0d0 }, // tail
      ...eyes(0.42, 0.78, 0.09, 0.055),
    ],
    legs: [
      [-0.11, 0.24, 0.05, 0.06, 0.24, 0xf2992e],
      [0.11, 0.24, 0.05, 0.06, 0.24, 0xf2992e],
    ],
  },
  zombie: {
    bob: 0.02,
    armPose: -Math.PI / 2, // arms reach forward
    boxes: [
      { size: [0.52, 0.72, 0.3], at: [0, 1.14, 0], color: 0x2e7d6b }, // torso
      { size: [0.44, 0.46, 0.42], at: [0, 1.72, 0], color: 0x6fae5a }, // head
      { size: [0.46, 0.12, 0.44], at: [0, 1.98, 0], color: 0x3f6b34 }, // hair
      ...eyes(0.22, 1.78, 0.11, 0.08),
    ],
    legs: [
      [-0.14, 0.78, 0, 0.2, 0.78, 0x3a4a8c],
      [0.14, 0.78, 0, 0.2, 0.78, 0x3a4a8c],
    ],
    arms: [
      [-0.36, 1.44, 0, 0.17, 0.66, 0x6fae5a],
      [0.36, 1.44, 0, 0.17, 0.66, 0x6fae5a],
    ],
  },
  skeleton: {
    bob: 0.02,
    armPose: -0.25,
    boxes: [
      { size: [0.46, 0.66, 0.24], at: [0, 1.12, 0], color: 0xd8d8d2 }, // ribcage
      { size: [0.48, 0.08, 0.26], at: [0, 1.28, 0], color: 0xb8b8b0 }, // rib lines
      { size: [0.48, 0.08, 0.26], at: [0, 1.08, 0], color: 0xb8b8b0 },
      { size: [0.42, 0.44, 0.4], at: [0, 1.68, 0], color: 0xe8e8e2 }, // skull
      { size: [0.3, 0.14, 0.3], at: [0, 1.42, 0.04], color: 0xd0d0c8 }, // jaw
      ...eyes(0.21, 1.74, 0.1, 0.1),
    ],
    legs: [
      [-0.13, 0.8, 0, 0.15, 0.8, 0xd8d8d2],
      [0.13, 0.8, 0, 0.15, 0.8, 0xd8d8d2],
    ],
    arms: [
      [-0.33, 1.4, 0, 0.13, 0.64, 0xd8d8d2],
      [0.33, 1.4, 0, 0.13, 0.64, 0xd8d8d2],
    ],
  },
};
