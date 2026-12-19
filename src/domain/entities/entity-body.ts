import type { ISolidityProbe, Vec3 } from '../contracts';
import {
  bodyOverlapsBlock,
  applyBodyKnockback,
  bodyCollides,
  bodyJump,
  createBodyState,
  type BodyState,
  type BodyStepResult,
  type EntityBodyConfig,
} from './body';
import { stepBody } from './body-step';

export class EntityBody {
  readonly #state: BodyState;

  constructor(pos: Vec3, cfg: EntityBodyConfig) {
    this.#state = createBodyState(pos, cfg);
  }

  get state(): BodyState {
    return this.#state;
  }

  get pos(): Vec3 {
    return this.#state.pos;
  }

  get vel(): Vec3 {
    return this.#state.vel;
  }

  get onGround(): boolean {
    return this.#state.onGround;
  }

  get width(): number {
    return this.#state.width;
  }

  get height(): number {
    return this.#state.height;
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.#state.vel.x, this.#state.vel.z);
  }

  collides(px: number, py: number, pz: number, isSolid: ISolidityProbe): boolean {
    return bodyCollides(this.#state, px, py, pz, isSolid);
  }

  overlapsBlock(bx: number, by: number, bz: number): boolean {
    return bodyOverlapsBlock(this.#state, bx, by, bz);
  }

  applyKnockback(from: Vec3, strength = 6): void {
    applyBodyKnockback(this.#state, from, strength);
  }

  jump(strength = 1): void {
    bodyJump(this.#state, strength);
  }

  step(dt: number, wish: Vec3, isSolid: ISolidityProbe, liquidSurfaceY: number | null = null): BodyStepResult {
    return stepBody(this.#state, dt, wish, isSolid, liquidSurfaceY);
  }
}
