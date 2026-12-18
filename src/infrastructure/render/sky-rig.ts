import * as THREE from 'three/webgpu';

import type { CloudPuff } from './sky-palette';

/** Sky scene-graph pieces; construction only, Sky owns update/dispose. */

export type SkyDome = THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial>;
export type SkyDisc = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
export type SkyStars = THREE.Points<THREE.BufferGeometry, THREE.PointsNodeMaterial>;
export type SkyClouds = THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicNodeMaterial>;
export type SkySkirt = THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicNodeMaterial>;

const STAR_COUNT = 700;

export function buildSkyDome(radius: number): SkyDome {
  const geometry = new THREE.SphereGeometry(radius, 24, 14);
  const vertexCount = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  const dome = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

/** Square sun/moon disc (blocky, like the world). */
export function buildSkyDisc(size: number, color: number): SkyDisc {
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicNodeMaterial({ color, fog: false, depthWrite: false, transparent: true }),
  );
  disc.renderOrder = -9;
  disc.frustumCulled = false;
  return disc;
}

export function buildSkyStars(radius: number, rng: () => number): SkyStars {
  const positions = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = rng() * Math.PI * 2;
    const y = rng() * 0.95 + 0.03;
    const ringRadius = Math.sqrt(1 - y * y) * radius * 0.98;
    positions[i * 3] = Math.cos(theta) * ringRadius;
    positions[i * 3 + 1] = y * radius * 0.98;
    positions[i * 3 + 2] = Math.sin(theta) * ringRadius;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(
    geometry,
    new THREE.PointsNodeMaterial({
      color: 0xffffff,
      size: 2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    }),
  );
  stars.renderOrder = -8;
  stars.frustumCulled = false;
  return stars;
}

export function buildSkyClouds(puffs: readonly CloudPuff[]): SkyClouds {
  const clouds = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicNodeMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      fog: false,
      depthWrite: false,
    }),
    puffs.length,
  );
  clouds.renderOrder = -7;
  clouds.frustumCulled = false;
  clouds.count = puffs.length;
  return clouds;
}

/** Ground skirt: extends the world to the horizon under the fog. */
export function buildSkySkirt(radius: number): SkySkirt {
  const skirt = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 40),
    new THREE.MeshBasicNodeMaterial({ color: 0x4a7048 }),
  );
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.y = -0.05;
  skirt.renderOrder = -6;
  return skirt;
}
