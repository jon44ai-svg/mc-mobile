import * as THREE from 'three/webgpu';

import { blockDef } from '../../config/blocks';
import type { Vec3Like } from './sky';

/**
 * Pooled cube particles: one InstancedMesh, fixed capacity, zero
 * allocation after construction. Burst on block break/place, landing,
 * etc. Dead particles collapse to scale 0.
 */

export interface ParticleOptions {
  readonly capacity?: number;
  /** Injectable for deterministic tests/screenshots. */
  readonly rng?: () => number;
}

export interface BurstOptions {
  readonly speed?: number;
  /** Upward bias added to velocity. Default 2.2. */
  readonly up?: number;
  readonly size?: number;
  readonly lifeSeconds?: number;
  readonly gravity?: number;
  /** Colour jitter amount 0..1. Default 0.25. */
  readonly jitter?: number;
}

interface Particle {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
  spin: number;
  angle: number;
}

export class Particles {
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #particles: Particle[] = [];
  readonly #rng: () => number;
  readonly #material: THREE.MeshBasicNodeMaterial;
  readonly #tmpMatrix = new THREE.Matrix4();
  readonly #tmpPos = new THREE.Vector3();
  readonly #tmpQuat = new THREE.Quaternion();
  readonly #tmpEuler = new THREE.Euler();
  readonly #tmpScale = new THREE.Vector3();
  readonly #tmpColor = new THREE.Color();
  readonly #tmpColor2 = new THREE.Color();
  #cursor = 0;
  #alive = 0;
  #disposed = false;

  constructor(scene?: THREE.Scene, options: ParticleOptions = {}) {
    const capacity = Number.isFinite(options.capacity) ? Math.max(16, Math.floor(options.capacity as number)) : 512;
    this.#rng = options.rng ?? Math.random;
    this.#material = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.#material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < capacity; i++) {
      this.#particles.push({
        alive: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        size: 0.1,
        gravity: 18,
        spin: 0,
        angle: 0,
      });
      this.mesh.setColorAt(i, this.#tmpColor.setHex(0xffffff));
      this.#writeInstance(i);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.mesh.instanceColor.needsUpdate = true;
    }
    this.mesh.visible = false;
    scene?.add(this.mesh);
  }

  get aliveCount(): number {
    return this.#alive;
  }

  get capacity(): number {
    return this.#particles.length;
  }

  /** Spawn `count` cubes at `pos` (voxel-centre coordinates). */
  burst(pos: Vec3Like, color: number, count = 16, options: BurstOptions = {}): void {
    if (this.#disposed) return;
    const speed = options.speed ?? 2.6;
    const up = options.up ?? 2.2;
    const size = options.size ?? 0.11;
    const life =
      Number.isFinite(options.lifeSeconds) && (options.lifeSeconds as number) > 0
        ? (options.lifeSeconds as number)
        : 0.65;
    count = Number.isFinite(count) ? Math.max(0, Math.min(Math.floor(count), this.#particles.length)) : 0;
    const gravity = options.gravity ?? 18;
    const jitter = options.jitter ?? 0.25;
    const base = this.#tmpColor.setHex(color);
    for (let n = 0; n < count; n++) {
      const i = this.#cursor;
      this.#cursor = (this.#cursor + 1) % this.#particles.length;
      const p = this.#particles[i];
      if (!p) continue;
      if (!p.alive) this.#alive++;
      p.alive = true;
      p.x = pos.x + (this.#rng() - 0.5) * 0.7;
      p.y = pos.y + (this.#rng() - 0.5) * 0.7;
      p.z = pos.z + (this.#rng() - 0.5) * 0.7;
      const theta = this.#rng() * Math.PI * 2;
      const radial = this.#rng() * speed;
      p.vx = Math.cos(theta) * radial;
      p.vz = Math.sin(theta) * radial;
      p.vy = up * (0.4 + this.#rng() * 0.9);
      p.age = 0;
      p.life = life * (0.6 + this.#rng() * 0.8);
      p.size = size * (0.7 + this.#rng() * 0.7);
      p.gravity = gravity;
      p.spin = (this.#rng() - 0.5) * 12;
      p.angle = this.#rng() * Math.PI;
      const f = 1 - jitter / 2 + this.#rng() * jitter;
      this.mesh.setColorAt(i, this.#tmpColor2.setRGB(base.r * f, base.g * f, base.b * f));
      this.#writeInstance(i);
    }
    this.mesh.visible = this.#alive > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Burst coloured like a block (its side colour). Unknown id = grey. */
  burstBlock(pos: Vec3Like, blockId: number, count = 18, options: BurstOptions = {}): void {
    this.burst(pos, blockDef(blockId)?.side ?? 0x9a9a9a, count, options);
  }

  update(dtSeconds: number): void {
    if (this.#disposed || !(dtSeconds > 0) || this.#alive === 0) {
      this.mesh.visible = this.#alive > 0;
      return;
    }
    const dt = Math.min(dtSeconds, 0.05);
    for (let i = 0; i < this.#particles.length; i++) {
      const p = this.#particles[i];
      if (!p?.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.#alive--;
        this.#writeInstance(i);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.angle += p.spin * dt;
      this.#writeInstance(i);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Day/night tint, matching WorldRenderer.setDaylight. */
  setDaylight(factor: number): void {
    const f = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    this.#material.color.setRGB(0.3 + 0.7 * f, 0.36 + 0.64 * f, 0.55 + 0.45 * f);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.#material.dispose();
    this.mesh.dispose();
  }

  #writeInstance(i: number): void {
    const p = this.#particles[i];
    if (!p) return;
    const shrink = p.alive ? Math.min(1, ((p.life - p.age) / p.life) * 3) : 0;
    const s = p.size * shrink;
    this.#tmpEuler.set(p.angle, p.angle * 0.7, 0);
    this.#tmpMatrix.compose(
      this.#tmpPos.set(p.x, p.y, p.z),
      this.#tmpQuat.setFromEuler(this.#tmpEuler),
      this.#tmpScale.set(s, s, s),
    );
    this.mesh.setMatrixAt(i, this.#tmpMatrix);
  }
}
