import { AIR, BLOCK, blockDef } from '../config/blocks';
import type { BlockEntities } from './block-entities';
import type { IBlockSink, IBlockSource, Vec3 } from './contracts';

/**
 * Flowing water/lava + buckets (Batch 1 #4, #14). Pure domain cellular
 * simulation over the block source/sink ports plus the block-entity
 * sidecar; game.ts owns scheduling and remeshing.
 *
 * Level semantics (sidecar `fluid` state, level 0-7):
 * - A source is full: `source: true`, level {@link FLUID_SOURCE_LEVEL} (7).
 *   A water/lava block with NO sidecar entry is also a source — that is
 *   how worldgen lakes/pools are represented, so they stay static (and
 *   free) until disturbed.
 * - A flowing cell's level is its remaining spread strength. Horizontal
 *   spread decrements it (water -1/step, so a source reaches 7 cells:
 *   levels 6..0; lava -2/step, reaching 3 cells: levels 5, 3, 1). A
 *   level-0 film still occupies the voxel but spreads no further.
 * - Falling preserves level, so a waterfall lands at full strength and
 *   pools like a source at its base.
 *
 * Flow rules (deterministic; fixed neighbour order, FIFO queues):
 * - Down first: a cell only contributes sideways when supported (solid
 *   below, or a same-kind source below — pool surface). Sources obey
 *   this too, so a source poured mid-air falls as a column instead of
 *   spraying sideways; it spreads where it lands.
 * - A flowing cell's level relaxes toward the strongest contribution
 *   (falling from above, or sideways from a neighbour). Remove the
 *   source and contributions vanish, so the pool drains over ticks.
 * - Infinite water: a flowing cell with >= 2 horizontal same-kind source
 *   neighbours over solid/source support promotes to a source (scooping
 *   from a lake refills).
 * - Water touching lava turns the LAVA cell into cobblestone (no
 *   obsidian block exists yet), whichever side flowed into which.
 * - Fluids replace air and non-solid non-liquid blocks (flower, torch,
 *   ladder, sign, crops, open doors/gates) — destroyed without drops.
 *   Solid blocks (incl. glass, leaves, slabs/stairs/fences, closed
 *   doors) and out-of-bounds are barriers; nothing wraps or leaks.
 *
 * Scheduling: edits are announced via {@link FluidSim.notifyChanged}
 * (bucket helpers + the sim's own mutations enqueue automatically).
 * Each {@link FluidSim.tick} processes one wavefront — cells queued at
 * tick start, capped by a cell budget — so flow advances ~1 cell per
 * tick and work per tick is bounded. Lava ticks every 3rd step (slower,
 * thicker). {@link FluidSim.update} is the dt accumulator game.ts calls
 * per frame. Both return changed positions for remeshing.
 */

export type FluidKind = 'water' | 'lava';

/** World port the simulation needs: read + write + bounds. */
export type FluidWorld = IBlockSource & IBlockSink;

export interface FluidCell extends Vec3 {
  readonly kind: FluidKind;
  /** 0-7 spread strength; sources are always 7. */
  readonly level: number;
  readonly source: boolean;
}

export interface FluidTickResult {
  /** Positions whose block id or fluid state changed (deduped, in order). */
  readonly changed: readonly Vec3[];
  /** Cells actually processed this call (<= budget). */
  readonly processed: number;
  /** Cells still queued for later ticks. */
  readonly pending: number;
}

export const FLUID_SOURCE_LEVEL = 7;
/** Horizontal level loss per step: water spreads 7 cells, lava 3. */
export const FLUID_SPREAD_DECREMENT: Readonly<Record<FluidKind, number>> = Object.freeze({
  water: 1,
  lava: 2,
});
/** Seconds between simulation steps when driven via update(dt). */
export const FLUID_TICK_SECONDS = 0.2;
/** Default max cells processed per tick step. */
export const DEFAULT_FLUID_BUDGET = 512;
/** Lava advances one wavefront every this many steps. */
export const LAVA_TICK_DIVISOR = 3;
/** Cap on steps per update(dt) call; excess time is dropped, not banked. */
const MAX_STEPS_PER_UPDATE = 5;

const FLUID_BLOCK: Readonly<Record<FluidKind, number>> = Object.freeze({
  water: BLOCK.water,
  lava: BLOCK.lava,
});

export function fluidKindOfBlock(blockId: number): FluidKind | null {
  if (blockId === BLOCK.water) return 'water';
  if (blockId === BLOCK.lava) return 'lava';
  return null;
}

/** Fluid state at a voxel, or null. No sidecar entry = implicit source. */
export function fluidAt(world: FluidWorld, entities: BlockEntities, x: number, y: number, z: number): FluidCell | null {
  if (!world.inBounds(x, y, z)) return null;
  const kind = fluidKindOfBlock(world.get(x, y, z));
  if (!kind) return null;
  const state = entities.get(x, y, z);
  if (state?.kind === 'fluid') {
    return state.source
      ? { x, y, z, kind, level: FLUID_SOURCE_LEVEL, source: true }
      : { x, y, z, kind, level: Math.max(0, Math.min(FLUID_SOURCE_LEVEL, state.level)), source: false };
  }
  return { x, y, z, kind, level: FLUID_SOURCE_LEVEL, source: true };
}

/** Can fluid occupy this voxel (air / cross / open door / same-kind fluid)? */
function isReplaceable(world: FluidWorld, entities: BlockEntities, x: number, y: number, z: number): boolean {
  if (!world.inBounds(x, y, z)) return false;
  const id = world.get(x, y, z);
  if (id === AIR) return true;
  const def = blockDef(id);
  if (!def || def.liquid) return false;
  if (!def.solid) return true;
  // Open doors/trapdoors/gates let fluid through; closed ones block.
  if (def.interact === 'door') {
    const state = entities.get(x, y, z);
    return state?.kind === 'openable' && state.open;
  }
  return false;
}

/** Support for infinite-source promotion: solid, world edge, or source below. */
function isSupport(
  world: FluidWorld,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  kind: FluidKind,
): boolean {
  if (!world.inBounds(x, y, z)) return true; // world floor supports
  const below = fluidAt(world, entities, x, y, z);
  if (below) return below.kind === kind && below.source;
  if (isReplaceable(world, entities, x, y, z)) return false;
  const def = blockDef(world.get(x, y, z));
  return def !== undefined && def.solid;
}

/**
 * Scoop a source with an empty bucket: removes it and returns the filled
 * bucket item id. Flowing cells, non-fluids and out-of-bounds return
 * null and mutate nothing. Caller should notify a FluidSim (or use
 * {@link FluidSim.fillBucket}) so neighbours reflow/drain.
 */
export function fillBucket(
  world: FluidWorld,
  entities: BlockEntities,
  pos: Vec3,
): 'water-bucket' | 'lava-bucket' | null {
  const cell = fluidAt(world, entities, pos.x, pos.y, pos.z);
  if (!cell || !cell.source) return null;
  world.set(pos.x, pos.y, pos.z, AIR);
  entities.delete(pos.x, pos.y, pos.z);
  return cell.kind === 'water' ? 'water-bucket' : 'lava-bucket';
}

/**
 * Pour a filled bucket: places a source at `pos` when the voxel is
 * replaceable or a same-kind flowing cell (upgraded to source). Solid
 * blocks, the other fluid, an existing same-kind source and
 * out-of-bounds return false and mutate nothing.
 */
export function emptyBucket(world: FluidWorld, entities: BlockEntities, pos: Vec3, kind: FluidKind): boolean {
  const { x, y, z } = pos;
  if (!world.inBounds(x, y, z)) return false;
  const existing = fluidAt(world, entities, x, y, z);
  if (existing) {
    if (existing.kind !== kind || existing.source) return false;
  } else if (!isReplaceable(world, entities, x, y, z)) {
    return false;
  }
  world.set(x, y, z, FLUID_BLOCK[kind]);
  entities.set(x, y, z, { kind: 'fluid', level: FLUID_SOURCE_LEVEL, source: true });
  return true;
}

/** Fixed neighbour order keeps propagation deterministic. */
const NEIGHBOURS: readonly Vec3[] = Object.freeze([
  { x: 0, y: -1, z: 0 },
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 1, z: 0 },
]);
const HORIZONTAL: readonly Vec3[] = Object.freeze(NEIGHBOURS.slice(1, 5));

const keyOf = (x: number, y: number, z: number): string => `${x},${y},${z}`;

class CellQueue {
  readonly #cells: Vec3[] = [];
  readonly #queued = new Set<string>();
  #head = 0;

  get size(): number {
    return this.#cells.length - this.#head;
  }

  push(x: number, y: number, z: number): void {
    const key = keyOf(x, y, z);
    if (this.#queued.has(key)) return;
    this.#queued.add(key);
    this.#cells.push({ x, y, z });
  }

  shift(): Vec3 | undefined {
    const cell = this.#cells[this.#head];
    if (!cell) return undefined;
    this.#head++;
    this.#queued.delete(keyOf(cell.x, cell.y, cell.z));
    if (this.#head > 1024 && this.#head * 2 >= this.#cells.length) {
      this.#cells.splice(0, this.#head);
      this.#head = 0;
    }
    return cell;
  }
}

export class FluidSim {
  readonly #world: FluidWorld;
  readonly #entities: BlockEntities;
  readonly #waterQueue = new CellQueue();
  readonly #lavaQueue = new CellQueue();
  #step = 0;
  #accumulator = 0;

  constructor(world: FluidWorld, entities: BlockEntities) {
    this.#world = world;
    this.#entities = entities;
  }

  get pending(): number {
    return this.#waterQueue.size + this.#lavaQueue.size;
  }

  /**
   * Announce an external block edit (placed/broken/loaded) so fluid
   * around it reflows. Cheap: enqueues the voxel and its neighbourhood;
   * the actual work happens in tick/update within budget.
   */
  notifyChanged(x: number, y: number, z: number): void {
    if (![x, y, z].every(Number.isInteger)) return;
    const hint = fluidKindOfBlock(this.#world.get(x, y, z)) ?? 'water';
    this.#enqueue(x, y, z, hint);
    this.#enqueueAffected(x, y, z, hint);
  }

  /** Enqueue every sidecar fluid cell (after load); implicit sources stay asleep. */
  seedFromEntities(): number {
    let seeded = 0;
    for (const [key, state] of this.#entities.entries()) {
      if (state.kind !== 'fluid') continue;
      const parts = key.split(',').map(Number);
      const [x = 0, y = 0, z = 0] = parts;
      if (parts.length !== 3 || ![x, y, z].every(Number.isInteger)) continue;
      this.notifyChanged(x, y, z);
      seeded++;
    }
    return seeded;
  }

  /** Bucket scoop + reflow notification. See {@link fillBucket}. */
  fillBucket(pos: Vec3): 'water-bucket' | 'lava-bucket' | null {
    const filled = fillBucket(this.#world, this.#entities, pos);
    if (filled) this.notifyChanged(pos.x, pos.y, pos.z);
    return filled;
  }

  /** Bucket pour + flow notification. See {@link emptyBucket}. */
  emptyBucket(pos: Vec3, kind: FluidKind): boolean {
    const placed = emptyBucket(this.#world, this.#entities, pos, kind);
    if (placed) this.notifyChanged(pos.x, pos.y, pos.z);
    return placed;
  }

  /**
   * Advance one wavefront: process cells queued at entry (water every
   * step, lava every {@link LAVA_TICK_DIVISOR}rd), at most `budget`
   * cells total. Cells enqueued while processing wait for the next
   * tick, so a front moves ~1 voxel per tick. Returns changed
   * positions for remeshing.
   */
  tick(budget: number = DEFAULT_FLUID_BUDGET): FluidTickResult {
    const limit = Number.isFinite(budget) ? Math.max(0, Math.floor(budget)) : DEFAULT_FLUID_BUDGET;
    this.#step++;
    const changed: Vec3[] = [];
    const seen = new Set<string>();
    const record = (x: number, y: number, z: number): void => {
      const key = keyOf(x, y, z);
      if (seen.has(key)) return;
      seen.add(key);
      changed.push({ x, y, z });
    };
    let processed = 0;
    const queues = this.#step % LAVA_TICK_DIVISOR === 0 ? [this.#waterQueue, this.#lavaQueue] : [this.#waterQueue];
    for (const queue of queues) {
      const wavefront = queue.size;
      for (let i = 0; i < wavefront && processed < limit; i++) {
        const cell = queue.shift();
        if (!cell) break;
        processed++;
        this.#processCell(cell.x, cell.y, cell.z, record);
      }
    }
    return { changed, processed, pending: this.pending };
  }

  /**
   * Frame driver: accumulate dt and run whole steps of
   * {@link FLUID_TICK_SECONDS} (capped per call; a long frame drops the
   * excess instead of spiralling). Merges changed positions across steps.
   */
  update(dtSeconds: number, budgetPerStep: number = DEFAULT_FLUID_BUDGET): FluidTickResult & { steps: number } {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
      return { changed: [], processed: 0, pending: this.pending, steps: 0 };
    }
    this.#accumulator += dtSeconds;
    let steps = Math.floor(this.#accumulator / FLUID_TICK_SECONDS);
    if (steps > MAX_STEPS_PER_UPDATE) {
      steps = MAX_STEPS_PER_UPDATE;
      this.#accumulator = 0;
    } else {
      this.#accumulator -= steps * FLUID_TICK_SECONDS;
    }
    const changed: Vec3[] = [];
    const seen = new Set<string>();
    let processed = 0;
    for (let i = 0; i < steps; i++) {
      const result = this.tick(budgetPerStep);
      processed += result.processed;
      for (const pos of result.changed) {
        const key = keyOf(pos.x, pos.y, pos.z);
        if (seen.has(key)) continue;
        seen.add(key);
        changed.push(pos);
      }
    }
    return { changed, processed, pending: this.pending, steps };
  }

  #enqueue(x: number, y: number, z: number, hint: FluidKind): void {
    if (!this.#world.inBounds(x, y, z)) return;
    const kind = fluidKindOfBlock(this.#world.get(x, y, z)) ?? hint;
    (kind === 'lava' ? this.#lavaQueue : this.#waterQueue).push(x, y, z);
  }

  /** Neighbours whose desired state a change at (x,y,z) can affect. */
  #enqueueAffected(x: number, y: number, z: number, hint: FluidKind): void {
    for (const d of NEIGHBOURS) this.#enqueue(x + d.x, y + d.y, z + d.z, hint);
    // The cell above may gain/lose its down-flow, which gates whether it
    // contributes sideways — its horizontal neighbours must re-evaluate.
    for (const d of HORIZONTAL) this.#enqueue(x + d.x, y + 1, z + d.z, hint);
  }

  /**
   * Record a change and queue re-evaluation: neighbours (their desired
   * state may shift) and the cell itself next wavefront (a freshly
   * created flowing cell still needs its promotion/reaction check; a
   * no-change reprocess enqueues nothing, so this terminates).
   */
  #changed(x: number, y: number, z: number, kind: FluidKind, record: (x: number, y: number, z: number) => void): void {
    record(x, y, z);
    this.#enqueue(x, y, z, kind);
    this.#enqueueAffected(x, y, z, kind);
  }

  #setFlowing(x: number, y: number, z: number, kind: FluidKind, level: number): void {
    this.#world.set(x, y, z, FLUID_BLOCK[kind]);
    this.#entities.set(x, y, z, { kind: 'fluid', level, source: false });
  }

  #processCell(x: number, y: number, z: number, record: (x: number, y: number, z: number) => void): void {
    const world = this.#world;
    const entities = this.#entities;
    if (!world.inBounds(x, y, z)) return;
    const cell = fluidAt(world, entities, x, y, z);

    if (!cell) {
      // Stale sidecar entry under a non-fluid block: drop it.
      if (entities.get(x, y, z)?.kind === 'fluid') {
        entities.delete(x, y, z);
        record(x, y, z);
      }
      if (!isReplaceable(world, entities, x, y, z)) return;
      // Air/replaceable voxel: does anything flow in?
      const incoming = this.#strongestContribution(x, y, z, null);
      if (!incoming) return;
      this.#setFlowing(x, y, z, incoming.kind, incoming.level);
      this.#changed(x, y, z, incoming.kind, record);
      return;
    }

    // Water/lava contact: the lava side solidifies to cobblestone.
    const other: FluidKind = cell.kind === 'water' ? 'lava' : 'water';
    let reacted = false;
    for (const d of NEIGHBOURS) {
      const nx = x + d.x;
      const ny = y + d.y;
      const nz = z + d.z;
      if (fluidKindOfBlock(world.get(nx, ny, nz)) !== other) continue;
      const lavaPos = cell.kind === 'lava' ? { x, y, z } : { x: nx, y: ny, z: nz };
      if (!world.inBounds(lavaPos.x, lavaPos.y, lavaPos.z)) continue;
      world.set(lavaPos.x, lavaPos.y, lavaPos.z, BLOCK.cobble);
      entities.delete(lavaPos.x, lavaPos.y, lavaPos.z);
      record(lavaPos.x, lavaPos.y, lavaPos.z);
      this.#enqueueAffected(lavaPos.x, lavaPos.y, lavaPos.z, 'water');
      reacted = true;
      if (cell.kind === 'lava') return; // this cell is gone
    }
    if (reacted) {
      // Neighbourhood changed under us; re-evaluate next wavefront.
      this.#enqueue(x, y, z, cell.kind);
      return;
    }

    if (cell.source) {
      // Normalise an explicit source entry; implicit sources stay implicit.
      const state = entities.get(x, y, z);
      if (state?.kind === 'fluid' && state.level !== FLUID_SOURCE_LEVEL) {
        entities.set(x, y, z, { kind: 'fluid', level: FLUID_SOURCE_LEVEL, source: true });
        record(x, y, z);
      }
      return;
    }

    // Flowing: infinite-source promotion, else relax toward contributions.
    let sourceNeighbours = 0;
    for (const d of HORIZONTAL) {
      const n = fluidAt(world, entities, x + d.x, y, z + d.z);
      if (n?.kind === cell.kind && n.source) sourceNeighbours++;
    }
    if (sourceNeighbours >= 2 && isSupport(world, entities, x, y - 1, z, cell.kind)) {
      entities.set(x, y, z, { kind: 'fluid', level: FLUID_SOURCE_LEVEL, source: true });
      this.#changed(x, y, z, cell.kind, record);
      return;
    }

    const incoming = this.#strongestContribution(x, y, z, cell.kind);
    if (!incoming) {
      world.set(x, y, z, AIR);
      entities.delete(x, y, z);
      this.#changed(x, y, z, cell.kind, record);
      return;
    }
    if (incoming.level !== cell.level) {
      this.#setFlowing(x, y, z, cell.kind, incoming.level);
      this.#changed(x, y, z, cell.kind, record);
    }
  }

  /**
   * Strongest flow into (x,y,z): falling from above preserves level;
   * sideways loses the kind's decrement and only counts when the
   * contributor is supported (down-first rule). When `only`
   * is null (empty voxel) both kinds compete: higher level wins, water
   * wins ties — deterministic either way.
   */
  #strongestContribution(
    x: number,
    y: number,
    z: number,
    only: FluidKind | null,
  ): { kind: FluidKind; level: number } | null {
    const world = this.#world;
    const entities = this.#entities;
    let best: { kind: FluidKind; level: number } | null = null;
    const consider = (kind: FluidKind, level: number): void => {
      if (level < 0 || (only !== null && kind !== only)) return;
      if (!best || level > best.level || (level === best.level && kind === 'water' && best.kind === 'lava')) {
        best = { kind, level };
      }
    };

    const above = fluidAt(world, entities, x, y + 1, z);
    if (above) consider(above.kind, above.level);

    for (const d of HORIZONTAL) {
      const nx = x + d.x;
      const nz = z + d.z;
      const n = fluidAt(world, entities, nx, y, nz);
      if (!n) continue;
      // Down-first: unsupported cells fall instead of spreading sideways.
      // Supported = solid below, world floor, or same-kind source below
      // (pool surface); air/cross/open-door/falling column do not count.
      if (!isSupport(world, entities, nx, y - 1, nz, n.kind)) continue;
      consider(n.kind, n.level - FLUID_SPREAD_DECREMENT[n.kind]);
    }
    return best;
  }
}
