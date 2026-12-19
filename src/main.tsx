import { RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { ERROR_TOAST_DEDUPE_MS, ERROR_TOAST_DURATION_MS } from './config/config';
import { clearDebugHook } from './config/debug-hook';
import { installGlobalErrorLogging, sessionStartEvent } from './infrastructure/logging/browser';
import { createWorldStore } from './infrastructure/storage/world-store';
import { installFullscreenShortcut, sharedFullscreen } from './presentation/fullscreen';
import { createShellDeps, type ShellDeps } from './presentation/react/deps';
import { createShellRouter } from './presentation/react/router';
import { pushActionToast, pushToast } from './presentation/react/stores';
import { applyServiceWorkerUpdate, watchForServiceWorkerUpdate } from './presentation/sw-update';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './presentation/react/shell.css';

/**
 * Shell entry point: React shell on TanStack Redact/Router/Store with the
 * real imperative Game injected behind GamePort and IndexedDB-backed
 * world storage (localStorage/memory fallback).
 * No StrictMode: Redact renders synchronously and does not double-invoke
 * effects, so StrictMode would only diverge dev (real React) from prod.
 * Returns a disposer removing every listener/subscription installed here.
 */
function applyReducedMotion(on: boolean): void {
  document.documentElement.classList.toggle('reduced-motion', on);
}

export function mountShell(deps: ShellDeps = createShellDeps()): () => void {
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    const fatal = document.getElementById('fatal');
    const msg = fatal?.querySelector('.msg');
    if (fatal && msg) {
      fatal.hidden = false;
      msg.textContent = 'Missing #root element';
    }
    return () => undefined;
  }

  const listeners = new AbortController();
  const { signal } = listeners;

  // Runtime errors toast (de-duplicated), never the fatal overlay, which is
  // reserved for startup failure. Identical errors collapse per 10s.
  const recentErrors = new Map<string, number>();
  const reportRuntimeError = (message: string): void => {
    const now = Date.now();
    if (now - (recentErrors.get(message) ?? 0) < ERROR_TOAST_DEDUPE_MS) return;
    recentErrors.set(message, now);
    pushToast(deps.toasts, message, 'error', ERROR_TOAST_DURATION_MS);
  };
  window.addEventListener(
    'error',
    (event) => reportRuntimeError(event.error instanceof Error ? event.error.message : String(event.message)),
    { signal },
  );
  window.addEventListener(
    'unhandledrejection',
    (event) => reportRuntimeError(event.reason instanceof Error ? event.reason.message : String(event.reason)),
    { signal },
  );

  // Diagnostics: local ring buffer only; export is explicit (Settings).
  deps.log.record(sessionStartEvent());
  const stopErrorLogging = installGlobalErrorLogging(deps.log);

  applyReducedMotion(deps.settings.get().reducedMotion);
  const unsubscribeSettings = deps.settings.subscribe((next) => applyReducedMotion(next.reducedMotion));

  const root = createRoot(rootEl);
  root.render(<RouterProvider router={createShellRouter(deps)} />);

  return () => {
    listeners.abort();
    stopErrorLogging();
    unsubscribeSettings.unsubscribe();
    if (window.__voxel) clearDebugHook(window.__voxel, window);
    root.unmount();
  };
}

const worldStore = createWorldStore();
const shellDeps = createShellDeps({
  // Lazy game chunk: shell/title load without Three.js; game loads on Play.
  gameFactory: async (args) => {
    const { createRealGame } = await import('./application/game');
    return createRealGame(worldStore)(args);
  },
  worldStore,
});
mountShell(shellDeps);

// Alt+Enter fullscreen toggle, live on title/settings/game alike.
installFullscreenShortcut(sharedFullscreen());

// Single-file build (scripts/build-single-file.ts) has no sibling sw.js.
// A waiting update only ever surfaces as a tap-to-reload prompt: the page
// never auto-reloads, and applying it touches Cache Storage only — saved
// worlds in IndexedDB are untouched.
if ('serviceWorker' in navigator && import.meta.env.PROD && import.meta.env.VITE_SINGLE_FILE !== '1') {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((registration) => {
        const ports = { registration, container: navigator.serviceWorker };
        return watchForServiceWorkerUpdate({
          ...ports,
          onUpdateAvailable: () =>
            pushActionToast(shellDeps.toasts, 'Update available — your saved worlds stay as they are.', {
              label: 'Reload',
              onAction: () => applyServiceWorkerUpdate({ ...ports, reload: () => window.location.reload() }),
            }),
        });
      })
      .catch((err: unknown) => {
        console.warn('service worker registration failed', err);
      });
  });
}
