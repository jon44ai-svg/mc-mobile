import type { ActionHooks } from '../domain/contracts';
import type { InputState } from './input-state';

export interface HudDeps {
  readonly blocks: Readonly<Record<number, { readonly ui: string; readonly name: string }>>;
  readonly hotbarIds: readonly number[];
  readonly inputState: InputState;
  readonly actions: ActionHooks;
  readonly breakRepeatMs: number;
  readonly onSelect: (index: number) => void;
}

/**
 * DOM HUD: hotbar selection, on-screen action buttons (jump/break/place) and
 * the FPS readout.
 *
 * Single Responsibility: presentation only. It reports intent through the
 * ActionHooks contract and writes jump state into InputState; it never
 * mutates the world.
 */
export class Hud {
  selected = 0;

  readonly #doc: Document;
  readonly #deps: HudDeps;
  #slots: HTMLElement[] = [];

  constructor(doc: Document, deps: HudDeps) {
    this.#doc = doc;
    this.#deps = deps;
    this.#buildHotbar();
    this.#bindJump();
    this.#bindActionButton('btnBreak', deps.actions.breakBlock, deps.breakRepeatMs);
    this.#bindActionButton('btnPlace', deps.actions.placeBlock, 0);
  }

  #buildHotbar(): void {
    const bar = this.#doc.getElementById('hotbar');
    if (!bar) return;
    bar.innerHTML = '';
    this.#slots = [];
    this.#deps.hotbarIds.forEach((id, i) => {
      const block = this.#deps.blocks[id];
      if (!block) return;
      const slot = this.#doc.createElement('div');
      slot.className = 'slot';
      slot.style.background = block.ui;
      slot.title = block.name;
      slot.setAttribute('role', 'button');
      slot.setAttribute('aria-label', block.name);
      slot.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.select(i);
        this.#deps.onSelect(i);
      });
      bar.appendChild(slot);
      this.#slots.push(slot);
    });
    this.select(0);
  }

  select(i: number): void {
    this.selected = i;
    this.#slots.forEach((el, k) => el.classList.toggle('sel', k === i));
  }

  #bindJump(): void {
    const btn = this.#doc.getElementById('btnJump');
    if (!btn) return;
    const down = (e: PointerEvent): void => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      this.#deps.inputState.jumpHeld = true;
    };
    const up = (e: PointerEvent): void => {
      e.preventDefault();
      this.#deps.inputState.jumpHeld = false;
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }

  /** `repeatMs` of 0 means single fire. */
  #bindActionButton(id: string, action: () => void, repeatMs: number): void {
    const btn = this.#doc.getElementById(id);
    if (!btn) return;
    let timer: number | null = null;
    const down = (e: PointerEvent): void => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      action();
      if (repeatMs > 0) {
        if (timer !== null) window.clearInterval(timer);
        timer = window.setInterval(action, repeatMs);
      }
    };
    const up = (e: PointerEvent): void => {
      e.preventDefault();
      if (timer !== null) window.clearInterval(timer);
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }

  setFps(fps: number): void {
    const el = this.#doc.getElementById('fps');
    if (el) el.textContent = `${fps} fps`;
  }

  /** Remove the boot overlay after the first rendered frame. */
  hideBoot(): void {
    const el = this.#doc.getElementById('boot');
    if (el) el.remove();
  }
}
