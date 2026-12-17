/**
 * Shared movement intent. Controllers write, the game reads.
 * Controllers never see the Player (Dependency Inversion at the input edge),
 * and any controller that can fill this shape is interchangeable (LSP).
 */
export class InputState {
  constructor() {
    /** @type {{x:number,z:number}} */
    this.move = { x: 0, z: 0 };
    this.jumpHeld = false;
    /** @type {{dx:number,dy:number}} */
    this.look = { dx: 0, dy: 0 };
  }

  /** @param {number} dx @param {number} dy */
  addLook(dx, dy) {
    this.look.dx += dx;
    this.look.dy += dy;
  }

  /** @returns {{dx:number,dy:number}} accumulated look since last call */
  consumeLook() {
    const l = { dx: this.look.dx, dy: this.look.dy };
    this.look.dx = 0;
    this.look.dy = 0;
    return l;
  }
}
