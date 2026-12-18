import { CONFIG } from '../../config/config';

export type MobKind = 'pig' | 'sheep' | 'bunny' | 'chicken' | 'zombie' | 'skeleton';
export type MobState = 'wander' | 'idle' | 'flee' | 'chase' | 'attack';
export type Temperament = 'passive' | 'hostile';

export const PASSIVE_KINDS: readonly MobKind[] = Object.freeze(['pig', 'sheep', 'bunny', 'chicken']);
export const HOSTILE_KINDS: readonly MobKind[] = Object.freeze(['zombie', 'skeleton']);

export interface MobDrop {
  readonly itemId: string;
  readonly count: number;
  /** (0, 1]; 1 = always. */
  readonly chance: number;
}

export interface MobDef {
  readonly kind: MobKind;
  readonly temperament: Temperament;
  readonly width: number;
  readonly height: number;
  readonly speed: number;
  readonly maxHealth: number;
  readonly attackDamage: number;
  readonly attackRange: number;
  readonly attackCooldown: number;
  /** Ranged reach in blocks; 0 = melee only. */
  readonly rangedRange: number;
  readonly rangedCooldown: number;
  readonly perceptionRadius: number;
  readonly gravityScale: number;
  readonly terminalVelocity: number;
  readonly jumpVelocity: number;
  readonly hops: boolean;
  readonly drops: readonly MobDrop[];
}

type MobDefInput = Partial<MobDef> &
  Pick<MobDef, 'kind' | 'temperament' | 'width' | 'height' | 'speed' | 'maxHealth' | 'drops'>;

function def(input: MobDefInput): MobDef {
  return Object.freeze({
    attackDamage: 0,
    attackRange: 1.8,
    attackCooldown: 1,
    rangedRange: 0,
    rangedCooldown: 2,
    perceptionRadius: 16,
    gravityScale: 1,
    terminalVelocity: CONFIG.player.terminalVelocity,
    jumpVelocity: CONFIG.player.jump,
    hops: false,
    ...input,
  });
}

const drop = (itemId: string, count: number, chance = 1): MobDrop => Object.freeze({ itemId, count, chance });

export const MOB_DEFS: Readonly<Record<MobKind, MobDef>> = Object.freeze({
  pig: def({
    kind: 'pig',
    temperament: 'passive',
    width: 0.9,
    height: 0.9,
    speed: 2.2,
    maxHealth: 10,
    drops: [drop('meat', 1), drop('meat', 1, 0.5)],
  }),
  sheep: def({
    kind: 'sheep',
    temperament: 'passive',
    width: 0.9,
    height: 1.3,
    speed: 2.2,
    maxHealth: 8,
    drops: [drop('meat', 1)],
  }),
  bunny: def({
    kind: 'bunny',
    temperament: 'passive',
    width: 0.5,
    height: 0.6,
    speed: 3.1,
    maxHealth: 5,
    hops: true,
    jumpVelocity: 6.2,
    drops: [drop('apple', 1, 0.5), drop('meat', 1, 0.5)],
  }),
  chicken: def({
    kind: 'chicken',
    temperament: 'passive',
    width: 0.4,
    height: 0.7,
    speed: 2.6,
    maxHealth: 4,
    gravityScale: 0.35,
    terminalVelocity: -2.5,
    drops: [drop('egg', 1), drop('meat', 1, 0.5)],
  }),
  zombie: def({
    kind: 'zombie',
    temperament: 'hostile',
    width: 0.6,
    height: 1.95,
    speed: 2.8,
    maxHealth: 20,
    attackDamage: 3,
    attackCooldown: 1,
    drops: [drop('meat', 1, 0.5), drop('coal', 1, 0.3)],
  }),
  skeleton: def({
    kind: 'skeleton',
    temperament: 'hostile',
    width: 0.6,
    height: 1.9,
    speed: 3.2,
    maxHealth: 16,
    attackDamage: 2,
    attackCooldown: 0.8,
    rangedRange: 16,
    rangedCooldown: 2,
    drops: [drop('arrow', 2, 0.5), drop('string', 1, 0.5)],
  }),
});

export function isHostileKind(kind: MobKind): boolean {
  return MOB_DEFS[kind].temperament === 'hostile';
}

/** Facing convention matches Player: forward = (-sin yaw, -cos yaw). */
export function yawToward(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

export function wrapAngle(angle: number): number {
  let wrapped = angle;
  while (wrapped > Math.PI) wrapped -= Math.PI * 2;
  while (wrapped < -Math.PI) wrapped += Math.PI * 2;
  return wrapped;
}
