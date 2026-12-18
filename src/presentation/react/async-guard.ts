/**
 * Generation guard for shell async handlers.
 *
 * Shell handlers (world export/import/delete, recovery refresh,
 * save-and-quit) race unmounts and each other: a slow completion must
 * not set state / toast / navigate for a screen that moved on, and a
 * stale refresh must not overwrite a newer one. Each `begin()` mints a
 * token and invalidates earlier ones; `invalidate()` (unmount/leave)
 * kills all outstanding tokens. Callers check `isCurrent(token)` after
 * every await before touching UI state.
 */
export class GenerationGuard {
  #generation = 0;

  begin(): number {
    this.#generation += 1;
    return this.#generation;
  }

  invalidate(): void {
    this.#generation += 1;
  }

  isCurrent(token: number): boolean {
    return token === this.#generation;
  }
}

/** Run `fn`, reporting failures to `onError` instead of leaking a rejection. */
export async function runGuarded(
  guard: GenerationGuard,
  fn: (isCurrent: () => boolean) => Promise<void>,
  onError: (error: unknown) => void,
): Promise<void> {
  const token = guard.begin();
  try {
    await fn(() => guard.isCurrent(token));
  } catch (error) {
    if (guard.isCurrent(token)) onError(error);
  }
}
