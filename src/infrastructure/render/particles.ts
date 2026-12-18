import * as THREE from 'three/webgpu';

import { blockDef } from '../../config/blocks';
import { createParticleState, particleScale, spawnParticle, stepParticle } from './particle-sim';
import type { ParticleState } from './particle-sim';
import type { Vec3Like } from './sky';

/**
 * Pooled cube particles: one InstancedMesh, fixed capacity, zero
 * allocation after construction. Dead particles collapse to scale 0.
 * Owns GPU resources; dispose() releases them.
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

const DEFAULT_CAPACITY = 512;
const MIN_CAPACITY = 16;
const MAX_STEP_SECONDS = 0.05;
const UNKNOWN_BLOCK_COLOR = 0x9a9a9a;

export class Particles {
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #particles: ParticleState[] = [];
  readonly #rng: () => number;
  readonly #material: THREE.MeshBasicNodeMaterial;
  readonly #tmpMatrix = new THREE.Matrix4();
  readonly #tmpPosition = new THREE.Vector3();
  readonly #tmpQuaternion = new THREE.Quaternion();
  readonly #tmpEuler = new THREE.Euler();
  readonly #tmpScale = new THREE.Vector3();
  readonly #tmpColor = new THREE.Color();
  readonly #tmpColor2 = new THREE.Color();
  #cursor = 0;
  #aliveCount = 0;
  #disposed = false;

  constructor(scene?: THREE.Scene, options: ParticleOptions = {}) {
    const capacity =
      options.capacity !== undefined && Number.isFinite(options.capacity)
        ? Math.max(MIN_CAPACITY, Math.floor(options.capacity))
        : DEFAULT_CAPACITY;
    this.#rng = options.rng ?? Math.random;
    this.#material = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.#material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < capacity; i++) {
      this.#particles.push(createParticleState());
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
    return this.#aliveCount;
  }

  get capacity(): number {
    return this.#particles.length;
  }

  /** Spawn `count` cubes at `position` (voxel-centre coordinates). */
  burst(position: Vec3Like, color: number, count = 16, options: BurstOptions = {}): void {
    if (this.#disposed) return;
    const spec = {
      speed: options.speed ?? 2.6,
      up: options.up ?? 2.2,
      size: options.size ?? 0.11,
      lifeSeconds:
        options.lifeSeconds !== undefined && Number.isFinite(options.lifeSeconds) && options.lifeSeconds > 0
          ? options.lifeSeconds
          : 0.65,
      gravity: options.gravity ?? 18,
    };
    const jitter = options.jitter ?? 0.25;
    const spawnCount = Number.isFinite(count) ? Math.max(0, Math.min(Math.floor(count), this.#particles.length)) : 0;
    const baseColor = this.#tmpColor.setHex(color);
    for (let n = 0; n < spawnCount; n++) {
      const index = this.#cursor;
      this.#cursor = (this.#cursor + 1) % this.#particles.length;
      const particle = this.#particles[index];
      if (!particle) continue;
      if (!particle.alive) this.#aliveCount++;
      spawnParticle(particle, position, spec, this.#rng);
      const jitterFactor = 1 - jitter / 2 + this.#rng() * jitter;
      this.mesh.setColorAt(
        index,
        this.#tmpColor2.setRGB(baseColor.r * jitterFactor, baseColor.g * jitterFactor, baseColor.b * jitterFactor),
      );
      this.#writeInstance(index);
    }
    this.mesh.visible = this.#aliveCount > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Burst coloured like a block (its side colour). Unknown id = grey. */
  burstBlock(position: Vec3Like, blockId: number, count = 18, options: BurstOptions = {}): void {
    this.burst(position, blockDef(blockId)?.side ?? UNKNOWN_BLOCK_COLOR, count, options);
  }

  update(dtSeconds: number): void {
    if (this.#disposed) return;
    if (!(dtSeconds > 0) || this.#aliveCount === 0) {
      this.mesh.visible = this.#aliveCount > 0;
      return;
    }
    const dt = Math.min(dtSeconds, MAX_STEP_SECONDS);
    for (let i = 0; i < this.#particles.length; i++) {
      const particle = this.#particles[i];
      if (!particle?.alive) continue;
      if (!stepParticle(particle, dt)) this.#aliveCount--;
      this.#writeInstance(i);
    }
    this.mesh.visible = this.#aliveCount > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Day/night tint, matching WorldRenderer.setDaylight. */
  setDaylight(factor: number): void {
    if (this.#disposed) return;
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

  #writeInstance(index: number): void {
    const particle = this.#particles[index];
    if (!particle) return;
    const scale = particleScale(particle);
    this.#tmpEuler.set(particle.angleRadians, particle.angleRadians * 0.7, 0);
    this.#tmpMatrix.compose(
      this.#tmpPosition.set(particle.x, particle.y, particle.z),
      this.#tmpQuaternion.setFromEuler(this.#tmpEuler),
      this.#tmpScale.set(scale, scale, scale),
    );
    this.mesh.setMatrixAt(index, this.#tmpMatrix);
  }
}
