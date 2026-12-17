import * as THREE from 'three';

import { AIR, BLOCKS, HOTBAR_IDS } from '../config/blocks';
import { CONFIG } from '../config/config';
import type { ActionHooks, IWorldGenerator } from '../domain/contracts';
import { Player } from '../domain/player';
import { raycastVoxel, type RaycastHit } from '../domain/raycast';
import { TerrainGenerator } from '../domain/terrain/terrain-generator';
import { World } from '../domain/world';
import { WorldRenderer } from '../infrastructure/render/world-renderer';
import { DesktopControls } from '../presentation/desktop-controls';
import { Hud } from '../presentation/hud';
import { InputState } from '../presentation/input-state';
import { TouchControls } from '../presentation/touch-controls';
import { createRenderer } from './renderer-factory';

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
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly world: World;
  readonly player: Player;
  readonly worldRenderer: WorldRenderer;
  readonly state: InputState;
  readonly actions: ActionHooks;
  readonly hud: Hud;
  readonly touch: TouchControls;
  readonly desktop: DesktopControls;
  selected = 0;

  readonly #highlight: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  #last: number;
  #fpsFrames = 0;
  #fpsAt: number;
  #started = false;

  constructor(doc: Document = document) {
    const canvas = doc.getElementById('c');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Missing #c canvas element');

    // --- infrastructure -----------------------------------------------------
    this.renderer = createRenderer(canvas);
    this.renderer.setSize(innerWidth, innerHeight);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(CONFIG.sky, 30, 90);
    this.renderer.setClearColor(CONFIG.sky);
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 300);

    // --- domain -------------------------------------------------------------
    this.world = new World(CONFIG.world);
    const generator: IWorldGenerator = new TerrainGenerator(CONFIG.world.seed);
    generator.generate(this.world);

    this.player = new Player(CONFIG.player, (x, y, z) => {
      if (y < 0) return true; // floor beneath the world
      if (x < 0 || x >= this.world.sx || z < 0 || z >= this.world.sz) return true; // invisible walls
      if (y >= this.world.sy) return false; // open sky
      return this.world.get(x, y, z) !== AIR;
    });
    this.spawn();

    // --- presentation -------------------------------------------------------
    this.worldRenderer = new WorldRenderer(this.world, this.scene);
    this.worldRenderer.rebuild();

    this.#highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5 }),
    );
    this.#highlight.visible = false;
    this.scene.add(this.#highlight);

    this.state = new InputState();
    const actions: ActionHooks = {
      breakBlock: () => this.breakBlock(),
      placeBlock: () => this.placeBlock(),
      setBreakHeld: () => undefined,
      setPlaceHeld: () => undefined,
      selectSlot: (i) => {
        this.selected = i;
      },
      cycleSlot: () => undefined,
      attack: () => undefined,
    };
    this.actions = actions;

    this.hud = new Hud(doc, {
      blocks: BLOCKS,
      hotbarIds: HOTBAR_IDS,
      inputState: this.state,
      actions,
      breakRepeatMs: CONFIG.interact.breakRepeat,
      onSelect: (i) => {
        this.selected = i;
      },
    });

    const layer = doc.getElementById('touchLayer');
    if (!layer) throw new Error('Missing #touchLayer element');
    this.touch = new TouchControls(layer, this.state, actions, CONFIG.interact);
    this.desktop = new DesktopControls(layer, this.state, actions, CONFIG.interact);

    // --- loop ---------------------------------------------------------------
    this.#bindResize();
    this.#last = performance.now();
    this.#fpsAt = this.#last;
    requestAnimationFrame((t) => this.#loop(t));
  }

  #bindResize(): void {
    const onResize = (): void => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    };
    globalThis.addEventListener('resize', onResize);
    globalThis.addEventListener('orientationchange', onResize);
  }

  /** Put the player on the highest solid block at the world centre. */
  spawn(): void {
    const cx = Math.floor(this.world.sx / 2);
    const cz = Math.floor(this.world.sz / 2);
    let y = this.world.sy - 1;
    while (y > 0 && this.world.get(cx, y, cz) === AIR) y--;
    this.player.pos.x = cx + 0.5;
    this.player.pos.y = y + 1.01;
    this.player.pos.z = cz + 0.5;
    this.player.yaw = 0.7;
  }

  /** Voxel under the crosshair. */
  aim(): RaycastHit | null {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const eye = this.player.eyePosition;
    return raycastVoxel(this.world, eye, { x: dir.x, y: dir.y, z: dir.z }, CONFIG.interact.reach);
  }

  /** Remove the targeted block (bedrock at y=0 is indestructible). */
  breakBlock(): void {
    const hit = this.aim();
    if (hit && hit.y > 0) this.world.set(hit.x, hit.y, hit.z, AIR);
  }

  /** Place the selected block on the targeted face (never inside the player). */
  placeBlock(): void {
    const hit = this.aim();
    if (!hit) return;
    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (!this.world.inBounds(x, y, z) || this.world.get(x, y, z) !== AIR) return;
    if (this.player.overlapsBlock(x, y, z)) return;
    const id = HOTBAR_IDS[this.selected];
    if (id === undefined) return;
    this.world.set(x, y, z, id);
  }

  #updateHighlight(): void {
    const hit = this.aim();
    if (hit) {
      this.#highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      this.#highlight.visible = true;
    } else {
      this.#highlight.visible = false;
    }
  }

  #loop(t: number): void {
    requestAnimationFrame((tt) => this.#loop(tt));
    const dt = Math.min((t - this.#last) / 1000, 0.05);
    this.#last = t;

    const look = this.state.consumeLook();
    this.player.yaw -= look.dx;
    this.player.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.player.pitch - look.dy));

    this.player.update(dt, this.state.move, this.state.jumpHeld);

    const eye = this.player.eyePosition;
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');

    this.worldRenderer.update();
    this.#updateHighlight();
    this.renderer.render(this.scene, this.camera);

    this.#fpsFrames++;
    const now = performance.now();
    if (now - this.#fpsAt >= 500) {
      this.hud.setFps(Math.round((this.#fpsFrames * 1000) / (now - this.#fpsAt)));
      this.#fpsFrames = 0;
      this.#fpsAt = now;
    }
    if (!this.#started) {
      this.#started = true;
      this.hud.hideBoot();
    }
  }
}
