/**
 * Mob renderer: box-model voxel critters, one pooled Group per mob.
 *
 * Imports three/webgpu only (project rule: every three import comes from
 * 'three/webgpu' so WebGPU/WebGL2 backends share class identity). Flat
 * colours via MeshBasicNodeMaterial — unlit, matching the voxel mesher's
 * baked-shade look; no textures, no nameplates.
 *
 * Model convention: front of the mob faces +Z locally; sync() rotates the
 * group by mob.yaw + PI to match the domain facing (-sin yaw, -cos yaw).
 * Legs hang from pivot groups at the hip/shoulder so swing is a rotation.
 */

import * as THREE from 'three/webgpu';

import type { Mob, MobKind } from '../../domain/entities';

interface Rig {
  readonly kind: MobKind;
  readonly group: THREE.Group;
  /** Body subgroup that bobs/hops; legs stay planted relative to it. */
  readonly torso: THREE.Group;
  readonly legs: readonly THREE.Group[];
  readonly arms: readonly THREE.Group[];
  phase: number;
  blend: number;
}

interface BoxSpec {
  readonly size: readonly [number, number, number];
  readonly at: readonly [number, number, number];
  readonly color: number;
}

/** Per-renderer shared resources: one unit cube scaled per part, flat
 *  materials cached per colour. Owned by MobRenderer so dispose() is exact. */
class Resources {
  readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  readonly #materials = new Map<number, THREE.MeshBasicNodeMaterial>();

  #daylight = 1;

  materialFor(color: number): THREE.MeshBasicNodeMaterial {
    let material = this.#materials.get(color);
    if (!material) {
      material = new THREE.MeshBasicNodeMaterial({ color });
      this.#materials.set(color, material);
      this.#tint(color, material);
    }
    return material;
  }

  #tint(color: number, material: THREE.MeshBasicNodeMaterial): void {
    const f = this.#daylight;
    const base = new THREE.Color(color);
    material.color.setRGB(base.r * (0.3 + 0.7 * f), base.g * (0.36 + 0.64 * f), base.b * (0.55 + 0.45 * f));
  }

  setDaylight(factor: number): void {
    this.#daylight = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    for (const [color, material] of this.#materials) this.#tint(color, material);
  }

  dispose(): void {
    this.unitBox.dispose();
    for (const material of this.#materials.values()) material.dispose();
    this.#materials.clear();
  }
}

function box(res: Resources, spec: BoxSpec): THREE.Mesh {
  const mesh = new THREE.Mesh(res.unitBox, res.materialFor(spec.color));
  mesh.scale.set(spec.size[0], spec.size[1], spec.size[2]);
  mesh.position.set(spec.at[0], spec.at[1], spec.at[2]);
  return mesh;
}

/** Leg/arm hanging from a pivot at (x, hipY, z); swings around X. */
function limb(res: Resources, x: number, hipY: number, z: number, w: number, len: number, color: number): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, hipY, z);
  const mesh = box(res, { size: [w, len, w], at: [0, -len / 2, 0], color });
  pivot.add(mesh);
  return pivot;
}

const EYE = 0x1a1a1a;

function eyes(headZ: number, y: number, spread: number, size = 0.07): BoxSpec[] {
  return [
    { size: [size, size, 0.02], at: [-spread, y, headZ], color: EYE },
    { size: [size, size, 0.02], at: [spread, y, headZ], color: EYE },
  ];
}

interface RigSpec {
  readonly boxes: readonly BoxSpec[];
  /** [x, hipY, z, width, length, color] per leg. */
  readonly legs: readonly (readonly [number, number, number, number, number, number])[];
  readonly arms?: readonly (readonly [number, number, number, number, number, number])[];
  /** Arm rest rotation.x (zombie arms reach forward). */
  readonly armPose?: number;
  /** Hop/bob amplitude while moving (bunny/chicken bounce, others sway). */
  readonly bob: number;
}

const RIGS: Readonly<Record<MobKind, RigSpec>> = {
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

function buildRig(res: Resources, kind: MobKind): Rig {
  const spec = RIGS[kind];
  const group = new THREE.Group();
  const torso = new THREE.Group();
  group.add(torso);
  for (const specBox of spec.boxes) torso.add(box(res, specBox));
  const legs = spec.legs.map(([x, hipY, z, w, len, color]) => {
    const leg = limb(res, x, hipY, z, w, len, color);
    group.add(leg);
    return leg;
  });
  const arms = (spec.arms ?? []).map(([x, hipY, z, w, len, color]) => {
    const arm = limb(res, x, hipY, z, w, len, color);
    arm.rotation.x = spec.armPose ?? 0;
    torso.add(arm);
    return arm;
  });
  return { kind, group, torso, legs, arms, phase: 0, blend: 0 };
}

export class MobRenderer {
  /** Add to the scene once; sync() manages children. */
  readonly group = new THREE.Group();
  readonly #active = new Map<number, Rig>();
  readonly #pool = new Map<MobKind, Rig[]>();
  readonly #res = new Resources();
  #disposed = false;

  /** Number of mobs currently rendered. */
  get size(): number {
    return this.#active.size;
  }

  /**
   * Reconcile rendered rigs with the live mob list and advance animation.
   * Pass frame dt for correct leg-swing speed (defaults to 1/60).
   * Rigs for vanished mobs return to a per-kind pool for reuse.
   */
  /** Day/night tint matching WorldRenderer.setDaylight. */
  setDaylight(factor: number): void {
    this.#res.setDaylight(factor);
  }

  sync(mobs: readonly Mob[], dtSeconds = 1 / 60): void {
    if (this.#disposed) return;
    const dt = Math.max(0, Math.min(dtSeconds, 0.1));
    const seen = new Set<number>();

    for (const mob of mobs) {
      seen.add(mob.id);
      let rig = this.#active.get(mob.id);
      if (!rig || rig.kind !== mob.kind) {
        if (rig) this.#release(mob.id, rig);
        rig = this.#acquire(mob.kind);
        this.#active.set(mob.id, rig);
      }
      this.#pose(rig, mob, dt);
    }

    const stale = [...this.#active].filter(([id]) => !seen.has(id));
    for (const [id, rig] of stale) this.#release(id, rig);
  }

  #acquire(kind: MobKind): Rig {
    const pooled = this.#pool.get(kind)?.pop();
    const rig = pooled ?? buildRig(this.#res, kind);
    rig.phase = 0;
    rig.blend = 0;
    rig.group.visible = true;
    this.group.add(rig.group);
    return rig;
  }

  #release(id: number, rig: Rig): void {
    this.#active.delete(id);
    rig.group.visible = false;
    this.group.remove(rig.group);
    const pool = this.#pool.get(rig.kind) ?? [];
    if (pool.length < 8) pool.push(rig);
    this.#pool.set(rig.kind, pool);
  }

  #pose(rig: Rig, mob: Mob, dt: number): void {
    const speed = mob.body.horizontalSpeed;
    const moving = speed > 0.25 && mob.body.onGround;
    rig.blend += ((moving ? 1 : 0) - rig.blend) * Math.min(1, dt * 10);
    if (moving) rig.phase += dt * speed * 2.4;

    const spec = RIGS[mob.kind];
    const bob = Math.abs(Math.sin(rig.phase)) * spec.bob * rig.blend;
    const hurtPulse = mob.hurtTimer > 0 ? 1.08 : 1;

    rig.group.position.set(mob.pos.x, mob.pos.y + bob, mob.pos.z);
    rig.group.rotation.y = mob.yaw + Math.PI;
    rig.group.scale.setScalar(hurtPulse);
    rig.torso.position.y = 0;

    // Diagonal leg pairs swing in opposition (quadrupeds and bipeds alike).
    rig.legs.forEach((leg, i) => {
      const offset = [0, Math.PI, Math.PI, 0][i % 4] ?? 0; // diagonal pairs
      leg.rotation.x = Math.sin(rig.phase + offset) * 0.65 * rig.blend;
    });
    // Arms counter-swing unless posed forward (zombie reach stays put).
    const armPose = spec.armPose ?? 0;
    rig.arms.forEach((arm, i) => {
      const swing = Math.abs(armPose) > 1 ? 0 : Math.sin(rig.phase + (i % 2 === 0 ? Math.PI : 0)) * 0.5 * rig.blend;
      arm.rotation.x = armPose + swing;
    });
  }

  /** Release all rigs and shared GPU resources. Renderer is unusable after. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#active.clear();
    this.#pool.clear();
    this.group.clear();
    this.#res.dispose();
  }
}
