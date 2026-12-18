import { SWIM } from '../config/swim';
import { clamp01 } from '../domain/swim';

/**
 * Underwater tint + air-bubbles HUD as a plain DOM overlay, kept out
 * of the React HUD (health stream owns hud-builder/game-hud-widgets).
 * Coordinator wiring: `new SwimOverlay(gameScreenEl, document)`, mount inside `.game-screen` (canvas z0, touch
 * z1, hud z2 — tint sits at z1 with pointer-events none, bubbles z3),
 * then call update() per frame with player.swim.underwaterFactor and
 * airFraction(player.swim) (null air = creative, bubbles hidden).
 */

export interface OverlayElementLike {
  style: { cssText: string };
  textContent: string;
  remove(): void;
}

export interface OverlayParentLike<E extends OverlayElementLike = OverlayElementLike> {
  appendChild(child: E): unknown;
}

export interface OverlayDocumentLike<E extends OverlayElementLike = OverlayElementLike> {
  createElement(tagName: string): E;
}

const TINT_BASE_CSS =
  'position:absolute;inset:0;z-index:1;pointer-events:none;transition:background-color 120ms linear;';
const BUBBLES_CSS =
  'position:absolute;left:50%;transform:translateX(-50%);' +
  'bottom:calc(104px + env(safe-area-inset-bottom, 0px));z-index:3;pointer-events:none;' +
  'font-size:15px;letter-spacing:3px;color:#bfe6ff;text-shadow:0 1px 2px rgba(0,20,40,0.8);';

/** Bubble glyphs for an air fraction: full circles remain, hollow spent. */
export function airBubbleGlyphs(airFractionValue: number): string {
  const remaining = Math.ceil(clamp01(airFractionValue) * SWIM.airBubbleCount);
  return '●'.repeat(remaining) + '○'.repeat(SWIM.airBubbleCount - remaining);
}

export class SwimOverlay<E extends OverlayElementLike = OverlayElementLike> {
  readonly #tint: E;
  readonly #bubbles: E;
  #lastGlyphs = '';

  constructor(parent: OverlayParentLike<E>, doc: OverlayDocumentLike<E>) {
    this.#tint = doc.createElement('div');
    this.#tint.style.cssText = TINT_BASE_CSS + 'background-color:rgba(0,0,0,0);';
    this.#bubbles = doc.createElement('div');
    this.#bubbles.style.cssText = BUBBLES_CSS + 'display:none;';
    parent.appendChild(this.#tint);
    parent.appendChild(this.#bubbles);
  }

  /** factor: smoothed submersion 0..1. air: 0..1, or null to hide bubbles. */
  update(underwaterFactor: number, air: number | null): void {
    const alpha = clamp01(underwaterFactor) * SWIM.underwaterTintMaxAlpha;
    this.#tint.style.cssText = TINT_BASE_CSS + `background-color:rgba(${SWIM.underwaterTintRgb}, ${alpha.toFixed(3)});`;
    const showBubbles = air !== null && air < 1;
    if (!showBubbles) {
      if (this.#lastGlyphs !== '') {
        this.#bubbles.style.cssText = BUBBLES_CSS + 'display:none;';
        this.#lastGlyphs = '';
      }
      return;
    }
    const glyphs = airBubbleGlyphs(air);
    if (glyphs !== this.#lastGlyphs) {
      this.#bubbles.textContent = glyphs;
      this.#bubbles.style.cssText = BUBBLES_CSS + 'display:block;';
      this.#lastGlyphs = glyphs;
    }
  }

  dispose(): void {
    this.#tint.remove();
    this.#bubbles.remove();
  }
}
