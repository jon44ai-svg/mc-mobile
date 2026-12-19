/**
 * Page-side service-worker update wiring (the shell half of public/sw.js).
 *
 * The worker deliberately does not skipWaiting on install, so a new version
 * waits instead of stranding an open session with deleted hashed chunks.
 * This module surfaces that waiting worker as an explicit prompt: nothing
 * reloads until the user taps the prompt's action, which posts SKIP_WAITING
 * (the exact string sw.js listens for) and reloads once the new worker
 * controls the page. IndexedDB world saves are never touched here or by the
 * worker's cache cleanup.
 *
 * Browser objects arrive through injected structural ports (presentation
 * must not read navigator/location globals), which also makes the flow
 * testable with a fake registration.
 */

/** Must match SKIP_WAITING_MESSAGE in public/sw.js. */
export const SKIP_WAITING_MESSAGE = 'SKIP_WAITING';

/**
 * If controllerchange never fires after the user's tap (waiting worker died
 * between prompt and tap), reload anyway so the tap is never a dead end; the
 * prompt simply reappears if the old version is still in control.
 */
export const SW_UPDATE_RELOAD_FALLBACK_MS = 3000;

export interface SwWorkerPort {
  readonly state: string;
  postMessage(message: string): void;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

export interface SwRegistrationPort {
  readonly waiting: SwWorkerPort | null;
  readonly installing: SwWorkerPort | null;
  addEventListener(type: 'updatefound', listener: () => void): void;
  removeEventListener(type: 'updatefound', listener: () => void): void;
}

export interface SwContainerPort {
  /** Null on first install: an installed worker then is not an "update". */
  readonly controller: object | null;
  addEventListener(type: 'controllerchange', listener: () => void): void;
  removeEventListener(type: 'controllerchange', listener: () => void): void;
}

export interface SwUpdatePorts {
  readonly registration: SwRegistrationPort;
  readonly container: SwContainerPort;
}

/**
 * Watch for a waiting update worker and report each one exactly once.
 * Returns a disposer removing every listener installed here.
 */
export function watchForServiceWorkerUpdate(
  ports: SwUpdatePorts & { readonly onUpdateAvailable: () => void },
): () => void {
  const { registration, container, onUpdateAvailable } = ports;
  let lastNotified: SwWorkerPort | null = null;
  const tracked = new Map<SwWorkerPort, () => void>();

  const checkWaiting = (): void => {
    const waiting = registration.waiting;
    if (!waiting || !container.controller || waiting === lastNotified) return;
    lastNotified = waiting;
    onUpdateAvailable();
  };

  const trackInstalling = (): void => {
    const installing = registration.installing;
    if (!installing || tracked.has(installing)) return;
    const onStateChange = (): void => {
      if (installing.state === 'installed') checkWaiting();
    };
    tracked.set(installing, onStateChange);
    installing.addEventListener('statechange', onStateChange);
    onStateChange();
  };

  registration.addEventListener('updatefound', trackInstalling);
  trackInstalling();
  checkWaiting();

  return () => {
    registration.removeEventListener('updatefound', trackInstalling);
    for (const [worker, listener] of tracked) worker.removeEventListener('statechange', listener);
    tracked.clear();
  };
}

/**
 * Apply a waiting update at the user's explicit request: ask the waiting
 * worker to skip waiting, then reload exactly once when it takes control
 * (or after the fallback delay). Never call this without a user tap.
 */
export function applyServiceWorkerUpdate(ports: SwUpdatePorts & { readonly reload: () => void }): void {
  const { registration, container, reload } = ports;
  const waiting = registration.waiting;
  if (!waiting) {
    // Already activated (e.g. another tab applied it): a plain reload is
    // exactly what the user asked for.
    reload();
    return;
  }
  let reloaded = false;
  const reloadOnce = (): void => {
    if (reloaded) return;
    reloaded = true;
    container.removeEventListener('controllerchange', reloadOnce);
    clearTimeout(fallback);
    reload();
  };
  const fallback = setTimeout(reloadOnce, SW_UPDATE_RELOAD_FALLBACK_MS);
  // Listen before posting so a fast activation cannot slip past us.
  container.addEventListener('controllerchange', reloadOnce);
  // ServiceWorker.postMessage has no targetOrigin (that is Window's API).
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  waiting.postMessage(SKIP_WAITING_MESSAGE);
}
