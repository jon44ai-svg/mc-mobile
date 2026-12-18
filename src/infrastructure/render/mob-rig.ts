import * as THREE from 'three/webgpu';

import type { MobKind } from '../../domain/entities';
import { MOB_MODELS } from './mob-models';
import type { MobBoxSpec } from './mob-models';

export interface MobRig {
  readonly kind: MobKind;
  readonly group: THREE.Group;
  /** Body subgroup that bobs/hops; legs stay planted relative to it. */
  readonly torso: THREE.Group;
  readonly legs: readonly THREE.Group[];
  readonly arms: readonly THREE.Group[];
  phase: number;
  blend: number;
}

/** Per-renderer shared resources: one unit cube scaled per part, flat
 *  materials cached per colour. Owned by MobRenderer so dispose() is exact. */
export class MobResources {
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

function boxMesh(resources: MobResources, spec: MobBoxSpec): THREE.Mesh {
  const mesh = new THREE.Mesh(resources.unitBox, resources.materialFor(spec.color));
  mesh.scale.set(spec.size[0], spec.size[1], spec.size[2]);
  mesh.position.set(spec.at[0], spec.at[1], spec.at[2]);
  return mesh;
}

/** Leg/arm hanging from a pivot at (x, hipY, z); swings around X. */
function limb(
  resources: MobResources,
  x: number,
  hipY: number,
  z: number,
  w: number,
  len: number,
  color: number,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, hipY, z);
  const mesh = boxMesh(resources, { size: [w, len, w], at: [0, -len / 2, 0], color });
  pivot.add(mesh);
  return pivot;
}

export function buildMobRig(resources: MobResources, kind: MobKind): MobRig {
  const spec = MOB_MODELS[kind];
  const group = new THREE.Group();
  const torso = new THREE.Group();
  group.add(torso);
  for (const specBox of spec.boxes) torso.add(boxMesh(resources, specBox));
  const legs = spec.legs.map(([x, hipY, z, w, len, color]) => {
    const leg = limb(resources, x, hipY, z, w, len, color);
    group.add(leg);
    return leg;
  });
  const arms = (spec.arms ?? []).map(([x, hipY, z, w, len, color]) => {
    const arm = limb(resources, x, hipY, z, w, len, color);
    arm.rotation.x = spec.armPose ?? 0;
    torso.add(arm);
    return arm;
  });
  return { kind, group, torso, legs, arms, phase: 0, blend: 0 };
}
