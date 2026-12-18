import * as THREE from 'three/webgpu';

import { AIR, BLOCK, BLOCKS, blockDef } from '../config/blocks';
import { CONFIG } from '../config/config';
import { RECIPES, itemDef } from '../config/items';
import { BlockEntities } from '../domain/block-entities';
import { ChunkedWorld } from '../domain/chunked-world';
import { WorldClock } from '../domain/clock';
import {
  bodyTarget,
  bowCanFire,
  bowDrawPower,
  createArrowFromLook,
  damageAfterArmor,
  damageArmorSet,
  damageTool,
  emptyArmorSet,
  equipArmor,
  facingFromYaw,
  planDeathDrops,
  repairCombine,
  resolveShieldBlock,
  stepArrow,
  totalArmorPoints,
  unequipArmor,
  type ArmorSet,
  type ArrowProjectile,
} from '../domain/combat';
import type { ActionHooks, GameEvent, IWorldStore, PlaceBlockedReason } from '../domain/contracts';
import { MobSystem, type Mob, type MobKind } from '../domain/entities';
import { tickAllCrops, harvest as harvestCrop, isCropBlock, plant, seedDropForBreak, till } from '../domain/farming';
import { FluidSim } from '../domain/fluids';
import { matchGrid } from '../domain/grid-crafting';
import { canCollectDrop } from '../domain/harvest';
import { assignHotbarItem, clearHotbarSlot, swapHotbarSlots } from '../domain/hotbar';
import {
  canSleep,
  ensureChest,
  ensureFurnace,
  ensureSign,
  getSignText,
  isClimbing,
  isFuel,
  isFurnaceLit,
  isOpenableSolid,
  onBlockBroken,
  quickMoveChestToPlayer,
  quickMovePlayerToChest,
  setSignText,
  smeltResult,
  tickFurnace,
  toggleOpenable,
  SMELT_SECONDS,
} from '../domain/interact';
import type { ItemStack } from '../domain/inventory';
import { Inventory } from '../domain/inventory';
import type { ActionOutcome, DiagnosticLogPort, LogAction, LogEventInput } from '../domain/logging';
import { ObjectiveTracker } from '../domain/objectives';
import { planPlacement } from '../domain/placement';
import { Player } from '../domain/player';
import { lookDirection, raycastVoxel, type RaycastHit } from '../domain/raycast';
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
import type { ArmorSlot, GameCallbacks, GamePort, HudState, OpenPanelState, Settings, WorldMeta } from './ports';
import { AdaptiveDpr, createRenderer, type RendererHandle } from './renderer-factory';
import { gameModePolicy, type GameModePolicy } from './state/game-mode';
import { createGameRng, type GameRng } from './state/rng-streams';
import { SaveMachine } from './state/save-machine';
import { SessionMachine } from './state/session';
import { TransientActions } from './state/transient-actions';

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
  readonly #rng: GameRng;
  readonly #policy: GameModePolicy;
  readonly #session = new SessionMachine();
  readonly #save = new SaveMachine();
  readonly #actions = new TransientActions();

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

  #gpuErrors = 0;
  #pausedRendered = false;
  #flying = false;
  #backend = '…';
  #fps = 0;
  #last = 0;
  #hudTimer = 0;
  #fpsLogTimer = 0;
  #autosaveTimer = 0;
  #saveChain: Promise<boolean> = Promise.resolve(true);
  #placeTimer = 0;
  #attackCooldown = 0;
  #stepDistance = 0;
  #underwaterSeconds = 0;
  #spawn = { x: 24.5, y: 24, z: 24.5, yaw: 0.7 };
  // Batch 1 state
  #logic: World | ChunkedWorld | null = null;
  #chunked: ChunkedWorld | null = null;
  #windowOrigin = { x: 0, z: 0 };
  #entities = new BlockEntities();
  #armor: ArmorSet = emptyArmorSet();
  #bedSpawn: { x: number; y: number; z: number; yaw: number } | null = null;
  #panel: { kind: OpenPanelState['kind']; pos: { x: number; y: number; z: number } | null } | null = null;
  #grid: (ItemStack | null)[] = Array.from({ length: 9 }, () => null);
  #fluids: FluidSim | null = null;
  #arrows: ArrowProjectile[] = [];
  #shieldCooldown = 0;
  #pickups: { pos: { x: number; y: number; z: number }; stack: ItemStack }[] = [];
  #farmTimer = 0;
  #lavaTimer = 0;
  #mirroring = false;
  #disposers: (() => void)[] = [];
  #hud: HudState;

  constructor(args: GameArgs) {
    this.#args = args;
    this.#settings = args.settings;
    this.#rng = createGameRng(args.meta.seed);
    this.#policy = gameModePolicy(args.meta.mode);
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
    if (!this.#session.send({ type: 'start' })) return;
    this.#save.beginLoad();
    const { canvas, layer, meta, callbacks, store } = this.#args;

    // --- world: streaming (normal preset) or bounded (other presets) ---
    // Normal worlds stream infinitely: ChunkedWorld is the logic world,
    // and #world is a render window (meta.size wide) mirrored from it.
    // Flat/island/mountains keep the bounded generator + full RLE saves.
    const world = new World({ sizeX: meta.size, sizeY: CONFIG.world.sizeY, sizeZ: meta.size });
    this.#world = world;
    let spawn = { x: meta.size / 2 + 0.5, y: 24, z: meta.size / 2 + 0.5, yaw: 0.7 };
    if (meta.preset === 'normal') {
      const chunked = new ChunkedWorld({ seed: meta.seed, preset: meta.preset });
      this.#chunked = chunked;
      this.#logic = chunked;
      chunked.ensureChunksAround(0, 0, 4, 200);
      // Spawn: first dry land column in a spiral scan around origin.
      outer: for (let r = 0; r < 64; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const sy = chunked.surfaceY(dx + 0.5, dz + 0.5);
            const surface = sy !== null ? chunked.get(dx, sy - 1, dz) : AIR;
            const headroom = sy !== null && chunked.get(dx, sy, dz) === AIR && chunked.get(dx, sy + 1, dz) === AIR;
            if (sy !== null && sy > CONFIG.world.waterLevel + 1 && surface === BLOCK.grass && headroom) {
              spawn = { x: dx + 0.5, y: sy, z: dz + 0.5, yaw: 0.7 };
              break outer;
            }
          }
        }
      }
      this.#windowOrigin = {
        x: Math.floor((spawn.x - meta.size / 2) / 16) * 16,
        z: Math.floor((spawn.z - meta.size / 2) / 16) * 16,
      };
      this.#fillWindow();
    } else {
      this.#logic = world;
      const generator = new TerrainGenerator({ seed: meta.seed, preset: meta.preset, size: meta.size });
      generator.generate(world);
      const point = generator.spawnPoint(world);
      spawn = { x: point.x, y: point.y, z: point.z, yaw: point.yaw };
    }
    this.#spawn = { ...spawn };
    this.#fluids = new FluidSim(this.#logic, this.#entities);

    const player = new Player(CONFIG.player, (x, y, z) => this.#isSolid(x, y, z));
    this.#player = player;
    player.pos = { x: spawn.x, y: spawn.y + 0.01, z: spawn.z };
    player.yaw = spawn.yaw;

    let loaded = false;
    let restoredDead = false;
    let saveBlocked = false;
    let loadOutcome: 'success' | 'fresh' | 'failure' = 'fresh';
    let loadDetail: string | undefined;
    try {
      const text = await store.load(meta.id);
      // Disposed mid-load: the save gate rejected dispose's save, so the
      // existing save is untouched; abandon startup.
      if (this.#session.disposed) return;
      const classification = classifySave(text, { id: meta.id, size: meta.size, sizeY: CONFIG.world.sizeY });
      if (classification.status === 'invalid') {
        // Present but unloadable (corrupt / newer version / size or id
        // mismatch): quarantine a copy, block all saving, and surface the
        // recovery choice. The generated world below is in-memory only
        // until the user exports/deletes/starts fresh on the Worlds screen.
        saveBlocked = true;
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
      if (snapshot && this.#applySnapshot(snapshot)) {
        loaded = true;
        player.pos = {
          x: this.#chunked
            ? Math.min(29_999, Math.max(-29_999, snapshot.player.pos.x))
            : Math.min(world.sx - 0.5, Math.max(0.5, snapshot.player.pos.x)),
          y: Math.min(world.sy + 8, Math.max(1, snapshot.player.pos.y)),
          z: this.#chunked
            ? Math.min(29_999, Math.max(-29_999, snapshot.player.pos.z))
            : Math.min(world.sz - 0.5, Math.max(0.5, snapshot.player.pos.z)),
        };
        player.yaw = snapshot.player.yaw;
        player.pitch = snapshot.player.pitch;
        this.#selectedSlot = snapshot.selectedSlot;
        this.#hotbar = [...snapshot.hotbar];
        this.#inventory = Inventory.deserialize(snapshot.inventory, 36);
        this.#vitals = new Vitals(snapshot.health, snapshot.hunger);
        // Death survives quit/reload: restore the death screen (Respawn /
        // Save & quit) instead of a zero-health player who can walk around.
        restoredDead = restoredDeadState(snapshot, meta.mode);
        this.#clock.setTime(snapshot.timeOfDay);
        if (snapshot.objectives !== undefined) this.#objectives.restore(snapshot.objectives);
        if (snapshot.entities !== undefined) this.#entities.load(snapshot.entities);
        if (snapshot.armor) {
          const slots = ['helmet', 'chestplate', 'leggings', 'boots'] as const;
          slots.forEach((slot, i) => {
            const stack = snapshot.armor?.[i];
            if (stack) this.#armor = { ...this.#armor, [slot]: { ...stack } };
          });
        }
        if (snapshot.bedSpawn) this.#bedSpawn = { ...snapshot.bedSpawn };
        this.#fluids?.seedFromEntities();
        // Restore settings captured with the save (already sanitized by the
        // codec) before renderer/audio are built from them, and let the
        // shell adopt them so its settings UI/store agree with the game.
        if (snapshot.settings) {
          this.#settings = snapshot.settings;
          callbacks.onSettingsRestored?.(snapshot.settings);
        }
        if (!restoredDead && player.embedded && !player.depenetrate()) this.#teleportToSpawn(false);
        loadOutcome = 'success';
      } else if (snapshot) {
        // Decoded but unapplicable: block saving rather than letting the
        // fresh-world save at the end of start() overwrite it.
        loadOutcome = 'failure';
        loadDetail = 'save decoded but could not be applied';
        saveBlocked = true;
        callbacks.onSaveRecovery?.({ worldId: meta.id, reason: 'apply-failed', detail: loadDetail });
      }
    } catch (err) {
      loadOutcome = 'failure';
      loadDetail = err instanceof Error ? err.message : String(err);
      // Storage unavailable is not "absent": a save may exist that we simply
      // could not read, so block overwriting it this session too.
      if (!saveBlocked) {
        saveBlocked = true;
        callbacks.onSaveRecovery?.({
          worldId: meta.id,
          reason: 'unavailable',
          detail: 'save storage could not be read',
        });
      }
      loaded = false;
    }
    // Load settled: only now may saves write, and play/death begin.
    // A pause requested during loading was rejected by the session FSM;
    // the shell re-applies it after start() if its overlay is still open.
    this.#save.settleLoad(saveBlocked);
    this.#session.send({ type: 'load-settled', dead: restoredDead });
    this.#log({ kind: 'load', outcome: loadOutcome, ...(loadDetail === undefined ? {} : { detail: loadDetail }) });
    this.#log({
      kind: 'world-start',
      seed: meta.seed,
      preset: meta.preset,
      size: meta.size,
      mode: meta.mode,
      loadedFromSave: loaded,
    });
    if (!loaded && this.#policy.starterKit) {
      this.#inventory.add('apple', 3);
      this.#inventory.add('wood-pickaxe', 1);
      // Starter kit on the hotbar, not nine zero-count block shortcuts.
      this.#hotbar = ['wood-pickaxe', 'apple', null, null, null, null, null, null, null];
      this.#selectedSlot = 0;
    }

    // --- renderer ----------------------------------------------------------
    const handle = await createRenderer(canvas, {
      backend: this.#settings.backend,
      quality: this.#settings.quality,
      onDeviceLost: (info) => {
        if (!this.#session.send({ type: 'device-lost' })) return;
        this.#log({ kind: 'error', source: 'gpu', message: `graphics device lost (${info.api})` });
        this.#actions.clear();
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
    if (this.#session.disposed) {
      await handle.dispose();
      return;
    }
    this.#handle = handle;
    if (handle.deviceLost) this.#session.send({ type: 'device-lost' });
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
    this.#worldRenderer.group.position.set(this.#windowOrigin.x, 0, this.#windowOrigin.z);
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
      hostilesEnabled: this.#policy.hostilesEnabled,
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
        const { wasHeld } = this.#actions.setBreakHeld(source, held);
        const selectedId = this.#hotbar[this.#selectedSlot];
        if (selectedId === 'bow' && this.#session.playing) {
          if (held && !wasHeld) this.#actions.startBowDraw(performance.now());
          if (!held && this.#actions.bowDrawStart !== null) this.#fireBow();
        } else if (held && !wasHeld) this.#attackOrStartBreak(source);
      },
      setPlaceHeld: (held, source = 'hud') => {
        const { wasHeld } = this.#actions.setPlaceHeld(source, held);
        if (held && !wasHeld) {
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
        if (this.#session.playing) callbacks.onPauseRequest();
      },
      onToggleFly: () => this.toggleFly(),
      onInventory: () => undefined, // shell owns the E key overlay
    });
    this.#bindHudButtons(actions);
    this.#bindResize();
    this.#syncViewModel();
    this.#resize();

    world.onChange(() => {
      this.#save.markDirty();
    });
    this.#logic?.onChange((changes) => {
      this.#save.markDirty();
      if (!this.#chunked || this.#mirroring) return;
      this.#mirroring = true;
      try {
        for (const c of changes) {
          const lx = c.x - this.#windowOrigin.x;
          const lz = c.z - this.#windowOrigin.z;
          if (lx >= 0 && lx < world.sx && lz >= 0 && lz < world.sz) world.set(lx, c.y, lz, c.next);
          this.#fluids?.notifyChanged(c.x, c.y, c.z);
        }
      } finally {
        this.#mirroring = false;
      }
    });

    callbacks.onReady(this.#backend);
    this.#emitHud(true);
    this.#last = performance.now();
    renderer.setAnimationLoop((t) => this.#loop(t));
    if (!loaded) void this.saveNow(); // rejected by the gate when blocked
  }

  pause(): void {
    // Rejected unless playing: no pause over death/loading/title.
    if (!this.#session.send({ type: 'pause' })) return;
    this.#log({ kind: 'lifecycle', phase: 'pause' });
    this.#input.resetAll();
    this.#touch?.reset();
    this.#desktop?.reset();
    this.#desktop?.releasePointerLock();
    this.#actions.clear();
    void this.saveNow();
    this.#emitHud(true);
  }

  resume(): void {
    // Rejected unless paused: dead/device-lost/loading cannot resume.
    if (!this.#session.send({ type: 'resume' })) return;
    this.#touch?.reset();
    this.#desktop?.reset();
    this.#input.resetAll();
    this.#actions.clear();
    this.#log({ kind: 'lifecycle', phase: 'resume' });
    this.#pausedRendered = false;
    this.#last = performance.now();
    this.#emitHud(true);
  }

  dispose(): void {
    if (!this.#session.send({ type: 'dispose' })) return;
    this.#log({ kind: 'lifecycle', phase: 'dispose' });
    this.#actions.clear();
    // Gated by the save machine: during loading this is rejected and the
    // existing save survives; after load settles it persists progress.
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
    this.#actions.setCrack(null);
    this.#syncViewModel();
    this.#emit({ type: 'ui-click' });
    this.#emitHud(true);
  }

  assignHotbar(slot: number, itemId: string): void {
    if (slot < 0 || slot > 8 || !itemDef(itemId)) return;
    this.#hotbar = [...assignHotbarItem(this.#hotbar, slot, itemId)];
    this.#selectedSlot = slot;
    this.#syncViewModel();
    this.#save.markDirty();
    this.#emitHud(true);
  }

  swapHotbar(a: number, b: number): void {
    const next = swapHotbarSlots(this.#hotbar, a, b);
    if (next === this.#hotbar) return;
    this.#hotbar = [...next];
    this.#syncViewModel();
    this.#save.markDirty();
    this.#emitHud(true);
  }

  clearHotbar(slot: number): void {
    const next = clearHotbarSlot(this.#hotbar, slot);
    if (next === this.#hotbar) return;
    this.#hotbar = [...next];
    this.#syncViewModel();
    this.#save.markDirty();
    this.#emitHud(true);
  }

  moveInventory(from: number, to: number, count?: number): boolean {
    // Repair: dropping a damaged tool/armor onto its twin combines them.
    const src = this.#inventory.slots[from];
    const dst = this.#inventory.slots[to];
    if (src && dst && src.itemId === dst.itemId && from !== to) {
      const repaired = repairCombine(dst, src);
      if (repaired) {
        this.#inventory.slots[to] = repaired;
        this.#inventory.slots[from] = null;
        this.#save.markDirty();
        this.#emitHud(true);
        return true;
      }
    }
    if (!this.#inventory.moveSlot(from, to, count)) return false;
    this.#save.markDirty();
    this.#emitHud(true);
    return true;
  }

  tidyInventory(): void {
    if (!this.#inventory.tidy()) return;
    this.#save.markDirty();
    this.#emitHud(true);
  }

  giveCreative(itemId: string, inventorySlot?: number): boolean {
    if (!this.#policy.creativePalette) return false;
    const def = itemDef(itemId);
    if (!def) return false;
    const placed =
      inventorySlot === undefined
        ? def.stack - this.#inventory.add(itemId, def.stack)
        : this.#inventory.insertAt(inventorySlot, itemId, def.stack);
    if (placed <= 0) return false;
    this.#save.markDirty();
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
    const done = this.#policy.craftingAllowed
      ? this.#inventory.craftMany(recipe.inputs, recipe.output, recipe.count, times)
      : 0;
    this.#logAction(
      'craft',
      done > 0 ? 'success' : this.#policy.craftingAllowed ? 'missing-ingredients' : 'wrong-mode',
      recipeId,
    );
    if (done > 0) {
      this.#emit({ type: 'crafted', itemId: recipe.output, count: recipe.count * done });
      this.#save.markDirty();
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
    if (this.#policy.consumesItems) {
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
    this.#save.markDirty();
    this.#emitHud(true);
    return true;
  }

  respawn(): void {
    if (!this.#session.send({ type: 'respawn' })) {
      this.#logAction('respawn', 'blocked', this.#session.kind);
      return;
    }
    this.#logAction('respawn', 'success');
    this.#actions.clear();
    this.#teleportToSpawn(true);
  }

  toggleFly(): void {
    if (!this.#session.playing) {
      const outcome = this.#session.dead ? 'dead' : this.#session.paused ? 'paused' : 'blocked';
      this.#logAction('toggle-fly', outcome, this.#session.kind);
      return;
    }
    if (!this.#policy.canFly) {
      this.#logAction('toggle-fly', 'wrong-mode', this.#policy.mode);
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
    this.#mobs.spawn(kind, pos, this.#rng.mobs);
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
    const begin = this.#save.beginSave();
    if (begin.kind === 'nothing-to-save') return true;
    // Loading (existing save not yet read) or quarantined: never write.
    if (begin.kind === 'rejected') return false;
    const world = this.#world;
    const player = this.#player;
    if (!world || !player) {
      this.#save.completeSave(begin.generation, true, this.#save.dirtySeq);
      return true;
    }
    const dirtySeq = this.#save.dirtySeq;
    const snapshot = snapshotFromWorld(world, {
      meta: { ...this.#args.meta, updatedAt: Date.now() },
      player: { pos: { ...player.pos }, yaw: player.yaw, pitch: player.pitch },
      selectedSlot: this.#selectedSlot,
      hotbar: this.#hotbar,
      inventory: this.#inventory.serialize(),
      health: this.#vitals.health,
      hunger: this.#vitals.hunger,
      dead: this.#session.dead,
      timeOfDay: this.#clock.time,
      settings: this.#settings,
      objectives: this.#objectives.serialize(),
      savedAt: Date.now(),
      entities: this.#entities.serialize(),
      armor: [this.#armor.helmet, this.#armor.chestplate, this.#armor.leggings, this.#armor.boots],
      ...(this.#bedSpawn ? { bedSpawn: this.#bedSpawn } : {}),
      ...(this.#chunked ? { chunkEdits: this.#chunked.serializeEdits(), omitDataRle: true } : {}),
    });
    try {
      await this.#args.store.save(this.#args.meta.id, encodeSave(snapshot));
      this.#save.completeSave(begin.generation, true, dirtySeq);
      this.#log({ kind: 'save', outcome: 'success' });
      this.#emit({ type: 'saved' });
      this.#emitHud(true);
      return true;
    } catch (error) {
      // Storage full/unavailable: keep playing and retry on the next
      // autosave, but surface it — silent failure loses progress on quit.
      this.#save.completeSave(begin.generation, false, dirtySeq);
      this.#save.markDirty();
      this.#log({
        kind: 'save',
        outcome: 'failure',
        detail: error instanceof Error ? error.message : String(error),
      });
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

  // --- Batch 1 helpers -----------------------------------------------------

  #fillWindow(): void {
    const world = this.#world;
    const chunked = this.#chunked;
    if (!world || !chunked) return;
    const cx0 = Math.floor(this.#windowOrigin.x / 16);
    const cz0 = Math.floor(this.#windowOrigin.z / 16);
    const chunks = Math.ceil(world.sx / 16);
    chunked.ensureChunksAround(
      this.#windowOrigin.x + world.sx / 2,
      this.#windowOrigin.z + world.sz / 2,
      Math.ceil(chunks / 2) + 1,
      400,
    );
    const region = chunked.exportRegion(cx0, cz0, cx0 + chunks - 1, cz0 + chunks - 1);
    // Region may be wider than the window when size is not a chunk multiple.
    if (region.sx === world.sx && region.sz === world.sz) {
      world.loadData(region.data);
    } else {
      const data = new Uint8Array(world.data.length);
      for (let y = 0; y < world.sy; y++)
        for (let z = 0; z < world.sz; z++)
          for (let x = 0; x < world.sx; x++)
            data[(y * world.sz + z) * world.sx + x] = region.data[(y * region.sz + z) * region.sx + x] ?? AIR;
      world.loadData(data);
    }
    this.#worldRenderer?.group.position.set(this.#windowOrigin.x, 0, this.#windowOrigin.z);
  }

  #syncWindow(): void {
    const world = this.#world;
    const player = this.#player;
    if (!world || !player || !this.#chunked) return;
    const cx = this.#windowOrigin.x + world.sx / 2;
    const cz = this.#windowOrigin.z + world.sz / 2;
    if (Math.abs(player.pos.x - cx) < world.sx / 4 && Math.abs(player.pos.z - cz) < world.sz / 4) return;
    this.#windowOrigin = {
      x: Math.floor((player.pos.x - world.sx / 2) / 16) * 16,
      z: Math.floor((player.pos.z - world.sz / 2) / 16) * 16,
    };
    this.#fillWindow();
    this.#worldRenderer?.rebuild();
  }

  #applySnapshot(snapshot: Parameters<typeof applySaveToWorld>[1]): boolean {
    const world = this.#world;
    if (!world) return false;
    if (this.#chunked) {
      if (snapshot.chunkEdits !== undefined) {
        if (!this.#chunked.loadEdits(snapshot.chunkEdits)) return false;
      } else if (snapshot.dataRle !== undefined) {
        // Legacy bounded save migrating into streaming: stamp its voxels
        // at the origin; diffs vs generated base preserve them exactly.
        if (!applySaveToWorld(world, snapshot)) return false;
        this.#chunked.ensureChunksAround(world.sx / 2, world.sz / 2, 4, 400);
        this.#chunked.transact(() => {
          for (let y = 0; y < world.sy; y++)
            for (let z = 0; z < world.sz; z++)
              for (let x = 0; x < world.sx; x++) {
                const id = world.get(x, y, z);
                if (this.#chunked?.get(x, y, z) !== id) this.#chunked?.set(x, y, z, id);
              }
        });
      } else {
        return false;
      }
      this.#windowOrigin = {
        x: Math.floor((snapshot.player.pos.x - world.sx / 2) / 16) * 16,
        z: Math.floor((snapshot.player.pos.z - world.sz / 2) / 16) * 16,
      };
      this.#fillWindow();
      return true;
    }
    return applySaveToWorld(world, snapshot);
  }

  #grant(itemId: string, count: number): void {
    const left = this.#inventory.add(itemId, count);
    if (left < count) this.#emit({ type: 'item-gained', itemId, count: count - left });
    if (left > 0 && this.#player) {
      this.#pickups.push({ pos: { ...this.#player.pos }, stack: { itemId, count: left } });
    }
    this.#save.markDirty();
  }

  #consumeSelected(itemId: string): void {
    if (this.#policy.consumesItems) this.#inventory.remove(itemId, 1);
  }

  /** Use-action on the aimed block / with the selected item. True = handled. */
  #interact(): boolean {
    const logic = this.#logic;
    const player = this.#player;
    if (!logic || !player) return false;
    const itemId = this.#hotbar[this.#selectedSlot] ?? null;
    // Bucket fill aims at liquid surface.
    if (itemId === 'bucket') {
      const hit = this.#aim((id) => id === BLOCK.water || id === BLOCK.lava);
      if (hit && this.#fluids) {
        const filled = this.#fluids.fillBucket({ x: hit.x, y: hit.y, z: hit.z });
        if (filled) {
          this.#consumeSelected('bucket');
          this.#grant(filled, 1);
          this.#emitHud(true);
          return true;
        }
      }
      return false;
    }
    const hit = this.#aim();
    if (!hit) return false;
    const def = blockDef(hit.blockId);
    // Farming: hoe tills soil, seeds plant on farmland.
    if (itemId && itemDef(itemId)?.tool === 'hoe' && till(logic, hit.x, hit.y, hit.z, itemId)) {
      this.#damageSelectedTool();
      this.#emitHud(true);
      return true;
    }
    if (itemId && plant(logic, this.#entities, hit.x, hit.y, hit.z, itemId)) {
      this.#consumeSelected(itemId);
      this.#emitHud(true);
      return true;
    }
    // Filled bucket pours at the placement cell.
    if ((itemId === 'water-bucket' || itemId === 'lava-bucket') && this.#fluids) {
      const dest = { x: hit.x + hit.nx, y: hit.y + hit.ny, z: hit.z + hit.nz };
      if (this.#fluids.emptyBucket(dest, itemId === 'water-bucket' ? 'water' : 'lava')) {
        this.#consumeSelected(itemId);
        this.#grant('bucket', 1);
        this.#emitHud(true);
        return true;
      }
      return false;
    }
    if (!def?.interact) return false;
    const pos = { x: hit.x, y: hit.y, z: hit.z };
    switch (def.interact) {
      case 'chest':
        ensureChest(this.#entities, pos.x, pos.y, pos.z);
        this.#panel = { kind: 'chest', pos };
        break;
      case 'furnace':
        ensureFurnace(this.#entities, pos.x, pos.y, pos.z);
        this.#panel = { kind: 'furnace', pos };
        break;
      case 'crafting-table':
        this.#panel = { kind: 'crafting-table', pos };
        break;
      case 'sign':
        ensureSign(this.#entities, pos.x, pos.y, pos.z);
        this.#panel = { kind: 'sign', pos };
        break;
      case 'door': {
        const open = toggleOpenable(this.#entities, pos.x, pos.y, pos.z, hit.blockId);
        this.#logAction('place', open === null ? 'blocked' : 'success', `door ${open ? 'open' : 'closed'}`);
        this.#save.markDirty();
        break;
      }
      case 'bed': {
        const hostiles = this.#mobs
          ? this.#mobs
              .all()
              .filter(
                (m) =>
                  m.def.temperament === 'hostile' && Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) < 12,
              ).length
          : 0;
        const decision = canSleep({ phase: this.#clock.phase, nearbyHostiles: hostiles });
        this.#bedSpawn = { x: pos.x + 0.5, y: pos.y + 1, z: pos.z + 0.5, yaw: player.yaw };
        if (decision.ok) {
          this.#clock.setTime(decision.wakeTime);
          this.#vitals.heal(4);
          this.#emit({ type: 'day-phase', phase: 'dawn' });
          this.#logAction('place', 'success', 'slept to dawn, spawn set');
        } else {
          this.#logAction('place', 'blocked', `bed: ${decision.message}; spawn set`);
          this.#emit({ type: 'objective', id: 'bed', text: `${decision.message} Spawn point set.` });
        }
        this.#save.markDirty();
        break;
      }
    }
    this.#emit({ type: 'ui-click' });
    this.#emitHud(true);
    return true;
  }

  // GamePort Batch 1 panel methods
  openArmorPanel(): void {
    this.#panel = { kind: 'armor', pos: null };
    this.#emitHud(true);
  }

  closePanel(): void {
    for (let i = 0; i < this.#grid.length; i++) {
      const stack = this.#grid[i];
      if (stack) this.#grant(stack.itemId, stack.count);
      this.#grid[i] = null;
    }
    this.#panel = null;
    this.#save.markDirty();
    this.#emitHud(true);
  }

  quickTransferChest(side: 'chest' | 'inventory', index: number): boolean {
    if (this.#panel?.kind !== 'chest' || !this.#panel.pos) return false;
    const chest = ensureChest(this.#entities, this.#panel.pos.x, this.#panel.pos.y, this.#panel.pos.z);
    const ok =
      side === 'chest'
        ? quickMoveChestToPlayer(chest, index, this.#inventory)
        : quickMovePlayerToChest(this.#inventory, index, chest);
    if (ok) {
      this.#save.markDirty();
      this.#emitHud(true);
    }
    return ok;
  }

  furnaceQuickMove(from: 'input' | 'fuel' | 'output' | 'inventory', inventoryIndex?: number): boolean {
    if (this.#panel?.kind !== 'furnace' || !this.#panel.pos) return false;
    const state = ensureFurnace(this.#entities, this.#panel.pos.x, this.#panel.pos.y, this.#panel.pos.z);
    let ok = false;
    if (from === 'inventory') {
      const stack = inventoryIndex !== undefined ? this.#inventory.slots[inventoryIndex] : null;
      if (!stack || inventoryIndex === undefined) return false;
      const slot = smeltResult(stack.itemId) ? state.input : isFuel(stack.itemId) ? state.fuel : undefined;
      if (slot === undefined) return false;
      const target = smeltResult(stack.itemId) ? 'input' : 'fuel';
      const current = state[target];
      if (current && current.itemId !== stack.itemId) return false;
      const room = (itemDef(stack.itemId)?.stack ?? 64) - (current?.count ?? 0);
      const moved = Math.min(room, stack.count);
      if (moved <= 0) return false;
      state[target] = { itemId: stack.itemId, count: (current?.count ?? 0) + moved };
      stack.count -= moved;
      if (stack.count <= 0) this.#inventory.slots[inventoryIndex] = null;
      ok = true;
    } else {
      const stack = state[from];
      if (!stack) return false;
      const left = this.#inventory.add(stack.itemId, stack.count);
      if (left === stack.count) return false;
      state[from] = left > 0 ? { itemId: stack.itemId, count: left } : null;
      ok = true;
    }
    if (ok) {
      this.#save.markDirty();
      this.#emitHud(true);
    }
    return ok;
  }

  placeCraftingGrid(gridIndex: number, inventoryIndex: number): boolean {
    const stack = this.#inventory.slots[inventoryIndex];
    if (!stack || gridIndex < 0 || gridIndex > 8) return false;
    const cell = this.#grid[gridIndex];
    if (cell && cell.itemId !== stack.itemId) return false;
    this.#grid[gridIndex] = { itemId: stack.itemId, count: (cell?.count ?? 0) + 1 };
    stack.count -= 1;
    if (stack.count <= 0) this.#inventory.slots[inventoryIndex] = null;
    this.#emitHud(true);
    return true;
  }

  clearCraftingGridSlot(gridIndex: number): boolean {
    const cell = this.#grid[gridIndex];
    if (!cell) return false;
    this.#grid[gridIndex] = null;
    this.#grant(cell.itemId, cell.count);
    this.#emitHud(true);
    return true;
  }

  craftFromGrid(): boolean {
    const match = matchGrid(this.#grid.map((c) => c?.itemId ?? null));
    if (!match) return false;
    for (let i = 0; i < 9; i++) {
      const cell = this.#grid[i];
      if (cell) {
        cell.count -= 1;
        if (cell.count <= 0) this.#grid[i] = null;
      }
    }
    this.#grant(match.output, match.count);
    this.#emit({ type: 'crafted', itemId: match.output, count: match.count });
    this.#emitHud(true);
    return true;
  }

  saveSignText(text: string): boolean {
    if (this.#panel?.kind !== 'sign' || !this.#panel.pos) return false;
    setSignText(this.#entities, this.#panel.pos.x, this.#panel.pos.y, this.#panel.pos.z, text);
    this.#save.markDirty();
    this.#emitHud(true);
    return true;
  }

  equipArmor(inventoryIndex: number): boolean {
    const stack = this.#inventory.slots[inventoryIndex];
    if (!stack) return false;
    const result = equipArmor(this.#armor, stack);
    if (!result.ok) return false;
    this.#armor = result.armor;
    this.#inventory.slots[inventoryIndex] = result.displaced ? { ...result.displaced } : null;
    this.#save.markDirty();
    this.#emitHud(true);
    return true;
  }

  unequipArmor(slot: ArmorSlot): boolean {
    const result = unequipArmor(this.#armor, slot);
    if (!result.removed) return false;
    if (this.#inventory.add(result.removed.itemId, result.removed.count) > 0) return false;
    this.#armor = result.armor;
    this.#save.markDirty();
    this.#emitHud(true);
    return true;
  }

  #isSolid(x: number, y: number, z: number): boolean {
    const logic = this.#logic;
    const world = this.#world;
    if (!logic || !world) return y < 0;
    if (y < 0) return true;
    if (y >= CONFIG.world.sizeY) return false;
    if (this.#chunked) {
      if (!this.#chunked.isLoaded(Math.floor(x / 16), Math.floor(z / 16))) return true;
    } else if (x < 0 || x >= world.sx || z < 0 || z >= world.sz) return true;
    const id = logic.get(x, y, z);
    return isOpenableSolid(id, this.#entities.get(x, y, z));
  }

  #blockAt(pos: { x: number; y: number; z: number }): number {
    return this.#logic?.get(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)) ?? AIR;
  }

  #teleportToSpawn(announce: boolean): void {
    const player = this.#player;
    if (!player) return;
    const bed = this.#bedSpawn;
    const bedValid =
      bed !== null && this.#logic?.get(Math.floor(bed.x), Math.floor(bed.y) - 1, Math.floor(bed.z)) === BLOCK.bed;
    const target = bedValid && bed ? bed : this.#spawn;
    player.pos = { x: target.x, y: target.y + 0.01, z: target.z };
    player.vel = { x: 0, y: 0, z: 0 };
    player.yaw = target.yaw;
    this.#syncWindow();
    player.pitch = -0.15;
    this.#vitals.reset();
    this.#save.markDirty(); // persist the resurrection, not just the death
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

  #aim(selectable?: (blockId: number) => boolean): RaycastHit | null {
    const world = this.#logic;
    const player = this.#player;
    if (!world || !player) return null;
    // Aim from player yaw/pitch, not the camera quaternion: the camera is
    // only synced in the render loop, so a tap/RMB between look input and
    // the next frame (or before the first frame) aimed at stale direction.
    const dir = lookDirection(player.yaw, player.pitch);
    return raycastVoxel(
      world,
      player.eyePosition,
      dir,
      CONFIG.interact.reach,
      selectable ?? ((id) => id !== AIR && id !== BLOCK.water && id !== BLOCK.lava),
    );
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

  #fireBow(): void {
    const start = this.#actions.takeBowDrawStart();
    const player = this.#player;
    if (start === null || !player) return;
    const power = bowDrawPower((performance.now() - start) / 1000);
    if (!bowCanFire(power)) return;
    if (this.#policy.consumesItems) {
      if (!this.#inventory.has('arrow')) {
        this.#emit({ type: 'objective', id: 'bow', text: 'No arrows — craft some from sticks and gravel.' });
        return;
      }
      this.#inventory.remove('arrow', 1);
      this.#damageSelectedTool();
    }
    this.#arrows.push(createArrowFromLook(player.eyePosition, player.yaw, player.pitch, power, 'player'));
    this.#viewModel?.swing();
    this.#emitHud(true);
  }

  #attackOrStartBreak(source = 'unknown'): void {
    if (this.#session.paused) {
      this.#logAction('break', 'paused', source);
      return;
    }
    if (this.#session.dead) {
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
      const damage = tool?.tool === 'sword' ? 3 + tool.tier * 2 : (tool?.damage ?? 2);
      const result = this.#mobs.hurt(mob.id, damage, this.#player.pos, this.#rng.combat);
      this.#logAction('attack', result ? 'success' : 'blocked', `${source} ${mob.kind}`);
      if (result) {
        for (const event of result.events) this.#emit(event);
        if (result.died) {
          this.#emit({ type: 'mob-died', kind: mob.kind });
          if (this.#policy.collectsDrops) {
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
    this.#actions.holdBreak('hud');
    this.#updateBreaking(10); // creative/instant path completes; survival starts crack
    this.#actions.releaseBreak('hud');
  }

  #completeBreak(hit: RaycastHit): void {
    const world = this.#logic;
    if (!world) return;
    const def = blockDef(hit.blockId);
    if (!def || !Number.isFinite(def.hardness)) return;
    const cropDrops = isCropBlock(hit.blockId)
      ? harvestCrop(world, this.#entities, hit.x, hit.y, hit.z, () => this.#rng.world.next())
      : null;
    if (!cropDrops) world.set(hit.x, hit.y, hit.z, AIR);
    const spilled = onBlockBroken(this.#entities, hit.x, hit.y, hit.z);
    this.#fluids?.notifyChanged(hit.x, hit.y, hit.z);
    this.#logAction('break', 'success', BLOCKS[hit.blockId]?.name ?? String(hit.blockId));
    this.#settleColumn(hit.x, hit.y + 1, hit.z);
    this.#particles?.burstBlock({ x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 }, hit.blockId, 18);
    this.#emit({ type: 'block-broken', x: hit.x, y: hit.y, z: hit.z, blockId: hit.blockId });
    if (this.#policy.collectsDrops) {
      for (const stack of spilled) this.#grant(stack.itemId, stack.count);
      if (cropDrops) for (const stack of cropDrops) this.#grant(stack.itemId, stack.count);
      const seed = seedDropForBreak(hit.blockId, () => this.#rng.world.next());
      if (seed) this.#grant(seed.itemId, seed.count);
    }
    if (this.#policy.collectsDrops && def.drop && !cropDrops) {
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
    this.#actions.setCrack(null);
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
    if (!this.#actions.breakHeld || !this.#session.playing) return;
    if (this.#mobInCrosshair()) return;
    const hit = this.#aim();
    if (!hit) {
      this.#actions.setCrack(null);
      return;
    }
    const def = blockDef(hit.blockId);
    if (!def || !Number.isFinite(def.hardness)) {
      this.#actions.setCrack(null);
      return;
    }
    if (this.#policy.instantBreak) {
      this.#completeBreak(hit);
      return;
    }
    let crack = this.#actions.crack;
    if (!crack || crack.x !== hit.x || crack.y !== hit.y || crack.z !== hit.z) {
      crack = { x: hit.x, y: hit.y, z: hit.z, blockId: hit.blockId, progress: 0 };
      this.#actions.setCrack(crack);
    }
    const tool = this.#selectedItem();
    const speed = tool && tool.tool === def.tool ? tool.speed : 1;
    const before = crack.progress;
    crack.progress += dt / Math.max(0.05, def.hardness / speed);
    if (Math.floor(before * 5) !== Math.floor(crack.progress * 5)) {
      this.#emit({ type: 'block-crack', progress: Math.min(1, crack.progress) });
    }
    if (crack.progress >= 1) this.#completeBreak(hit);
  }

  #placeOnce(source = 'repeat'): void {
    if (this.#session.paused) {
      this.#logAction('place', 'paused', source);
      return;
    }
    if (this.#session.dead) {
      this.#logAction('place', 'dead', source);
      return;
    }
    const world = this.#logic;
    const player = this.#player;
    if (!world || !player) {
      this.#logAction('place', 'blocked', `${source} not-started`);
      return;
    }
    this.#audio.unlock();
    if (source !== 'held-repeat' && this.#interact()) return;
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
    this.#fluids?.notifyChanged(plan.x, plan.y, plan.z);
    this.#emitHud(true);
  }

  /** Sand/gravel gravity: settle a column downward after edits. */
  #settleColumn(x: number, startY: number, z: number): void {
    const world = this.#logic;
    if (!world) return;
    for (let y = Math.max(1, startY); y < CONFIG.world.sizeY; y++) {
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
    return this.#logic?.surfaceY(x, z) ?? null;
  }

  #loop(t: number): void {
    if (this.#session.disposed) return;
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
    if (this.#session.deviceLost) return;
    if (this.#session.paused && this.#pausedRendered) return; // static frame under overlay

    if (this.#session.playing && !this.#panel) {
      const look = this.#input.consumeLook();
      player.yaw -= look.dx;
      player.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, player.pitch - look.dy));

      const feetBlock = this.#blockAt(player.pos);
      const eyeBlock = this.#blockAt(player.eyePosition);
      const inLiquid =
        feetBlock === BLOCK.water || eyeBlock === BLOCK.water || feetBlock === BLOCK.lava || eyeBlock === BLOCK.lava;
      const climbing = isClimbing(feetBlock, this.#blockAt({ x: player.pos.x, y: player.pos.y + 1, z: player.pos.z }));
      const wasGrounded = player.onGround;
      const jumpHeld = this.#input.jumpHeld;
      player.update(dt, this.#input.move, jumpHeld, {
        sprint: this.#input.sprintHeld,
        fly: this.#flying,
        downHeld: this.#input.downHeld,
        inLiquid: inLiquid && !climbing,
        headInLiquid: eyeBlock === BLOCK.water,
        climbing,
      });
      if (jumpHeld && !wasGrounded && player.vel.y > 4) this.#emit({ type: 'jumped' });
      if (player.lastLandingImpact > 2) {
        this.#emit({ type: 'landed', impact: player.lastLandingImpact });
        if (this.#policy.takesDamage) {
          const damage = Vitals.fallDamage(player.lastLandingImpact);
          if (damage > 0) this.#hurt(damage, 'fall');
        }
      }

      // Footsteps
      this.#stepDistance += player.distanceTravelled;
      player.distanceTravelled = 0;
      if (player.onGround && this.#stepDistance > 2.1) {
        this.#stepDistance = 0;
        const below = this.#logic?.get(
          Math.floor(player.pos.x),
          Math.floor(player.pos.y) - 1,
          Math.floor(player.pos.z),
        );
        this.#emit({ type: 'step', blockId: below ?? BLOCK.grass });
      }

      // Drowning
      if (eyeBlock === BLOCK.water && this.#policy.takesDamage) {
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
      if (this.#actions.placeHeld) {
        this.#placeTimer -= dt;
        if (this.#placeTimer <= 0) {
          this.#placeOnce('held-repeat');
          this.#placeTimer = CONFIG.interact.placeRepeat / 1000;
        }
      }

      // Clock, vitals, mobs
      const phase = this.#clock.advance(dt);
      if (phase) this.#emit({ type: 'day-phase', phase });
      if (this.#policy.hungerTicks) {
        const exertion = this.#input.sprintHeld ? 1 : this.#actions.breakHeld ? 0.5 : 0.15;
        const starved = this.#vitals.tick(dt, exertion);
        if (starved > 0) this.#emit({ type: 'hurt', amount: starved, cause: 'starvation' });
        if (this.#vitals.dead) this.#die('starvation');
      }
      if (this.#mobs) {
        const events = this.#mobs.update(dt, {
          isSolid: (x, y, z) => this.#isSolid(x, y, z),
          surfaceY: (x, z) => this.#surfaceY(x, z),
          surfaceBlockId: (x, z) => this.#logic?.surfaceBlockId(x, z) ?? null,
          playerPos: player.pos,
          isNight: this.#clock.isNight,
          rng: this.#rng.mobs,
          damagePlayer: (amount, from, mob) => {
            if (this.#policy.takesDamage) this.#hurt(amount, mob.kind, from);
          },
          shootArrow: (arrow) => {
            this.#arrows.push(arrow);
          },
        });
        for (const event of events) {
          // MobSystem also returns a hurt event mirroring damagePlayer;
          // damage is applied in the callback, so don't double-emit hurt.
          if (event.type === 'hurt') continue;
          this.#emit(event);
        }
      }

      // Batch 1 systems
      this.#shieldCooldown = Math.max(0, this.#shieldCooldown - dt);
      this.#fluids?.update(dt);
      for (const [, state] of this.#entities.entries()) {
        if (state.kind === 'furnace') tickFurnace(state, dt);
      }
      this.#farmTimer += dt;
      if (this.#farmTimer >= 5) {
        this.#farmTimer = 0;
        if (this.#logic) tickAllCrops(this.#logic, this.#entities, () => this.#rng.world.next());
      }
      if (feetBlock === BLOCK.lava || eyeBlock === BLOCK.lava) {
        this.#lavaTimer += dt;
        if (this.#lavaTimer >= 0.5 && this.#policy.takesDamage) {
          this.#lavaTimer = 0;
          this.#hurt(2, 'lava');
        }
      } else this.#lavaTimer = 0;
      this.#updateArrows(dt);
      // Pickups (death drops / overflow): walk over to collect.
      for (let i = this.#pickups.length - 1; i >= 0; i--) {
        const pickup = this.#pickups[i];
        if (!pickup) continue;
        const d = Math.hypot(pickup.pos.x - player.pos.x, pickup.pos.y - player.pos.y, pickup.pos.z - player.pos.z);
        if (d < 1.8) {
          const left = this.#inventory.add(pickup.stack.itemId, pickup.stack.count);
          if (left < pickup.stack.count)
            this.#emit({ type: 'item-gained', itemId: pickup.stack.itemId, count: pickup.stack.count - left });
          if (left <= 0) this.#pickups.splice(i, 1);
          else pickup.stack = { itemId: pickup.stack.itemId, count: left };
          this.#save.markDirty();
        }
      }
      if (this.#chunked) {
        this.#chunked.ensureChunksAround(player.pos.x, player.pos.z, 4, 3);
        this.#syncWindow();
      }

      // Autosave
      this.#autosaveTimer += dt;
      if (this.#save.dirty && this.#autosaveTimer > 5) {
        this.#autosaveTimer = 0;
        void this.saveNow();
      }
    } else {
      this.#input.consumeLook();
      if (this.#panel && this.#session.playing) {
        this.#fluids?.update(dt);
        for (const [, state] of this.#entities.entries()) {
          if (state.kind === 'furnace') tickFurnace(state, dt);
        }
      }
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

    const hit = this.#session.paused ? null : this.#aim();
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
    if (this.#session.paused) this.#pausedRendered = true;

    if (!this.#session.paused) {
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

  #updateArrows(dt: number): void {
    if (this.#arrows.length === 0 || !this.#player) return;
    const player = this.#player;
    const next: ArrowProjectile[] = [];
    for (const arrow of this.#arrows) {
      const targets =
        arrow.ownerId === 'player'
          ? (this.#mobs?.all().map((m) => bodyTarget(m.id, m.pos, m.def.width, m.def.height)) ?? [])
          : [bodyTarget('player', player.pos, CONFIG.player.width, CONFIG.player.height)];
      const { arrow: moved, hit } = stepArrow(arrow, dt, {
        isSolid: (x, y, z) => this.#isSolid(x, y, z),
        targets,
      });
      if (!hit) {
        next.push(moved);
        continue;
      }
      if (hit.kind === 'target' && arrow.ownerId === 'player' && this.#mobs) {
        const mob = this.#mobs.all().find((m) => m.id === hit.targetId);
        const result = this.#mobs.hurt(hit.targetId as number, hit.damage, moved.pos, this.#rng.combat);
        if (result) {
          for (const event of result.events) this.#emit(event);
          if (result.died && mob) {
            this.#emit({ type: 'mob-died', kind: mob.kind });
            if (this.#policy.collectsDrops) for (const drop of result.drops) this.#grant(drop.itemId, drop.count);
            this.#particles?.burst(mob.pos, 0xb85c4a, 18);
          }
        }
      } else if (hit.kind === 'target' && this.#policy.takesDamage) {
        this.#hurt(hit.damage, 'arrow', moved.pos);
      }
    }
    this.#arrows = next;
  }

  #hurt(amount: number, cause: string, from?: { x: number; y: number; z: number }): void {
    if (this.#session.dead || !this.#player) return;
    let incoming = amount;
    const selectedId = this.#hotbar[this.#selectedSlot];
    if (from && selectedId === 'shield' && this.#actions.placeHeld && this.#shieldCooldown <= 0) {
      const shieldStack = this.#inventory.slots.find((st) => st?.itemId === 'shield') ?? { itemId: 'shield', count: 1 };
      const result = resolveShieldBlock({
        amount: incoming,
        blocking: true,
        shield: shieldStack,
        defenderPos: this.#player.pos,
        defenderFacing: facingFromYaw(this.#player.yaw),
        attackerPos: from,
        cooldownRemaining: this.#shieldCooldown,
      });
      if (result.blocked) {
        const worn = damageTool(shieldStack, result.shieldDurabilityCost);
        const idx = this.#inventory.slots.findIndex((st) => st?.itemId === 'shield');
        if (idx >= 0) this.#inventory.slots[idx] = worn.stack;
        this.#shieldCooldown = result.cooldownSeconds;
        this.#emit({ type: 'ui-click' });
        this.#emitHud(true);
        return;
      }
    }
    if (cause !== 'fall' && cause !== 'drowning' && cause !== 'starvation') {
      incoming = damageAfterArmor(incoming, totalArmorPoints(this.#armor));
      if (incoming < amount) this.#armor = damageArmorSet(this.#armor, 1).armor;
    }
    const dealt = this.#vitals.damage(incoming);
    if (dealt <= 0) return;
    this.#emit({ type: 'hurt', amount: dealt, cause });
    this.#emitHud(true);
    if (this.#vitals.dead) this.#die(cause);
  }

  #die(cause: string): void {
    if (!this.#session.send({ type: 'die' })) return;
    this.#actions.clear(); // no stale bow draw / crack on the death screen
    this.#log({ kind: 'note', message: `died: ${cause}` });
    if (this.#policy.dropsInventoryOnDeath && this.#player) {
      const plan = planDeathDrops(this.#inventory.slots, this.#armor, this.#settings.keepInventory ? 'keep' : 'drop');
      for (const stack of plan.dropped) this.#pickups.push({ pos: { ...this.#player.pos }, stack });
      this.#inventory = Inventory.deserialize(plan.keptSlots, 36);
      this.#armor = plan.keptArmor;
    }
    this.#touch?.reset();
    this.#desktop?.reset();
    this.#desktop?.releasePointerLock();
    this.#input.resetAll();
    this.#emit({ type: 'died', cause });
    void this.saveNow();
    this.#emitHud(true);
  }

  #panelState(): OpenPanelState | null {
    const panel = this.#panel;
    if (!panel) return null;
    if (panel.kind === 'chest' && panel.pos) {
      const chest = ensureChest(this.#entities, panel.pos.x, panel.pos.y, panel.pos.z);
      return {
        kind: 'chest',
        pos: panel.pos,
        chestSlots: chest.slots.map((st) => (st ? Object.assign({}, st) : null)),
      };
    }
    if (panel.kind === 'furnace' && panel.pos) {
      const f = ensureFurnace(this.#entities, panel.pos.x, panel.pos.y, panel.pos.z);
      return {
        kind: 'furnace',
        pos: panel.pos,
        furnace: {
          input: f.input ? { ...f.input } : null,
          fuel: f.fuel ? { ...f.fuel } : null,
          output: f.output ? { ...f.output } : null,
          progressSeconds: f.progress,
          smeltTotalSeconds: SMELT_SECONDS,
          burnLeftSeconds: f.burnLeft,
          burnTotalSeconds: f.burnTotal,
          lit: isFurnaceLit(f),
        },
      };
    }
    if (panel.kind === 'sign' && panel.pos) {
      return {
        kind: 'sign',
        pos: panel.pos,
        signText: getSignText(this.#entities, panel.pos.x, panel.pos.y, panel.pos.z),
      };
    }
    if (panel.kind === 'crafting-table') {
      const match = matchGrid(this.#grid.map((c) => c?.itemId ?? null));
      return {
        kind: 'crafting-table',
        pos: panel.pos,
        craftingGrid: this.#grid.map((c) => (c ? Object.assign({}, c) : null)),
        craftingResult: match ? { itemId: match.output, count: match.count } : null,
      };
    }
    return { kind: 'armor', pos: null };
  }

  #buildHud(hit?: RaycastHit | null): HudState {
    const player = this.#player;
    const target = hit === undefined ? null : hit;
    const creative = this.#policy.infiniteHotbarCounts;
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
      crackProgress: this.#actions.crack ? Math.min(1, this.#actions.crack.progress) : 0,
      flying: this.#flying,
      paused: this.#session.paused,
      dead: this.#session.dead,
      saveFailed: this.#save.failed,
      objectives: this.#objectives.all().map((o) => ({ id: o.id, text: o.description, done: o.complete })),
      panel: this.#panelState(),
      armor: this.#armor,
      armorPoints: totalArmorPoints(this.#armor),
      bowDraw:
        this.#actions.bowDrawStart !== null
          ? bowDrawPower((performance.now() - this.#actions.bowDrawStart) / 1000)
          : null,
      keepInventory: this.#settings.keepInventory,
    };
  }

  #emitHud(force: boolean, hit?: RaycastHit | null): void {
    void force;
    this.#hud = this.#buildHud(hit);
    if (this.#session.started && !this.#session.disposed) this.#args.callbacks.onHud(this.#hud);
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
