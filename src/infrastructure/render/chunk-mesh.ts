import * as THREE from 'three/webgpu';

import type { ChunkMesh, MeshBuffers } from './mesher-tiles';

/** Chunk mesh object lifetime: swap geometry in place, dispose old. */

export type ChunkMeshObject = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;

export interface ChunkMeshSlots {
  opaqueMesh: ChunkMeshObject | null;
  translucentMesh: ChunkMeshObject | null;
  quadsOpaque: number;
  quadsTranslucent: number;
  meshed: boolean;
}

function geometryFromBuffers(buffers: MeshBuffers): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function swapMesh(
  group: THREE.Group,
  existing: ChunkMeshObject | null,
  buffers: MeshBuffers,
  material: THREE.MeshBasicNodeMaterial,
  renderOrder: number,
  origin: { readonly x: number; readonly y: number; readonly z: number },
): ChunkMeshObject | null {
  if (buffers.quadCount === 0) {
    if (existing) {
      existing.removeFromParent();
      existing.geometry.dispose();
    }
    return null;
  }
  const geometry = geometryFromBuffers(buffers);
  if (existing) {
    existing.geometry.dispose();
    existing.geometry = geometry;
    return existing;
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(origin.x, origin.y, origin.z);
  mesh.renderOrder = renderOrder;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  group.add(mesh);
  return mesh;
}

export function installChunkMesh(
  slots: ChunkMeshSlots,
  group: THREE.Group,
  mesh: ChunkMesh,
  materials: {
    readonly opaque: THREE.MeshBasicNodeMaterial;
    readonly translucent: THREE.MeshBasicNodeMaterial;
  },
  origin: { readonly x: number; readonly y: number; readonly z: number },
): void {
  slots.meshed = true;
  slots.quadsOpaque = mesh.opaque.quadCount;
  slots.quadsTranslucent = mesh.translucent.quadCount;
  slots.opaqueMesh = swapMesh(group, slots.opaqueMesh, mesh.opaque, materials.opaque, 0, origin);
  slots.translucentMesh = swapMesh(group, slots.translucentMesh, mesh.translucent, materials.translucent, 1, origin);
}

export function disposeChunkMesh(slots: ChunkMeshSlots): void {
  slots.opaqueMesh?.removeFromParent();
  slots.translucentMesh?.removeFromParent();
  slots.opaqueMesh?.geometry.dispose();
  slots.translucentMesh?.geometry.dispose();
  slots.opaqueMesh = null;
  slots.translucentMesh = null;
}

/** Move kept meshes to a new section origin (window shift remap). */
export function repositionChunkMesh(
  slots: ChunkMeshSlots,
  origin: { readonly x: number; readonly y: number; readonly z: number },
): void {
  for (const mesh of [slots.opaqueMesh, slots.translucentMesh]) {
    if (!mesh) continue;
    mesh.position.set(origin.x, origin.y, origin.z);
    mesh.updateMatrix();
  }
}
