/**
 * Combat & survival rules (Batch 1: #8 armor, #9 bow & arrows, #13 shield,
 * #16 durability & repair, #17 death drops & respawn).
 *
 * Pure domain: no Three/DOM, no Math.random, no mutation of inputs — every
 * helper returns fresh stacks/sets so the application layer decides when to
 * commit them to inventory/save state. Durability convention matches
 * inventory.ts: `durability === undefined` means full (or not applicable),
 * and a stack worn to <= 0 is broken and must be removed (Inventory.cleanup
 * already deletes such stacks; helpers here return `null` instead).
 */

import { itemDef } from '../config/items';
import type { ISolidityProbe, Vec3 } from './contracts';
import type { ItemStack } from './inventory';
import { lookDirection } from './raycast';

// ---------------------------------------------------------------------------
// Armor (#8)
// ---------------------------------------------------------------------------

export type ArmorSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots';

export const ARMOR_SLOTS: readonly ArmorSlot[] = Object.freeze(['helmet', 'chestplate', 'leggings', 'boots']);

/** Equipped armor: one stack (or null) per slot. */
export interface ArmorSet {
  helmet: ItemStack | null;
  chestplate: ItemStack | null;
  leggings: ItemStack | null;
  boots: ItemStack | null;
}

export function emptyArmorSet(): ArmorSet {
  return { helmet: null, chestplate: null, leggings: null, boots: null };
}

function cloneStack(stack: ItemStack): ItemStack {
  return { ...stack };
}

function cloneArmorSet(set: ArmorSet): ArmorSet {
  return {
    helmet: set.helmet ? cloneStack(set.helmet) : null,
    chestplate: set.chestplate ? cloneStack(set.chestplate) : null,
    leggings: set.leggings ? cloneStack(set.leggings) : null,
    boots: set.boots ? cloneStack(set.boots) : null,
  };
}

/** The armor slot an item belongs in, or null when it is not armor. */
export function armorSlotFor(itemId: string): ArmorSlot | null {
  return itemDef(itemId)?.armorSlot ?? null;
}

export type EquipResult =
  | { readonly ok: true; readonly armor: ArmorSet; readonly displaced: ItemStack | null }
  | { readonly ok: false; readonly reason: 'not-armor' | 'broken' | 'invalid-stack' };

/**
 * Equip a single armor piece into its own slot, returning the piece it
 * displaced (caller puts it back in the inventory). Rejects non-armor,
 * multi-count stacks and already-broken pieces; input set is not mutated.
 */
export function equipArmor(set: ArmorSet, stack: ItemStack): EquipResult {
  const def = itemDef(stack.itemId);
  if (!def?.armorSlot) return { ok: false, reason: 'not-armor' };
  if (!Number.isInteger(stack.count) || stack.count !== 1) return { ok: false, reason: 'invalid-stack' };
  if (stack.durability !== undefined && (!Number.isFinite(stack.durability) || stack.durability <= 0)) {
    return { ok: false, reason: 'broken' };
  }
  const armor = cloneArmorSet(set);
  const displaced = armor[def.armorSlot];
  armor[def.armorSlot] = cloneStack(stack);
  return { ok: true, armor, displaced };
}

/** Remove the piece in `slot`; `removed` is null when the slot was empty. */
export function unequipArmor(
  set: ArmorSet,
  slot: ArmorSlot,
): { readonly armor: ArmorSet; readonly removed: ItemStack | null } {
  const armor = cloneArmorSet(set);
  const removed = armor[slot];
  armor[slot] = null;
  return { armor, removed };
}

/**
 * Total armor points. Defensive: a stack sitting in the wrong slot (corrupt
 * save / hand-edited state) or worn out contributes nothing.
 */
export function totalArmorPoints(set: ArmorSet): number {
  let total = 0;
  for (const slot of ARMOR_SLOTS) {
    const stack = set[slot];
    if (!stack) continue;
    const def = itemDef(stack.itemId);
    if (!def || def.armorSlot !== slot) continue;
    if (stack.durability !== undefined && stack.durability <= 0) continue;
    total += def.armorPoints;
  }
  return total;
}

/** Reduction per armor point (vanilla-like): 4%, capped at 80% (20 points). */
export const ARMOR_REDUCTION_PER_POINT = 0.04;
export const ARMOR_MAX_REDUCTION = 0.8;
/** Armor never fully negates a hit: at least this much always lands. */
export const ARMOR_MIN_CHIP = 1;

/**
 * Damage remaining after armor. Full iron (15 pts) cuts 60%, full diamond
 * (20 pts) cuts 80%; any positive hit still chips for at least
 * ARMOR_MIN_CHIP (but never more than the incoming amount).
 */
export function damageAfterArmor(amount: number, armorPoints: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const points = Number.isFinite(armorPoints) ? Math.max(0, armorPoints) : 0;
  const reduction = Math.min(ARMOR_MAX_REDUCTION, points * ARMOR_REDUCTION_PER_POINT);
  return Math.min(amount, Math.max(ARMOR_MIN_CHIP, amount * (1 - reduction)));
}

/**
 * Wear every equipped piece by `amount` (call once per landed hit; amount 1
 * is the vanilla-ish default). Pieces that break are removed and reported.
 */
export function damageArmorSet(
  set: ArmorSet,
  amount = 1,
): { readonly armor: ArmorSet; readonly broken: readonly ArmorSlot[] } {
  const armor = cloneArmorSet(set);
  const broken: ArmorSlot[] = [];
  for (const slot of ARMOR_SLOTS) {
    const stack = armor[slot];
    if (!stack) continue;
    const result = damageTool(stack, amount);
    armor[slot] = result.stack;
    if (result.broken) broken.push(slot);
  }
  return { armor, broken };
}

// ---------------------------------------------------------------------------
// Shield & blocking (#13)
// ---------------------------------------------------------------------------

/** Axe hits disable a raised shield for this long (vanilla: 5s). */
export const SHIELD_AXE_DISABLE_SECONDS = 5;

export interface ShieldBlockInput {
  /** Incoming damage before shield/armor. */
  readonly amount: number;
  /** Is the defender actively holding block? */
  readonly blocking: boolean;
  /** The shield stack in hand/offhand, or null. */
  readonly shield: ItemStack | null;
  readonly defenderPos: Vec3;
  /** Defender facing; horizontal projection is used. See facingFromYaw. */
  readonly defenderFacing: Vec3;
  readonly attackerPos: Vec3;
  /** Seconds of shield-disable cooldown remaining (0/undefined = ready). */
  readonly cooldownRemaining?: number;
  /** Attacker's tool kind ('axe' disables the shield after the block). */
  readonly attackerTool?: string;
}

export interface ShieldBlockDecision {
  readonly blocked: boolean;
  /** Damage that gets through to armor/vitals. */
  readonly damage: number;
  /** Durability to deduct from the shield via damageTool (0 if not blocked). */
  readonly shieldDurabilityCost: number;
  /** Shield-disable cooldown to start (axe hits), else 0. */
  readonly cooldownSeconds: number;
  readonly reason: 'blocked' | 'not-blocking' | 'no-shield' | 'on-cooldown' | 'behind' | 'no-damage';
}

/** Horizontal facing vector for a yaw (forward = (-sin yaw, -cos yaw)). */
export function facingFromYaw(yaw: number): Vec3 {
  return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
}

/**
 * Decide whether a raised shield negates an incoming hit. The attacker must
 * be in the defender's front hemisphere (facing · to-attacker > 0); a blocked
 * hit deals no damage and costs the shield ceil(amount) durability (min 1).
 * An axe hit is still blocked but disables the shield afterwards.
 */
export function resolveShieldBlock(input: ShieldBlockInput): ShieldBlockDecision {
  const amount = Number.isFinite(input.amount) ? Math.max(0, input.amount) : 0;
  const pass = (reason: ShieldBlockDecision['reason']): ShieldBlockDecision => ({
    blocked: false,
    damage: amount,
    shieldDurabilityCost: 0,
    cooldownSeconds: 0,
    reason,
  });
  if (amount <= 0) return pass('no-damage');
  if (!input.blocking) return pass('not-blocking');
  if (!input.shield || input.shield.itemId !== 'shield' || input.shield.count < 1) return pass('no-shield');
  if (input.shield.durability !== undefined && input.shield.durability <= 0) return pass('no-shield');
  if ((input.cooldownRemaining ?? 0) > 0) return pass('on-cooldown');

  const fx = input.defenderFacing.x;
  const fz = input.defenderFacing.z;
  const fLen = Math.hypot(fx, fz);
  const dx = input.attackerPos.x - input.defenderPos.x;
  const dz = input.attackerPos.z - input.defenderPos.z;
  const dLen = Math.hypot(dx, dz);
  // Point-blank / degenerate facing: treat as in front (the attacker is on
  // top of the defender; there is no "behind" to exploit).
  const dot = fLen < 1e-6 || dLen < 1e-6 ? 1 : (fx * dx + fz * dz) / (fLen * dLen);
  if (dot <= 0) return pass('behind');

  return {
    blocked: true,
    damage: 0,
    shieldDurabilityCost: Math.max(1, Math.ceil(amount)),
    cooldownSeconds: input.attackerTool === 'axe' ? SHIELD_AXE_DISABLE_SECONDS : 0,
    reason: 'blocked',
  };
}

// ---------------------------------------------------------------------------
// Bow & arrows (#9)
// ---------------------------------------------------------------------------

/** Seconds of draw for full power (vanilla: 1s). */
export const BOW_FULL_DRAW_SECONDS = 1;
/** Below this power the bow will not loose (vanilla-ish fizzle threshold). */
export const BOW_MIN_POWER = 0.1;
/** Arrow launch speed at full power, blocks/sec (sized to this world). */
export const ARROW_MAX_SPEED = 32;
export const ARROW_GRAVITY = 20;
export const ARROW_DRAG_PER_TICK = 0.99;
export const ARROW_MAX_AGE_SECONDS = 30;

/**
 * Draw power 0..1 from hold time, vanilla curve: with t = draw fraction,
 * power = (t² + 2t) / 3 — snappy early, full at BOW_FULL_DRAW_SECONDS.
 */
export function bowDrawPower(drawSeconds: number): number {
  if (!Number.isFinite(drawSeconds) || drawSeconds <= 0) return 0;
  const t = Math.min(1, drawSeconds / BOW_FULL_DRAW_SECONDS);
  return (t * t + 2 * t) / 3;
}

export function bowCanFire(power: number): boolean {
  return Number.isFinite(power) && power >= BOW_MIN_POWER;
}

export function arrowSpeed(power: number): number {
  const p = Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : 0;
  return p * ARROW_MAX_SPEED;
}

/** Arrow damage by draw power: 2 (barely drawn) .. 9 (full draw). */
export function arrowDamage(power: number): number {
  const p = Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : 0;
  return Math.max(1, Math.round(1 + 8 * p));
}

export interface ArrowProjectile {
  readonly pos: Vec3;
  readonly vel: Vec3;
  /** Draw power 0..1 the arrow was loosed with (drives damage). */
  readonly power: number;
  readonly age: number;
  /** Shooter id; a target with this id is never hit (no self-shots). */
  readonly ownerId: string | number | null;
}

/** Loose an arrow from `origin` along `direction` (need not be normalized). */
export function createArrow(
  origin: Vec3,
  direction: Vec3,
  power: number,
  ownerId: string | number | null = null,
): ArrowProjectile {
  const len = Math.hypot(direction.x, direction.y, direction.z);
  const speed = arrowSpeed(power);
  const scale = len < 1e-6 ? 0 : speed / len;
  return {
    pos: { ...origin },
    vel: { x: direction.x * scale, y: direction.y * scale, z: direction.z * scale },
    power: Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : 0,
    age: 0,
    ownerId,
  };
}

/** Loose an arrow along a look direction (player yaw/pitch convention). */
export function createArrowFromLook(
  origin: Vec3,
  yaw: number,
  pitch: number,
  power: number,
  ownerId: string | number | null = null,
): ArrowProjectile {
  return createArrow(origin, lookDirection(yaw, pitch), power, ownerId);
}

/** Axis-aligned box a target occupies (feet-centre pos + width/height). */
export interface ArrowTarget {
  readonly id: string | number;
  readonly min: Vec3;
  readonly max: Vec3;
}

export function bodyTarget(id: string | number, feetPos: Vec3, width: number, height: number): ArrowTarget {
  const w2 = width / 2;
  return {
    id,
    min: { x: feetPos.x - w2, y: feetPos.y, z: feetPos.z - w2 },
    max: { x: feetPos.x + w2, y: feetPos.y + height, z: feetPos.z + w2 },
  };
}

export type ArrowHit =
  | { readonly kind: 'block'; readonly block: { x: number; y: number; z: number }; readonly point: Vec3 }
  | { readonly kind: 'target'; readonly targetId: string | number; readonly point: Vec3; readonly damage: number }
  | { readonly kind: 'expired' };

export interface ArrowStepEnv {
  readonly isSolid: ISolidityProbe;
  readonly targets?: readonly ArrowTarget[];
  readonly gravity?: number;
  /** Velocity retained per 1/20s tick (vanilla 0.99). */
  readonly dragPerTick?: number;
}

/** Segment vs AABB (slab method); returns entry t in [0,1] or null. */
function segmentAabbT(from: Vec3, to: Vec3, target: ArrowTarget): number | null {
  let tMin = 0;
  let tMax = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const d = to[axis] - from[axis];
    if (Math.abs(d) < 1e-9) {
      if (from[axis] < target.min[axis] || from[axis] > target.max[axis]) return null;
      continue;
    }
    let t1 = (target.min[axis] - from[axis]) / d;
    let t2 = (target.max[axis] - from[axis]) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

/**
 * Advance an arrow one frame: gravity + drag, sub-stepped so it never moves
 * more than ~0.1 blocks per probe (no tunnelling through mobs or walls at
 * full-draw speed). Returns the next projectile state (input not mutated)
 * and the first hit, if any. On a hit the caller removes the arrow and
 * applies `damage` (target) — block hits are where a stuck-arrow visual /
 * pickup would go.
 */
export function stepArrow(
  arrow: ArrowProjectile,
  dt: number,
  env: ArrowStepEnv,
): { readonly arrow: ArrowProjectile; readonly hit: ArrowHit | null } {
  if (!Number.isFinite(dt) || dt <= 0) return { arrow, hit: null };
  const gravity = env.gravity ?? ARROW_GRAVITY;
  const drag = Math.pow(env.dragPerTick ?? ARROW_DRAG_PER_TICK, dt * 20);
  const vel: Vec3 = {
    x: arrow.vel.x * drag,
    y: arrow.vel.y * drag - gravity * dt,
    z: arrow.vel.z * drag,
  };
  const age = arrow.age + dt;
  if (age >= ARROW_MAX_AGE_SECONDS) {
    return { arrow: { ...arrow, vel, age }, hit: { kind: 'expired' } };
  }

  const dist = Math.hypot(vel.x, vel.y, vel.z) * dt;
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  const sdt = dt / steps;
  let pos: Vec3 = { ...arrow.pos };
  for (let i = 0; i < steps; i++) {
    const next: Vec3 = { x: pos.x + vel.x * sdt, y: pos.y + vel.y * sdt, z: pos.z + vel.z * sdt };
    // Earliest target entry along this sub-segment.
    let bestT: number | null = null;
    let bestTarget: ArrowTarget | null = null;
    for (const target of env.targets ?? []) {
      if (arrow.ownerId !== null && target.id === arrow.ownerId) continue;
      const t = segmentAabbT(pos, next, target);
      if (t !== null && (bestT === null || t < bestT)) {
        bestT = t;
        bestTarget = target;
      }
    }
    const bx = Math.floor(next.x);
    const by = Math.floor(next.y);
    const bz = Math.floor(next.z);
    const blockHit = env.isSolid(bx, by, bz);
    if (bestTarget && bestT !== null && (!blockHit || bestT < 1)) {
      const point: Vec3 = {
        x: pos.x + (next.x - pos.x) * bestT,
        y: pos.y + (next.y - pos.y) * bestT,
        z: pos.z + (next.z - pos.z) * bestT,
      };
      return {
        arrow: { ...arrow, pos: point, vel, age },
        hit: { kind: 'target', targetId: bestTarget.id, point, damage: arrowDamage(arrow.power) },
      };
    }
    if (blockHit) {
      return {
        arrow: { ...arrow, pos: next, vel, age },
        hit: { kind: 'block', block: { x: bx, y: by, z: bz }, point: next },
      };
    }
    pos = next;
  }
  return { arrow: { ...arrow, pos, vel, age }, hit: null };
}

// ---------------------------------------------------------------------------
// Durability & repair (#16)
// ---------------------------------------------------------------------------

/** Max durability of an item, or null when it never wears out / is unknown. */
export function maxDurability(itemId: string): number | null {
  const def = itemDef(itemId);
  return def && Number.isFinite(def.durability) ? def.durability : null;
}

/** Remaining durability (full when unset), or null for unbreakable items. */
export function remainingDurability(stack: ItemStack): number | null {
  const max = maxDurability(stack.itemId);
  if (max === null) return null;
  return stack.durability === undefined ? max : Math.min(max, stack.durability);
}

export function isDamageable(stack: ItemStack): boolean {
  return maxDurability(stack.itemId) !== null;
}

export interface DamageToolResult {
  /** Updated stack, or null when the item broke (remove it). */
  readonly stack: ItemStack | null;
  readonly broken: boolean;
  /** Durability left after the hit (0 when broken, null when unbreakable). */
  readonly remaining: number | null;
}

/**
 * Wear a tool/armor/bow/shield stack by `amount` (default 1 use). Pure: the
 * input is not mutated. Unbreakable items pass through unchanged. A stack
 * worn to <= 0 breaks and comes back as null, matching Inventory.cleanup.
 */
export function damageTool(stack: ItemStack, amount = 1): DamageToolResult {
  const max = maxDurability(stack.itemId);
  if (max === null) return { stack: cloneStack(stack), broken: false, remaining: null };
  const before = remainingDurability(stack) ?? max;
  const wear = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const remaining = before - wear;
  if (remaining <= 0) return { stack: null, broken: true, remaining: 0 };
  const next = cloneStack(stack);
  // Full durability is stored as undefined (inventory convention).
  if (remaining >= max) delete next.durability;
  else next.durability = remaining;
  return { stack: next, broken: false, remaining };
}

/** Bonus fraction of max durability granted when combining two items. */
export const REPAIR_COMBINE_BONUS = 0.05;

/**
 * Combine two damaged copies of the same item into one (crafting-grid
 * repair): remaining durabilities add, plus a 5%-of-max bonus, capped at
 * full. Returns null when the pair cannot combine (different items,
 * unbreakable, multi-count, or either already full — combining a full item
 * would silently destroy it).
 */
export function repairCombine(a: ItemStack, b: ItemStack): ItemStack | null {
  if (a.itemId !== b.itemId || a.count !== 1 || b.count !== 1) return null;
  const max = maxDurability(a.itemId);
  if (max === null) return null;
  const ra = remainingDurability(a) ?? max;
  const rb = remainingDurability(b) ?? max;
  if (ra >= max || rb >= max || ra <= 0 || rb <= 0) return null;
  const repaired = Math.min(max, ra + rb + Math.floor(max * REPAIR_COMBINE_BONUS));
  const stack: ItemStack = { itemId: a.itemId, count: 1 };
  if (repaired < max) stack.durability = repaired;
  return stack;
}

/**
 * Material that repairs an item at an anvil-style bench, by item family.
 * Null when the item is unbreakable or has no material repair.
 */
export function repairMaterialFor(itemId: string): string | null {
  if (maxDurability(itemId) === null) return null;
  if (itemId === 'shield') return 'block:planks';
  if (itemId === 'bow') return 'string';
  if (itemId.startsWith('wood-')) return 'block:planks';
  if (itemId.startsWith('stone-')) return 'block:cobble';
  if (itemId.startsWith('iron-')) return 'iron';
  if (itemId.startsWith('diamond-')) return 'diamond';
  return null;
}

/** Fraction of max durability restored per repair material (vanilla anvil). */
export const REPAIR_PER_MATERIAL = 0.25;

export interface MaterialRepairResult {
  readonly stack: ItemStack;
  readonly materialsUsed: number;
  readonly restored: number;
}

/**
 * Repair with up to `materialCount` units of the item's repair material;
 * each restores 25% of max durability and only as many as needed are used.
 * Returns null when the item cannot be material-repaired, is already full,
 * or no material is offered. Caller consumes `materialsUsed` from inventory.
 */
export function repairWithMaterial(stack: ItemStack, materialCount: number): MaterialRepairResult | null {
  const max = maxDurability(stack.itemId);
  if (max === null || repairMaterialFor(stack.itemId) === null) return null;
  if (!Number.isInteger(materialCount) || materialCount <= 0) return null;
  const before = remainingDurability(stack) ?? max;
  if (before >= max || before <= 0) return null;
  const perUnit = Math.max(1, Math.floor(max * REPAIR_PER_MATERIAL));
  const needed = Math.ceil((max - before) / perUnit);
  const used = Math.min(materialCount, needed);
  const after = Math.min(max, before + used * perUnit);
  const next = cloneStack(stack);
  if (after >= max) delete next.durability;
  else next.durability = after;
  return { stack: next, materialsUsed: used, restored: after - before };
}

// ---------------------------------------------------------------------------
// Death drops & respawn (#17)
// ---------------------------------------------------------------------------

export type DeathDropMode = 'keep' | 'drop';

export interface DeathDropPlan {
  /** Stacks to spawn as pickups at the death site (empty in keep mode). */
  readonly dropped: readonly ItemStack[];
  /** Inventory slots after death (same length as input). */
  readonly keptSlots: readonly (ItemStack | null)[];
  readonly keptArmor: ArmorSet;
  /** Extra carried stacks after death (e.g. offhand shield), same length. */
  readonly keptExtra: readonly (ItemStack | null)[];
}

function isLiveStack(stack: ItemStack | null): stack is ItemStack {
  if (!stack || !itemDef(stack.itemId)) return false;
  if (!Number.isFinite(stack.count) || stack.count <= 0) return false;
  if (stack.durability !== undefined && stack.durability <= 0) return false;
  return true;
}

/**
 * Plan what happens to everything the player carries on death.
 * 'keep': nothing drops (keep-inventory). 'drop': every live stack drops —
 * inventory first, then armor in slot order, then extras (offhand) — and the
 * player respawns empty-handed. Dead/invalid stacks are discarded either
 * way, matching Inventory.cleanup. Inputs are not mutated.
 */
export function planDeathDrops(
  slots: readonly (ItemStack | null)[],
  armor: ArmorSet,
  mode: DeathDropMode,
  extra: readonly (ItemStack | null)[] = [],
): DeathDropPlan {
  const liveSlots = slots.map((s) => (isLiveStack(s) ? cloneStack(s) : null));
  const liveArmor = cloneArmorSet(armor);
  for (const slot of ARMOR_SLOTS) {
    if (!isLiveStack(liveArmor[slot])) liveArmor[slot] = null;
  }
  const liveExtra = extra.map((s) => (isLiveStack(s) ? cloneStack(s) : null));

  if (mode === 'keep') {
    return { dropped: [], keptSlots: liveSlots, keptArmor: liveArmor, keptExtra: liveExtra };
  }
  const dropped: ItemStack[] = [];
  for (const s of liveSlots) if (s) dropped.push(s);
  for (const slot of ARMOR_SLOTS) {
    const s = liveArmor[slot];
    if (s) dropped.push(s);
  }
  for (const s of liveExtra) if (s) dropped.push(s);
  return {
    dropped,
    keptSlots: liveSlots.map(() => null),
    keptArmor: emptyArmorSet(),
    keptExtra: liveExtra.map(() => null),
  };
}

export const RESPAWN_HEALTH = 20;
export const RESPAWN_HUNGER = 20;

export interface RespawnPlan {
  readonly pos: Vec3;
  readonly source: 'bed' | 'world';
  readonly health: number;
  readonly hunger: number;
}

/**
 * Decide where/how the player respawns: at their bed spawn when one is set
 * and still valid (bed present and unobstructed — the caller checks the
 * world and passes `bedValid`), otherwise at world spawn. Vitals reset full.
 */
export function planRespawn(input: {
  readonly bedSpawn: Vec3 | null;
  readonly bedValid?: boolean;
  readonly worldSpawn: Vec3;
}): RespawnPlan {
  const bed = input.bedSpawn;
  const bedUsable =
    bed !== null &&
    input.bedValid !== false &&
    Number.isFinite(bed.x) &&
    Number.isFinite(bed.y) &&
    Number.isFinite(bed.z);
  return {
    pos: bedUsable ? { ...bed } : { ...input.worldSpawn },
    source: bedUsable ? 'bed' : 'world',
    health: RESPAWN_HEALTH,
    hunger: RESPAWN_HUNGER,
  };
}
