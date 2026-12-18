import { RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { installGlobalErrorLogging, sessionStartEvent } from './infrastructure/logging/browser';
import { createWorldStore } from './infrastructure/storage/world-store';
import { installFullscreenShortcut, sharedFullscreen } from './presentation/fullscreen';
import { createShellDeps, type ShellDeps } from './presentation/react/deps';
import { createShellRouter } from './presentation/react/router';
import { pushToast } from './presentation/react/stores';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './presentation/react/shell.css';

/**
 * Shell entry point: React shell on TanStack Redact/Router/Store with the
 * real imperative Game injected behind GamePort and IndexedDB-backed
 * world storage (localStorage/memory fallback).
 * No StrictMode: Redact renders synchronously and does not double-invoke
 * effects, so StrictMode would only diverge dev (real React) from prod.
 */
function applyReducedMotion(on: boolean): void {
  document.documentElement.classList.toggle('reduced-motion', on);
}

export function mountShell(deps: ShellDeps = createShellDeps()): void {
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    const fatal = document.getElementById('fatal');
    const msg = fatal?.querySelector('.msg');
    if (fatal && msg) {
      fatal.hidden = false;
      msg.textContent = 'Missing #root element';
    }
    return;
  }

  // Runtime errors surface as a dismissible, de-duplicated toast only —
  // never the fatal overlay (that is reserved for startup failure, set by
  // GameScreen / the #fatal boot path). Repeated identical errors (e.g. a
  // GPU device complaining per frame) collapse into one toast per 10s.
  const recentErrors = new Map<string, number>();
  const reportRuntimeError = (message: string): void => {
    const now = Date.now();
    const last = recentErrors.get(message) ?? 0;
    if (now - last < 10_000) return;
    recentErrors.set(message, now);
    pushToast(deps.toasts, message, 'error', 8000);
  };
  window.addEventListener('error', (event) => {
    reportRuntimeError(event.error instanceof Error ? event.error.message : String(event.message));
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportRuntimeError(event.reason instanceof Error ? event.reason.message : String(event.reason));
  });

  // Diagnostics: local ring buffer only; nothing leaves the device
  // unless the user explicitly exports (Settings → Diagnostics).
  deps.log.record(sessionStartEvent());
  installGlobalErrorLogging(deps.log);

  applyReducedMotion(deps.settings.get().reducedMotion);
  deps.settings.subscribe((next) => applyReducedMotion(next.reducedMotion));

  const router = createShellRouter(deps);
  createRoot(rootEl).render(<RouterProvider router={router} />);
}

const worldStore = createWorldStore();
mountShell(
  createShellDeps({
    // Lazy game chunk: shell/title load without Three.js; game loads on Play.
    gameFactory: async (args) => {
      const { createRealGame } = await import('./application/game');
      return createRealGame(worldStore)(args);
    },
    worldStore,
  }),
);

// Alt+Enter fullscreen toggle, live on title/settings/game alike.
installFullscreenShortcut(sharedFullscreen());

// Single-file build (scripts/build-single-file.ts) has no sibling sw.js.
if ('serviceWorker' in navigator && import.meta.env.PROD && import.meta.env.VITE_SINGLE_FILE !== '1') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err: unknown) => {
      console.warn('service worker registration failed', err);
    });
  });
}
