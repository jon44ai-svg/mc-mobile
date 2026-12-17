import * as THREE from 'three/webgpu';

import { AIR, blockDef } from '../../config/blocks';
import { TILE_INDEX, tileUvRect } from './mesher-kernel';
import { createAtlasTexture } from './texture-atlas';

/**
 * Held-block viewmodel: a small atlas-textured cube (or crossed quads
 * for flower/torch) parented to the camera, bottom-right, with a swing
 * animation and idle bob.
 *
 * Integrator note: the camera itself must be added to the scene
 * (`scene.add(camera)`) or children of it will not render.
 */

export interface ViewModelOptions {
  /** Shared atlas texture; created (and owned) when omitted. */
  readonly atlas?: THREE.Texture;
  /** Cube edge in camera-space units. Default 0.3. */
  readonly size?: number;
}

const SWING_SECONDS = 0.28;

export class ViewModel {
  readonly group: THREE.Group;
  readonly #atlas: THREE.Texture;
  readonly #ownsAtlas: boolean;
  readonly #material: THREE.MeshBasicNodeMaterial;
  readonly #cube: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #cross: THREE.Group;
  readonly #basePos: THREE.Vector3;
  readonly #camera: THREE.Camera;
  #blockId: number = AIR;
  #swingT = 1; // 1 = at rest
  #bobPhase = 0;
  #disposed = false;

  constructor(camera: THREE.Camera, options: ViewModelOptions = {}) {
    this.#ownsAtlas = options.atlas === undefined;
    this.#atlas = options.atlas ?? createAtlasTexture();
    const size = options.size ?? 0.3;
    this.#camera = camera;
    this.#material = new THREE.MeshBasicNodeMaterial({
      map: this.#atlas,
      alphaTest: 0.5,
      depthTest: false, // HUD-style: never clips into walls
      fog: false,
    });

    this.group = new THREE.Group();
    this.group.name = 'viewmodel';
    this.#basePos = new THREE.Vector3(0.52, -0.48, -0.85);
    this.group.position.copy(this.#basePos);
    this.group.rotation.set(0.12, -0.55, 0.05);

    this.#cube = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), this.#material);
    this.group.add(this.#cube);

    // Crossed quads for flower/torch-style blocks.
    this.#cross = new THREE.Group();
    for (const rotY of [Math.PI / 4, -Math.PI / 4]) {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.#material);
      quad.rotation.y = rotY;
      this.#cross.add(quad);
    }
    this.#cross.visible = false;
    this.group.add(this.#cross);

    this.group.visible = false;
    this.group.renderOrder = 999;
    camera.add(this.group);
  }

  get blockId(): number {
    return this.#blockId;
  }

  /** Show a block (AIR/null hides the viewmodel). Unknown ids hide too. */
  setBlock(blockId: number | null): void {
    if (this.#disposed) return;
    const def = blockId === null ? undefined : blockDef(blockId);
    this.#blockId = def === undefined ? AIR : (blockId ?? AIR);
    if (def === undefined) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.#material.transparent = def.transparency === 'translucent';
    this.#material.alphaTest = def.transparency === 'translucent' ? 0 : 0.5;
    this.#material.needsUpdate = true;
    if (def.cross) {
      this.#cube.visible = false;
      this.#cross.visible = true;
      this.#applyTileToCross(def.tiles.side);
    } else {
      this.#cross.visible = false;
      this.#cube.visible = true;
      this.#applyTilesToCube(def.tiles.top, def.tiles.side, def.tiles.bottom);
    }
  }

  /** Start (or restart) the swing animation. */
  swing(): void {
    if (this.#swingT > 0.55) this.#swingT = 0; // no mid-arc snap on rapid clicks
  }

  get swinging(): boolean {
    return this.#swingT < 1;
  }

  /**
   * Advance animation. `bobAmount` 0..1 scales idle bob (e.g. from
   * player speed); default gentle idle.
   */
  update(dtSeconds: number, bobAmount = 0.35): void {
    if (this.#disposed) return;
    if (!this.group.visible) {
      this.#swingT = 1;
      return;
    }
    const dt = Math.max(0, Math.min(dtSeconds, 0.05));
    this.#bobPhase += dt * (2 + bobAmount * 6);
    const bobY = Math.sin(this.#bobPhase) * 0.012 * (0.4 + bobAmount);
    const bobX = Math.cos(this.#bobPhase * 0.5) * 0.008 * (0.4 + bobAmount);

    let swingRotX = 0;
    let swingY = 0;
    let swingZ = 0;
    if (this.#swingT < 1) {
      this.#swingT = Math.min(1, this.#swingT + dt / SWING_SECONDS);
      const t = this.#swingT;
      const arc = Math.sin(t * Math.PI);
      swingRotX = -arc * 1.15;
      swingY = -arc * 0.16;
      swingZ = -arc * 0.22;
    }

    // Portrait: keep the cube on-screen by clamping x to the frustum.
    let baseX = this.#basePos.x;
    const cam = this.#camera as THREE.PerspectiveCamera;
    if (typeof cam.fov === 'number' && typeof cam.aspect === 'number' && cam.aspect > 0) {
      const halfH = Math.tan((cam.fov * Math.PI) / 180 / 2) * Math.abs(this.#basePos.z);
      baseX = Math.min(baseX, halfH * cam.aspect * 0.72);
    }
    this.group.position.set(baseX + bobX, this.#basePos.y + bobY + swingY, this.#basePos.z + swingZ);
    this.group.rotation.set(0.12 + swingRotX, -0.55, 0.05);
  }

  /** Day/night tint, matching WorldRenderer.setDaylight. */
  setDaylight(factor: number): void {
    const f = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    // Held item stays a touch brighter than the world at night.
    const lift = 0.45 + 0.55 * f;
    this.#material.color.setRGB(lift, lift, Math.min(1, lift * 1.08));
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.group.removeFromParent();
    this.#cube.geometry.dispose();
    for (const child of this.#cross.children) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    this.#material.dispose();
    if (this.#ownsAtlas) this.#atlas.dispose();
  }

  /** Remap BoxGeometry UVs: face order +x,-x,+y,-y,+z,-z, 4 verts each. */
  #applyTilesToCube(top: string, side: string, bottom: string): void {
    const uv = this.#cube.geometry.getAttribute('uv');
    const tiles = [side, side, top, bottom, side, side];
    for (let face = 0; face < 6; face++) {
      const rect = tileUvRect(TILE_INDEX[tiles[face] ?? ''] ?? 0);
      for (let i = 0; i < 4; i++) {
        const v = face * 4 + i;
        // Canonical BoxGeometry face UVs: (0,1),(1,1),(0,0),(1,0).
        // Remap from these, not current values, so setBlock is idempotent.
        const u = i === 1 || i === 3 ? 1 : 0;
        const w = i === 0 || i === 1 ? 1 : 0;
        uv.setXY(v, rect.u0 + u * (rect.u1 - rect.u0), rect.v0 + w * (rect.v1 - rect.v0));
      }
    }
    uv.needsUpdate = true;
  }

  #applyTileToCross(tile: string): void {
    const rect = tileUvRect(TILE_INDEX[tile] ?? 0);
    for (const child of this.#cross.children) {
      if (!(child instanceof THREE.Mesh)) continue;
      const uv = child.geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        // PlaneGeometry UVs start as the unit square; remap from the
        // canonical corners by position in the attribute.
        const cornerU = i === 1 || i === 3 ? 1 : 0;
        const cornerV = i === 0 || i === 1 ? 1 : 0;
        uv.setXY(i, rect.u0 + cornerU * (rect.u1 - rect.u0), rect.v0 + cornerV * (rect.v1 - rect.v0));
      }
      uv.needsUpdate = true;
    }
  }
}
