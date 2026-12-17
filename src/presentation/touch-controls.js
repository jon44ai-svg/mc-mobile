/**
 * Touch adapter: left half of the screen is a floating joystick, right half is
 * look-drag. A short tap places a block; a hold breaks (with repeat).
 *
 * Single Responsibility: translate raw touch events into InputState + action
 * calls. It knows nothing about the player, the world or rendering.
 */
export class TouchControls {
  /**
   * @param {HTMLElement} layer          - full-screen touch surface
   * @param {import('./input-state.js').InputState} state
   * @param {import('../domain/contracts.js').ActionHooks} actions
   * @param {{breakDelay:number,breakRepeat:number,tapTime:number,tapMove:number,lookSens:number}} cfg
   */
  constructor(layer, state, actions, cfg) {
    this.state = state;
    this.actions = actions;
    this.cfg = cfg;
    this.joyId = null;
    this.joyCX = 0;
    this.joyCY = 0;
    /** @type {Map<number, any>} */
    this.looking = new Map();

    this.base = document.getElementById('joyBase');
    this.knob = document.getElementById('joyKnob');

    this.R = 52;

    this.onStart = this.onStart.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onEnd = this.onEnd.bind(this);

    layer.addEventListener('touchstart', this.onStart, { passive: false });
    layer.addEventListener('touchmove', this.onMove, { passive: false });
    layer.addEventListener('touchend', this.onEnd, { passive: false });
    layer.addEventListener('touchcancel', this.onEnd, { passive: false });
  }

  /** @param {TouchEvent} e */
  onStart(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45 && this.joyId === null) {
        this.joyId = t.identifier;
        this.joyCX = t.clientX;
        this.joyCY = t.clientY;
        if (this.base) {
          this.base.style.display = 'block';
          this.base.style.left = (this.joyCX - 64) + 'px';
          this.base.style.top = (this.joyCY - 64) + 'px';
        }
        if (this.knob) this.knob.style.transform = 'translate(0,0)';
      } else {
        const entry = {
          lastX: t.clientX,
          lastY: t.clientY,
          startX: t.clientX,
          startY: t.clientY,
          startT: performance.now(),
          moved: false,
          longFired: false,
          timer: null,
          repeat: null,
        };
        entry.timer = setTimeout(() => {
          if (!entry.moved) {
            this.actions.breakBlock();
            entry.longFired = true;
            entry.repeat = setInterval(() => this.actions.breakBlock(), this.cfg.breakRepeat);
          }
        }, this.cfg.breakDelay);
        this.looking.set(t.identifier, entry);
      }
    }
  }

  /** @param {TouchEvent} e */
  onMove(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === this.joyId) {
        let dx = t.clientX - this.joyCX;
        let dy = t.clientY - this.joyCY;
        const d = Math.hypot(dx, dy);
        if (d > this.R) { dx *= this.R / d; dy *= this.R / d; }
        if (this.knob) this.knob.style.transform = `translate(${dx}px,${dy}px)`;
        this.state.move.x = dx / this.R;
        this.state.move.z = -dy / this.R; // knob up = walk forward
      } else {
        const entry = this.looking.get(t.identifier);
        if (!entry) continue;
        this.state.addLook(
          (t.clientX - entry.lastX) * this.cfg.lookSens,
          (t.clientY - entry.lastY) * this.cfg.lookSens,
        );
        entry.lastX = t.clientX;
        entry.lastY = t.clientY;
        if (Math.hypot(t.clientX - entry.startX, t.clientY - entry.startY) > this.cfg.tapMove) {
          entry.moved = true;
        }
      }
    }
  }

  /** @param {TouchEvent} e */
  onEnd(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === this.joyId) {
        this.joyId = null;
        if (this.base) this.base.style.display = 'none';
        this.state.move.x = 0;
        this.state.move.z = 0;
      } else {
        const entry = this.looking.get(t.identifier);
        if (!entry) continue;
        clearTimeout(entry.timer);
        clearInterval(entry.repeat);
        const quickTap =
          !entry.moved &&
          !entry.longFired &&
          performance.now() - entry.startT < this.cfg.tapTime;
        if (quickTap) this.actions.placeBlock();
        this.looking.delete(t.identifier);
      }
    }
  }
}
