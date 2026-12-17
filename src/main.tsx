import { RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { createShellDeps, type ShellDeps } from './presentation/react/deps';
import { createShellRouter } from './presentation/react/router';
import { pushToast, setFatal } from './presentation/react/stores';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './presentation/react/shell.css';

/**
 * Shell entry point. The integrator switches index.html's script from
 * main.ts to this file and injects the real GameFactory/world store:
 *
 *   const deps = createShellDeps({ gameFactory: createRealGame, worldStore });
 *   mountShell(deps);
 *
 * Until then the default deps use the stub factory (labelled in the UI).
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

mountShell();
