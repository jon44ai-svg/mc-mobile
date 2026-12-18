/**
 * Session FSM: invalid transitions return false, state unchanged, so
 * paused-over-dead / resume-while-dead are unrepresentable. Pointer
 * lock and fullscreen live in presentation, not here.
 */
export type SessionState =
  | { readonly kind: 'title' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'playing' }
  | { readonly kind: 'paused' }
  | { readonly kind: 'dead' }
  /** Terminal until reload; remembers whether death preceded it. */
  | { readonly kind: 'device-lost'; readonly wasDead: boolean }
  | { readonly kind: 'disposed' };

export type SessionEvent =
  | { readonly type: 'start' }
  /** Save load settled (applied, fresh, or blocked); play may begin. */
  | { readonly type: 'load-settled'; readonly dead: boolean }
  | { readonly type: 'pause' }
  | { readonly type: 'resume' }
  | { readonly type: 'die' }
  | { readonly type: 'respawn' }
  | { readonly type: 'device-lost' }
  | { readonly type: 'dispose' };

function transition(state: SessionState, event: SessionEvent): SessionState | null {
  if (event.type === 'dispose') {
    return state.kind === 'disposed' ? null : { kind: 'disposed' };
  }
  switch (state.kind) {
    case 'title':
      return event.type === 'start' ? { kind: 'loading' } : null;
    case 'loading':
      if (event.type === 'load-settled') return event.dead ? { kind: 'dead' } : { kind: 'playing' };
      if (event.type === 'device-lost') return { kind: 'device-lost', wasDead: false };
      return null;
    case 'playing':
      if (event.type === 'pause') return { kind: 'paused' };
      if (event.type === 'die') return { kind: 'dead' };
      if (event.type === 'device-lost') return { kind: 'device-lost', wasDead: false };
      return null;
    case 'paused':
      // Pause is only reachable from playing, so resume can never
      // resurrect a dead player or unpause over the death screen.
      if (event.type === 'resume') return { kind: 'playing' };
      if (event.type === 'device-lost') return { kind: 'device-lost', wasDead: false };
      return null;
    case 'dead':
      // No pause over death; respawn is the only way back to playing,
      // so a respawn can never leave a stale paused flag behind.
      if (event.type === 'respawn') return { kind: 'playing' };
      if (event.type === 'device-lost') return { kind: 'device-lost', wasDead: true };
      return null;
    case 'device-lost':
    case 'disposed':
      return null;
  }
}

export class SessionMachine {
  #state: SessionState = { kind: 'title' };

  get state(): SessionState {
    return this.#state;
  }

  get kind(): SessionState['kind'] {
    return this.#state.kind;
  }

  /** True once start() has been accepted (loading or beyond). */
  get hasStarted(): boolean {
    return this.#state.kind !== 'title';
  }

  get isPlaying(): boolean {
    return this.#state.kind === 'playing';
  }

  /** HUD pause overlay: an explicit pause, or the fatal device loss. */
  get isPaused(): boolean {
    return this.#state.kind === 'paused' || this.#state.kind === 'device-lost';
  }

  get isDead(): boolean {
    return this.#state.kind === 'dead' || (this.#state.kind === 'device-lost' && this.#state.wasDead);
  }

  get isDeviceLost(): boolean {
    return this.#state.kind === 'device-lost';
  }

  get isDisposed(): boolean {
    return this.#state.kind === 'disposed';
  }

  /** Apply an event; false = invalid transition, state unchanged. */
  send(event: SessionEvent): boolean {
    const next = transition(this.#state, event);
    if (next === null) return false;
    this.#state = next;
    return true;
  }
}
