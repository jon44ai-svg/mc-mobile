import * as THREE from 'three/webgpu';

import { MOB_TEXTURE_CONFIG } from '../../config/mob-textures';
import { MOB_DEFS } from '../../domain/entities';
import type { MobKind } from '../../domain/entities';
import { MOB_MODELS } from './mob-models';
import type { MobBoxSpec, MobLimbSpec } from './mob-models';
import { MOB_FACE_ORDER, createMobAtlasTexture, mobFaceUvRect } from './mob-textures';
import type { MobPartKey } from './mob-textures';

export interface MobRig {
  readonly kind: MobKind;
  readonly group: THREE.Group;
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

/** Unit cube with each face's UVs remapped into the part's atlas tiles. */
function partGeometry(part: MobPartKey): THREE.BoxGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const uv = geometry.getAttribute('uv');
  MOB_FACE_ORDER.forEach((face, faceIndex) => {
    const rect = mobFaceUvRect(part, face);
    for (let vertex = 0; vertex < 4; vertex++) {
      const index = faceIndex * 4 + vertex;
      const u = uv.getX(index);
      const v = uv.getY(index);
      uv.setXY(index, rect.u0 + u * (rect.u1 - rect.u0), rect.v0 + v * (rect.v1 - rect.v0));
    }
  });
  uv.needsUpdate = true;
  return geometry;
}

/**
 * Per-renderer shared resources: one mob atlas texture, one material
 * for every part (daylight tint via material colour), and one
 * UV-remapped unit cube per part. Owned by MobRenderer so
 * dispose() is exact.
 */
export class MobResources {
  readonly #texture = createMobAtlasTexture();
  readonly #material = new THREE.MeshBasicNodeMaterial({ map: this.#texture });
  readonly #geometries = new Map<MobPartKey, THREE.BoxGeometry>();

  geometryFor(part: MobPartKey): THREE.BoxGeometry {
    let geometry = this.#geometries.get(part);
    if (!geometry) {
      geometry = partGeometry(part);
      this.#geometries.set(part, geometry);
    }
    return geometry;
  }

  get material(): THREE.MeshBasicNodeMaterial {
    return this.#material;
  }

  setDaylight(factor: number): void {
    const f = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    this.#material.color.setRGB(0.3 + 0.7 * f, 0.36 + 0.64 * f, 0.55 + 0.45 * f);
  }

  dispose(): void {
    for (const geometry of this.#geometries.values()) geometry.dispose();
    this.#geometries.clear();
    this.#material.dispose();
    this.#texture.dispose();
  }
}

function boxMesh(resources: MobResources, spec: MobBoxSpec): THREE.Mesh {
  const mesh = new THREE.Mesh(resources.geometryFor(spec.part), resources.material);
  mesh.scale.set(spec.size[0], spec.size[1], spec.size[2]);
  mesh.position.set(spec.at[0], spec.at[1], spec.at[2]);
  return mesh;
}

/** Leg/arm hanging from a pivot at (x, hipY, z); swings around X. */
function limb(resources: MobResources, [x, hipY, z, w, len, part]: MobLimbSpec): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, hipY, z);
  pivot.add(boxMesh(resources, { size: [w, len, w], at: [0, -len / 2, 0], part }));
  return pivot;
}

export function buildMobRig(resources: MobResources, kind: MobKind): MobRig {
  const spec = MOB_MODELS[kind];
  const group = new THREE.Group();
  const torso = new THREE.Group();
  group.add(torso);
  for (const specBox of spec.boxes) torso.add(boxMesh(resources, specBox));
  const legs = spec.legs.map((leg) => {
    const pivot = limb(resources, leg);
    group.add(pivot);
    return pivot;
  });
  const arms = (spec.arms ?? []).map((arm) => {
    const pivot = limb(resources, arm);
    pivot.rotation.x = spec.armPose ?? 0;
    torso.add(pivot);
    return pivot;
  });
  const healthAnchor = new THREE.Group();
  healthAnchor.position.y = MOB_DEFS[kind].height + MOB_TEXTURE_CONFIG.healthAnchorLift;
  torso.add(healthAnchor);
  return { kind, group, torso, legs, arms, healthAnchor, phase: 0, blend: 0 };
}
