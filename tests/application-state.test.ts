import { describe, expect, it } from 'vitest';

import { createGameRng } from '../src/application/state/rng-streams';
import { SaveMachine } from '../src/application/state/save-machine';
import { SessionMachine } from '../src/application/state/session';
import { TransientActions } from '../src/application/state/transient-actions';

function playing(): SessionMachine {
  const session = new SessionMachine();
  session.send({ type: 'start' });
  session.send({ type: 'load-settled', dead: false });
  return session;
}

function dead(): SessionMachine {
  const session = playing();
  session.send({ type: 'die' });
  return session;
}

describe('SessionMachine', () => {
  it('walks title -> loading -> playing', () => {
    const session = new SessionMachine();
    expect(session.kind).toBe('title');
    expect(session.send({ type: 'pause' })).toBe(false);
    expect(session.send({ type: 'start' })).toBe(true);
    expect(session.kind).toBe('loading');
    expect(session.send({ type: 'start' })).toBe(false);
    expect(session.send({ type: 'load-settled', dead: false })).toBe(true);
    expect(session.isPlaying).toBe(true);
  });

  it('restores a dead save straight into dead, never playing', () => {
    const session = new SessionMachine();
    session.send({ type: 'start' });
    session.send({ type: 'load-settled', dead: true });
    expect(session.isDead).toBe(true);
    expect(session.isPlaying).toBe(false);
  });

  it('rejects pause over death and resume while dead', () => {
    const session = dead();
    expect(session.send({ type: 'pause' })).toBe(false);
    expect(session.send({ type: 'resume' })).toBe(false);
    expect(session.kind).toBe('dead');
    expect(session.isPaused).toBe(false);
  });

  it('respawn only from dead, and lands in playing (never stuck paused/dead)', () => {
    expect(playing().send({ type: 'respawn' })).toBe(false);
    const paused = playing();
    paused.send({ type: 'pause' });
    expect(paused.send({ type: 'respawn' })).toBe(false);
    const session = dead();
    expect(session.send({ type: 'respawn' })).toBe(true);
    expect(session.kind).toBe('playing');
    expect(session.isDead).toBe(false);
    expect(session.isPaused).toBe(false);
  });

  it('pause/resume only between playing and paused', () => {
    const session = playing();
    expect(session.send({ type: 'resume' })).toBe(false);
    expect(session.send({ type: 'pause' })).toBe(true);
    expect(session.send({ type: 'pause' })).toBe(false);
    expect(session.send({ type: 'die' })).toBe(false);
    expect(session.send({ type: 'resume' })).toBe(true);
    expect(session.isPlaying).toBe(true);
  });

  it('rejects pause/resume/die/respawn while loading', () => {
    const session = new SessionMachine();
    session.send({ type: 'start' });
    for (const event of [{ type: 'pause' }, { type: 'resume' }, { type: 'die' }, { type: 'respawn' }] as const) {
      expect(session.send(event)).toBe(false);
    }
    expect(session.kind).toBe('loading');
  });

  it('device-lost is terminal and remembers prior death', () => {
    const session = dead();
    expect(session.send({ type: 'device-lost' })).toBe(true);
    expect(session.isDeviceLost).toBe(true);
    expect(session.isDead).toBe(true);
    expect(session.isPaused).toBe(true);
    expect(session.send({ type: 'resume' })).toBe(false);
    expect(session.send({ type: 'respawn' })).toBe(false);
  });

  it('dispose is reachable from anywhere and terminal', () => {
    const session = playing();
    expect(session.send({ type: 'dispose' })).toBe(true);
    expect(session.send({ type: 'dispose' })).toBe(false);
    expect(session.send({ type: 'start' })).toBe(false);
    expect(session.isDisposed).toBe(true);
  });
});

describe('SaveMachine load-settled gate', () => {
  it('rejects every save while loading (the overwrite regression)', () => {
    const save = new SaveMachine();
    expect(save.beginSave()).toEqual({ kind: 'nothing-to-save' });
    save.beginLoad();
    expect(save.beginSave()).toEqual({ kind: 'rejected', state: 'loading' });
    expect(save.beginSave().kind).toBe('rejected');
    save.settleLoad(false);
    expect(save.beginSave().kind).toBe('started');
  });

  it('blocked (quarantined) rejects saves for the whole session', () => {
    const save = new SaveMachine();
    save.beginLoad();
    save.settleLoad(true);
    expect(save.isBlocked).toBe(true);
    expect(save.beginSave()).toEqual({ kind: 'rejected', state: 'blocked' });
  });

  it('generation increments per attempt and stale completions are ignored', () => {
    const save = new SaveMachine();
    save.beginLoad();
    save.settleLoad(false);
    const first = save.beginSave();
    const second = save.beginSave();
    if (first.kind !== 'started' || second.kind !== 'started') throw new Error('expected started');
    expect(second.generation).toBe(first.generation + 1);
    expect(save.completeSave(first.generation, true, 0)).toBe(false);
    expect(save.state).toBe('saving');
    expect(save.completeSave(second.generation, true, 0)).toBe(true);
    expect(save.state).toBe('idle');
  });

  it('failure lands in error, retry is allowed, dirty survives failure', () => {
    const save = new SaveMachine();
    save.beginLoad();
    save.settleLoad(false);
    save.markDirty();
    const attempt = save.beginSave();
    if (attempt.kind !== 'started') throw new Error('expected started');
    save.completeSave(attempt.generation, false, save.dirtySeq);
    expect(save.hasFailed).toBe(true);
    expect(save.isDirty).toBe(true);
    expect(save.beginSave().kind).toBe('started');
  });

  it('edits during a write stay dirty after it succeeds', () => {
    const save = new SaveMachine();
    save.beginLoad();
    save.settleLoad(false);
    save.markDirty();
    const atSnapshot = save.dirtySeq;
    const attempt = save.beginSave();
    if (attempt.kind !== 'started') throw new Error('expected started');
    save.markDirty();
    save.completeSave(attempt.generation, true, atSnapshot);
    expect(save.isDirty).toBe(true);
  });
});

describe('TransientActions', () => {
  it('clear() drops held sources, bow draw and crack together (death)', () => {
    const actions = new TransientActions();
    actions.setBreakHeld('hud', true);
    actions.setPlaceHeld('touch', true);
    actions.startBowDraw(1000);
    actions.setCrack({ x: 1, y: 2, z: 3, blockId: 4, progress: 0.5 });
    actions.clear();
    expect(actions.isBreakHeld).toBe(false);
    expect(actions.isPlaceHeld).toBe(false);
    expect(actions.bowDrawStart).toBeNull();
    expect(actions.crack).toBeNull();
    expect(actions.takeBowDrawStart()).toBeNull();
  });

  it('releasing the last break source clears crack; discrete tap hold does not', () => {
    const actions = new TransientActions();
    actions.setBreakHeld('hud', true);
    actions.setCrack({ x: 0, y: 0, z: 0, blockId: 1, progress: 0.2 });
    actions.holdBreak('tap');
    actions.releaseBreak('tap');
    expect(actions.crack).not.toBeNull();
    actions.setBreakHeld('hud', false);
    expect(actions.crack).toBeNull();
  });
});

describe('createGameRng', () => {
  it('derives named streams from the world seed, deterministically', () => {
    const a = createGameRng(42);
    const b = createGameRng(42);
    expect(a.world.next()).toBe(b.world.next());
    expect(a.combat.next()).toBe(b.combat.next());
    expect(a.mobs.next()).toBe(b.mobs.next());
    expect(createGameRng(43).world.next()).not.toBe(createGameRng(42).world.next());
  });
});

import { gameModePolicy } from '../src/application/state/game-mode';

describe('gameModePolicy', () => {
  it('survival capabilities', () => {
    const policy = gameModePolicy('survival');
    expect(policy.hasStarterKit).toBe(true);
    expect(policy.canFly).toBe(false);
    expect(policy.canCraft).toBe(true);
    expect(policy.takesDamage).toBe(true);
    expect(policy.breaksInstantly).toBe(false);
  });

  it('creative capabilities are the complement where rules differ', () => {
    const policy = gameModePolicy('creative');
    expect(policy.hasCreativePalette).toBe(true);
    expect(policy.canFly).toBe(true);
    expect(policy.canCraft).toBe(false);
    expect(policy.takesDamage).toBe(false);
    expect(policy.hasInfiniteHotbarCounts).toBe(true);
    expect(Object.isFrozen(policy)).toBe(true);
  });
});
