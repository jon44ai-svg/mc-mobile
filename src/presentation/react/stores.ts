/**
 * Shell store slices (TanStack Store). Factories, not singletons, so
 * tests get isolated state; deps.ts creates the one app instance.
 * Components select narrow slices with useSelector — never the whole
 * store. This barrel keeps the historical import path; each slice
 * lives in its own module (session/hud/toast).
 */
export * from './hud-store';
export * from './session-store';
export * from './toast-store';
