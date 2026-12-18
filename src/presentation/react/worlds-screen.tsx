import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import type { WorldMeta, WorldPreset } from '../../application/ports';
import type { GameMode } from '../../domain/contracts';
import { GenerationGuard, runGuarded } from './async-guard';
import { useShell } from './deps';
import { pushToast, removeWorldFromSession, upsertWorld } from './stores';
import { useLoadWorlds } from './title-screen';
import { ScreenShell } from './ui';
import { WORLD_PRESETS, WORLD_SIZES, createWorldMeta } from './worlds';

// ------------------------------------------------------------------ Worlds

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function WorldsScreen(): ReactNode {
  const deps = useShell();
  const navigate = useNavigate();
  useLoadWorlds();
  const worlds = useSelector(deps.session, (s) => s.worlds);

  const [name, setName] = useState('');
  const [seed, setSeed] = useState(() => String(Math.floor(Math.random() * 1_000_000)));
  const [preset, setPreset] = useState<WorldPreset>('normal');
  const [size, setSize] = useState<number>(48);
  const [mode, setMode] = useState<GameMode>('creative');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmFreshId, setConfirmFreshId] = useState<string | null>(null);
  const [transferCode, setTransferCode] = useState('');
  // Save-recovery state per world id: present only when the stored save is
  // unloadable (quarantined) or a quarantined copy is being kept.
  const [recoveries, setRecoveries] = useState<
    Record<string, { reason: string; detail: string; hasQuarantine: boolean }>
  >({});

  const guardRef = useRef(new GenerationGuard());
  const recoveryGuardRef = useRef(new GenerationGuard());
  useEffect(() => {
    const guard = guardRef.current;
    const recoveryGuard = recoveryGuardRef.current;
    return () => {
      guard.invalidate();
      recoveryGuard.invalidate();
    };
  }, []);
  const run = (fn: (isCurrent: () => boolean) => Promise<void>): Promise<void> =>
    runGuarded(guardRef.current, fn, (error) =>
      pushToast(deps.toasts, error instanceof Error ? error.message : 'Something went wrong.', 'error', 8000),
    );

  const refreshRecoveries = async (list: readonly WorldMeta[]): Promise<void> => {
    const token = recoveryGuardRef.current.begin();
    const results = await Promise.all(
      list.map(async (meta) => {
        try {
          const { classification, hasQuarantine } = await deps.worlds.inspectWorldSave(meta);
          if (classification.status === 'invalid') {
            return [meta.id, { reason: classification.reason, detail: classification.detail, hasQuarantine }] as const;
          }
          if (hasQuarantine) {
            return [
              meta.id,
              { reason: 'quarantined-copy', detail: 'A quarantined save copy is kept.', hasQuarantine },
            ] as const;
          }
        } catch {
          /* inspection is best-effort; the game also blocks overwriting */
        }
        return null;
      }),
    );
    if (recoveryGuardRef.current.isCurrent(token)) {
      setRecoveries(Object.fromEntries(results.filter((entry) => entry !== null)));
    }
  };

  useEffect(() => {
    void refreshRecoveries(worlds);
    // Re-inspect when the world list identity changes (create/delete/import).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worlds.map((w) => w.id).join(',')]);

  const createWorld = (play: boolean) => (event: FormEvent) => {
    event.preventDefault();
    const meta = createWorldMeta({
      name: name.trim() || 'New World',
      seed: Number.parseInt(seed, 10),
      size,
      preset,
      mode,
    });
    deps.worlds.upsert(meta);
    upsertWorld(deps.session, meta);
    pushToast(deps.toasts, `Created ${meta.name}`, 'success');
    setName('');
    if (play) void navigate({ to: '/game/$worldId', params: { worldId: meta.id } });
  };

  const deleteWorld = (meta: WorldMeta): Promise<void> => run(async (isCurrent) => {
    await deps.worlds.deleteWorld(meta.id);
    if (!isCurrent()) return;
    removeWorldFromSession(deps.session, meta.id);
    setConfirmDeleteId(null);
    pushToast(deps.toasts, `Deleted ${meta.name}`);
  });

  const exportWorld = (meta: WorldMeta): Promise<void> => run(async (isCurrent) => {
    try {
      const code = await deps.worlds.exportWorld(meta);
      if (!isCurrent()) return;
      setTransferCode(code);
      pushToast(deps.toasts, `Export code for ${meta.name} is in the box below — copy it somewhere safe.`);
    } catch (error) {
      pushToast(deps.toasts, error instanceof Error ? error.message : 'Export failed.', 'error', 8000);
      await refreshRecoveries(worlds);
    }
  });

  const importWorld = (): Promise<void> => run(async (isCurrent) => {
    const meta = await deps.worlds.importWorld(transferCode);
    if (!isCurrent()) return;
    if (!meta) {
      pushToast(deps.toasts, 'That code is not a valid world export.', 'error');
      return;
    }
    upsertWorld(deps.session, meta);
    setTransferCode('');
    pushToast(deps.toasts, `Imported ${meta.name}`, 'success');
  });

  const exportQuarantined = (meta: WorldMeta): Promise<void> => run(async (isCurrent) => {
    const raw = await deps.worlds.exportQuarantinedWorld(meta);
    if (!isCurrent()) return;
    if (raw === null) {
      pushToast(deps.toasts, 'No quarantined save copy for this world.', 'error');
      return;
    }
    setTransferCode(raw);
    pushToast(deps.toasts, `Quarantined save for ${meta.name} is in the box below — copy it somewhere safe.`);
  });

  const startFresh = (meta: WorldMeta): Promise<void> => run(async (isCurrent) => {
    await deps.worlds.startFreshWorld(meta);
    if (!isCurrent()) return;
    setConfirmFreshId(null);
    await refreshRecoveries(worlds);
    pushToast(deps.toasts, `${meta.name} will start fresh. The quarantined copy is kept until you delete it.`);
  });

  const deleteQuarantined = (meta: WorldMeta): Promise<void> => run(async (isCurrent) => {
    await deps.worlds.deleteQuarantinedWorld(meta);
    if (!isCurrent()) return;
    await refreshRecoveries(worlds);
    pushToast(deps.toasts, `Deleted the quarantined save copy for ${meta.name}.`);
  });

  return (
    <ScreenShell title="Worlds">
      <section aria-labelledby="world-list-heading">
        <h2 id="world-list-heading" className="visually-hidden">
          Saved worlds
        </h2>
        {worlds.length === 0 ? (
          <p className="notice">No worlds yet — create your first one below.</p>
        ) : (
          <ul className="world-list">
            {worlds.map((meta) => (
              <li key={meta.id} className="world-card">
                <div className="world-card__info">
                  <strong>{meta.name}</strong>
                  <span>
                    {meta.mode} · {meta.preset} · {meta.size}×{meta.size} · seed {meta.seed}
                  </span>
                  <span>Updated {formatDate(meta.updatedAt)}</span>
                </div>
                <div className="world-card__actions">
                  <a className="btn btn--primary" href={`#/game/${meta.id}`} aria-label={`Play ${meta.name}`}>
                    Play
                  </a>
                  <button type="button" className="btn" onClick={() => void exportWorld(meta)}>
                    Export
                  </button>
                  {confirmDeleteId === meta.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn--danger"
                        onClick={() => void deleteWorld(meta)}
                        aria-label={`Confirm delete ${meta.name}`}
                      >
                        Confirm delete
                      </button>
                      <button type="button" className="btn" onClick={() => setConfirmDeleteId(null)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--danger-ghost"
                      onClick={() => setConfirmDeleteId(meta.id)}
                      aria-label={`Delete ${meta.name}`}
                    >
                      Delete
                    </button>
                  )}
                </div>
                {recoveries[meta.id] ? (
                  <div className="notice" role="alert">
                    <p>
                      This world's save could not be loaded ({recoveries[meta.id]?.reason}:{' '}
                      {recoveries[meta.id]?.detail}). It has been quarantined, not overwritten, and saving is paused
                      until you choose:
                    </p>
                    <div className="button-row">
                      <button type="button" className="btn" onClick={() => void exportQuarantined(meta)}>
                        Export quarantined save
                      </button>
                      {confirmFreshId === meta.id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger"
                            onClick={() => void startFresh(meta)}
                            aria-label={`Confirm start fresh for ${meta.name}`}
                          >
                            Confirm start fresh
                          </button>
                          <button type="button" className="btn" onClick={() => setConfirmFreshId(null)}>
                            Keep save
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn" onClick={() => setConfirmFreshId(meta.id)}>
                          Start fresh world
                        </button>
                      )}
                      {recoveries[meta.id]?.hasQuarantine ? (
                        <button
                          type="button"
                          className="btn btn--danger-ghost"
                          onClick={() => void deleteQuarantined(meta)}
                        >
                          Delete quarantined copy
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="new-world-heading">
        <h2 id="new-world-heading">New world</h2>
        <form onSubmit={createWorld(true)}>
          <label className="field">
            <span>Name</span>
            <input
              type="text"
              value={name}
              maxLength={40}
              placeholder="New World"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Seed</span>
            <span className="field__row">
              <input
                type="number"
                inputMode="numeric"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                aria-label="World seed"
              />
              <button
                type="button"
                className="btn"
                onClick={() => setSeed(String(Math.floor(Math.random() * 1_000_000)))}
              >
                Random seed
              </button>
            </span>
          </label>
          <label className="field">
            <span>Preset</span>
            <select value={preset} onChange={(e) => { const v = WORLD_PRESETS.find((presetOption) => presetOption === e.target.value); if (v !== undefined) setPreset(v); }}>
              {WORLD_PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>World size</span>
            <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {WORLD_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s} × {s}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="field">
            <legend>Mode</legend>
            <label className="radio-row">
              <input type="radio" name="mode" checked={mode === 'creative'} onChange={() => setMode('creative')} />
              Creative (default — fly, unlimited blocks)
            </label>
            <label className="radio-row">
              <input type="radio" name="mode" checked={mode === 'survival'} onChange={() => setMode('survival')} />
              Survival (health, hunger, crafting)
            </label>
          </fieldset>
          <div className="button-row">
            <button type="submit" className="btn btn--primary">
              Create &amp; play
            </button>
            <button type="button" className="btn" onClick={createWorld(false)}>
              Create only
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-labelledby="transfer-heading">
        <h2 id="transfer-heading">Export / import</h2>
        <label className="field">
          <span>World code (export fills this in; paste a code here to import)</span>
          <textarea
            rows={4}
            value={transferCode}
            onChange={(e) => setTransferCode(e.target.value)}
            placeholder="Paste a world export code…"
          />
        </label>
        <div className="button-row">
          <button
            type="button"
            className="btn"
            disabled={transferCode.trim().length === 0}
            onClick={() => void importWorld()}
          >
            Import world
          </button>
          {transferCode ? (
            <button type="button" className="btn" onClick={() => setTransferCode('')}>
              Clear
            </button>
          ) : null}
        </div>
      </section>
    </ScreenShell>
  );
}

