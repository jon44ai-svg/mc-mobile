import { RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { createWorldStore } from './infrastructure/storage/world-store';
import { createShellDeps, type ShellDeps } from './presentation/react/deps';
import { createShellRouter } from './presentation/react/router';
import { pushToast, setFatal } from './presentation/react/stores';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './presentation/react/shell.css';

/**
 * Shell entry point: React shell on TanStack Redact/Router/Store with the
 * real imperative Game injected behind GamePort and IndexedDB-backed
 * world storage (localStorage/memory fallback).
 * No StrictMode: Redact renders synchronously and does not double-invoke
 * effects, so StrictMode would only diverge dev (real React) from prod.
 */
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

  // Runtime errors surface as a dismissible toast + fatal overlay state,
  // not a dead page. (Boot-time errors before mount use #fatal in index.html.)
  window.addEventListener('error', (event) => {
    const message = event.error instanceof Error ? event.error.message : String(event.message);
    pushToast(deps.toasts, message, 'error', 8000);
    setFatal(deps.session, message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    const message = event.reason instanceof Error ? event.reason.message : String(event.reason);
    pushToast(deps.toasts, message, 'error', 8000);
  });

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

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err: unknown) => {
      console.warn('service worker registration failed', err);
    });
  });
}
