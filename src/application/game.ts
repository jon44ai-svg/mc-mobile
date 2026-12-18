import * as THREE from 'three/webgpu';

import { AIR, BLOCK, BLOCKS, blockDef, isSolidBlock } from '../config/blocks';
import { CONFIG } from '../config/config';
import { RECIPES, itemDef } from '../config/items';
import { WorldClock } from '../domain/clock';
import type { ActionHooks, GameEvent, IWorldStore, PlaceBlockedReason } from '../domain/contracts';
import { MobSystem, type Mob, type MobKind } from '../domain/entities';
import { canCollectDrop } from '../domain/harvest';
import { assignHotbarItem, clearHotbarSlot, swapHotbarSlots } from '../domain/hotbar';
import { Inventory } from '../domain/inventory';
import type { ActionOutcome, DiagnosticLogPort, LogAction, LogEventInput } from '../domain/logging';
import { ObjectiveTracker } from '../domain/objectives';
import { planPlacement } from '../domain/placement';
import { Player } from '../domain/player';
import { lookDirection, raycastVoxel, type RaycastHit } from '../domain/raycast';
import { Rng } from '../domain/rng';
import {
  applySaveToWorld,
  classifySave,
  encodeSave,
  quarantineSave,
  restoredDeadState,
  snapshotFromWorld,
} from '../domain/save';
import { TerrainGenerator } from '../domain/terrain/terrain-generator';
import { Vitals } from '../domain/vitals';
import { World } from '../domain/world';
import { ProceduralAudio } from '../infrastructure/audio/procedural-audio';
import { MobRenderer } from '../infrastructure/render/mob-renderer';
import { Particles } from '../infrastructure/render/particles';
import { Sky } from '../infrastructure/render/sky';
import { ViewModel } from '../infrastructure/render/viewmodel';
import { WorldRenderer } from '../infrastructure/render/world-renderer';
import { DesktopControls } from '../presentation/desktop-controls';
import { InputState } from '../presentation/input-state';
import { TouchControls } from '../presentation/touch-controls';
import type { GameCallbacks, GamePort, HudState, Settings, WorldMeta } from './ports';
import { AdaptiveDpr, createRenderer, type RendererHandle } from './renderer-factory';

export interface GameArgs {
  readonly canvas: HTMLCanvasElement;
  readonly layer: HTMLElement;
  readonly meta: WorldMeta;
  readonly settings: Settings;
  readonly callbacks: GameCallbacks;
  readonly store: IWorldStore;
  /** Diagnostic log port: attempts/outcomes/errors. Optional (tests/stubs). */
  readonly log?: DiagnosticLogPort;
}

const DEFAULT_HOTBAR: readonly (string | null)[] = [
  'block:grass',
  'block:dirt',
  'block:stone',
  'block:planks',
  'block:log',
  'block:sand',
  'block:glass',
  'block:brick',
  'block:torch',
];

/** Diagnostic-log outcome for each place-blocked reason (logging x placement). */
const PLACE_BLOCKED_OUTCOME: Readonly<Record<PlaceBlockedReason, ActionOutcome>> = {
  'no-item': 'empty-hand',
  'not-placeable': 'not-placeable',
  'out-of-stock': 'no-inventory',
  'no-target': 'no-target',
  'out-of-bounds': 'out-of-bounds',
  blocked: 'occupied',
  'too-close': 'player-overlap',
};

interface CrackState {
  x: number;
  y: number;
  z: number;
  blockId: number;
  progress: number;
}

/**
 * Composition root + frame loop + gameplay rules. Domain stays pure;
 * renderer/audio/input/storage are adapters behind ports, so engine,
 * library or kernel choices remain reversible.
 */
function hudButtonId(e: Event): string | null {
  const target = e.target as Element | null;
  const el = target?.closest?.('#btnJump,#btnDown,#btnBreak,#btnPlace');
  return el?.id ?? null;
}

export class Game implements GamePort {
  readonly #args: GameArgs;
  #settings: Settings;
  #world: World | null = null;
  #player: Player | null = null;
  #inventory = new Inventory(36);
  #hotbar: (string | null)[] = [...DEFAULT_HOTBAR];
  #selectedSlot = 0;
  #vitals = new Vitals();
  #clock = new WorldClock(CONFIG.day.cycleSeconds, CONFIG.day.startTime);
  #objectives = new ObjectiveTracker();
  #mobs: MobSystem | null = null;
  #rng = new Rng(1337);
  #combatRng: Rng = new Rng(1337).stream('combat');
  #mobRng: Rng = new Rng(1337).stream('mobs');

  #handle: RendererHandle | null = null;
  #scene: THREE.Scene | null = null;
  #camera: THREE.PerspectiveCamera | null = null;
  #worldRenderer: WorldRenderer | null = null;
  #sky: Sky | null = null;
  #particles: Particles | null = null;
  #viewModel: ViewModel | null = null;
  #mobRenderer: MobRenderer | null = null;
  #highlight: THREE.LineSegments | null = null;
  #audio = new ProceduralAudio();
  #input = new InputState();
  #touch: TouchControls | null = null;
  #desktop: DesktopControls | null = null;
  #dpr: AdaptiveDpr | null = null;

  #started = false;
  #paused = false;
  #deviceLost = false;
  #gpuErrors = 0;
  #pausedRendered = false;
  #disposed = false;
  #flying = false;
  #dead = false;
  #backend = '…';
  #fps = 0;
  #last = 0;
  #hudTimer = 0;
  #fpsLogTimer = 0;
  #autosaveTimer = 0;
  #dirtySave = false;
  #saveFailed = false;
  #saveChain: Promise<boolean> = Promise.resolve(true);
  readonly #breakSources = new Set<string>();
  readonly #placeSources = new Set<string>();

  get #breakHeld(): boolean {
    return this.#breakSources.size > 0;
  }

  get #placeHeld(): boolean {
    return this.#placeSources.size > 0;
  }
  #placeTimer = 0;
  #attackCooldown = 0;
  #crack: CrackState | null = null;
  #stepDistance = 0;
  #underwaterSeconds = 0;
  #spawn = { x: 24.5, y: 24, z: 24.5, yaw: 0.7 };
  /** True when a present save was unloadable: never overwrite it. */
  #saveBlocked = false;
  #disposers: (() => void)[] = [];
  #hud: HudState;

  constructor(args: GameArgs) {
    this.#args = args;
    this.#settings = args.settings;
    this.#hud = this.#buildHud();
  }

  get hud(): HudState {
    return this.#hud;
  }

  get world(): World | null {
    return this.#world;
  }

  get player(): Player | null {
    return this.#player;
  }

  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    const { canvas, layer, meta, callbacks, store } = this.#args;
    this.#rng = new Rng(meta.seed);
    this.#combatRng = this.#rng.stream('combat');
    this.#mobRng = this.#rng.stream('mobs');

    // --- world: generate baseline, then apply save if present -------------
    const world = new World({ sizeX: meta.size, sizeY: CONFIG.world.sizeY, sizeZ: meta.size });
    this.#world = world;
    const generator = new TerrainGenerator({ seed: meta.seed, preset: meta.preset, size: meta.size });
    generator.generate(world);
    const spawn = generator.spawnPoint(world);
    this.#spawn = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw };

    const player = new Player(CONFIG.player, (x, y, z) => this.#isSolid(x, y, z));
    this.#player = player;
    player.pos = { x: spawn.x, y: spawn.y + 0.01, z: spawn.z };
    player.yaw = spawn.yaw;

    let loaded = false;
    let loadOutcome: 'success' | 'fresh' | 'failure' = 'fresh';
    let loadDetail: string | undefined;
    try {
      const text = await store.load(meta.id);
      if (this.#disposed) return;
      const classification = classifySave(text, { id: meta.id, size: meta.size, sizeY: CONFIG.world.sizeY });
      if (classification.status === 'invalid') {
        // Present but unloadable (corrupt / newer version / size or id
        // mismatch): quarantine a copy, block all saving, and surface the
        // recovery choice. The generated world below is in-memory only
        // until the user exports/deletes/starts fresh on the Worlds screen.
        this.#saveBlocked = true;
        if (text !== null) {
          try {
            await quarantineSave(store, meta.id, text);
          } catch {
            /* quarantine is best-effort; blocking saves still protects the original */
          }
        }
        callbacks.onSaveRecovery?.({ worldId: meta.id, reason: classification.reason, detail: classification.detail });
      }
      const snapshot = classification.status === 'ok' ? classification.snapshot : null;
      if (classification.status === 'invalid') {
        loadOutcome = 'failure';
        loadDetail = classification.detail;
      }
      if (snapshot && applySaveToWorld(world, snapshot)) {
        loaded = true;
        player.pos = {
          x: Math.min(world.sx - 0.5, Math.max(0.5, snapshot.player.pos.x)),
          y: Math.min(world.sy + 8, Math.max(1, snapshot.player.pos.y)),
          z: Math.min(world.sz - 0.5, Math.max(0.5, snapshot.player.pos.z)),
        };
        player.yaw = snapshot.player.yaw;
        player.pitch = snapshot.player.pitch;
        this.#selectedSlot = snapshot.selectedSlot;
        this.#hotbar = [...snapshot.hotbar];
        this.#inventory = Inventory.deserialize(snapshot.inventory, 36);
        this.#vitals = new Vitals(snapshot.health, snapshot.hunger);
        // Death survives quit/reload: restore the death screen (Respawn /
        // Save & quit) instead of a zero-health player who can walk around.
        this.#dead = restoredDeadState(snapshot, meta.mode);
        this.#clock.setTime(snapshot.timeOfDay);
        if (snapshot.objectives !== undefined) this.#objectives.restore(snapshot.objectives);
        // Restore settings captured with the save (already sanitized by the
        // codec) before renderer/audio are built from them, and let the
        // shell adopt them so its settings UI/store agree with the game.
        if (snapshot.settings) {
          this.#settings = snapshot.settings;
          callbacks.onSettingsRestored?.(snapshot.settings);
        }
        if (!this.#dead && player.embedded && !player.depenetrate()) this.#respawn(false);
        loadOutcome = 'success';
      } else if (snapshot) {
        loadOutcome = 'failure';
        loadDetail = 'save decoded but could not be applied';
      }
    } catch (err) {
      loadOutcome = 'failure';
      loadDetail = err instanceof Error ? err.message : String(err);
      // Storage unavailable is not "absent": a save may exist that we simply
      // could not read, so block overwriting it this session too.
      if (!this.#saveBlocked) {
        this.#saveBlocked = true;
        callbacks.onSaveRecovery?.({
          worldId: meta.id,
          reason: 'unavailable',
          detail: 'save storage could not be read',
        });
      }
      loaded = false;
    }
    this.#log({ kind: 'load', outcome: loadOutcome, ...(loadDetail === undefined ? {} : { detail: loadDetail }) });
    this.#log({
      kind: 'world-start',
      seed: meta.seed,
      preset: meta.preset,
      size: meta.size,
      mode: meta.mode,
      loadedFromSave: loaded,
    });
    if (!loaded && meta.mode === 'survival') {
      this.#inventory.add('apple', 3);
      this.#inventory.add('wood-pickaxe', 1);
      // Starter kit on the hotbar, not nine zero-count block shortcuts.
      this.#hotbar = ['wood-pickaxe', 'apple', null, null, null, null, null, null, null];
      this.#selectedSlot = 0;
    }
    if (meta.mode === 'creative') this.#flying = false;

    // --- renderer ----------------------------------------------------------
    const handle = await createRenderer(canvas, {
      backend: this.#settings.backend,
      quality: this.#settings.quality,
      onDeviceLost: (info) => {
        if (this.#deviceLost) return;
        this.#log({ kind: 'error', source: 'gpu', message: `graphics device lost (${info.api})` });
        this.#deviceLost = true;
        this.#paused = true;
        void this.saveNow();
        callbacks.onFatal(new Error(`Graphics device lost (${info.api}). World saved — reload to continue.`));
      },
      onError: () => {
        this.#log({ kind: 'error', source: 'gpu', message: `uncaptured GPU error #${this.#gpuErrors + 1}` });
        // Uncaptured GPU errors (validation/OOM) otherwise black-screen
        // silently. After a threshold on WebGPU, save and reload once
        // with ?webgl (session guard prevents loops).
        this.#gpuErrors++;
        if (this.#gpuErrors < 3 || this.#handle?.backend !== 'webgpu') return;
        try {
          if (sessionStorage.getItem('voxel-webgl-fallback') === '1') return;
          sessionStorage.setItem('voxel-webgl-fallback', '1');
        } catch {
          return;
        }
        void (async () => {
          await this.saveNow();
          const url = new URL(location.href);
          url.searchParams.set('webgl', '');
          location.assign(url.toString());
        })();
      },
    });
    if (this.#disposed) {
      await handle.dispose();
      return;
    }
    this.#handle = handle;
    if (handle.deviceLost) this.#deviceLost = true;
    this.#backend = handle.backend;
    this.#log({ kind: 'renderer-ready', backend: handle.backend });
    const renderer = handle.renderer;
    this.#dpr = new AdaptiveDpr(renderer, this.#settings.quality);

    const scene = new THREE.Scene();
    this.#scene = scene;
    const camera = new THREE.PerspectiveCamera(this.#settings.fov, 1, 0.05, 400);
    this.#camera = camera;
    scene.add(camera);

    // Single-file build: module workers cannot load from file://, mesh synchronously.
    this.#worldRenderer = new WorldRenderer(world, scene, {
      useWorkers: import.meta.env.VITE_SINGLE_FILE !== '1',
    });
    this.#sky = new Sky(scene);
    this.#particles = new Particles(scene);
    this.#viewModel = new ViewModel(camera);
    this.#mobRenderer = new MobRenderer();
    scene.add(this.#mobRenderer.group);
    this.#highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55 }),
    );
    this.#highlight.visible = false;
    scene.add(this.#highlight);

    this.#mobs = new MobSystem({
      seed: meta.seed,
      hostilesEnabled: meta.mode === 'survival',
      passivesEnabled: true,
    });

    // --- audio + input -------------------------------------------------------
    this.#audio.setVolumes(this.#settings.sfxVolume, this.#settings.musicVolume, this.#settings.muted);
    const unlock = (): void => this.#audio.unlock();
    layer.addEventListener('pointerdown', unlock);
    this.#disposers.push(() => layer.removeEventListener('pointerdown', unlock));

    const actions: ActionHooks = {
      breakBlock: () => this.#breakOnce(),
      placeBlock: () => this.#placeOnce('discrete'),
      setBreakHeld: (held, source = 'hud') => {
        const was = this.#breakHeld;
        if (held) this.#breakSources.add(source);
        else this.#breakSources.delete(source);
        if (held && !was) this.#attackOrStartBreak(source);
        if (!this.#breakHeld) this.#crack = null;
      },
      setPlaceHeld: (held, source = 'hud') => {
        const was = this.#placeHeld;
        if (held) this.#placeSources.add(source);
        else this.#placeSources.delete(source);
        if (held && !was) {
          this.#placeOnce(source);
          this.#placeTimer = CONFIG.interact.placeRepeat / 1000;
        }
      },
      selectSlot: (i) => this.selectSlot(i),
      cycleSlot: (delta) => this.selectSlot((this.#selectedSlot + delta + 9) % 9),
      attack: () => this.#attackOrStartBreak('attack'),
    };
    const settingsGetter = (): Settings => this.#settings;
    const joyBase = document.getElementById('joyBase');
    const joyKnob = document.getElementById('joyKnob');
    this.#touch = new TouchControls(layer, this.#input, actions, CONFIG.interact, {
      settings: settingsGetter,
      joystickBase: joyBase,
      joystickKnob: joyKnob,
    });
    this.#desktop = new DesktopControls(layer, this.#input, actions, CONFIG.interact, {
      settings: settingsGetter,
      onPause: () => {
        if (!this.#paused && !this.#dead) callbacks.onPauseRequest();
      },
      onToggleFly: () => this.toggleFly(),
      onInventory: () => undefined, // shell owns the E key overlay
    });
    this.#bindHudButtons(actions);
    this.#bindResize();
    this.#syncViewModel();
    this.#resize();

    world.onChange(() => {
      this.#dirtySave = true;
    });

    callbacks.onReady(this.#backend);
    this.#emitHud(true);
    this.#last = performance.now();
    renderer.setAnimationLoop((t) => this.#loop(t));
    if (!loaded && !this.#saveBlocked) void this.saveNow();
  }

  pause(): void {
    if (this.#paused) return;
    this.#log({ kind: 'lifecycle', phase: 'pause' });
    this.#paused = true;
    this.#input.resetAll();
    this.#touch?.reset();
    this.#desktop?.reset();
    this.#desktop?.releasePointerLock();
    this.#breakSources.clear();
    this.#placeSources.clear();
    this.#crack = null;
    void this.saveNow();
    this.#emitHud(true);
  }

  resume(): void {
    if (this.#deviceLost) return; // terminal: reload required
    this.#touch?.reset();
    this.#desktop?.reset();
    this.#input.resetAll();
    this.#breakSources.clear();
    this.#placeSources.clear();
    this.#paused = false;
    this.#log({ kind: 'lifecycle', phase: 'resume' });
    this.#pausedRendered = false;
    this.#last = performance.now();
    this.#emitHud(true);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#log({ kind: 'lifecycle', phase: 'dispose' });
    this.#disposed = true;
    void this.saveNow();
    this.#handle?.renderer.setAnimationLoop(null);
    this.#touch?.dispose();
    this.#desktop?.dispose();
    for (const dispose of this.#disposers.splice(0)) dispose();
    this.#worldRenderer?.dispose();
    this.#sky?.dispose();
    this.#particles?.dispose();
    this.#viewModel?.dispose();
    this.#mobRenderer?.dispose();
    this.#audio.dispose();
    void this.#handle?.dispose();
  }

  selectSlot(index: number): void {
    if (index < 0 || index > 8 || index === this.#selectedSlot) return;
    this.#selectedSlot = index;
    this.#logAction('select-slot', 'success', `slot ${index}`);
    this.#crack = null;
    this.#syncViewModel();
    this.#emit({ type: 'ui-click' });
    this.#emitHud(true);
  }

  assignHotbar(slot: number, itemId: string): void {
    if (slot < 0 || slot > 8 || !itemDef(itemId)) return;
    this.#hotbar = [...assignHotbarItem(this.#hotbar, slot, itemId)];
    this.#selectedSlot = slot;
    this.#syncViewModel();
    this.#dirtySave = true;
    this.#emitHud(true);
  }

  swapHotbar(a: number, b: number): void {
    const next = swapHotbarSlots(this.#hotbar, a, b);
    if (next === this.#hotbar) return;
    this.#hotbar = [...next];
    this.#syncViewModel();
    this.#dirtySave = true;
    this.#emitHud(true);
  }

  clearHotbar(slot: number): void {
    const next = clearHotbarSlot(this.#hotbar, slot);
    if (next === this.#hotbar) return;
    this.#hotbar = [...next];
    this.#syncViewModel();
    this.#dirtySave = true;
    this.#emitHud(true);
  }

  moveInventory(from: number, to: number, count?: number): boolean {
    if (!this.#inventory.moveSlot(from, to, count)) return false;
    this.#dirtySave = true;
    this.#emitHud(true);
    return true;
  }

  tidyInventory(): void {
    if (!this.#inventory.tidy()) return;
    this.#dirtySave = true;
    this.#emitHud(true);
  }

  giveCreative(itemId: string, inventorySlot?: number): boolean {
    if (this.#args.meta.mode !== 'creative') return false;
    const def = itemDef(itemId);
    if (!def) return false;
    const placed =
      inventorySlot === undefined
        ? def.stack - this.#inventory.add(itemId, def.stack)
        : this.#inventory.insertAt(inventorySlot, itemId, def.stack);
    if (placed <= 0) return false;
    this.#dirtySave = true;
    this.#emitHud(true);
    return true;
  }

  craft(recipeId: string): boolean {
    return this.craftMany(recipeId, 1) === 1;
  }

  craftMany(recipeId: string, times: number): number {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe) {
      this.#logAction('craft', 'unknown-recipe', recipeId);
      return 0;
    }
    if (!Number.isInteger(times) || times <= 0) {
      this.#logAction('craft', 'blocked', `${recipeId} invalid-times`);
      return 0;
    }
    // Creative gets items from the palette now; crafting there used to
    // add finite stacks and report success even when nothing fit.
    const done =
      this.#args.meta.mode === 'creative'
        ? 0
        : this.#inventory.craftMany(recipe.inputs, recipe.output, recipe.count, times);
    this.#logAction(
      'craft',
      done > 0 ? 'success' : this.#args.meta.mode === 'creative' ? 'wrong-mode' : 'missing-ingredients',
      recipeId,
    );
    if (done > 0) {
      this.#emit({ type: 'crafted', itemId: recipe.output, count: recipe.count * done });
      this.#dirtySave = true;
      this.#emitHud(true);
    }
    return done;
  }

  eatSelected(): boolean {
    const itemId = this.#hotbar[this.#selectedSlot];
    const def = itemId ? itemDef(itemId) : undefined;
    if (!itemId || !def) {
      this.#logAction('eat', 'empty-hand');
      return false;
    }
    if (def.food <= 0) {
      this.#logAction('eat', 'not-food', itemId);
      return false;
    }
    if (this.#args.meta.mode === 'survival') {
      if (!this.#inventory.has(itemId)) {
        this.#logAction('eat', 'no-inventory', itemId);
        return false;
      }
      if (!this.#vitals.eat(def.food)) {
        this.#logAction('eat', 'full', itemId);
        return false;
      }
      this.#inventory.remove(itemId, 1);
    } else {
      this.#vitals.eat(def.food);
    }
    for (const event of this.#objectives.addProgress('foodEaten')) this.#emit(event);
    this.#logAction('eat', 'success', itemId);
    this.#dirtySave = true;
    this.#emitHud(true);
    return true;
  }

  respawn(): void {
    this.#logAction('respawn', 'success');
    this.#respawn(true);
  }

  toggleFly(): void {
    if (this.#paused) {
      this.#logAction('toggle-fly', 'paused');
      return;
    }
    if (this.#dead) {
      this.#logAction('toggle-fly', 'dead');
      return;
    }
    if (this.#deviceLost) {
      this.#logAction('toggle-fly', 'blocked', 'device-lost');
      return;
    }
    if (this.#args.meta.mode !== 'creative') {
      this.#logAction('toggle-fly', 'wrong-mode', this.#args.meta.mode);
      return;
    }
    this.#flying = !this.#flying;
    this.#logAction('toggle-fly', 'success', this.#flying ? 'on' : 'off');
    if (this.#player) this.#player.vel.y = 0;
    this.#emit({ type: 'ui-click' });
    this.#emitHud(true);
  }

  /**
   * Capture/debug staging hooks (additive; not part of GamePort and never
   * called by the shell). Release-media capture (scripts/capture-media.ts)
   * uses them via window.__voxel to stage deterministic scenes — time of
   * day and mob placement — while the footage itself is real gameplay
   * driven through the normal input paths.
   */
  setTimeOfDay(time: number): void {
    this.#clock.setTime(time);
    this.#pausedRendered = false;
    this.#emitHud(true);
  }

  spawnMob(kind: MobKind, pos: { x: number; y: number; z: number }): boolean {
    if (!this.#mobs) return false;
    this.#mobs.spawn(kind, pos, this.#mobRng);
    return true;
  }

  get mobCount(): number {
    return this.#mobs?.count() ?? 0;
  }

  applySettings(settings: Settings): void {
    this.#settings = settings;
    this.#audio.setVolumes(settings.sfxVolume, settings.musicVolume, settings.muted);
    this.#dpr?.setQuality(settings.quality);
    this.#pausedRendered = false;
    if (this.#camera) {
      this.#camera.fov = settings.fov;
      this.#camera.updateProjectionMatrix();
    }
    this.#resize();
  }

  saveNow(): Promise<boolean> {
    // Serialize saves: concurrent autosave/pause/quit writes must not
    // land out of order and resurrect an older snapshot. Resolves false
    // when the write failed so quit flows can warn instead of silently
    // discarding progress.
    this.#saveChain = this.#saveChain.then(() => this.#saveOnce());
    return this.#saveChain;
  }

  async #saveOnce(): Promise<boolean> {
    if (this.#saveBlocked) return false; // quarantined save: user choice required first
    const world = this.#world;
    const player = this.#player;
    if (!world || !player || !this.#started) return true; // nothing to persist yet
    const snapshot = snapshotFromWorld(world, {
      meta: { ...this.#args.meta, updatedAt: Date.now() },
      player: { pos: { ...player.pos }, yaw: player.yaw, pitch: player.pitch },
      selectedSlot: this.#selectedSlot,
      hotbar: this.#hotbar,
      inventory: this.#inventory.serialize(),
      health: this.#vitals.health,
      hunger: this.#vitals.hunger,
      dead: this.#dead,
      timeOfDay: this.#clock.time,
      settings: this.#settings,
      objectives: this.#objectives.serialize(),
      savedAt: Date.now(),
    });
    try {
      await this.#args.store.save(this.#args.meta.id, encodeSave(snapshot));
      this.#dirtySave = false;
      this.#log({ kind: 'save', outcome: 'success' });
      this.#saveFailed = false;
      this.#emit({ type: 'saved' });
      this.#emitHud(true);
      return true;
    } catch (error) {
      // Storage full/unavailable: keep playing and retry on the next
      // autosave, but surface it — silent failure loses progress on quit.
      this.#log({
        kind: 'save',
        outcome: 'failure',
        detail: error instanceof Error ? error.message : String(error),
      });
      this.#saveFailed = true;
      this.#dirtySave = true;
      this.#emit({
        type: 'save-failed',
        message: error instanceof Error ? error.message : String(error),
      });
      this.#emitHud(true);
      return false;
    }
  }

  // --- diagnostics ---------------------------------------------------------
  // Additive instrumentation at the application boundary: every attempted
  // action logs its outcome, including the ones the game silently ignores,
  // so exported logs answer "what fails or doesn't trigger". Recording is
  // memory-only and never throws (see domain/logging.ts).

  #log(event: LogEventInput): void {
    this.#args.log?.record(event);
  }

  #logAction(action: LogAction, outcome: ActionOutcome, detail?: string): void {
    this.#log({ kind: 'action', action, outcome, ...(detail === undefined ? {} : { detail }) });
  }

  // --- internals -----------------------------------------------------------

  #isSolid(x: number, y: number, z: number): boolean {
    const world = this.#world;
    if (!world) return y < 0;
    if (y < 0) return true;
    if (x < 0 || x >= world.sx || z < 0 || z >= world.sz) return true;
    if (y >= world.sy) return false;
    return isSolidBlock(world.get(x, y, z));
  }

  #blockAt(pos: { x: number; y: number; z: number }): number {
    return this.#world?.get(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)) ?? AIR;
  }

  #respawn(announce: boolean): void {
    const player = this.#player;
    if (!player) return;
    player.pos = { x: this.#spawn.x, y: this.#spawn.y + 0.01, z: this.#spawn.z };
    player.vel = { x: 0, y: 0, z: 0 };
    player.yaw = this.#spawn.yaw;
    player.pitch = -0.15;
    this.#vitals.reset();
    this.#dead = false;
    this.#dirtySave = true; // persist the resurrection, not just the death
    if (announce) this.#emit({ type: 'respawned' });
    this.#emitHud(true);
  }

  #emit(event: GameEvent): void {
    this.#audio.play(event);
    this.#args.callbacks.onEvent(event);
    if (event.type !== 'objective') {
      for (const completion of this.#objectives.consume(event)) {
        this.#audio.play(completion);
        this.#args.callbacks.onEvent(completion);
      }
    }
  }

  #selectedItem(): ReturnType<typeof itemDef> {
    const id = this.#hotbar[this.#selectedSlot];
    return id ? itemDef(id) : undefined;
  }

  #syncViewModel(): void {
    const def = this.#selectedItem();
    this.#viewModel?.setBlock(def?.blockId ?? null);
  }

  #aim(): RaycastHit | null {
    const world = this.#world;
    const player = this.#player;
    if (!world || !player) return null;
    // Aim from player yaw/pitch, not the camera quaternion: the camera is
    // only synced in the render loop, so a tap/RMB between look input and
    // the next frame (or before the first frame) aimed at stale direction.
    const dir = lookDirection(player.yaw, player.pitch);
    return raycastVoxel(world, player.eyePosition, dir, CONFIG.interact.reach);
  }

  #mobInCrosshair(): Mob | null {
    const player = this.#player;
    const camera = this.#camera;
    if (!player || !camera || !this.#mobs) return null;
    const eye = player.eyePosition;
    const dir = lookDirection(player.yaw, player.pitch);
    let best: Mob | null = null;
    let bestT = CONFIG.interact.reach;
    for (const mob of this.#mobs.all()) {
      const w = mob.def.width / 2 + 0.15;
      const min = { x: mob.pos.x - w, y: mob.pos.y, z: mob.pos.z - w };
      const max = { x: mob.pos.x + w, y: mob.pos.y + mob.def.height, z: mob.pos.z + w };
      let tmin = 0;
      let tmax = bestT;
      let ok = true;
      for (const axis of ['x', 'y', 'z'] as const) {
        const d = dir[axis];
        if (Math.abs(d) < 1e-8) {
          if (eye[axis] < min[axis] || eye[axis] > max[axis]) ok = false;
        } else {
          let t1 = (min[axis] - eye[axis]) / d;
          let t2 = (max[axis] - eye[axis]) / d;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) ok = false;
        }
      }
      if (ok && tmin < bestT) {
        bestT = tmin;
        best = mob;
      }
    }
    return best;
  }

  #attackOrStartBreak(source = 'unknown'): void {
    if (this.#paused) {
      this.#logAction('break', 'paused', source);
      return;
    }
    if (this.#dead) {
      this.#logAction('break', 'dead', source);
      return;
    }
    this.#audio.unlock();
    this.#viewModel?.swing();
    if (this.#attackCooldown > 0) {
      this.#logAction('attack', 'cooldown', source);
      return;
    }
    const mob = this.#mobInCrosshair();
    if (mob && this.#mobs && this.#player) {
      this.#attackCooldown = 0.35;
      const tool = this.#selectedItem();
      const damage = tool?.tool === 'sword' ? 3 + tool.tier * 2 : 2;
      const result = this.#mobs.hurt(mob.id, damage, this.#player.pos, this.#combatRng);
      this.#logAction('attack', result ? 'success' : 'blocked', `${source} ${mob.kind}`);
      if (result) {
        for (const event of result.events) this.#emit(event);
        if (result.died) {
          this.#emit({ type: 'mob-died', kind: mob.kind });
          if (this.#args.meta.mode === 'survival') {
            for (const drop of result.drops) {
              this.#inventory.add(drop.itemId, drop.count);
              this.#emit({ type: 'item-gained', itemId: drop.itemId, count: drop.count });
            }
          }
          this.#particles?.burst(mob.pos, 0xb85c4a, 18);
        }
      }
      this.#emitHud(true);
      return;
    }
    const hit = this.#aim();
    if (!hit) {
      this.#logAction('break', 'no-target', source);
    } else if (!Number.isFinite(blockDef(hit.blockId)?.hardness ?? Number.NaN)) {
      this.#logAction('break', 'unbreakable', `${source} ${BLOCKS[hit.blockId]?.name ?? hit.blockId}`);
    } else {
      this.#logAction('break', 'started', `${source} ${BLOCKS[hit.blockId]?.name ?? hit.blockId}`);
    }
  }

  #breakOnce(): void {
    // Discrete tap (HUD button): treat as a held break starting now.
    this.#attackOrStartBreak('hud-tap');
    this.#breakSources.add('hud');
    this.#updateBreaking(10); // creative/instant path completes; survival starts crack
    this.#breakSources.delete('hud');
  }

  #completeBreak(hit: RaycastHit): void {
    const world = this.#world;
    if (!world) return;
    const def = blockDef(hit.blockId);
    if (!def || !Number.isFinite(def.hardness)) return;
    world.set(hit.x, hit.y, hit.z, AIR);
    this.#logAction('break', 'success', BLOCKS[hit.blockId]?.name ?? String(hit.blockId));
    this.#settleColumn(hit.x, hit.y + 1, hit.z);
    this.#particles?.burstBlock({ x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 }, hit.blockId, 18);
    this.#emit({ type: 'block-broken', x: hit.x, y: hit.y, z: hit.z, blockId: hit.blockId });
    if (this.#args.meta.mode === 'survival' && def.drop) {
      const tool = this.#selectedItem();
      const tierOk = canCollectDrop(def, tool);
      if (tierOk) {
        this.#inventory.add(def.drop, 1);
        this.#emit({ type: 'item-gained', itemId: def.drop, count: 1 });
        // If the selected slot cannot place (e.g. survival Grass x0), switch
        // to the block just collected so the next place attempt works
        // instead of silently failing on an empty slot.
        const selectedId = this.#hotbar[this.#selectedSlot];
        const selectedDef = selectedId ? itemDef(selectedId) : undefined;
        const selectedUsable =
          selectedId !== null &&
          selectedId !== undefined &&
          selectedDef?.blockId !== null &&
          selectedDef?.blockId !== undefined &&
          this.#inventory.has(selectedId);
        if (!selectedUsable) {
          // Starter-kit hotbar (pickaxe + apple) has no block shortcut yet:
          // assign the collected block to the first empty slot so it can be
          // placed immediately, instead of leaving selection on the tool.
          let slot = this.#hotbar.indexOf(def.drop);
          if (slot < 0) {
            slot = this.#hotbar.indexOf(null);
            if (slot >= 0) this.#hotbar = [...assignHotbarItem(this.#hotbar, slot, def.drop)];
          }
          if (slot >= 0 && slot !== this.#selectedSlot) this.selectSlot(slot);
        }
      }
      if (tool && tool.tool === def.tool) this.#damageSelectedTool();
    }
    this.#crack = null;
    this.#emitHud(true);
  }

  #damageSelectedTool(): void {
    const itemId = this.#hotbar[this.#selectedSlot];
    if (!itemId) return;
    const slot = this.#inventory.slots.findIndex((s) => s?.itemId === itemId);
    if (slot >= 0 && this.#inventory.damageTool(slot)) {
      this.#emit({ type: 'ui-click' });
    }
  }

  #updateBreaking(dt: number): void {
    if (!this.#breakHeld || this.#paused || this.#dead) return;
    if (this.#mobInCrosshair()) return;
    const hit = this.#aim();
    if (!hit) {
      this.#crack = null;
      return;
    }
    const def = blockDef(hit.blockId);
    if (!def || !Number.isFinite(def.hardness)) {
      this.#crack = null;
      return;
    }
    if (this.#args.meta.mode === 'creative') {
      this.#completeBreak(hit);
      return;
    }
    if (!this.#crack || this.#crack.x !== hit.x || this.#crack.y !== hit.y || this.#crack.z !== hit.z) {
      this.#crack = { x: hit.x, y: hit.y, z: hit.z, blockId: hit.blockId, progress: 0 };
    }
    const tool = this.#selectedItem();
    const speed = tool && tool.tool === def.tool ? tool.speed : 1;
    const before = this.#crack.progress;
    this.#crack.progress += dt / Math.max(0.05, def.hardness / speed);
    if (Math.floor(before * 5) !== Math.floor(this.#crack.progress * 5)) {
      this.#emit({ type: 'block-crack', progress: Math.min(1, this.#crack.progress) });
    }
    if (this.#crack.progress >= 1) this.#completeBreak(hit);
  }

  #placeOnce(source = 'repeat'): void {
    if (this.#paused) {
      this.#logAction('place', 'paused', source);
      return;
    }
    if (this.#dead) {
      this.#logAction('place', 'dead', source);
      return;
    }
    const world = this.#world;
    const player = this.#player;
    if (!world || !player) {
      this.#logAction('place', 'blocked', `${source} not-started`);
      return;
    }
    this.#audio.unlock();
    const itemId = this.#hotbar[this.#selectedSlot] ?? null;
    const item = itemId ? itemDef(itemId) : undefined;
    const hit = this.#aim();
    const dest = hit ? { x: hit.x + hit.nx, y: hit.y + hit.ny, z: hit.z + hit.nz } : null;
    const plan = planPlacement({
      itemId,
      item,
      mode: this.#args.meta.mode,
      ownedCount: itemId ? this.#inventory.count(itemId) : 0,
      hit,
      existing: dest ? world.get(dest.x, dest.y, dest.z) : AIR,
      destinationInBounds: dest ? world.inBounds(dest.x, dest.y, dest.z) : false,
      overlapsPlayer: dest ? player.overlapsBlock(dest.x, dest.y, dest.z) : false,
    });
    if (!plan.ok) {
      if (plan.reason === 'food') {
        this.eatSelected();
        return;
      }
      // Never fail silently: the shell toasts the reason (e.g. survival
      // hotbar block with 0 owned looked identical to having blocks), and
      // the diagnostic log records the same reason as an action outcome.
      this.#logAction('place', PLACE_BLOCKED_OUTCOME[plan.reason], `${source} ${itemId ?? 'none'} ${plan.reason}`);
      this.#emit({ type: 'place-blocked', reason: plan.reason, itemId });
      return;
    }
    if (!world.set(plan.x, plan.y, plan.z, plan.blockId)) {
      this.#logAction('place', 'blocked', `${source} ${itemId} set-refused`);
      this.#emit({ type: 'place-blocked', reason: 'blocked', itemId });
      return;
    }
    this.#logAction('place', 'success', `${source} ${itemId}`);
    this.#settleColumn(plan.x, plan.y, plan.z);
    this.#viewModel?.swing();
    this.#emit({ type: 'block-placed', x: plan.x, y: plan.y, z: plan.z, blockId: plan.blockId });
    if (plan.consume && itemId) this.#inventory.remove(itemId, 1);
    this.#emitHud(true);
  }

  /** Sand/gravel gravity: settle a column downward after edits. */
  #settleColumn(x: number, startY: number, z: number): void {
    const world = this.#world;
    if (!world) return;
    for (let y = Math.max(1, startY); y < world.sy; y++) {
      const id = world.get(x, y, z);
      if (!blockDef(id)?.gravity) continue;
      let target = y;
      while (target > 1) {
        const below = world.get(x, target - 1, z);
        if (below === AIR || below === BLOCK.water) target--;
        else break;
      }
      if (target !== y) {
        world.set(x, y, z, AIR);
        world.set(x, target, z, id);
      }
    }
  }

  #bindHudButtons(actions: ActionHooks): void {
    const handlers: Record<string, { down: () => void; up: () => void }> = {
      btnJump: {
        down: () => {
          this.#input.source('hud').jumpHeld = true;
        },
        up: () => {
          this.#input.source('hud').jumpHeld = false;
        },
      },
      btnDown: {
        down: () => {
          this.#input.source('hud').downHeld = true;
        },
        up: () => {
          this.#input.source('hud').downHeld = false;
        },
      },
      btnBreak: { down: () => actions.setBreakHeld(true, 'hud'), up: () => actions.setBreakHeld(false, 'hud') },
      btnPlace: { down: () => actions.setPlaceHeld(true, 'hud'), up: () => actions.setPlaceHeld(false, 'hud') },
    };
    const active = new Map<number, string>();
    const onDown = (e: PointerEvent): void => {
      const id = hudButtonId(e);
      if (!id) return;
      e.preventDefault();
      this.#audio.unlock();
      active.set(e.pointerId, id);
      handlers[id]?.down();
    };
    const onUp = (e: PointerEvent): void => {
      const id = active.get(e.pointerId) ?? hudButtonId(e);
      if (!id) return;
      active.delete(e.pointerId);
      handlers[id]?.up();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
    this.#disposers.push(() => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    });
  }

  #bindResize(): void {
    const onResize = (): void => this.#resize();
    globalThis.addEventListener('resize', onResize);
    globalThis.addEventListener('orientationchange', onResize);
    this.#disposers.push(() => {
      globalThis.removeEventListener('resize', onResize);
      globalThis.removeEventListener('orientationchange', onResize);
    });
  }

  #resize(): void {
    const canvas = this.#args.canvas;
    const width = canvas.clientWidth || globalThis.innerWidth;
    const height = canvas.clientHeight || globalThis.innerHeight;
    if (this.#camera) {
      // Portrait phones: widen FOV so horizontal view is not tunnel vision.
      const aspect = width / Math.max(1, height);
      this.#camera.aspect = aspect;
      this.#camera.fov = aspect < 1 ? Math.min(95, this.#settings.fov + (1 - aspect) * 28) : this.#settings.fov;
      this.#camera.updateProjectionMatrix();
    }
    this.#dpr?.resize(width, height);
  }

  #surfaceY(x: number, z: number): number | null {
    // World.surfaceY floors float world coords to the voxel column;
    // feeding floats to world.get() directly always reads AIR.
    return this.#world?.surfaceY(x, z) ?? null;
  }

  #loop(t: number): void {
    if (this.#disposed) return;
    const frameMs = t - this.#last;
    const dt = Math.max(0, Math.min(frameMs / 1000, 0.05));
    this.#last = t;
    if (frameMs > 0) this.#fps = this.#fps * 0.92 + (1000 / Math.max(frameMs, 0.01)) * 0.08;
    this.#dpr?.update(frameMs);

    const player = this.#player;
    const camera = this.#camera;
    const scene = this.#scene;
    const handle = this.#handle;
    if (!player || !camera || !scene || !handle) return;
    if (this.#deviceLost) return;
    if (this.#paused && this.#pausedRendered) return; // static frame under overlay

    if (!this.#paused && !this.#dead) {
      const look = this.#input.consumeLook();
      player.yaw -= look.dx;
      player.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, player.pitch - look.dy));

      const feetBlock = this.#blockAt(player.pos);
      const eyeBlock = this.#blockAt(player.eyePosition);
      const inLiquid = feetBlock === BLOCK.water || eyeBlock === BLOCK.water;
      const wasGrounded = player.onGround;
      const jumpHeld = this.#input.jumpHeld;
      player.update(dt, this.#input.move, jumpHeld, {
        sprint: this.#input.sprintHeld,
        fly: this.#flying,
        downHeld: this.#input.downHeld,
        inLiquid,
        headInLiquid: eyeBlock === BLOCK.water,
      });
      if (jumpHeld && !wasGrounded && player.vel.y > 4) this.#emit({ type: 'jumped' });
      if (player.lastLandingImpact > 2) {
        this.#emit({ type: 'landed', impact: player.lastLandingImpact });
        if (this.#args.meta.mode === 'survival') {
          const damage = Vitals.fallDamage(player.lastLandingImpact);
          if (damage > 0) this.#hurt(damage, 'fall');
        }
      }

      // Footsteps
      this.#stepDistance += player.distanceTravelled;
      player.distanceTravelled = 0;
      if (player.onGround && this.#stepDistance > 2.1) {
        this.#stepDistance = 0;
        const below = this.#world?.get(
          Math.floor(player.pos.x),
          Math.floor(player.pos.y) - 1,
          Math.floor(player.pos.z),
        );
        this.#emit({ type: 'step', blockId: below ?? BLOCK.grass });
      }

      // Drowning
      if (eyeBlock === BLOCK.water && this.#args.meta.mode === 'survival') {
        this.#underwaterSeconds += dt;
        if (this.#underwaterSeconds > 12) {
          this.#underwaterSeconds = 10;
          this.#hurt(1, 'drowning');
        }
      } else {
        this.#underwaterSeconds = 0;
      }

      // Held actions
      this.#attackCooldown = Math.max(0, this.#attackCooldown - dt);
      this.#updateBreaking(dt);
      if (this.#placeHeld) {
        this.#placeTimer -= dt;
        if (this.#placeTimer <= 0) {
          this.#placeOnce('held-repeat');
          this.#placeTimer = CONFIG.interact.placeRepeat / 1000;
        }
      }

      // Clock, vitals, mobs
      const phase = this.#clock.advance(dt);
      if (phase) this.#emit({ type: 'day-phase', phase });
      if (this.#args.meta.mode === 'survival') {
        const exertion = this.#input.sprintHeld ? 1 : this.#breakHeld ? 0.5 : 0.15;
        const starved = this.#vitals.tick(dt, exertion);
        if (starved > 0) this.#emit({ type: 'hurt', amount: starved, cause: 'starvation' });
        if (this.#vitals.dead) this.#die('starvation');
      }
      if (this.#mobs) {
        const events = this.#mobs.update(dt, {
          isSolid: (x, y, z) => this.#isSolid(x, y, z),
          surfaceY: (x, z) => this.#surfaceY(x, z),
          surfaceBlockId: (x, z) => this.#world?.surfaceBlockId(x, z) ?? null,
          playerPos: player.pos,
          isNight: this.#clock.isNight,
          rng: this.#mobRng,
          damagePlayer: (amount, _from, mob) => {
            if (this.#args.meta.mode === 'survival') this.#hurt(amount, mob.kind);
          },
        });
        for (const event of events) {
          // MobSystem also returns a hurt event mirroring damagePlayer;
          // damage is applied in the callback, so don't double-emit hurt.
          if (event.type === 'hurt') continue;
          this.#emit(event);
        }
      }

      // Autosave
      this.#autosaveTimer += dt;
      if (this.#dirtySave && this.#autosaveTimer > 5) {
        this.#autosaveTimer = 0;
        void this.saveNow();
      }
    } else {
      this.#input.consumeLook();
    }

    // Camera + render (also while paused/dead so overlays sit over the world)
    const eye = player.eyePosition;
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    const sprinting = this.#input.sprintHeld && !this.#settings.reducedMotion;
    const targetFov = this.#settings.fov + (sprinting ? 6 : 0);
    if (Math.abs(camera.fov - targetFov) > 0.1 && camera.aspect >= 1) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
    }

    const hit = this.#paused ? null : this.#aim();
    if (this.#highlight) {
      if (hit) {
        this.#highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        this.#highlight.visible = true;
      } else {
        this.#highlight.visible = false;
      }
    }

    this.#sky?.update(this.#clock.time, eye, dt);
    const daylight = this.#clock.daylight;
    this.#worldRenderer?.setDaylight(daylight);
    this.#worldRenderer?.update();
    this.#particles?.setDaylight(daylight);
    this.#particles?.update(dt);
    this.#viewModel?.setDaylight(daylight);
    this.#viewModel?.update(dt, this.#settings.reducedMotion ? 0 : 0.35);
    this.#mobRenderer?.setDaylight(daylight);
    if (this.#mobs) this.#mobRenderer?.sync(this.#mobs.all(), dt);
    this.#audio.setAmbience(this.#clock.time, this.#blockAt(eye) === BLOCK.water);

    handle.renderer.render(scene, camera);
    if (this.#paused) this.#pausedRendered = true;

    if (!this.#paused) {
      this.#fpsLogTimer += dt;
      if (this.#fpsLogTimer >= 5) {
        this.#fpsLogTimer = 0;
        this.#log({ kind: 'fps', fps: Math.round(this.#fps) });
      }
    }

    this.#hudTimer += dt;
    if (this.#hudTimer > 0.25) {
      this.#hudTimer = 0;
      this.#emitHud(false, hit);
    }
  }

  #hurt(amount: number, cause: string): void {
    if (this.#dead) return;
    const dealt = this.#vitals.damage(amount);
    if (dealt <= 0) return;
    this.#emit({ type: 'hurt', amount: dealt, cause });
    this.#emitHud(true);
    if (this.#vitals.dead) this.#die(cause);
  }

  #die(cause: string): void {
    if (this.#dead) return;
    this.#log({ kind: 'note', message: `died: ${cause}` });
    this.#dead = true;
    this.#touch?.reset();
    this.#desktop?.reset();
    this.#desktop?.releasePointerLock();
    this.#input.resetAll();
    this.#breakSources.clear();
    this.#placeSources.clear();
    this.#emit({ type: 'died', cause });
    void this.saveNow();
    this.#emitHud(true);
  }

  #buildHud(hit?: RaycastHit | null): HudState {
    const player = this.#player;
    const target = hit === undefined ? null : hit;
    const creative = this.#args.meta.mode === 'creative';
    return {
      mode: this.#args.meta.mode,
      selectedSlot: this.#selectedSlot,
      hotbar: this.#hotbar.map((itemId) => {
        if (!itemId) return null;
        // Survival count can be 0: the shortcut stays, UI shows "0" dimmed
        // instead of pretending the stack is still there. Tools surface
        // the durability of the stack that would be used first.
        const count = creative ? 64 : this.#inventory.count(itemId);
        const tool = this.#inventory.slots.find((s) => s?.itemId === itemId && s.durability !== undefined);
        return { itemId, count, ...(tool?.durability !== undefined ? { durability: tool.durability } : {}) };
      }),
      inventory: this.#inventory.serialize(),
      health: this.#vitals.health,
      hunger: this.#vitals.hunger,
      fps: Math.round(this.#fps),
      backend: this.#backend,
      coords: player
        ? { x: Math.floor(player.pos.x), y: Math.floor(player.pos.y), z: Math.floor(player.pos.z) }
        : { x: 0, y: 0, z: 0 },
      yaw: player?.yaw ?? 0,
      timeOfDay: this.#clock.time,
      targetName: target ? (BLOCKS[target.blockId]?.name ?? null) : null,
      targetBreakable: target ? Number.isFinite(blockDef(target.blockId)?.hardness ?? 0) : false,
      crackProgress: this.#crack ? Math.min(1, this.#crack.progress) : 0,
      flying: this.#flying,
      paused: this.#paused,
      dead: this.#dead,
      saveFailed: this.#saveFailed,
      objectives: this.#objectives.all().map((o) => ({ id: o.id, text: o.description, done: o.complete })),
    };
  }

  #emitHud(force: boolean, hit?: RaycastHit | null): void {
    void force;
    this.#hud = this.#buildHud(hit);
    if (this.#started && !this.#disposed) this.#args.callbacks.onHud(this.#hud);
  }
}

/** Factory the shell injects: real game behind GamePort. */
export function createRealGame(store: IWorldStore) {
  return (args: {
    canvas: HTMLCanvasElement;
    layer: HTMLElement;
    meta: WorldMeta;
    settings: Settings;
    callbacks: GameCallbacks;
    log?: DiagnosticLogPort;
  }): Promise<GamePort> => {
    const game = new Game({ ...args, store });
    window.__voxel = game;
    return Promise.resolve(game);
  };
}
