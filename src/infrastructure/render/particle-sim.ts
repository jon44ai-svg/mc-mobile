import type { Vec3Like } from './sky';

/** Pure particle simulation state; Particles owns the GPU mesh. */

export interface ParticleState {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  velocityX: number;
  velocityY: number;
  velocityZ: number;
  ageSeconds: number;
  lifeSeconds: number;
  size: number;
  gravity: number;
  spinRadiansPerSecond: number;
  angleRadians: number;
}

export interface BurstSpec {
  readonly speed: number;
  readonly up: number;
  readonly size: number;
  readonly lifeSeconds: number;
  readonly gravity: number;
}

export function createParticleState(): ParticleState {
  return {
    alive: false,
    x: 0,
    y: -100,
    z: 0,
    velocityX: 0,
    velocityY: 0,
    velocityZ: 0,
    ageSeconds: 0,
    lifeSeconds: 1,
    size: 0.1,
    gravity: 18,
    spinRadiansPerSecond: 0,
    angleRadians: 0,
  };
}

/** (Re)spawn one particle at a voxel-centre position. */
export function spawnParticle(particle: ParticleState, position: Vec3Like, spec: BurstSpec, rng: () => number): void {
  particle.alive = true;
  particle.x = position.x + (rng() - 0.5) * 0.7;
  particle.y = position.y + (rng() - 0.5) * 0.7;
  particle.z = position.z + (rng() - 0.5) * 0.7;
  const theta = rng() * Math.PI * 2;
  const radialSpeed = rng() * spec.speed;
  particle.velocityX = Math.cos(theta) * radialSpeed;
  particle.velocityZ = Math.sin(theta) * radialSpeed;
  particle.velocityY = spec.up * (0.4 + rng() * 0.9);
  particle.ageSeconds = 0;
  particle.lifeSeconds = spec.lifeSeconds * (0.6 + rng() * 0.8);
  particle.size = spec.size * (0.7 + rng() * 0.7);
  particle.gravity = spec.gravity;
  particle.spinRadiansPerSecond = (rng() - 0.5) * 12;
  particle.angleRadians = rng() * Math.PI;
}

/** Advance one particle; returns false when it died this step. */
export function stepParticle(particle: ParticleState, dtSeconds: number): boolean {
  particle.ageSeconds += dtSeconds;
  if (particle.ageSeconds >= particle.lifeSeconds) {
    particle.alive = false;
    return false;
  }
  particle.velocityY -= particle.gravity * dtSeconds;
  particle.x += particle.velocityX * dtSeconds;
  particle.y += particle.velocityY * dtSeconds;
  particle.z += particle.velocityZ * dtSeconds;
  particle.angleRadians += particle.spinRadiansPerSecond * dtSeconds;
  return true;
}

/** Render scale: shrinks to 0 over the last third of life. */
export function particleScale(particle: ParticleState): number {
  if (!particle.alive) return 0;
  const shrink = Math.min(1, ((particle.lifeSeconds - particle.ageSeconds) / particle.lifeSeconds) * 3);
  return particle.size * shrink;
}
