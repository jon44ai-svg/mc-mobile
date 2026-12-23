import { useState, type FormEvent, type ReactNode } from 'react';

import type { WorldMeta, WorldPreset } from '../../application/ports';
import type { GameMode } from '../../domain/contracts';
import { PickerField } from './picker-field';
import { SegmentedField } from './settings-fields';
import { WORLD_PRESETS, createWorldMeta } from './worlds';

const SEED_RANGE = 1_000_000;

export function NewWorldForm({ onCreate }: { onCreate: (meta: WorldMeta, play: boolean) => void }): ReactNode {
  const [name, setName] = useState('');
  const [seed, setSeed] = useState(() => String(Math.floor(Math.random() * SEED_RANGE)));
  const [preset, setPreset] = useState<WorldPreset>('normal');
  const [mode, setMode] = useState<GameMode>('creative');
  const submit = (play: boolean) => (event: FormEvent) => {
    event.preventDefault();
    onCreate(
      createWorldMeta({ name: name.trim() || 'New World', seed: Number.parseInt(seed, 10), size: 1024, preset, mode }),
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
        <PickerField
          label="Preset"
          value={preset}
          options={WORLD_PRESETS.map((p) => ({ value: p, label: p }))}
          onChange={setPreset}
        />
        <p className="field__hint">World: 1024 × 96 × 1024 blocks (render distance in Settings).</p>
        <SegmentedField
          label="Mode"
          value={mode}
          options={[
            { value: 'creative', label: 'Creative (default — fly, unlimited blocks)' },
            { value: 'survival', label: 'Survival (health, hunger, crafting)' },
          ]}
          onChange={setMode}
        />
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
