import { useSelector } from '@tanstack/react-store';
import type { ReactNode } from 'react';

import { RENDER_DISTANCES, type Settings } from '../../application/ports';
import { resetSettings, updateSettings } from '../settings-store';
import { useShell } from './deps';
import { FullscreenButton } from './fullscreen-button';
import { LogPanel } from './LogPanel';
import { PickerField } from './picker-field';
import { RangeField, SegmentedField, ToggleField, formatPercent } from './settings-fields';
import { pushToast } from './stores';
// ---------------------------------------------------------------- Settings
import { ScreenShell } from './ui';

/** All Settings fields; reused by the route and the in-game pause overlay. */
export function SettingsPanel(): ReactNode {
  const deps = useShell();
  const sensitivity = useSelector(deps.settings, (s) => s.sensitivity);
  const invertY = useSelector(deps.settings, (s) => s.invertY);
  const leftHanded = useSelector(deps.settings, (s) => s.leftHanded);
  const buttonScale = useSelector(deps.settings, (s) => s.buttonScale);
  const buttonOpacity = useSelector(deps.settings, (s) => s.buttonOpacity);
  const keepInventory = useSelector(deps.settings, (s) => s.keepInventory);
  const fov = useSelector(deps.settings, (s) => s.fov);
  const quality = useSelector(deps.settings, (s) => s.quality);
  const backend = useSelector(deps.settings, (s) => s.backend);
  const renderDistance = useSelector(deps.settings, (s) => s.renderDistance);
  const showFps = useSelector(deps.settings, (s) => s.showFps);
  const showFpsGraph = useSelector(deps.settings, (s) => s.showFpsGraph);
  const sfxVolume = useSelector(deps.settings, (s) => s.sfxVolume);
  const musicVolume = useSelector(deps.settings, (s) => s.musicVolume);
  const muted = useSelector(deps.settings, (s) => s.muted);
  const reducedMotion = useSelector(deps.settings, (s) => s.reducedMotion);
  const patch = (partial: Partial<Settings>): void => updateSettings(deps.settings, partial);

  return (
    <div className="settings-panel">
      <section className="panel" aria-labelledby="settings-controls">
        <h2 id="settings-controls">Controls</h2>
        <RangeField
          label="Look sensitivity"
          value={sensitivity}
          min={0.2}
          max={3}
          step={0.05}
          format={(v) => v.toFixed(2)}
          onChange={(v) => patch({ sensitivity: v })}
        />
        <ToggleField label="Invert Y look" checked={invertY} onChange={(v) => patch({ invertY: v })} />
        <ToggleField
          label="Left-handed touch layout (swap joystick/buttons)"
          checked={leftHanded}
          onChange={(v) => patch({ leftHanded: v })}
        />
        <RangeField
          label="Touch button size"
          value={buttonScale}
          min={0.7}
          max={1.5}
          step={0.05}
          format={formatPercent}
          onChange={(v) => patch({ buttonScale: v })}
        />
        <RangeField
          label="Touch button opacity"
          value={buttonOpacity}
          min={0.3}
          max={1}
          step={0.05}
          format={formatPercent}
          onChange={(v) => patch({ buttonOpacity: v })}
        />
      </section>

      <section className="panel" aria-labelledby="settings-gameplay">
        <h2 id="settings-gameplay">Gameplay</h2>
        <ToggleField
          label="Keep inventory on death (off = items drop where you died)"
          checked={keepInventory}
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
          value={fov}
          min={50}
          max={110}
          step={1}
          format={(v) => `${Math.round(v)}°`}
          onChange={(v) => patch({ fov: v })}
        />
        <PickerField
          label="Quality"
          value={quality}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'high', label: 'High' },
            { value: 'balanced', label: 'Balanced' },
            { value: 'low', label: 'Low' },
          ]}
          onChange={(v) => patch({ quality: v })}
        />
        <PickerField
          label="Renderer backend (applies next world load)"
          value={backend}
          options={[
            { value: 'auto', label: 'Auto (WebGPU, WebGL fallback)' },
            { value: 'webgpu', label: 'WebGPU' },
            { value: 'webgl', label: 'WebGL' },
          ]}
          onChange={(v) => patch({ backend: v })}
        />
        <SegmentedField
          label="Render distance (blocks, applies next world load)"
          value={renderDistance}
          options={RENDER_DISTANCES.map((blocks) => ({ value: blocks, label: `${blocks} blocks` }))}
          onChange={(v) => patch({ renderDistance: v })}
        />
        <ToggleField label="Show realtime FPS" checked={showFps} onChange={(v) => patch({ showFps: v })} />
        <ToggleField
          label="Show FPS graph (last 60 seconds)"
          checked={showFpsGraph}
          onChange={(v) => patch({ showFpsGraph: v })}
        />
      </section>

      <section className="panel" aria-labelledby="settings-audio">
        <h2 id="settings-audio">Audio</h2>
        <RangeField
          label="Sound effects volume"
          value={sfxVolume}
          min={0}
          max={1}
          step={0.05}
          format={formatPercent}
          onChange={(v) => patch({ sfxVolume: v })}
        />
        <RangeField
          label="Music volume"
          value={musicVolume}
          min={0}
          max={1}
          step={0.05}
          format={formatPercent}
          onChange={(v) => patch({ musicVolume: v })}
        />
        <ToggleField label="Mute all audio" checked={muted} onChange={(v) => patch({ muted: v })} />
      </section>

      <section className="panel" aria-labelledby="settings-a11y">
        <h2 id="settings-a11y">Accessibility</h2>
        <ToggleField
          label="Reduced motion (less camera/menu movement)"
          checked={reducedMotion}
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
