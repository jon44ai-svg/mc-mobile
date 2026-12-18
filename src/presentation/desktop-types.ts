import type { Settings } from '../application/ports';

export interface DesktopControlsConfig {
  /** Legacy: repeat cadence now owned by the game. Accepted for config compatibility. */
  readonly breakRepeat?: number;
  /** Radians of look per mouse count, before settings.sensitivity. */
  readonly lookSens: number;
}

export type DesktopSettings = Pick<Settings, 'sensitivity' | 'invertY' | 'leftHanded'>;

/** Broad event shape covering keyboard/mouse/wheel; real DOM events satisfy it. */
export interface DesktopEventLike {
  readonly code?: string;
  readonly target?: unknown;
  readonly repeat?: boolean;
  readonly button?: number;
  readonly movementX?: number;
  readonly movementY?: number;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly deltaY?: number;
  readonly deltaMode?: number;
  preventDefault(): void;
}

export interface DesktopEventTarget {
  addEventListener(type: string, listener: (e: DesktopEventLike) => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: (e: DesktopEventLike) => void, options?: EventListenerOptions): void;
}

export interface DesktopLayer extends DesktopEventTarget {
  requestPointerLock(): Promise<void> | void;
}

export interface DesktopDocument extends DesktopEventTarget {
  readonly pointerLockElement: unknown;
  readonly hidden: boolean;
  exitPointerLock?: () => void;
}

export interface DesktopControlsOptions {
  /** Live settings getter; read per event so changes apply immediately. */
  readonly settings?: () => DesktopSettings;
  /** Pause request (pointer-lock exit only; shell owns Escape). Must be idempotent. */
  readonly onPause?: () => void;
  readonly onToggleFly?: () => void;
  readonly onInventory?: () => void;
  /** Injectable document. Default: globalThis.document. */
  readonly document?: DesktopDocument;
  /** Injectable window (blur/pagehide). Default: globalThis. */
  readonly window?: DesktopEventTarget;
  /** Allow drag-look when pointer lock is unavailable/rejected. Default true. */
  readonly dragLookFallback?: boolean;
  /** Clock in ms for silent lock-failure detection. Default: performance.now. */
  readonly now?: () => number;
}

