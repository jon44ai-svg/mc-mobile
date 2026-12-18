/**
 * Application ports barrel. The real seams are the renderer, storage,
 * workers and audio adapters; these types are the shell-facing
 * contract. Split by cohesion: settings, hud, game-port.
 */
export * from './ports/game-port';
export * from './ports/hud';
export * from './ports/settings';
