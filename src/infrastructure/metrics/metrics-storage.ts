/**
 * Storage seam for persisted metrics (last-session binding). The
 * application layer depends on this minimal localStorage-shaped port;
 * the browser global is touched only here.
 */

export interface MetricsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Browser localStorage behind the port, or null when blocked. */
export function browserMetricsStorage(): MetricsStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
