import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_SETTINGS, RENDER_DISTANCES, sanitizeSettings } from '../src/application/ports';
import { createToastsStore, pruneToasts, pushActionToast } from '../src/presentation/react/stores';
import { migrateSettings, serializeSettings } from '../src/presentation/settings-store';
import {
  SKIP_WAITING_MESSAGE,
  SW_UPDATE_RELOAD_FALLBACK_MS,
  applyServiceWorkerUpdate,
  watchForServiceWorkerUpdate,
  type SwContainerPort,
  type SwRegistrationPort,
  type SwWorkerPort,
} from '../src/presentation/sw-update';

/** Fake registration/worker/container: no browser, no real service worker. */
class FakeWorker implements SwWorkerPort {
  state = 'installing';
  readonly messages: string[] = [];
  private readonly listeners = new Set<() => void>();

  postMessage(message: string): void {
    this.messages.push(message);
  }

  addEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  transitionTo(state: string): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

class FakeRegistration implements SwRegistrationPort {
  waiting: SwWorkerPort | null = null;
  installing: SwWorkerPort | null = null;
  private readonly listeners = new Set<() => void>();

  addEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.delete(listener);
  }

  fireUpdateFound(): void {
    for (const listener of this.listeners) listener();
  }
}

class FakeContainer implements SwContainerPort {
  controller: object | null = {};
  private readonly listeners = new Set<() => void>();

  addEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  fireControllerChange(): void {
    for (const listener of this.listeners) listener();
  }
}

describe('watchForServiceWorkerUpdate', () => {
  it('prompts immediately when a worker is already waiting', () => {
    const registration = new FakeRegistration();
    registration.waiting = new FakeWorker();
    const onUpdateAvailable = vi.fn<() => void>();
    watchForServiceWorkerUpdate({ registration, container: new FakeContainer(), onUpdateAvailable });
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
  });

  it('never prompts on first install (no controller yet)', () => {
    const registration = new FakeRegistration();
    registration.waiting = new FakeWorker();
    const container = new FakeContainer();
    container.controller = null;
    const onUpdateAvailable = vi.fn<() => void>();
    watchForServiceWorkerUpdate({ registration, container, onUpdateAvailable });
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it('prompts once when an installing worker reaches installed', () => {
    const registration = new FakeRegistration();
    const worker = new FakeWorker();
    const onUpdateAvailable = vi.fn<() => void>();
    watchForServiceWorkerUpdate({ registration, container: new FakeContainer(), onUpdateAvailable });
    registration.installing = worker;
    registration.fireUpdateFound();
    worker.transitionTo('installed');
    expect(onUpdateAvailable).not.toHaveBeenCalled(); // not waiting yet
    registration.waiting = worker;
    worker.transitionTo('installed');
    worker.transitionTo('installed');
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
  });

  it('disposer stops further prompts', () => {
    const registration = new FakeRegistration();
    const worker = new FakeWorker();
    const onUpdateAvailable = vi.fn<() => void>();
    const dispose = watchForServiceWorkerUpdate({
      registration,
      container: new FakeContainer(),
      onUpdateAvailable,
    });
    registration.installing = worker;
    registration.fireUpdateFound();
    dispose();
    registration.waiting = worker;
    worker.transitionTo('installed');
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });
});

describe('applyServiceWorkerUpdate', () => {
  it('posts SKIP_WAITING and reloads exactly once on controllerchange', () => {
    const registration = new FakeRegistration();
    const worker = new FakeWorker();
    registration.waiting = worker;
    const container = new FakeContainer();
    const reload = vi.fn<() => void>();
    applyServiceWorkerUpdate({ registration, container, reload });
    expect(worker.messages).toEqual([SKIP_WAITING_MESSAGE]);
    expect(reload).not.toHaveBeenCalled(); // never auto-reloads before control changes
    container.fireControllerChange();
    container.fireControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads via the fallback if controllerchange never fires', () => {
    vi.useFakeTimers();
    try {
      const registration = new FakeRegistration();
      registration.waiting = new FakeWorker();
      const reload = vi.fn<() => void>();
      applyServiceWorkerUpdate({ registration, container: new FakeContainer(), reload });
      vi.advanceTimersByTime(SW_UPDATE_RELOAD_FALLBACK_MS);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reloads directly when nothing is waiting (already applied elsewhere)', () => {
    const reload = vi.fn<() => void>();
    applyServiceWorkerUpdate({ registration: new FakeRegistration(), container: new FakeContainer(), reload });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('update prompt toast', () => {
  it('is persistent, carries the action, and de-duplicates', () => {
    const store = createToastsStore();
    const onAction = vi.fn<() => void>();
    pushActionToast(store, 'Update available', { label: 'Reload', onAction });
    pushActionToast(store, 'Update available', { label: 'Reload', onAction });
    pruneToasts(store, Number.MAX_SAFE_INTEGER);
    const toasts = store.get().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.action?.label).toBe('Reload');
    toasts[0]?.action?.onAction();
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe('renderDistance setting', () => {
  it('defaults to 128 and accepts exactly the offered distances', () => {
    expect(DEFAULT_SETTINGS.renderDistance).toBe(128);
    expect(RENDER_DISTANCES).toEqual([64, 96, 128, 192]);
    for (const blocks of RENDER_DISTANCES) {
      expect(sanitizeSettings({ renderDistance: blocks }).renderDistance).toBe(blocks);
    }
  });

  it('falls back to 128 for invalid or legacy payloads', () => {
    expect(sanitizeSettings({}).renderDistance).toBe(128);
    expect(sanitizeSettings({ renderDistance: 100 }).renderDistance).toBe(128);
    expect(sanitizeSettings({ renderDistance: '192' }).renderDistance).toBe(128);
    expect(migrateSettings({ showFps: true }).renderDistance).toBe(128);
  });

  it('round-trips through persistence', () => {
    const chosen = { ...DEFAULT_SETTINGS, renderDistance: 192 as const };
    expect(migrateSettings(JSON.parse(serializeSettings(chosen)) as unknown).renderDistance).toBe(192);
  });
});
