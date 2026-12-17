/**
 * Three.js scene construction for Spike B. All imports come from
 * `three/webgpu` (+ `three/tsl` for the node-material colour graph)
 * so Metro resolves a single WebGPU build; no addons are used.
 */

import * as THREE from 'three/webgpu';
import { texture, uv, vertexColor } from 'three/tsl';

import type { ChunkMesh, MeshData } from './mesher';
import { generateAtlasPixels } from './tiles';
import { WORLD_X, WORLD_Y, WORLD_Z } from './world';

export const SKY_COLOR = 0x87b5d9;

/**
 * Atlas DataTexture upload. Rows are flipped so mesher UVs
 * (v1 = tile top) are correct; WebGPU data textures ignore flipY.
 * NearestFilter + no mipmaps keeps pixels crisp and avoids bleeding
 * between atlas tiles.
 */
export function createAtlasTexture(): THREE.DataTexture {
  const { data, width, height } = generateAtlasPixels();
  const flipped = new Uint8Array(width * height * 4);
  const rowBytes = width * 4;
  for (let row = 0; row < height; row++) {
    flipped.set(data.subarray(row * rowBytes, (row + 1) * rowBytes), (height - 1 - row) * rowBytes);
  }
  const tex = new THREE.DataTexture(flipped, width, height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function toBufferGeometry(data: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export interface VoxelScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  dispose(): void;
}

/**
 * Build the scene from meshed chunks. Colour = atlas sample (TSL
 * `texture`) x per-vertex colour (face shade x AO x day tint, baked
 * by the mesher). Leaves use alphaTest cutout; water is a separate
 * transparent bucket with depthWrite off.
 */
export function buildVoxelScene(chunks: readonly ChunkMesh[]): VoxelScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY_COLOR);
  scene.fog = new THREE.Fog(SKY_COLOR, 70, 160);

  const atlas = createAtlasTexture();

  const opaqueMaterial = new THREE.MeshBasicNodeMaterial();
  opaqueMaterial.colorNode = texture(atlas, uv()).mul(vertexColor());
  opaqueMaterial.alphaTest = 0.5;
  opaqueMaterial.side = THREE.FrontSide;

  const waterMaterial = new THREE.MeshBasicNodeMaterial();
  waterMaterial.colorNode = texture(atlas, uv()).mul(vertexColor());
  waterMaterial.transparent = true;
  waterMaterial.depthWrite = false;
  waterMaterial.side = THREE.DoubleSide;

  const group = new THREE.Group();
  // Centre the 48x16x48 world on the origin for orbiting.
  group.position.set(-WORLD_X / 2, -WORLD_Y / 3, -WORLD_Z / 2);
  const geometries: THREE.BufferGeometry[] = [];
  for (const chunk of chunks) {
    if (chunk.opaque.quadCount > 0) {
      const geometry = toBufferGeometry(chunk.opaque);
      geometries.push(geometry);
      group.add(new THREE.Mesh(geometry, opaqueMaterial));
    }
    if (chunk.translucent.quadCount > 0) {
      const geometry = toBufferGeometry(chunk.translucent);
      geometries.push(geometry);
      const water = new THREE.Mesh(geometry, waterMaterial);
      water.renderOrder = 1;
      group.add(water);
    }
  }
  scene.add(group);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);

  return {
    scene,
    camera,
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      opaqueMaterial.dispose();
      waterMaterial.dispose();
      atlas.dispose();
    },
  };
}

/** Position the camera on an orbit sphere around the world centre. */
export function placeOrbitCamera(
  camera: THREE.PerspectiveCamera,
  yawRad: number,
  pitchRad: number,
  distance: number,
): void {
  const cp = Math.cos(pitchRad);
  camera.position.set(
    Math.sin(yawRad) * cp * distance,
    Math.sin(pitchRad) * distance,
    Math.cos(yawRad) * cp * distance,
  );
  camera.lookAt(0, 0, 0);
}
