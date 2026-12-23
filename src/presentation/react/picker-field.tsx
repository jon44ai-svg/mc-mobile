import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

export interface PickerOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

/** Close an open picker on outside pointer-down or Escape. */
function useCloseOnOutside(open: boolean, rootRef: RefObject<HTMLDivElement | null>, close: () => void): void {
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (open && rootRef.current !== null && event.target instanceof Node && !rootRef.current.contains(event.target))
        close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (open && event.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, rootRef, close]);
}

function PickerList<T extends string>({
  labelId,
  value,
  options,
  onPick,
}: {
  labelId: string;
  value: T;
  options: readonly PickerOption<T>[];
  onPick: (v: T) => void;
}): ReactNode {
  return (
    <ul className="picker__list" role="listbox" aria-labelledby={labelId}>
      {options.map((option) => (
        <li key={option.value}>
          <button
            type="button"
            role="option"
            aria-selected={option.value === value}
            className={`picker__option${option.value === value ? ' picker__option--selected' : ''}`}
            onClick={() => onPick(option.value)}
          >
            {option.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** In-app dropdown picker replacing the native select element (whose popup
 *  is OS-rendered on Android). Button + listbox, app-styled only. */
export function PickerField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly PickerOption<T>[];
  onChange: (v: T) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const labelId = `picker-${label.replaceAll(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  const selected = options.find((o) => o.value === value);
  useCloseOnOutside(open, rootRef, () => setOpen(false));
  return (
    <div className="field">
      <span id={labelId}>{label}</span>
      <div className="picker" ref={rootRef}>
        <button
          type="button"
          className="picker__button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-labelledby={labelId}
          onClick={() => setOpen((v) => !v)}
        >
          <span>{selected?.label ?? value}</span>
          <span className="picker__chevron" aria-hidden="true">
            ▾
          </span>
        </button>
        {open ? (
          <PickerList
            labelId={labelId}
            value={value}
            options={options}
            onPick={(v) => {
              onChange(v);
              setOpen(false);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
