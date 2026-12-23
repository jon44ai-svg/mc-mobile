import type { ReactNode } from 'react';

export function RangeField({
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

/** App-styled switch replacing the native checkbox glyph. */
export function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  ariaLabel: string;
}): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className={`toggle-switch${checked ? ' toggle-switch--on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-switch__knob" aria-hidden="true" />
    </button>
  );
}

export function ToggleField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}): ReactNode {
  return (
    <div className="toggle-row">
      <ToggleSwitch checked={checked} onChange={onChange} ariaLabel={label} />
      <span>{label}</span>
    </div>
  );
}

export const formatPercent = (v: number): string => `${Math.round(v * 100)}%`;

export interface SegmentedOption<T extends string | number> {
  readonly value: T;
  readonly label: string;
}

/** Single-choice segmented control; the selected segment is aria-pressed. */
export function SegmentedField<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (v: T) => void;
}): ReactNode {
  const labelId = `segmented-${label.replaceAll(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  return (
    <div className="field">
      <span id={labelId}>{label}</span>
      <div className="segmented" role="group" aria-labelledby={labelId}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className={`segmented__option${option.value === value ? ' segmented__option--selected' : ''}`}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
