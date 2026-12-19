import type * as THREE from 'three/webgpu';

import { CONFIG } from '../config/config';
import { gameModePolicy, type GameModePolicy } from '../config/game-mode';
import { BlockEntities } from '../domain/block-entities';
import type { ChunkedWorld } from '../domain/chunked-world';
import { WorldClock } from '../domain/clock';
import { emptyArmorSet, type ArmorSet, type ArrowProjectile } from '../domain/combat';
import type { IWorldStore } from '../domain/contracts';
import type { MobSystem } from '../domain/entities';
import type { FluidSim } from '../domain/fluids';
import type { ItemStack } from '../domain/inventory';
import type { DiagnosticLogPort } from '../domain/logging';
import { ObjectiveTracker } from '../domain/objectives';
import type { Player } from '../domain/player';
import type { SaveMeta } from '../domain/save';
import { Vitals } from '../domain/vitals';
import type { World } from '../domain/world';
import { ProceduralAudio } from '../infrastructure/audio/procedural-audio';
import type { MobRenderer } from '../infrastructure/render/mob-renderer';
import type { Particles } from '../infrastructure/render/particles';
import type { Sky } from '../infrastructure/render/sky';
import type { ViewModel } from '../infrastructure/render/viewmodel';
import type { WorldRenderer } from '../infrastructure/render/world-renderer';
import type { DesktopControls } from '../presentation/desktop-controls';
import { InputState } from '../presentation/input-state';
import type { SwimOverlay } from '../presentation/swim-overlay';
import type { TouchControls } from '../presentation/touch-controls';
import { SPAWN_YAW_RADIANS } from './game-tuning';
import type { HudDamageInput } from './hud-builder';
import type { MobDamageById } from './mob-health-input';
import { createPanelRecord, type PanelRecord } from './panel-rules';
import { createBag, type BagRecord } from './player-actions';
import type { GameCallbacks, GameControlElements, HudState, Settings, WorldMeta } from './ports';
import type { AdaptiveDpr, RendererHandle } from './renderer-factory';
import { createGameRng, type GameRng } from './state/rng-streams';
import { SaveMachine } from './state/save-machine';
import { SessionMachine } from './state/session';
import { TransientActions } from './state/transient-actions';
import type { SpawnPoint } from './world-bootstrap';
import type { WindowOrigin } from './world-window';

export interface GameArgs {
  readonly canvas: HTMLCanvasElement;
  readonly layer: HTMLElement;
  readonly controls: GameControlElements;
  readonly meta: WorldMeta;
  readonly settings: Settings;
  readonly callbacks: GameCallbacks;
  readonly store: IWorldStore;
  /** Diagnostic log port (NULL_LOG when diagnostics are off). */
  readonly log: DiagnosticLogPort;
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

/** Renderer + scene graph, created together in setupRenderer. */
export interface RenderingBundle {
  readonly rendererHandle: RendererHandle;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly worldRenderer: WorldRenderer;
  readonly sky: Sky;
  readonly particles: Particles;
  readonly viewModel: ViewModel;
  readonly mobRenderer: MobRenderer;
  readonly highlight: THREE.LineSegments;
  readonly adaptiveDpr: AdaptiveDpr;
}

export interface ControlsBundle {
  readonly touch: TouchControls;
  readonly desktop: DesktopControls;
}

/**
 * All mutable game state in one explicit record. Modules operate on
 * it with plain functions; the Game class only owns identity and
 * lifecycle (one state per mounted world) and delegates.
 */
export interface GameState {
  readonly args: GameArgs;
  /**
   * Meta saves are written under. Starts as args.meta; load replaces it
   * with the migrated/repaired 1024x96 meta so autosaves never write a
   * legacy size alongside chunkEdits v2 (the v0.4.0 breakage).
   */
  worldMeta: SaveMeta;
  settings: Settings;
  readonly policy: GameModePolicy;
  readonly rng: GameRng;
  readonly session: SessionMachine;
  readonly save: SaveMachine;
  readonly actions: TransientActions;
  readonly bag: BagRecord;
  readonly panels: PanelRecord;
  vitals: Vitals;
  readonly clock: WorldClock;
  readonly objectives: ObjectiveTracker;
  readonly entities: BlockEntities;
  armor: ArmorSet;
  bedSpawn: SpawnPoint | null;
  spawn: SpawnPoint;
  world: World | null;
  logic: World | ChunkedWorld | null;
  chunked: ChunkedWorld | null;
  windowOrigin: WindowOrigin;
  player: Player | null;
  mobs: MobSystem | null;
  fluids: FluidSim | null;
  arrows: ArrowProjectile[];
  pickups: { pos: { x: number; y: number; z: number }; stack: ItemStack }[];
  /** Null until setupRenderer completes; set atomically, never piecemeal. */
  rendering: RenderingBundle | null;
  /** Null until startup wires input; set atomically. */
  controls: ControlsBundle | null;
  readonly audio: ProceduralAudio;
  readonly input: InputState;
  readonly disposers: (() => void)[];
  hud: HudState | null;
  isFlying: boolean;
  backend: string;
  fps: number;
  lastFrameAt: number;
  hudTimer: number;
  fpsLogTimer: number;
  autosaveTimer: number;
  saveChain: Promise<boolean>;
  placeTimer: number;
  attackCooldown: number;
  shieldCooldown: number;
  stepDistance: number;
  /** Most recent landed hit on the player (flash + direction hint). */
  lastDamage: HudDamageInput | null;
  /** Cause of the current death; cleared on respawn. */
  deathCause: string | null;
  /** Per-mob last hit, for health bars + floating damage numbers. */
  readonly mobDamageById: MobDamageById;
  /** Underwater tint + air bubbles; mounted in startup, disposed with game. */
  swimOverlay: SwimOverlay | null;
  /** Last splash sequence render-frame already played FX for. */
  lastSplashSequence: number;
  farmTimer: number;
  lavaTimer: number;
  gpuErrors: number;
  hasPausedFrameRendered: boolean;
  isMirroring: boolean;
}

export function createGameState(args: GameArgs): GameState {
  return {
    args,
    worldMeta: { ...args.meta },
    settings: args.settings,
    policy: gameModePolicy(args.meta.mode),
    rng: createGameRng(args.meta.seed),
    session: new SessionMachine(),
    save: new SaveMachine(),
    actions: new TransientActions(),
    bag: createBag(DEFAULT_HOTBAR),
    panels: createPanelRecord(),
    vitals: new Vitals(),
    clock: new WorldClock(CONFIG.day.cycleSeconds, CONFIG.day.startTime),
    objectives: new ObjectiveTracker(),
    entities: new BlockEntities(),
    armor: emptyArmorSet(),
    bedSpawn: null,
    spawn: { x: 24.5, y: 24, z: 24.5, yaw: SPAWN_YAW_RADIANS },
    world: null,
    logic: null,
    chunked: null,
    windowOrigin: { x: 0, z: 0 },
    player: null,
    mobs: null,
    fluids: null,
    arrows: [],
    pickups: [],
    rendering: null,
    controls: null,
    audio: new ProceduralAudio(),
    input: new InputState(),
    disposers: [],
    hud: null,
    isFlying: false,
    backend: '…',
    fps: 0,
    lastFrameAt: 0,
    hudTimer: 0,
    fpsLogTimer: 0,
    autosaveTimer: 0,
    saveChain: Promise.resolve(true),
    placeTimer: 0,
    attackCooldown: 0,
    shieldCooldown: 0,
    stepDistance: 0,
    lastDamage: null,
    deathCause: null,
    mobDamageById: new Map(),
    swimOverlay: null,
    lastSplashSequence: 0,
    farmTimer: 0,
    lavaTimer: 0,
    gpuErrors: 0,
    hasPausedFrameRendered: false,
    isMirroring: false,
  };
}
