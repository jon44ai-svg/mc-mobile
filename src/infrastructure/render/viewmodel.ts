import * as THREE from 'three/webgpu';

import { AIR, blockDef } from '../../config/blocks';
import { createAtlasTexture } from './texture-atlas';
import { applyTileToCrossGeometries, applyTilesToCubeGeometry } from './viewmodel-uv';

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
const DEFAULT_SIZE = 0.3;

export class ViewModel {
  readonly group: THREE.Group;
  readonly #atlas: THREE.Texture;
  readonly #ownsAtlas: boolean;
  readonly #material: THREE.MeshBasicNodeMaterial;
  readonly #cube: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #cross: THREE.Group;
  readonly #crossGeometries: THREE.PlaneGeometry[] = [];
  readonly #basePos: THREE.Vector3;
  readonly #camera: THREE.Camera;
  #blockId: number = AIR;
  #swingT = 1; // 1 = at rest
  #bobPhase = 0;
  #disposed = false;

  constructor(camera: THREE.Camera, options: ViewModelOptions = {}) {
    this.#ownsAtlas = options.atlas === undefined;
    this.#atlas = options.atlas ?? createAtlasTexture();
    const size =
      options.size !== undefined && Number.isFinite(options.size) && options.size > 0 ? options.size : DEFAULT_SIZE;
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
      const geometry = new THREE.PlaneGeometry(size, size);
      this.#crossGeometries.push(geometry);
      const quad = new THREE.Mesh(geometry, this.#material);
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
      applyTileToCrossGeometries(this.#crossGeometries, def.tiles.side);
    } else {
      this.#cross.visible = false;
      this.#cube.visible = true;
      applyTilesToCubeGeometry(this.#cube.geometry, def.tiles.top, def.tiles.side, def.tiles.bottom);
    }
  }

  /** Start (or restart) the swing animation. */
  swing(): void {
    if (this.#disposed) return;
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
    if (this.#camera instanceof THREE.PerspectiveCamera && this.#camera.aspect > 0) {
      const halfHeight = Math.tan((this.#camera.fov * Math.PI) / 180 / 2) * Math.abs(this.#basePos.z);
      baseX = Math.min(baseX, halfHeight * this.#camera.aspect * 0.72);
    }
    this.group.position.set(baseX + bobX, this.#basePos.y + bobY + swingY, this.#basePos.z + swingZ);
    this.group.rotation.set(0.12 + swingRotX, -0.55, 0.05);
  }

  /** Day/night tint, matching WorldRenderer.setDaylight. */
  setDaylight(factor: number): void {
    if (this.#disposed) return;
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
    for (const geometry of this.#crossGeometries) geometry.dispose();
    this.#material.dispose();
    if (this.#ownsAtlas) this.#atlas.dispose();
  }
}
