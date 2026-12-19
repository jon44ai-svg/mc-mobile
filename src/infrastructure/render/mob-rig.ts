import * as THREE from 'three/webgpu';

import { MOB_TEXTURE_CONFIG } from '../../config/mob-textures';
import { MOB_DEFS } from '../../domain/entities';
import type { MobKind } from '../../domain/entities';
import { MOB_MODELS } from './mob-models';
import type { MobBoxSpec, MobLimbSpec } from './mob-models';
import type { MobResources } from './mob-resources';

export { MobResources } from './mob-resources';

export interface MobRig {
  readonly kind: MobKind;
  readonly group: THREE.Group;
  /** Per-rig clone of the shared material; carries daylight + hurt flash. */
  readonly material: THREE.MeshBasicNodeMaterial;
  /** Body subgroup that bobs/hops; legs stay planted relative to it. */
  readonly torso: THREE.Group;
  readonly legs: readonly THREE.Group[];
  readonly arms: readonly THREE.Group[];
  /**
   * Seam for the health-bar stream: empty anchor above the head,
   * already positioned per species. Attach bar meshes here; the
   * rig/renderer pose it with the mob and never touch its children.
   */
  readonly healthAnchor: THREE.Group;
  phase: number;
  blend: number;
}

function boxMesh(resources: MobResources, material: THREE.MeshBasicNodeMaterial, spec: MobBoxSpec): THREE.Mesh {
  const mesh = new THREE.Mesh(resources.geometryFor(spec.part), material);
  mesh.scale.set(spec.size[0], spec.size[1], spec.size[2]);
  mesh.position.set(spec.at[0], spec.at[1], spec.at[2]);
  return mesh;
}

/** Leg/arm hanging from a pivot at (x, hipY, z); swings around X. */
function limb(
  resources: MobResources,
  material: THREE.MeshBasicNodeMaterial,
  [x, hipY, z, w, len, part]: MobLimbSpec,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, hipY, z);
  pivot.add(boxMesh(resources, material, { size: [w, len, w], at: [0, -len / 2, 0], part }));
  return pivot;
}

export function buildMobRig(resources: MobResources, kind: MobKind): MobRig {
  const spec = MOB_MODELS[kind];
  const group = new THREE.Group();
  const torso = new THREE.Group();
  const material = resources.rigMaterial();
  group.add(torso);
  for (const specBox of spec.boxes) torso.add(boxMesh(resources, material, specBox));
  const legs = spec.legs.map((leg) => {
    const pivot = limb(resources, material, leg);
    group.add(pivot);
    return pivot;
  });
  const arms = (spec.arms ?? []).map((arm) => {
    const pivot = limb(resources, material, arm);
    pivot.rotation.x = spec.armPose ?? 0;
    torso.add(pivot);
    return pivot;
  });
  const healthAnchor = new THREE.Group();
  healthAnchor.position.y = MOB_DEFS[kind].height + MOB_TEXTURE_CONFIG.healthAnchorLift;
  torso.add(healthAnchor);
  return { kind, group, material, torso, legs, arms, healthAnchor, phase: 0, blend: 0 };
}
