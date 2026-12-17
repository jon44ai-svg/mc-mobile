/**
 * Desktop adapter: WASD/arrows + Space, pointer-lock mouse look,
 * LMB hold = break (repeat), RMB = place.
 *
 * Same InputState contract as TouchControls, so the game is agnostic about
 * which device is driving it (Liskov Substitution at the input boundary).
 */
export class DesktopControls {
  /**
   * @param {HTMLElement} layer
   * @param {import('./input-state.js').InputState} state
   * @param {import('../domain/contracts.js').ActionHooks} actions
   * @param {{breakRepeat:number,lookSens:number}} cfg
   */
  constructor(layer, state, actions, cfg) {
    this.state = state;
    this.keys = Object.create(null);
    this.repeat = null;

    layer.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== layer) {
        layer.requestPointerLock?.();
        return;
      }
      if (e.button === 0) {
        actions.breakBlock();
        clearInterval(this.repeat);
        this.repeat = setInterval(actions.breakBlock, cfg.breakRepeat);
      } else if (e.button === 2) {
        actions.placeBlock();
      }
    });

    document.addEventListener('mouseup', () => clearInterval(this.repeat));
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === layer) {
        state.addLook(e.movementX * cfg.lookSens, e.movementY * cfg.lookSens);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') e.preventDefault();
      this.keys[e.code] = true;
      this.#applyKeys();
    });
    document.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      this.#applyKeys();
    });
  }

  #applyKeys() {
    const k = this.keys;
    this.state.move.x = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + (k.ArrowRight ? 1 : 0) - (k.ArrowLeft ? 1 : 0);
    this.state.move.z = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) + (k.ArrowUp ? 1 : 0) - (k.ArrowDown ? 1 : 0);
    this.state.jumpHeld = !!k.Space;
  }
}
