/**
 * DOM HUD: hotbar selection, on-screen action buttons (jump/break/place) and
 * the FPS readout.
 *
 * Single Responsibility: presentation only. It reports intent through the
 * ActionHooks contract and writes jump state into InputState; it never
 * mutates the world.
 */
export class Hud {
  /**
   * @param {Document} doc
   * @param {{
   *   blocks: Record<number, {ui: string, name: string}>,
   *   hotbarIds: readonly number[],
   *   inputState: import('./input-state.js').InputState,
   *   actions: import('../domain/contracts.js').ActionHooks,
   *   breakRepeatMs: number,
   *   onSelect: (index: number) => void,
   * }} deps
   */
  constructor(doc, deps) {
    this.doc = doc;
    this.deps = deps;
    this.selected = 0;
    this.#buildHotbar();
    this.#bindJump();
    this.#bindActionButton('btnBreak', deps.actions.breakBlock, deps.breakRepeatMs);
    this.#bindActionButton('btnPlace', deps.actions.placeBlock, 0);
  }

  #buildHotbar() {
    const bar = this.doc.getElementById('hotbar');
    if (!bar) return;
    bar.innerHTML = '';
    this.slots = [];
    this.deps.hotbarIds.forEach((id, i) => {
      const slot = this.doc.createElement('div');
      slot.className = 'slot';
      slot.style.background = this.deps.blocks[id].ui;
      slot.title = this.deps.blocks[id].name;
      slot.setAttribute('role', 'button');
      slot.setAttribute('aria-label', this.deps.blocks[id].name);
      slot.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.select(i);
        this.deps.onSelect(i);
      });
      bar.appendChild(slot);
      this.slots.push(slot);
    });
    this.select(0);
  }

  /** @param {number} i */
  select(i) {
    this.selected = i;
    if (this.slots) this.slots.forEach((el, k) => el.classList.toggle('sel', k === i));
  }

  #bindJump() {
    const btn = this.doc.getElementById('btnJump');
    if (!btn) return;
    const down = (e) => {
      e.preventDefault();
      btn.setPointerCapture?.(e.pointerId);
      this.deps.inputState.jumpHeld = true;
    };
    const up = (e) => {
      e.preventDefault();
      this.deps.inputState.jumpHeld = false;
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }

  /**
   * @param {string} id
   * @param {() => void} action
   * @param {number} repeatMs - 0 = single fire
   */
  #bindActionButton(id, action, repeatMs) {
    const btn = this.doc.getElementById(id);
    if (!btn) return;
    let timer = null;
    const down = (e) => {
      e.preventDefault();
      btn.setPointerCapture?.(e.pointerId);
      action();
      if (repeatMs > 0) {
        clearInterval(timer);
        timer = setInterval(action, repeatMs);
      }
    };
    const up = (e) => {
      e.preventDefault();
      clearInterval(timer);
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }

  /** @param {number} fps */
  setFps(fps) {
    const el = this.doc.getElementById('fps');
    if (el) el.textContent = `${fps} fps`;
  }

  /** Remove the boot overlay after the first rendered frame. */
  hideBoot() {
    const el = this.doc.getElementById('boot');
    if (el) el.remove();
  }
}
