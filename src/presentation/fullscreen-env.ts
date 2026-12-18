import type { FullscreenDocumentLike } from './fullscreen';

export const FULLSCREEN_UNSUPPORTED_HINT =
  'Fullscreen is not available in this browser. On iPhone/iPad, use Share → Add to Home Screen, then open Voxel Sandbox from the home screen for a full-screen app view.';

export const FULLSCREEN_STANDALONE_HINT =
  'You are already in the installed full-screen app view, so there is nothing extra to toggle.';

export const FULLSCREEN_REJECTED_HINT =
  'The browser blocked fullscreen. Tap the fullscreen button again, or check the browser site settings.';

/** True when this document can put an element into fullscreen at all. */
export function isFullscreenSupported(doc: FullscreenDocumentLike | null | undefined): boolean {
  if (!doc) return false;
  if (doc.fullscreenEnabled === false || doc.webkitFullscreenEnabled === false) return false;
  const el = doc.documentElement;
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}

/**
 * True when running as an installed PWA (already chrome-less/full-screen).
 * Injectable for tests; defaults read the real window/navigator.
 */
export function isStandaloneDisplay(env?: {
  matchMedia?: (query: string) => { matches: boolean };
  navigatorStandalone?: boolean;
}): boolean {
  const matchMedia = env?.matchMedia ?? globalThis.matchMedia?.bind(globalThis);
  if (matchMedia?.('(display-mode: fullscreen)').matches) return true;
  if (matchMedia?.('(display-mode: standalone)').matches) return true;
  const navStandalone =
    env?.navigatorStandalone ?? (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone;
  return navStandalone === true;
}

/** Explanation to show when the toggle cannot work here, else null. */
export function fullscreenUnavailableHint(supported: boolean, standalone: boolean): string | null {
  if (supported) return null;
  return standalone ? FULLSCREEN_STANDALONE_HINT : FULLSCREEN_UNSUPPORTED_HINT;
}

