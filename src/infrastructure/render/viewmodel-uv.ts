import type * as THREE from 'three/webgpu';

import { TILE_INDEX, tileUvRect } from './mesher-tiles';

/**
 * Remap geometry UVs onto atlas tiles from canonical corners, so
 * repeated setBlock calls are idempotent.
 */

/** BoxGeometry face order +x,-x,+y,-y,+z,-z, 4 verts each. */
export function applyTilesToCubeGeometry(
  geometry: THREE.BoxGeometry,
  topTile: string,
  sideTile: string,
  bottomTile: string,
): void {
  const uv = geometry.getAttribute('uv');
  const tiles = [sideTile, sideTile, topTile, bottomTile, sideTile, sideTile];
  for (let face = 0; face < 6; face++) {
    const rect = tileUvRect(TILE_INDEX[tiles[face] ?? ''] ?? 0);
    for (let i = 0; i < 4; i++) {
      const vertex = face * 4 + i;
      // Canonical BoxGeometry face UVs: (0,1),(1,1),(0,0),(1,0).
      const u = i === 1 || i === 3 ? 1 : 0;
      const v = i === 0 || i === 1 ? 1 : 0;
      uv.setXY(vertex, rect.u0 + u * (rect.u1 - rect.u0), rect.v0 + v * (rect.v1 - rect.v0));
    }
  }
  uv.needsUpdate = true;
}

export function applyTileToCrossGeometries(geometries: readonly THREE.PlaneGeometry[], tile: string): void {
  const rect = tileUvRect(TILE_INDEX[tile] ?? 0);
  for (const geometry of geometries) {
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      // PlaneGeometry UVs start as the unit square.
      const cornerU = i === 1 || i === 3 ? 1 : 0;
      const cornerV = i === 0 || i === 1 ? 1 : 0;
      uv.setXY(i, rect.u0 + cornerU * (rect.u1 - rect.u0), rect.v0 + cornerV * (rect.v1 - rect.v0));
    }
    uv.needsUpdate = true;
  }
}
