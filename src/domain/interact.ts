import { BLOCK, isSolidBlock } from '../config/blocks';
import { itemDef } from '../config/items';
import { CHEST_SLOTS, MAX_SIGN_CHARS, type BlockEntities, type BlockEntityState } from './block-entities';
import type { DayPhase } from './clock';
import type { Inventory, ItemStack } from './inventory';
import { CLIMB_SPEED, climbVelocity, type ClimbIntent } from './player';

/**
 * Batch 1 block-entity domain logic (#2 chests, #3 furnace, #5 doors /
 * trapdoors / fence gates, #6 beds, #7 ladders, #11 signs).
 *
 * Everything here is pure domain: functions mutate only the
 * BlockEntityState / Inventory values handed to them, never the world
 * grid, renderer or save file. The coordinator (game.ts) wires these
 * into use-actions, the solidity probe and per-frame furnace ticking.
 *
 * State lives in the block-entities sidecar; `ensure*` helpers create
 * the default state for a freshly placed / first-touched block and
 * replace a mismatched kind (a stale state can never haunt a new block).
 */

export type ChestState = Extract<BlockEntityState, { kind: 'chest' }>;
export type FurnaceState = Extract<BlockEntityState, { kind: 'furnace' }>;
export type OpenableState = Extract<BlockEntityState, { kind: 'openable' }>;
export type SignState = Extract<BlockEntityState, { kind: 'sign' }>;

export { CLIMB_SPEED, climbVelocity, type ClimbIntent };

/* ------------------------------------------------------------------ */
/* Factories + ensure                                                  */
/* ------------------------------------------------------------------ */

export function emptyChest(): ChestState {
  return { kind: 'chest', slots: Array.from({ length: CHEST_SLOTS }, () => null) };
}

export function emptyFurnace(): FurnaceState {
  return { kind: 'furnace', input: null, fuel: null, output: null, progress: 0, burnLeft: 0, burnTotal: 0 };
}

export function ensureChest(entities: BlockEntities, x: number, y: number, z: number): ChestState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'chest') {
    // Defensive: a hand-edited in-memory state may be short/long.
    if (existing.slots.length !== CHEST_SLOTS) {
      existing.slots = Array.from({ length: CHEST_SLOTS }, (_, i) => existing.slots[i] ?? null);
    }
    return existing;
  }
  const state = emptyChest();
  entities.set(x, y, z, state);
  return state;
}

export function ensureFurnace(entities: BlockEntities, x: number, y: number, z: number): FurnaceState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'furnace') return existing;
  const state = emptyFurnace();
  entities.set(x, y, z, state);
  return state;
}

export function ensureOpenable(entities: BlockEntities, x: number, y: number, z: number): OpenableState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'openable') return existing;
  const state: OpenableState = { kind: 'openable', open: false };
  entities.set(x, y, z, state);
  return state;
}

export function ensureSign(entities: BlockEntities, x: number, y: number, z: number): SignState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'sign') return existing;
  const state: SignState = { kind: 'sign', text: DEFAULT_SIGN_TEXT };
  entities.set(x, y, z, state);
  return state;
}

/* ------------------------------------------------------------------ */
/* Generic stack transfer (Inventory.moveSlot semantics, cross-array)  */
/* ------------------------------------------------------------------ */

/**
 * Move a stack between two slot arrays (player inventory <-> chest,
 * chest <-> chest, ...), with exactly Inventory.moveSlot semantics:
 * empty destination takes `count` (default whole stack, splitting when
 * partial); same item merges up to the stack limit with the remainder
 * staying behind; different item swaps, whole-stack moves only.
 * Durability rides along on whole-stack moves. Returns true on change.
 * Moving within one array delegates to the same rules (from === to is
 * a no-op). Neither array is resized.
 */
export function moveStackBetween(
  fromSlots: (ItemStack | null)[],
  fromIndex: number,
  toSlots: (ItemStack | null)[],
  toIndex: number,
  count?: number,
): boolean {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return false;
  if (fromSlots === toSlots && fromIndex === toIndex) return false;
  if (fromIndex < 0 || fromIndex >= fromSlots.length) return false;
  if (toIndex < 0 || toIndex >= toSlots.length) return false;
  const source = fromSlots[fromIndex] ?? null;
  if (!source || !Number.isFinite(source.count) || source.count <= 0) return false;
  const def = itemDef(source.itemId);
  if (!def) return false;
  const amount = count ?? source.count;
  if (!Number.isInteger(amount) || amount <= 0 || amount > source.count) return false;
  const dest = toSlots[toIndex] ?? null;

  if (dest === null) {
    if (amount === source.count) {
      toSlots[toIndex] = source;
      fromSlots[fromIndex] = null;
    } else {
      source.count -= amount;
      toSlots[toIndex] = { itemId: source.itemId, count: amount };
    }
    return true;
  }
  if (dest.itemId === source.itemId) {
    const space = def.stack - dest.count;
    if (space <= 0) return false;
    const moved = Math.min(space, amount);
    dest.count += moved;
    source.count -= moved;
    if (source.count <= 0) fromSlots[fromIndex] = null;
    return true;
  }
  if (amount !== source.count) return false;
  toSlots[toIndex] = source;
  fromSlots[fromIndex] = dest;
  return true;
}

/**
 * Shift-click style quick move: merge the source stack into matching
 * destination stacks first, then into empty slots, until it is gone or
 * the destination is full. Partial leftovers stay in the source slot.
 * Stacks carrying durability (tools, stack limit 1) only move whole
 * into an empty slot so durability is never duplicated or lost.
 */
export function quickMoveStack(
  fromSlots: (ItemStack | null)[],
  fromIndex: number,
  toSlots: (ItemStack | null)[],
): boolean {
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= fromSlots.length) return false;
  const source = fromSlots[fromIndex] ?? null;
  if (!source || !Number.isFinite(source.count) || source.count <= 0) return false;
  const def = itemDef(source.itemId);
  if (!def) return false;
  if (fromSlots === toSlots) return false;

  if (source.durability !== undefined || def.stack <= 1) {
    const empty = toSlots.findIndex((s) => s === null);
    if (empty < 0) return false;
    toSlots[empty] = source;
    fromSlots[fromIndex] = null;
    return true;
  }

  let changed = false;
  for (const dest of toSlots) {
    if (source.count <= 0) break;
    if (dest?.itemId !== source.itemId || dest.count >= def.stack) continue;
    const moved = Math.min(def.stack - dest.count, source.count);
    dest.count += moved;
    source.count -= moved;
    changed = true;
  }
  for (let i = 0; i < toSlots.length && source.count > 0; i++) {
    if (toSlots[i] !== null) continue;
    const moved = Math.min(def.stack, source.count);
    toSlots[i] = { itemId: source.itemId, count: moved };
    source.count -= moved;
    changed = true;
  }
  if (source.count <= 0) fromSlots[fromIndex] = null;
  return changed;
}

/* ------------------------------------------------------------------ */
/* #2 Chests                                                           */
/* ------------------------------------------------------------------ */

/** Move/merge/swap one player slot with one chest slot. */
export function movePlayerToChest(
  inventory: Inventory,
  playerSlot: number,
  chest: ChestState,
  chestSlot: number,
  count?: number,
): boolean {
  return moveStackBetween(inventory.slots, playerSlot, chest.slots, chestSlot, count);
}

/** Move/merge/swap one chest slot with one player slot. */
export function moveChestToPlayer(
  chest: ChestState,
  chestSlot: number,
  inventory: Inventory,
  playerSlot: number,
  count?: number,
): boolean {
  return moveStackBetween(chest.slots, chestSlot, inventory.slots, playerSlot, count);
}

/** Quick-move (shift-click) a whole player stack into the chest. */
export function quickMovePlayerToChest(inventory: Inventory, playerSlot: number, chest: ChestState): boolean {
  return quickMoveStack(inventory.slots, playerSlot, chest.slots);
}

/** Quick-move (shift-click) a whole chest stack into the inventory. */
export function quickMoveChestToPlayer(chest: ChestState, chestSlot: number, inventory: Inventory): boolean {
  return quickMoveStack(chest.slots, chestSlot, inventory.slots);
}

/** Total items stored in a chest (UI badge / empty check). */
export function chestItemCount(chest: ChestState): number {
  let total = 0;
  for (const slot of chest.slots) {
    if (slot && Number.isFinite(slot.count)) total += Math.max(0, Math.floor(slot.count));
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* #3 Furnace & smelting                                               */
/* ------------------------------------------------------------------ */

/** Seconds of smelting per item. */
export const SMELT_SECONDS = 10;

/** Input item id -> output item id (one in, one out). */
export const SMELTING: Readonly<Record<string, string>> = Object.freeze({
  'raw-iron': 'iron',
  'raw-gold': 'gold',
  'block:sand': 'block:glass',
  'block:cobble': 'block:stone',
  meat: 'cooked-meat',
  potato: 'baked-potato',
  'block:log': 'charcoal',
  'block:jungle-log': 'charcoal',
  'block:acacia-log': 'charcoal',
  'block:clay': 'block:brick',
});

/**
 * Burn seconds per fuel item. Coal/charcoal smelt 8 items (80s);
 * logs and planks 1.5 items (15s); a stick half an item (5s).
 */
export const FUEL_SECONDS: Readonly<Record<string, number>> = Object.freeze({
  coal: 80,
  charcoal: 80,
  'block:log': 15,
  'block:jungle-log': 15,
  'block:acacia-log': 15,
  'block:planks': 15,
  stick: 5,
});

/** Output item id for a smeltable input, else null. */
export function smeltResult(itemId: string): string | null {
  return Object.hasOwn(SMELTING, itemId) ? (SMELTING[itemId] ?? null) : null;
}

/** Burn seconds for a fuel item; 0 when the item is not fuel. */
export function fuelSeconds(itemId: string): number {
  return Object.hasOwn(FUEL_SECONDS, itemId) ? (FUEL_SECONDS[itemId] ?? 0) : 0;
}

export function isFuel(itemId: string): boolean {
  return fuelSeconds(itemId) > 0;
}

/**
 * True when the furnace has a smeltable input AND room for the result:
 * output empty, or same item below its stack limit. Fuel is only ever
 * consumed while this holds, so fuel is never wasted on a blocked or
 * empty furnace.
 */
export function canSmelt(state: FurnaceState): boolean {
  const input = state.input;
  if (!input || input.count <= 0) return false;
  const result = smeltResult(input.itemId);
  if (!result) return false;
  const output = state.output;
  if (!output) return true;
  if (output.itemId !== result) return false;
  const def = itemDef(result);
  return def !== undefined && output.count < def.stack;
}

/** Lit = actively burning (drives the furnace glow / crackle). */
export function isFurnaceLit(state: FurnaceState): boolean {
  return state.burnLeft > 0 && canSmelt(state);
}

export interface FurnaceTickResult {
  /** Items finished during this tick (0 unless dt spans completions). */
  readonly smelted: number;
  /** Whether the furnace is lit after the tick. */
  readonly lit: boolean;
}

/**
 * Advance a furnace deterministically by dt seconds (any dt: frame
 * step, offline catch-up, or a whole test cycle in one call).
 *
 * Rules: a fuel item is consumed only when canSmelt() holds and the
 * previous burn ran out; burn time only drains while smelting, so
 * pausing (input removed, output blocked) wastes nothing; progress
 * resets when the input stops being smeltable and is held while the
 * output is blocked. Completing an item consumes 1 input and adds 1
 * output, stacking onto a matching output stack.
 */
export function tickFurnace(state: FurnaceState, dt: number): FurnaceTickResult {
  if (!Number.isFinite(dt) || dt <= 0) return { smelted: 0, lit: isFurnaceLit(state) };
  if (!Number.isFinite(state.progress) || state.progress < 0) state.progress = 0;
  if (!Number.isFinite(state.burnLeft) || state.burnLeft < 0) state.burnLeft = 0;
  if (!Number.isFinite(state.burnTotal) || state.burnTotal < 0) state.burnTotal = state.burnLeft;
  state.progress = Math.min(state.progress, SMELT_SECONDS);

  if (!canSmelt(state)) {
    // No smeltable input at all -> progress is meaningless. Output
    // merely blocked -> hold progress so unblocking resumes mid-item.
    const input = state.input;
    if (!input || input.count <= 0 || !smeltResult(input.itemId)) state.progress = 0;
    return { smelted: 0, lit: false };
  }

  // Epsilon snapping: many small frame ticks (0.1s, 1/60s) accumulate
  // float error and would otherwise strand progress a hair below
  // SMELT_SECONDS with the burn exhausted. 1µs is gameplay-invisible.
  const EPS = 1e-6;
  let remaining = dt;
  let smelted = 0;
  while (remaining > 0 && canSmelt(state)) {
    if (state.progress >= SMELT_SECONDS - EPS) {
      // Earned progress (e.g. restored from save at exactly 10s):
      // complete without demanding fresh fuel.
      completeSmelt(state);
      smelted++;
      continue;
    }
    if (state.burnLeft <= 0) {
      const fuel = state.fuel;
      const burn = fuel ? fuelSeconds(fuel.itemId) : 0;
      if (!fuel || fuel.count <= 0 || burn <= 0) break;
      fuel.count -= 1;
      if (fuel.count <= 0) state.fuel = null;
      state.burnLeft = burn;
      state.burnTotal = burn;
    }
    const step = Math.min(remaining, state.burnLeft, SMELT_SECONDS - state.progress);
    if (step <= 0) break;
    state.progress += step;
    state.burnLeft -= step;
    if (state.burnLeft <= EPS) state.burnLeft = 0;
    remaining -= step;
    if (state.progress >= SMELT_SECONDS - EPS) {
      completeSmelt(state);
      smelted++;
    }
  }
  return { smelted, lit: isFurnaceLit(state) };
}

function completeSmelt(state: FurnaceState): void {
  const input = state.input;
  if (!input) return;
  const result = smeltResult(input.itemId);
  if (!result) return;
  input.count -= 1;
  if (input.count <= 0) state.input = null;
  if (state.output?.itemId === result) state.output.count += 1;
  else state.output = { itemId: result, count: 1 };
  state.progress = 0;
}

export type FurnaceSlot = 'input' | 'fuel' | 'output';

/**
 * Move/merge/swap a player stack into a furnace slot. The fuel slot
 * only accepts fuel and the output slot accepts nothing (take-only),
 * matching vanilla; the input slot accepts anything (non-smeltables
 * simply never smelt). A swap that would leave a non-fuel stack in
 * the fuel slot is refused.
 */
export function movePlayerToFurnaceSlot(
  state: FurnaceState,
  slot: FurnaceSlot,
  inventory: Inventory,
  playerSlot: number,
  count?: number,
): boolean {
  if (slot === 'output') return false;
  const source = inventory.slots[playerSlot] ?? null;
  if (!source) return false;
  if (slot === 'fuel' && !isFuel(source.itemId)) return false;
  const adapter: (ItemStack | null)[] = [state[slot]];
  const changed = moveStackBetween(inventory.slots, playerSlot, adapter, 0, count);
  if (changed) state[slot] = adapter[0] ?? null;
  return changed;
}

/** Move/merge/swap a furnace slot stack back to a player slot. */
export function moveFurnaceSlotToPlayer(
  state: FurnaceState,
  slot: FurnaceSlot,
  inventory: Inventory,
  playerSlot: number,
  count?: number,
): boolean {
  const adapter: (ItemStack | null)[] = [state[slot]];
  const changed = moveStackBetween(adapter, 0, inventory.slots, playerSlot, count);
  if (changed) state[slot] = adapter[0] ?? null;
  return changed;
}

/** Smelt progress as 0..1 for the UI arrow. */
export function furnaceProgressFraction(state: FurnaceState): number {
  if (!Number.isFinite(state.progress)) return 0;
  return Math.max(0, Math.min(1, state.progress / SMELT_SECONDS));
}

/** Remaining burn as 0..1 for the UI flame (0 when unlit). */
export function furnaceBurnFraction(state: FurnaceState): number {
  if (!Number.isFinite(state.burnLeft) || !Number.isFinite(state.burnTotal) || state.burnTotal <= 0) return 0;
  return Math.max(0, Math.min(1, state.burnLeft / state.burnTotal));
}

/* ------------------------------------------------------------------ */
/* #5 Doors, trapdoors & fence gates                                   */
/* ------------------------------------------------------------------ */

export const OPENABLE_BLOCK_IDS: ReadonlySet<number> = new Set([BLOCK.door, BLOCK.trapdoor, BLOCK.fenceGate]);

export function isOpenableBlock(blockId: number): boolean {
  return OPENABLE_BLOCK_IDS.has(blockId);
}

/**
 * Toggle a door/trapdoor/gate, creating closed state on first touch.
 * Returns the new open flag, or null (no mutation) when a blockId is
 * supplied and is not openable — a stale use-action can never create
 * openable state on a stone block.
 */
export function toggleOpenable(
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  blockId?: number,
): boolean | null {
  if (blockId !== undefined && !isOpenableBlock(blockId)) return null;
  const state = ensureOpenable(entities, x, y, z);
  state.open = !state.open;
  return state.open;
}

export function setOpenable(entities: BlockEntities, x: number, y: number, z: number, open: boolean): boolean {
  const state = ensureOpenable(entities, x, y, z);
  state.open = open;
  return state.open;
}

export function isOpenableOpen(state: BlockEntityState | null | undefined): boolean {
  return state?.kind === 'openable' && state.open;
}

/**
 * Solidity for the physics probe: closed door/trapdoor/gate is solid,
 * open is not (walk through). Missing/wrong-kind state means closed
 * (solid) — the safe default before first interaction. Non-openable
 * blocks defer to the registry, so the coordinator's probe can call
 * this uniformly for every voxel:
 *   (x,y,z) => isOpenableSolid(world.get(x,y,z), entities.get(x,y,z))
 */
export function isOpenableSolid(blockId: number, state: BlockEntityState | null | undefined): boolean {
  if (!isOpenableBlock(blockId)) return isSolidBlock(blockId);
  return !isOpenableOpen(state);
}

/** Readability alias for use as the world solidity probe. */
export const isBlockSolidWithState = isOpenableSolid;

/* ------------------------------------------------------------------ */
/* #6 Beds, sleep & spawn point                                        */
/* ------------------------------------------------------------------ */

/** Clock time to wake at: start of day phase (see clock.ts). */
export const DAWN_WAKE_TIME = 0.3;

export type SleepRefusal = 'daytime' | 'monsters-nearby';

export type SleepDecision =
  | { readonly ok: true; readonly wakeTime: number; readonly setSpawn: true }
  | { readonly ok: false; readonly reason: SleepRefusal; readonly message: string };

export interface SleepContext {
  /** World-clock phase, when the caller has it. */
  readonly phase?: DayPhase;
  /** Explicit night flag; wins over phase/time when supplied. */
  readonly isNight?: boolean;
  /** Clock time in [0,1); used when neither isNight nor phase given. */
  readonly time?: number;
  /** Hostile count nearby, or a plain boolean. */
  readonly nearbyHostiles?: number | boolean;
}

/**
 * Pure sleep decision. Sleepable at dusk and night (phase), at night
 * (isNight), or from 0.70 through 0.22 (raw time, matching clock.ts
 * dusk/night bounds). Daytime is refused before monsters, matching
 * vanilla message order. On success the coordinator sets the clock to
 * wakeTime, records the bed position as spawn, and heals per vitals.
 */
export function canSleep(context: SleepContext): SleepDecision {
  const sleepable =
    context.isNight ??
    (context.phase !== undefined
      ? context.phase === 'night' || context.phase === 'dusk'
      : context.time !== undefined && Number.isFinite(context.time)
        ? ((context.time % 1) + 1) % 1 >= 0.7 || ((context.time % 1) + 1) % 1 < 0.22
        : false);
  if (!sleepable) {
    return { ok: false, reason: 'daytime', message: 'You can only sleep at night.' };
  }
  const hostiles =
    typeof context.nearbyHostiles === 'number' ? context.nearbyHostiles > 0 : context.nearbyHostiles === true;
  if (hostiles) {
    return { ok: false, reason: 'monsters-nearby', message: 'You may not rest now; there are monsters nearby.' };
  }
  return { ok: true, wakeTime: DAWN_WAKE_TIME, setSpawn: true };
}

/* ------------------------------------------------------------------ */
/* #7 Ladders & climbing                                               */
/* ------------------------------------------------------------------ */

/**
 * True when a ladder occupies the feet or head voxel — either is
 * enough to grip. The coordinator passes world block ids at
 * floor(pos.y) and floor(pos.y + height - epsilon) (or eye level)
 * and forwards the result as MoveOptions.climbing.
 */
export function isClimbing(blockAtFeet: number, blockAtHead?: number): boolean {
  return blockAtFeet === BLOCK.ladder || blockAtHead === BLOCK.ladder;
}

/* climbVelocity / CLIMB_SPEED are defined in player.ts (physics owns
 * the constants) and re-exported above for one-stop integration. */

/* ------------------------------------------------------------------ */
/* #11 Signs & text blocks                                             */
/* ------------------------------------------------------------------ */

export const DEFAULT_SIGN_TEXT = '';
export const MAX_SIGN_LINES = 4;

/**
 * Sanitise sign text from UI input or an edited save: strip control
 * characters (keeping newlines), normalise line endings, trim each
 * line's trailing spaces, collapse blank-line runs, cap at
 * MAX_SIGN_LINES lines and MAX_SIGN_CHARS characters total.
 */
export function sanitizeSignText(raw: string): string {
  if (typeof raw !== 'string') return DEFAULT_SIGN_TEXT;
  const cleaned = [...raw.replace(/\r\n?/g, '\n')]
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return ch === '\n' || ch === '\t' || (code >= 0x20 && code !== 0x7f);
    })
    .join('');
  const lines = cleaned.split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
  const kept: string[] = [];
  for (const line of lines) {
    if (line === '' && (kept.length === 0 || kept[kept.length - 1] === '')) continue;
    kept.push(line);
    if (kept.length >= MAX_SIGN_LINES) break;
  }
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
  return kept.join('\n').slice(0, MAX_SIGN_CHARS).replace(/\n+$/g, '');
}

/** Store sanitised text on a sign; returns what was actually stored. */
export function setSignText(entities: BlockEntities, x: number, y: number, z: number, text: string): string {
  const state = ensureSign(entities, x, y, z);
  state.text = sanitizeSignText(text);
  return state.text;
}

/** Sign text at a position, DEFAULT_SIGN_TEXT when none/wrong kind. */
export function getSignText(entities: BlockEntities, x: number, y: number, z: number): string {
  const state = entities.get(x, y, z);
  return state?.kind === 'sign' ? state.text : DEFAULT_SIGN_TEXT;
}

/* ------------------------------------------------------------------ */
/* Block broken: spill contents                                        */
/* ------------------------------------------------------------------ */

/**
 * Item stacks a block-entity state spills when its block is broken:
 * chest contents, furnace input/fuel/output. Openable/sign/crop/fluid
 * states spill nothing. Returns copies, so granting them to the
 * player (or dropping them in-world) cannot alias the old state.
 * The block's own drop (blockDef.drop) is NOT included — harvest
 * logic already grants that.
 */
export function spillForState(state: BlockEntityState | null | undefined): ItemStack[] {
  if (!state) return [];
  const stacks: (ItemStack | null)[] =
    state.kind === 'chest' ? state.slots : state.kind === 'furnace' ? [state.input, state.fuel, state.output] : [];
  const spill: ItemStack[] = [];
  for (const s of stacks) {
    if (s === null || !Number.isFinite(s.count) || s.count <= 0 || itemDef(s.itemId) === undefined) continue;
    const copy: ItemStack = { itemId: s.itemId, count: s.count };
    if (s.durability !== undefined) copy.durability = s.durability;
    spill.push(copy);
  }
  return spill;
}

/**
 * Coordinator hook for breaking any block: removes the sidecar state
 * at the position (whatever its kind) and returns the contents to
 * grant/drop. Safe to call for blocks with no state (returns []).
 */
export function onBlockBroken(entities: BlockEntities, x: number, y: number, z: number): ItemStack[] {
  const spill = spillForState(entities.get(x, y, z));
  entities.delete(x, y, z);
  return spill;
}
