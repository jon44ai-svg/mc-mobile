import * as THREE from 'three/webgpu';

import type { Mob, MobKind } from '../../domain/entities';
import { MOB_MODELS } from './mob-models';
import { MobResources, buildMobRig } from './mob-rig';
import type { MobRig } from './mob-rig';

/**
 * Pooled box-model mob rendering. Model front faces +Z locally;
 * sync() rotates by mob.yaw + PI to match domain facing. Parts are
 * textured from the procedural mob atlas (mob-textures.ts) through
 * one shared MeshBasicNodeMaterial, matching the mesher's
 * baked-shade look. Health bars attach to rig.healthAnchor (seam
 * only; bars themselves live in the health stream). Owns shared
 * GPU resources; dispose() releases them.
 */

const MAX_POOLED_RIGS_PER_KIND = 8;
/** Extra scale at the instant of a hit, decaying with the flash. */
const HURT_PULSE_SCALE = 0.16;

export class MobRenderer {
  /** Add to the scene once; sync() manages children. */
  readonly group = new THREE.Group();
  readonly #active = new Map<number, MobRig>();
  readonly #pool = new Map<MobKind, MobRig[]>();
  readonly #resources = new MobResources();
  #disposed = false;

  /** Number of mobs currently rendered. */
  get size(): number {
    return this.#active.size;
  }

  /** Day/night tint matching WorldRenderer.setDaylight. */
  setDaylight(factor: number): void {
    if (this.#disposed) return;
    this.#resources.setDaylight(factor);
    for (const rig of this.#active.values()) this.#resources.applyTint(rig.material, 0);
  }

  /**
   * Reconcile rendered rigs with the live mob list and advance
   * animation. Rigs for vanished mobs return to a per-kind pool.
   */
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

  #acquire(kind: MobKind): MobRig {
    const pooled = this.#pool.get(kind)?.pop();
    const rig = pooled ?? buildMobRig(this.#resources, kind);
    rig.phase = 0;
    rig.blend = 0;
    rig.group.visible = true;
    this.group.add(rig.group);
    return rig;
  }

  #release(id: number, rig: MobRig): void {
    this.#active.delete(id);
    rig.group.visible = false;
    this.group.remove(rig.group);
    const pool = this.#pool.get(rig.kind) ?? [];
    if (pool.length < MAX_POOLED_RIGS_PER_KIND) pool.push(rig);
    else rig.material.dispose();
    this.#pool.set(rig.kind, pool);
  }

  #pose(rig: MobRig, mob: Mob, dt: number): void {
    const speed = mob.body.horizontalSpeed;
    const moving = speed > 0.25 && mob.body.onGround;
    rig.blend += ((moving ? 1 : 0) - rig.blend) * Math.min(1, dt * 10);
    if (moving) rig.phase += dt * speed * 2.4;

    const spec = MOB_MODELS[mob.kind];
    const bob = Math.abs(Math.sin(rig.phase)) * spec.bob * rig.blend;
    // Red flash + scale pop, both decaying with the hurt timer.
    const flash = mob.hurtFlashFraction;
    const hurtPulse = 1 + HURT_PULSE_SCALE * flash;
    this.#resources.applyTint(rig.material, flash);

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
    for (const rig of this.#active.values()) rig.material.dispose();
    for (const pool of this.#pool.values()) for (const rig of pool) rig.material.dispose();
    this.#active.clear();
    this.#pool.clear();
    this.group.clear();
    this.#resources.dispose();
  }
}
