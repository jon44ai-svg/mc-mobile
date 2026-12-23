import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Jon's rule: no native/default UI components — every control is
// app-styled (custom picker, switch, segmented, slider). Guard the
// source so a native element cannot creep back in.
const reactDir = join(process.cwd(), 'src/presentation/react');
const sources = readdirSync(reactDir)
  .filter((name) => name.endsWith('.tsx'))
  .map((name) => ({ name, text: readFileSync(join(reactDir, name), 'utf8') }));
const shellCss = readFileSync(join(reactDir, 'shell.css'), 'utf8');

describe('no native UI elements', () => {
  it.each([
    ['<select', /<select[\s>]/],
    ['checkbox input', /type="checkbox"/],
    ['radio input', /type="radio"/],
    ['file input', /type="file"/],
    ['date/time/color input', /type="(date|time|datetime-local|color)"/],
    ['native dialog', /<dialog[\s>]/],
    ['confirm/alert/prompt', /\b(window\.)?(confirm|alert|prompt)\s*\(/],
  ])('no %s in react sources', (_label, pattern) => {
    const offenders = sources.filter((s) => pattern.test(s.text)).map((s) => s.name);
    expect(offenders).toEqual([]);
  });

  it('range slider is fully custom-styled (webkit + moz)', () => {
    expect(shellCss).toContain('::-webkit-slider-thumb');
    expect(shellCss).toContain('::-webkit-slider-runnable-track');
    expect(shellCss).toContain('::-moz-range-thumb');
    expect(shellCss).toContain('::-moz-range-track');
  });

  it('declares dark color-scheme and suppresses native search clear button', () => {
    expect(shellCss).toContain('color-scheme: dark');
    expect(shellCss).toContain('::-webkit-search-cancel-button');
    expect(shellCss).toContain('overscroll-behavior: none');
  });
});
