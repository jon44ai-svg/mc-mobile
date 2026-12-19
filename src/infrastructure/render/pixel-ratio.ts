/** Render quality tier; drives the pixel-ratio cap. */
export type Quality = 'auto' | 'high' | 'balanced' | 'low';

/** Lowest pixel ratio the adaptive controller may step down to. */
export const MIN_PIXEL_RATIO = 0.75;

const QUALITY_DPR_CAP: Readonly<Record<Quality, number>> = {
  auto: 2,
  high: 2,
  balanced: 1.5,
  low: 1,
};

/** Initial pixel ratio for a quality tier (adaptive controller refines it). */
export function initialPixelRatio(quality: Quality = 'auto', devicePixelRatio?: number): number {
  const raw = devicePixelRatio ?? (typeof globalThis !== 'undefined' ? globalThis.devicePixelRatio || 1 : 1);
  const dpr = Number.isFinite(raw) && raw > 0 ? raw : 1;
  const cap = QUALITY_DPR_CAP[quality] ?? 2;
  return Math.min(cap, Math.max(Math.min(MIN_PIXEL_RATIO, dpr), Math.min(dpr, cap)));
}
