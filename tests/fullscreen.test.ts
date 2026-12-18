import { describe, expect, test, vi } from 'vitest';

import {
  FullscreenController,
  FULLSCREEN_STANDALONE_HINT,
  FULLSCREEN_UNSUPPORTED_HINT,
  fullscreenUnavailableHint,
  installFullscreenShortcut,
  isFullscreenShortcut,
  isFullscreenSupported,
  isStandaloneDisplay,
  type FullscreenDocumentLike,
  type ShortcutEventLike,
} from '../src/presentation/fullscreen';

/** Fake document with the standard Fullscreen API; flips state like a browser. */
class FakeDocument implements FullscreenDocumentLike {
  fullscreenElement: unknown = null;
  fullscreenEnabled: boolean | undefined = true;
  requestResult: Promise<void> | void = undefined;
  exitResult: Promise<void> | void = undefined;
  requestThrows = false;
  exitThrows = false;
  requestedOptions: unknown = undefined;
  readonly #listeners = new Map<string, Set<() => void>>();

  readonly documentElement = {
    requestFullscreen: (options?: { navigationUI?: string }): Promise<void> | void => {
      this.requestedOptions = options;
      if (this.requestThrows) throw new TypeError('not allowed');
      // A rejected request never flips the element; a resolved one does.
      if (this.requestResult instanceof Promise) {
        return this.requestResult.then(() => {
          this.fullscreenElement = this.documentElement;
          this.dispatch('fullscreenchange');
          return undefined;
        });
      }
      this.fullscreenElement = this.documentElement;
      this.dispatch('fullscreenchange');
      return undefined;
    },
  };

  exitFullscreen = (): Promise<void> | void => {
    if (this.exitThrows) throw new TypeError('not allowed');
    if (this.exitResult instanceof Promise) {
      return this.exitResult.then(() => {
        this.fullscreenElement = null;
        this.dispatch('fullscreenchange');
        return undefined;
      });
    }
    this.fullscreenElement = null;
    this.dispatch('fullscreenchange');
    return undefined;
  };

  addEventListener(type: string, listener: () => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.#listeners.get(type)?.delete(listener);
  }

  listenerCount(): number {
    let n = 0;
    for (const set of this.#listeners.values()) n += set.size;
    return n;
  }

  dispatch(type: string): void {
    for (const fn of this.#listeners.get(type) ?? []) fn();
  }

  /** Simulate a browser-driven exit (Esc / swipe) with no app involvement. */
  browserExit(): void {
    this.fullscreenElement = null;
    this.dispatch('fullscreenchange');
  }
}

/** Legacy WebKit-only document (older Safari / iPad). */
class FakeWebkitDocument implements FullscreenDocumentLike {
  webkitFullscreenElement: unknown = null;
  readonly #listeners = new Map<string, Set<() => void>>();

  readonly documentElement = {
    webkitRequestFullscreen: (): void => {
      this.webkitFullscreenElement = this.documentElement;
      this.dispatch('webkitfullscreenchange');
    },
  };

  webkitExitFullscreen = (): void => {
    this.webkitFullscreenElement = null;
    this.dispatch('webkitfullscreenchange');
  };

  addEventListener(type: string, listener: () => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.#listeners.get(type)?.delete(listener);
  }

  dispatch(type: string): void {
    for (const fn of this.#listeners.get(type) ?? []) fn();
  }
}

/** iPhone Safari shape: no element Fullscreen API in either spelling. */
class FakeUnsupportedDocument implements FullscreenDocumentLike {
  readonly documentElement = {};
  addEventListener(): void {}
  removeEventListener(): void {}
}

describe('fullscreen support detection', () => {
  test('standard, webkit, unsupported, disabled, and missing documents', () => {
    expect(isFullscreenSupported(new FakeDocument())).toBe(true);
    expect(isFullscreenSupported(new FakeWebkitDocument())).toBe(true);
    expect(isFullscreenSupported(new FakeUnsupportedDocument())).toBe(false);
    expect(isFullscreenSupported(null)).toBe(false);
    expect(isFullscreenSupported(undefined)).toBe(false);
    const disabled = new FakeDocument();
    disabled.fullscreenEnabled = false;
    expect(isFullscreenSupported(disabled)).toBe(false);
  });

  test('standalone detection drives the unavailable hint', () => {
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: true }) })).toBe(true);
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: false }), navigatorStandalone: true })).toBe(true);
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: false }), navigatorStandalone: false })).toBe(false);
    expect(fullscreenUnavailableHint(true, false)).toBeNull();
    expect(fullscreenUnavailableHint(true, true)).toBeNull();
    expect(fullscreenUnavailableHint(false, false)).toBe(FULLSCREEN_UNSUPPORTED_HINT);
    expect(FULLSCREEN_UNSUPPORTED_HINT).toContain('Add to Home Screen');
    expect(fullscreenUnavailableHint(false, true)).toBe(FULLSCREEN_STANDALONE_HINT);
  });
});

describe('FullscreenController toggle/state', () => {
  test('toggle enters then exits, requesting on the document element', async () => {
    const doc = new FakeDocument();
    const fs = new FullscreenController(doc);
    expect(fs.supported).toBe(true);
    expect(fs.isFullscreen()).toBe(false);

    await expect(fs.toggle()).resolves.toBe('entered');
    expect(fs.isFullscreen()).toBe(true);
    expect(doc.fullscreenElement).toBe(doc.documentElement);
    expect(doc.requestedOptions).toEqual({ navigationUI: 'hide' });

    await expect(fs.toggle()).resolves.toBe('exited');
    expect(fs.isFullscreen()).toBe(false);
    fs.dispose();
  });

  test('enter/exit are idempotent', async () => {
    const fs = new FullscreenController(new FakeDocument());
    await expect(fs.exit()).resolves.toBe('exited');
    await expect(fs.enter()).resolves.toBe('entered');
    await expect(fs.enter()).resolves.toBe('entered');
    fs.dispose();
  });

  test('promise rejection (headless / no activation) is a value, not a throw', async () => {
    const doc = new FakeDocument();
    doc.requestResult = Promise.reject(new TypeError('fullscreen request denied'));
    const fs = new FullscreenController(doc);
    await expect(fs.toggle()).resolves.toBe('rejected');
    expect(fs.isFullscreen()).toBe(false);
    fs.dispose();
  });

  test('synchronous throw from request/exit is also swallowed', async () => {
    const doc = new FakeDocument();
    doc.requestThrows = true;
    const fs = new FullscreenController(doc);
    await expect(fs.enter()).resolves.toBe('rejected');
    doc.requestThrows = false;
    await expect(fs.enter()).resolves.toBe('entered');
    doc.exitThrows = true;
    await expect(fs.exit()).resolves.toBe('rejected');
    expect(fs.isFullscreen()).toBe(true);
    fs.dispose();
  });

  test('unsupported document reports unsupported and never throws', async () => {
    const fs = new FullscreenController(new FakeUnsupportedDocument());
    expect(fs.supported).toBe(false);
    await expect(fs.toggle()).resolves.toBe('unsupported');
    await expect(fs.enter()).resolves.toBe('unsupported');
    await expect(fs.exit()).resolves.toBe('unsupported');
    expect(fs.isFullscreen()).toBe(false);
    fs.dispose();

    const noDoc = new FullscreenController(null);
    expect(noDoc.supported).toBe(false);
    await expect(noDoc.toggle()).resolves.toBe('unsupported');
    noDoc.dispose();
  });

  test('webkit-prefixed API toggles and syncs via webkitfullscreenchange', async () => {
    const fs = new FullscreenController(new FakeWebkitDocument());
    const seen: boolean[] = [];
    fs.subscribe((v) => seen.push(v));
    await expect(fs.toggle()).resolves.toBe('entered');
    expect(fs.isFullscreen()).toBe(true);
    await expect(fs.toggle()).resolves.toBe('exited');
    expect(seen).toEqual([true, false]);
    fs.dispose();
  });

  test('subscribers sync on browser-driven exit; unsubscribe and dispose work', async () => {
    const doc = new FakeDocument();
    const fs = new FullscreenController(doc);
    const seen: boolean[] = [];
    const unsubscribe = fs.subscribe((v) => seen.push(v));
    await fs.enter();
    doc.browserExit(); // Esc: no app call, event only
    expect(seen).toEqual([true, false]);
    expect(fs.isFullscreen()).toBe(false);

    unsubscribe();
    await fs.enter();
    expect(seen).toEqual([true, false]);

    expect(doc.listenerCount()).toBe(2);
    fs.dispose();
    expect(doc.listenerCount()).toBe(0);
    fs.dispose(); // idempotent
  });
});

const ev = (partial: Partial<ShortcutEventLike>): ShortcutEventLike => ({
  preventDefault: () => {},
  ...partial,
});

describe('Alt+Enter shortcut', () => {
  test('predicate: Alt+Enter only, never while typing or repeating', () => {
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true }))).toBe(true);
    expect(isFullscreenShortcut(ev({ code: 'NumpadEnter', altKey: true }))).toBe(true);
    expect(isFullscreenShortcut(ev({ code: 'Enter' }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'KeyF', altKey: true }))).toBe(false); // F = fly
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, ctrlKey: true }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, metaKey: true }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, repeat: true }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, target: { tagName: 'INPUT' } }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, target: { tagName: 'TEXTAREA' } }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, target: { isContentEditable: true } }))).toBe(false);
    expect(isFullscreenShortcut(ev({ code: 'Enter', altKey: true, target: { tagName: 'BUTTON' } }))).toBe(true);
  });

  test('installed listener toggles, prevents default, and uninstalls', async () => {
    const fs = new FullscreenController(new FakeDocument());
    const listeners = new Set<(e: ShortcutEventLike) => void>();
    const target = {
      addEventListener: (_type: string, fn: (e: ShortcutEventLike) => void) => {
        listeners.add(fn);
      },
      removeEventListener: (_type: string, fn: (e: ShortcutEventLike) => void) => {
        listeners.delete(fn);
      },
    };
    const uninstall = installFullscreenShortcut(fs, target);
    const preventDefault = vi.fn<() => void>();
    for (const fn of listeners) fn({ code: 'Enter', altKey: true, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(fs.isFullscreen()).toBe(true));

    uninstall();
    expect(listeners.size).toBe(0);
    fs.dispose();
  });
});
