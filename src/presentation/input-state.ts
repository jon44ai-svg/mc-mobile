import type { LookDelta, MoveIntent, Vec2 } from '../domain/contracts';

/**
 * Shared movement intent. Controllers write, the game reads.
 * Controllers never see the Player (Dependency Inversion at the input edge),
 * and any controller that can fill this shape is interchangeable (LSP).
 */
export class InputState implements MoveIntent {
  move: Vec2 = { x: 0, z: 0 };
  jumpHeld = false;
  downHeld = false;
  sprintHeld = false;
  look: LookDelta = { dx: 0, dy: 0 };

  addLook(dx: number, dy: number): void {
    this.look.dx += dx;
    this.look.dy += dy;
  }

  /** Accumulated look since last call. */
  consumeLook(): LookDelta {
    const l: LookDelta = { dx: this.look.dx, dy: this.look.dy };
    this.look.dx = 0;
    this.look.dy = 0;
    return l;
  }
}
