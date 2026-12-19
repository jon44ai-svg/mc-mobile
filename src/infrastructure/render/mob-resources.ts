import * as THREE from 'three/webgpu';

import { MOB_FACE_ORDER, createMobAtlasTexture, mobFaceUvRect } from './mob-textures';
import type { MobPartKey } from './mob-textures';

/** Daylight base tint + hurt-flash crush/boost (flash 1 = saturated red). */
const MOB_TINT = Object.freeze({
  dayRedBase: 0.3,
  dayRedPerFactor: 0.7,
  dayGreenBase: 0.36,
  dayGreenPerFactor: 0.64,
  dayBlueBase: 0.55,
  dayBluePerFactor: 0.45,
  flashRedBoost: 0.9,
  flashCrush: 0.88,
});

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
  #daylightFactor = 1;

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
    this.#daylightFactor = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    this.applyTint(this.#material, 0);
  }

  /** Fresh per-rig material, pre-tinted to current daylight. */
  rigMaterial(): THREE.MeshBasicNodeMaterial {
    const material = this.#material.clone();
    this.applyTint(material, 0);
    return material;
  }

  /**
   * Daylight tint with an optional hurt flash: flash 0 = plain
   * daylight, 1 = saturated red (green/blue crushed, red boosted).
   */
  applyTint(material: THREE.MeshBasicNodeMaterial, flash: number): void {
    const f = this.#daylightFactor;
    const k = Math.min(1, Math.max(0, flash));
    const t = MOB_TINT;
    material.color.setRGB(
      (t.dayRedBase + t.dayRedPerFactor * f) * (1 + t.flashRedBoost * k),
      (t.dayGreenBase + t.dayGreenPerFactor * f) * (1 - t.flashCrush * k),
      (t.dayBlueBase + t.dayBluePerFactor * f) * (1 - t.flashCrush * k),
    );
  }

  dispose(): void {
    for (const geometry of this.#geometries.values()) geometry.dispose();
    this.#geometries.clear();
    this.#material.dispose();
    this.#texture.dispose();
  }
}
