import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

import type { Settings, WorldMeta, WorldPreset } from '../../application/ports';
import type { GameMode } from '../../domain/contracts';
import { resetSettings, updateSettings } from '../settings-store';
import { useShell } from './deps';
import { FullscreenButton } from './fullscreen-button';
import { LogPanel } from './LogPanel';
import { mostRecentWorld, pushToast, removeWorldFromSession, setWorlds, upsertWorld } from './stores';
import { ScreenShell } from './ui';
import { WORLD_PRESETS, WORLD_SIZES, createWorldMeta } from './worlds';

/** Load/refresh the world list into the session store. */
export function useLoadWorlds(): void {
  const deps = useShell();
  useEffect(() => {
    setWorlds(deps.session, deps.worlds.listWorlds());
  }, [deps]);
}

// ------------------------------------------------------------------- Title

export function TitleScreen(): ReactNode {
  const deps = useShell();
  useLoadWorlds();
  const worlds = useSelector(deps.session, (s) => s.worlds);
  const recent = mostRecentWorld(worlds);

  return (
    <main className="screen screen--title">
      <div className="title-card">
        <img className="title-logo-img" src="./icons/logo-512.png" alt="" width={128} height={128} />
        <h1 tabIndex={-1}>Voxel Sandbox</h1>
        <p className="title-tagline">Break, build and explore a procedural voxel world.</p>
        {deps.isStubFactory ? (
          <p className="notice" role="note">
            Shell preview: the game engine is not wired into this build yet.
          </p>
        ) : null}
        <nav className="title-menu" aria-label="Main menu">
          {recent ? (
            <a className="btn btn--primary btn--large" href={`#/game/${recent.id}`}>
              Continue — {recent.name}
            </a>
          ) : null}
          <a className={`btn btn--large${recent ? '' : ' btn--primary'}`} href="#/worlds">
            Play
          </a>
          <a className="btn btn--large" href="#/worlds">
            Worlds{worlds.length > 0 ? ` (${worlds.length})` : ''}
          </a>
          <a className="btn btn--large" href="#/settings">
            Settings
          </a>
          <a className="btn btn--large" href="#/help">
            Help
          </a>
          <FullscreenButton onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', 6000)} />
        </nav>
        <p className="title-footnote">Creative by default · Survival is opt-in per world</p>
      </div>
    </main>
  );
}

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

  const refreshRecoveries = async (list: readonly WorldMeta[]): Promise<void> => {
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
    setRecoveries(Object.fromEntries(results.filter((entry) => entry !== null)));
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

  const deleteWorld = async (meta: WorldMeta): Promise<void> => {
    await deps.worlds.deleteWorld(meta.id);
    removeWorldFromSession(deps.session, meta.id);
    setConfirmDeleteId(null);
    pushToast(deps.toasts, `Deleted ${meta.name}`);
  };

  const exportWorld = async (meta: WorldMeta): Promise<void> => {
    try {
      setTransferCode(await deps.worlds.exportWorld(meta));
      pushToast(deps.toasts, `Export code for ${meta.name} is in the box below — copy it somewhere safe.`);
    } catch (error) {
      pushToast(deps.toasts, error instanceof Error ? error.message : 'Export failed.', 'error', 8000);
      await refreshRecoveries(worlds);
    }
  };

  const importWorld = async (): Promise<void> => {
    const meta = await deps.worlds.importWorld(transferCode);
    if (!meta) {
      pushToast(deps.toasts, 'That code is not a valid world export.', 'error');
      return;
    }
    upsertWorld(deps.session, meta);
    setTransferCode('');
    pushToast(deps.toasts, `Imported ${meta.name}`, 'success');
  };

  const exportQuarantined = async (meta: WorldMeta): Promise<void> => {
    const raw = await deps.worlds.exportQuarantinedWorld(meta);
    if (raw === null) {
      pushToast(deps.toasts, 'No quarantined save copy for this world.', 'error');
      return;
    }
    setTransferCode(raw);
    pushToast(deps.toasts, `Quarantined save for ${meta.name} is in the box below — copy it somewhere safe.`);
  };

  const startFresh = async (meta: WorldMeta): Promise<void> => {
    await deps.worlds.startFreshWorld(meta);
    setConfirmFreshId(null);
    await refreshRecoveries(worlds);
    pushToast(deps.toasts, `${meta.name} will start fresh. The quarantined copy is kept until you delete it.`);
  };

  const deleteQuarantined = async (meta: WorldMeta): Promise<void> => {
    await deps.worlds.deleteQuarantinedWorld(meta);
    await refreshRecoveries(worlds);
    pushToast(deps.toasts, `Deleted the quarantined save copy for ${meta.name}.`);
  };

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
            <select value={preset} onChange={(e) => setPreset(e.target.value as WorldPreset)}>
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

// ---------------------------------------------------------------- Settings

function RangeField({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}): ReactNode {
  return (
    <label className="field">
      <span>
        {label}: <output>{format(value)}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function ToggleField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}): ReactNode {
  return (
    <label className="toggle-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/** All Settings fields; reused by the route and the in-game pause overlay. */
export function SettingsPanel(): ReactNode {
  const deps = useShell();
  const settings = useSelector(deps.settings, (s) => s);
  const patch = (partial: Partial<Settings>): void => updateSettings(deps.settings, partial);

  return (
    <div className="settings-panel">
      <section className="panel" aria-labelledby="settings-controls">
        <h2 id="settings-controls">Controls</h2>
        <RangeField
          label="Look sensitivity"
          value={settings.sensitivity}
          min={0.2}
          max={3}
          step={0.05}
          format={(v) => v.toFixed(2)}
          onChange={(v) => patch({ sensitivity: v })}
        />
        <ToggleField label="Invert Y look" checked={settings.invertY} onChange={(v) => patch({ invertY: v })} />
        <ToggleField
          label="Left-handed touch layout (swap joystick/buttons)"
          checked={settings.leftHanded}
          onChange={(v) => patch({ leftHanded: v })}
        />
        <RangeField
          label="Touch button size"
          value={settings.buttonScale}
          min={0.7}
          max={1.5}
          step={0.05}
          format={pct}
          onChange={(v) => patch({ buttonScale: v })}
        />
        <RangeField
          label="Touch button opacity"
          value={settings.buttonOpacity}
          min={0.3}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) => patch({ buttonOpacity: v })}
        />
      </section>

      <section className="panel" aria-labelledby="settings-gameplay">
        <h2 id="settings-gameplay">Gameplay</h2>
        <ToggleField
          label="Keep inventory on death (off = items drop where you died)"
          checked={settings.keepInventory}
          onChange={(v) => patch({ keepInventory: v })}
        />
      </section>

      <section className="panel" aria-labelledby="settings-display">
        <h2 id="settings-display">Display</h2>
        <div className="button-row">
          <FullscreenButton showHint onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', 6000)} />
        </div>
      </section>

      <section className="panel" aria-labelledby="settings-graphics">
        <h2 id="settings-graphics">Graphics</h2>
        <RangeField
          label="Field of view"
          value={settings.fov}
          min={50}
          max={110}
          step={1}
          format={(v) => `${Math.round(v)}°`}
          onChange={(v) => patch({ fov: v })}
        />
        <label className="field">
          <span>Quality</span>
          <select value={settings.quality} onChange={(e) => patch({ quality: e.target.value as Settings['quality'] })}>
            <option value="auto">Auto</option>
            <option value="high">High</option>
            <option value="balanced">Balanced</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label className="field">
          <span>Renderer backend (applies next world load)</span>
          <select value={settings.backend} onChange={(e) => patch({ backend: e.target.value as Settings['backend'] })}>
            <option value="auto">Auto (WebGPU, WebGL fallback)</option>
            <option value="webgpu">WebGPU</option>
            <option value="webgl">WebGL</option>
          </select>
        </label>
        <ToggleField label="Show FPS / debug" checked={settings.showFps} onChange={(v) => patch({ showFps: v })} />
      </section>

      <section className="panel" aria-labelledby="settings-audio">
        <h2 id="settings-audio">Audio</h2>
        <RangeField
          label="Sound effects volume"
          value={settings.sfxVolume}
          min={0}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) => patch({ sfxVolume: v })}
        />
        <RangeField
          label="Music volume"
          value={settings.musicVolume}
          min={0}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) => patch({ musicVolume: v })}
        />
        <ToggleField label="Mute all audio" checked={settings.muted} onChange={(v) => patch({ muted: v })} />
      </section>

      <section className="panel" aria-labelledby="settings-a11y">
        <h2 id="settings-a11y">Accessibility</h2>
        <ToggleField
          label="Reduced motion (less camera/menu movement)"
          checked={settings.reducedMotion}
          onChange={(v) => patch({ reducedMotion: v })}
        />
      </section>

      <LogPanel />

      <div className="button-row">
        <button
          type="button"
          className="btn btn--danger-ghost"
          onClick={() => {
            resetSettings(deps.settings);
            pushToast(deps.toasts, 'Settings reset to defaults');
          }}
        >
          Reset settings
        </button>
      </div>
    </div>
  );
}

export function SettingsScreen(): ReactNode {
  return (
    <ScreenShell title="Settings">
      <SettingsPanel />
    </ScreenShell>
  );
}

// -------------------------------------------------------------------- Help

const DEFAULT_OBJECTIVES: readonly string[] = [
  'Break a block and pick it up',
  'Place blocks to build a shelter',
  'Craft planks, sticks and a pickaxe',
  'Survive the night (survival mode)',
];

export function HelpPanel(): ReactNode {
  const deps = useShell();
  const objectives = useSelector(deps.hud, (s) => s.objectives);
  const shown =
    objectives.length > 0 ? objectives : DEFAULT_OBJECTIVES.map((text) => ({ id: text, text, done: false }));

  return (
    <div className="help-panel">
      <section className="panel" aria-labelledby="help-touch">
        <h2 id="help-touch">Touch controls</h2>
        <ul className="help-list">
          <li>
            <strong>Left thumb</strong> — floating joystick to move
          </li>
          <li>
            <strong>Right thumb drag</strong> — look around
          </li>
          <li>
            <strong>Tap</strong> — place the selected block (anywhere on the game view)
          </li>
          <li>
            <strong>Hold</strong> — break the targeted block (or hold BREAK)
          </li>
          <li>
            <strong>JUMP / BREAK / PLACE</strong> buttons — same actions, big targets
          </li>
          <li>
            <strong>Hotbar</strong> — tap a slot to select; open the Bag to move stacks and reassign slots
          </li>
          <li>
            <strong>Bag</strong> — tap a stack to pick it up, tap a slot to move/merge/swap (All/Half/One in the bar
            above); drag works too. Creative has an <strong>All items</strong> palette with search; survival has{' '}
            <strong>Crafting</strong> with missing ingredients and Craft Max
          </li>
          <li>
            <strong>⛶ button</strong> (top right) — fullscreen on/off
          </li>
        </ul>
      </section>
      <section className="panel" aria-labelledby="help-desktop">
        <h2 id="help-desktop">Desktop controls</h2>
        <ul className="help-list">
          <li>
            <strong>Click the game</strong> — capture the mouse; <strong>Esc</strong> pauses
          </li>
          <li>
            <strong>W A S D</strong> move · <strong>Space</strong> jump · <strong>Shift</strong> sprint / descend
          </li>
          <li>
            <strong>Left click</strong> break · <strong>Right click</strong> place
          </li>
          <li>
            <strong>1–9</strong> select hotbar slot (in the Bag: assign/swap the picked-up stack) · <strong>E</strong>{' '}
            inventory · <strong>F</strong> toggle fly (creative)
          </li>
          <li>
            <strong>In the Bag</strong> — drag stacks, right-click picks up half, Shift+click assigns to the hotbar,
            arrow keys move between slots, Esc cancels a pick-up
          </li>
          <li>
            <strong>Alt+Enter</strong> — toggle fullscreen · <strong>Esc</strong> exits fullscreen / pauses
          </li>
        </ul>
      </section>
      <section className="panel" aria-labelledby="help-objectives">
        <h2 id="help-objectives">Objectives</h2>
        <ul className="help-list">
          {shown.map((objective) => (
            <li key={objective.id}>
              {objective.done ? '✓ ' : '○ '}
              {objective.text}
            </li>
          ))}
        </ul>
        <p>
          Creative mode is the default: fly and build with unlimited blocks. Survival worlds add health, hunger,
          crafting and respawning. The 3D view itself is not screen-reader playable; menus and settings are fully
          keyboard accessible.
        </p>
      </section>
    </div>
  );
}

export function HelpScreen(): ReactNode {
  return (
    <ScreenShell title="Help">
      <HelpPanel />
    </ScreenShell>
  );
}

export function NotFoundScreen(): ReactNode {
  return (
    <ScreenShell title="Not found">
      <p className="notice">That screen does not exist.</p>
      <a className="btn btn--primary" href="#/">
        Back to title
      </a>
    </ScreenShell>
  );
}
