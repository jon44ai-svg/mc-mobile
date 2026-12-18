import { rgb } from './mob-texture-paint';
import type { FaceCanvas, Rgb } from './mob-texture-paint';

/** Shared face features reused across species painters. */

/** Fur/skin base: fill, blotch, jitter, gentle top-light ramp. */
export function coatBase(canvas: FaceCanvas, base: Rgb, blotch: Rgb, blotchCount = 14): void {
  canvas.fill(base);
  canvas.blotches(blotchCount, blotch, 4);
  canvas.noise();
  canvas.shadeRows(1.06, 0.9);
}

/** Readable eye: white, dark pupil, highlight. (x,y) = top-left. */
function eye(canvas: FaceCanvas, x: number, y: number, w = 5, h = 6): void {
  canvas.rect(x, y, w, h, rgb(0xf8f8f8));
  canvas.rect(x + 1, y + 1, w - 2, h - 2, rgb(0x1a1a22));
  canvas.px(x + 1, y + 1, rgb(0xffffff));
}

/** Symmetric eye pair centred on the face at row y. */
export function eyePair(canvas: FaceCanvas, y: number, spread = 8, w = 5, h = 6): void {
  const mid = canvas.size / 2;
  eye(canvas, mid - spread - Math.floor(w / 2), y, w, h);
  eye(canvas, mid + spread - Math.floor(w / 2), y, w, h);
}
