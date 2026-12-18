import { useState, type FormEvent, type ReactNode } from 'react';

import type { WorldMeta, WorldPreset } from '../../application/ports';
import type { GameMode } from '../../domain/contracts';
import { WORLD_PRESETS, WORLD_SIZES, createWorldMeta } from './worlds';

const DEFAULT_WORLD_SIZE = 48;
const SEED_RANGE = 1_000_000;

export function NewWorldForm({
  onCreate,
}: {
  onCreate: (meta: WorldMeta, play: boolean) => void;
}): ReactNode {
  const [name, setName] = useState('');
  const [seed, setSeed] = useState(() => String(Math.floor(Math.random() * SEED_RANGE)));
  const [preset, setPreset] = useState<WorldPreset>('normal');
  const [size, setSize] = useState<number>(DEFAULT_WORLD_SIZE);
  const [mode, setMode] = useState<GameMode>('creative');
  const submit = (play: boolean) => (event: FormEvent) => {
    event.preventDefault();
    onCreate(
      createWorldMeta({ name: name.trim() || 'New World', seed: Number.parseInt(seed, 10), size, preset, mode }),
      play,
    );
    setName('');
  };
  return (
      <section className="panel" aria-labelledby="new-world-heading">
        <h2 id="new-world-heading">New world</h2>
        <form onSubmit={submit(true)}>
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
                onClick={() => setSeed(String(Math.floor(Math.random() * SEED_RANGE)))}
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
            <button type="button" className="btn" onClick={submit(false)}>
              Create only
            </button>
          </div>
        </form>
      </section>

  );
}
