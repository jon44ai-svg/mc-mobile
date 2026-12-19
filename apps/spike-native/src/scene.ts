/**
 * Three.js scene for Spike B v2: sections are added progressively as
 * streaming meshes them. All imports from `three/webgpu` (+
 * `three/tsl`) so Metro resolves a single WebGPU build; no addons.
 * Kernel verts are interleaved (11 floats: pos3 normal3 uv2 colour3).
 */

import * as THREE from 'three/webgpu';
import { texture, uv, vertexColor } from 'three/tsl';

import { VERTEX_FLOATS } from './kernel';
import type { SectionMesh } from './kernel';
import { generateAtlasPixels } from './tiles';
import { WINDOW_BLOCKS, WINDOW_HEIGHT } from './world';

export const SKY_COLOR = 0x87b5d9;

/**
 * Atlas DataTexture upload. Rows are flipped so kernel UVs
 * (v1 = tile top) are correct; WebGPU data textures ignore flipY.
 * NearestFilter + no mipmaps keeps pixels crisp and avoids bleeding
 * between atlas tiles.
 */
export function createAtlasTexture(): THREE.DataTexture {
  const { data, width, height } = generateAtlasPixels();
  const flipped = new Uint8Array(width * height * 4);
  const rowBytes = width * 4;
  for (let row = 0; row < height; row++) {
    flipped.set(
      data.subarray(row * rowBytes, (row + 1) * rowBytes),
      (height - 1 - row) * rowBytes,
    );
  }
  const tex = new THREE.DataTexture(flipped, width, height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function toBufferGeometry(
  verts: Float32Array,
  indices: Uint32Array,
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const interleaved = new THREE.InterleavedBuffer(verts, VERTEX_FLOATS);
  geometry.setAttribute(
    'position',
    new THREE.InterleavedBufferAttribute(interleaved, 3, 0),
  );
  geometry.setAttribute(
    'normal',
    new THREE.InterleavedBufferAttribute(interleaved, 3, 3),
  );
  geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(interleaved, 2, 6));
  geometry.setAttribute(
    'color',
    new THREE.InterleavedBufferAttribute(interleaved, 3, 8),
  );
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export interface VoxelScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Add one meshed section; returns meshes added (0, 1 or 2). */
  addSection(mesh: SectionMesh): number;
  /** Remove and dispose all section meshes (remesh). */
  clearSections(): void;
  dispose(): void;
}

/**
 * Colour = atlas sample (TSL `texture`) x per-vertex colour (face
 * shade x AO x day tint, baked by the kernel). Leaves use alphaTest
 * cutout; water is a separate transparent bucket, depthWrite off.
 * Fog is matched to the 128 window so the edge fades like the game.
 */
export function createVoxelScene(): VoxelScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY_COLOR);
  scene.fog = new THREE.Fog(SKY_COLOR, 150, 340);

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
  // Centre the 128x32x128 window on the origin for orbiting.
  group.position.set(-WINDOW_BLOCKS / 2, -WINDOW_HEIGHT / 2, -WINDOW_BLOCKS / 2);
  scene.add(group);

  const geometries: THREE.BufferGeometry[] = [];
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);

  return {
    scene,
    camera,
    addSection(mesh: SectionMesh): number {
      let added = 0;
      if (mesh.opaqueQuads > 0) {
        const geometry = toBufferGeometry(mesh.opaqueVerts, mesh.opaqueIndices);
        geometries.push(geometry);
        group.add(new THREE.Mesh(geometry, opaqueMaterial));
        added++;
      }
      if (mesh.waterQuads > 0) {
        const geometry = toBufferGeometry(mesh.waterVerts, mesh.waterIndices);
        geometries.push(geometry);
        const water = new THREE.Mesh(geometry, waterMaterial);
        water.renderOrder = 1;
        group.add(water);
        added++;
      }
      return added;
    },
    clearSections(): void {
      for (const child of [...group.children]) group.remove(child);
      for (const geometry of geometries) geometry.dispose();
      geometries.length = 0;
    },
    dispose(): void {
      this.clearSections();
      opaqueMaterial.dispose();
      waterMaterial.dispose();
      atlas.dispose();
    },
  };
}

/** Position the camera on an orbit sphere around the window centre. */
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
