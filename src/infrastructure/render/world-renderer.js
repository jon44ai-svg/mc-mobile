import * as THREE from 'three';
import { AIR, BLOCKS } from '../../config/blocks.js';
import { hash3 } from '../../domain/terrain/hash.js';

/** Face table: direction, which color slot, baked light shade, quad corners. */
const FACES = [
  { dir: [-1, 0, 0], face: 'side',   shade: 0.72, corners: [[0,1,0],[0,0,0],[0,1,1],[0,0,1]] },
  { dir: [ 1, 0, 0], face: 'side',   shade: 0.72, corners: [[1,1,1],[1,0,1],[1,1,0],[1,0,0]] },
  { dir: [ 0,-1, 0], face: 'bottom', shade: 0.50, corners: [[1,0,1],[0,0,1],[1,0,0],[0,0,0]] },
  { dir: [ 0, 1, 0], face: 'top',    shade: 1.00, corners: [[0,1,1],[1,1,1],[0,1,0],[1,1,0]] },
  { dir: [ 0, 0,-1], face: 'side',   shade: 0.85, corners: [[1,0,0],[0,0,0],[1,1,0],[0,1,0]] },
  { dir: [ 0, 0, 1], face: 'side',   shade: 0.85, corners: [[0,0,1],[1,0,1],[0,1,1],[1,1,1]] },
];

/**
 * Three.js adapter that turns the voxel world into ONE merged mesh
 * (visible faces only, baked lighting + per-block color jitter).
 *
 * Single Responsibility: meshing + mesh lifetime. It observes the world
 * through the public onChange contract and only rebuilds when marked dirty.
 * Swapping the graphics backend means replacing this class, not the game.
 */
export class WorldRenderer {
  /**
   * @param {import('../../domain/world.js').World} world
   * @param {THREE.Scene} scene
   */
  constructor(world, scene) {
    this.world = world;
    this.dirty = true;
    this.material = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    world.onChange(() => { this.dirty = true; });

    /** @type {Record<number, {top: THREE.Color, side: THREE.Color, bottom: THREE.Color}>} */
    this.colors = {};
    for (const [id, b] of Object.entries(BLOCKS)) {
      this.colors[id] = {
        top: new THREE.Color(b.top),
        side: new THREE.Color(b.side),
        bottom: new THREE.Color(b.bottom),
      };
    }
  }

  /** Rebuild the merged geometry from current world state. */
  rebuild() {
    const w = this.world;
    const pos = [];
    const col = [];
    const idx = [];
    const c = new THREE.Color();

    for (let y = 0; y < w.sy; y++) {
      for (let z = 0; z < w.sz; z++) {
        for (let x = 0; x < w.sx; x++) {
          const id = w.data[(y * w.sz + z) * w.sx + x];
          if (id === AIR) continue;
          const cols = this.colors[id];
          if (!cols) continue; // unknown id: skip rather than crash
          const jitter = 0.93 + 0.07 * hash3(x, y, z);
          for (const f of FACES) {
            if (w.get(x + f.dir[0], y + f.dir[1], z + f.dir[2]) !== AIR) continue;
            c.copy(cols[f.face]).multiplyScalar(f.shade * jitter);
            const base = pos.length / 3;
            for (const p of f.corners) {
              pos.push(x + p[0], y + p[1], z + p[2]);
              col.push(c.r, c.g, c.b);
            }
            idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
          }
        }
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.dirty = false;
  }

  /** Called once per frame. */
  update() {
    if (this.dirty) this.rebuild();
  }
}
