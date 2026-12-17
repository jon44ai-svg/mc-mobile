import * as THREE from 'three';
import { CONFIG } from '../config/config.js';
import { AIR, BLOCKS, HOTBAR_IDS } from '../config/blocks.js';
import { World } from '../domain/world.js';
import { TerrainGenerator } from '../domain/terrain/terrain-generator.js';
import { Player } from '../domain/player.js';
import { raycastVoxel } from '../domain/raycast.js';
import { WorldRenderer } from '../infrastructure/render/world-renderer.js';
import { InputState } from '../presentation/input-state.js';
import { TouchControls } from '../presentation/touch-controls.js';
import { DesktopControls } from '../presentation/desktop-controls.js';
import { Hud } from '../presentation/hud.js';
import { createRenderer } from './renderer-factory.js';

/**
 * Composition root of the running game: wires the domain (world, physics),
 * infrastructure (renderer) and presentation (HUD, controls) and owns the
 * frame loop plus the break/place rules.
 *
 * Every collaborator is passed in or constructed from config - Game itself
 * contains no rendering, physics or input details (SRP), and each dependency
 * is used through its contract (DIP).
 */
export class Game {
  /** @param {Document} [doc] */
  constructor(doc = document) {
    this.doc = doc;
    const canvas = doc.getElementById('c');
    if (!canvas) throw new Error('Missing #c canvas element');

    // --- infrastructure -----------------------------------------------------
    this.renderer = createRenderer(canvas);
    this.renderer.setSize(innerWidth, innerHeight);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(CONFIG.sky, 30, 90);
    this.renderer.setClearColor(CONFIG.sky);
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 300);

    // --- domain -------------------------------------------------------------
    this.world = new World(CONFIG.world);
    /** @type {import('../domain/contracts.js').IWorldGenerator} */
    const generator = new TerrainGenerator(CONFIG.world.seed);
    generator.generate(this.world);

    this.player = new Player(CONFIG.player, (x, y, z) => {
      if (y < 0) return true;                       // floor beneath the world
      if (x < 0 || x >= this.world.sx || z < 0 || z >= this.world.sz) return true; // invisible walls
      if (y >= this.world.sy) return false;         // open sky
      return this.world.get(x, y, z) !== AIR;
    });
    this.spawn();

    // --- presentation -------------------------------------------------------
    this.worldRenderer = new WorldRenderer(this.world, this.scene);
    this.worldRenderer.rebuild();

    this.highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5 }),
    );
    this.highlight.visible = false;
    this.scene.add(this.highlight);

    this.state = new InputState();
    /** @type {import('../domain/contracts.js').ActionHooks} */
    const actions = {
      breakBlock: () => this.breakBlock(),
      placeBlock: () => this.placeBlock(),
    };
    this.actions = actions;
    this.selected = 0;

    this.hud = new Hud(doc, {
      blocks: BLOCKS,
      hotbarIds: HOTBAR_IDS,
      inputState: this.state,
      actions,
      breakRepeatMs: CONFIG.interact.breakRepeat,
      onSelect: (i) => { this.selected = i; },
    });

    const layer = doc.getElementById('touchLayer');
    if (!layer) throw new Error('Missing #touchLayer element');
    this.touch = new TouchControls(layer, this.state, actions, CONFIG.interact);
    this.desktop = new DesktopControls(layer, this.state, actions, CONFIG.interact);

    // --- loop ---------------------------------------------------------------
    this.#bindResize();
    this.last = performance.now();
    this.fpsFrames = 0;
    this.fpsAt = this.last;
    this.started = false;
    requestAnimationFrame((t) => this.#loop(t));
  }

  #bindResize() {
    const onResize = () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    };
    globalThis.addEventListener('resize', onResize);
    globalThis.addEventListener('orientationchange', onResize);
  }

  /** Put the player on the highest solid block at the world centre. */
  spawn() {
    const cx = Math.floor(this.world.sx / 2);
    const cz = Math.floor(this.world.sz / 2);
    let y = this.world.sy - 1;
    while (y > 0 && this.world.get(cx, y, cz) === AIR) y--;
    this.player.pos.x = cx + 0.5;
    this.player.pos.y = y + 1.01;
    this.player.pos.z = cz + 0.5;
    this.player.yaw = 0.7;
  }

  /**
   * Voxel under the crosshair.
   * @returns {{x:number,y:number,z:number,nx:number,ny:number,nz:number} | null}
   */
  aim() {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const eye = this.player.eyePosition;
    return raycastVoxel(this.world, eye, { x: dir.x, y: dir.y, z: dir.z }, CONFIG.interact.reach);
  }

  /** Remove the targeted block (bedrock at y=0 is indestructible). */
  breakBlock() {
    const hit = this.aim();
    if (hit && hit.y > 0) this.world.set(hit.x, hit.y, hit.z, AIR);
  }

  /** Place the selected block on the targeted face (never inside the player). */
  placeBlock() {
    const hit = this.aim();
    if (!hit) return;
    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (!this.world.inBounds(x, y, z) || this.world.get(x, y, z) !== AIR) return;
    if (this.player.overlapsBlock(x, y, z)) return;
    this.world.set(x, y, z, HOTBAR_IDS[this.selected]);
  }

  #updateHighlight() {
    const hit = this.aim();
    if (hit) {
      this.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      this.highlight.visible = true;
    } else {
      this.highlight.visible = false;
    }
  }

  /** @param {number} t */
  #loop(t) {
    requestAnimationFrame((tt) => this.#loop(tt));
    const dt = Math.min((t - this.last) / 1000, 0.05);
    this.last = t;

    const look = this.state.consumeLook();
    this.player.yaw -= look.dx;
    this.player.pitch = Math.max(
      -Math.PI / 2 + 0.01,
      Math.min(Math.PI / 2 - 0.01, this.player.pitch - look.dy),
    );

    this.player.update(dt, this.state.move, this.state.jumpHeld);

    const eye = this.player.eyePosition;
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');

    this.worldRenderer.update();
    this.#updateHighlight();
    this.renderer.render(this.scene, this.camera);

    this.fpsFrames++;
    const now = performance.now();
    if (now - this.fpsAt >= 500) {
      this.hud.setFps(Math.round((this.fpsFrames * 1000) / (now - this.fpsAt)));
      this.fpsFrames = 0;
      this.fpsAt = now;
    }
    if (!this.started) {
      this.started = true;
      this.hud.hideBoot();
    }
  }
}
