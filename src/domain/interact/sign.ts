import { MAX_SIGN_CHARS, type BlockEntities } from '../block-entities';
import { DEFAULT_SIGN_TEXT, ensureSign } from './states';

export { DEFAULT_SIGN_TEXT };

export const MAX_SIGN_LINES = 4;

/**
 * Sanitise sign text from UI input or an edited save: strip control
 * characters (keeping newlines), normalise line endings, trim each
 * line's trailing spaces, collapse blank-line runs, cap at
 * MAX_SIGN_LINES lines and MAX_SIGN_CHARS characters total.
 */
export function sanitizeSignText(raw: string): string {
  if (typeof raw !== 'string') return DEFAULT_SIGN_TEXT;
  const cleaned = Array.from(raw.replace(/\r\n?/g, '\n'))
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return ch === '\n' || ch === '\t' || (code >= 0x20 && code !== 0x7f);
    })
    .join('');
  const lines = cleaned.split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
  const kept: string[] = [];
  for (const line of lines) {
    if (line === '' && (kept.length === 0 || kept[kept.length - 1] === '')) continue;
    kept.push(line);
    if (kept.length >= MAX_SIGN_LINES) break;
  }
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
  return Array.from(kept.join('\n')).slice(0, MAX_SIGN_CHARS).join('').replace(/\n+$/g, '');
}

/** Store sanitised text on a sign; returns what was actually stored. */
export function setSignText(entities: BlockEntities, x: number, y: number, z: number, text: string): string {
  const state = ensureSign(entities, x, y, z);
  state.text = sanitizeSignText(text);
  return state.text;
}

/** Sign text at a position, DEFAULT_SIGN_TEXT when none/wrong kind. */
export function getSignText(entities: BlockEntities, x: number, y: number, z: number): string {
  const state = entities.get(x, y, z);
  return state?.kind === 'sign' ? state.text : DEFAULT_SIGN_TEXT;
}
