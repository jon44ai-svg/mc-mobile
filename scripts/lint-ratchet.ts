/**
 * Shrink-only ratchet for the strict lint rules in .oxlintrc.strict.json.
 *
 * Runs oxlint (type-aware, via the base config) over src/ and compares
 * per-rule warning counts against lint-ratchet.json. The gate fails when
 * any count grows, when a rule appears that has no baseline entry, when
 * oxlint reports an error, or when a count shrinks without the baseline
 * being lowered in the same change (so headroom can never be re-spent).
 *
 * Usage:
 *   bun run lint:ratchet            check counts against the baseline
 *   bun run lint:ratchet -- --update  lower the baseline to current counts
 *                                     (refuses if any count grew)
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, 'lint-ratchet.json');
const OXLINT_BIN = join(ROOT, 'node_modules', '.bin', 'oxlint');

interface Baseline {
  readonly scope: string;
  readonly counts: Readonly<Record<string, number>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCounts(value: unknown, source: string): Record<string, number> {
  if (!isRecord(value)) throw new Error(`${source}: expected an object of rule counts`);
  const counts: Record<string, number> = {};
  for (const [rule, count] of Object.entries(value)) {
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      throw new Error(`${source}: count for ${rule} must be a non-negative integer`);
    }
    counts[rule] = count;
  }
  return counts;
}

function readBaseline(): Baseline {
  const parsed: unknown = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  if (!isRecord(parsed) || typeof parsed['scope'] !== 'string') {
    throw new Error('lint-ratchet.json: expected { scope, counts }');
  }
  return { scope: parsed['scope'], counts: parseCounts(parsed['counts'], 'lint-ratchet.json') };
}

interface LintOutcome {
  readonly counts: Record<string, number>;
  readonly errors: readonly string[];
}

function runStrictLint(): LintOutcome {
  const result = spawnSync(OXLINT_BIN, ['-c', '.oxlintrc.strict.json', '-f', 'json', 'src'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  const parsed: unknown = JSON.parse(result.stdout);
  if (!isRecord(parsed) || !Array.isArray(parsed['diagnostics'])) {
    throw new Error(`oxlint strict run produced no diagnostics JSON (exit ${result.status}): ${result.stderr}`);
  }
  const counts: Record<string, number> = {};
  const errors: string[] = [];
  for (const diagnostic of parsed['diagnostics']) {
    if (!isRecord(diagnostic) || typeof diagnostic['code'] !== 'string') continue;
    if (diagnostic['severity'] === 'error') {
      errors.push(`${diagnostic['code']} in ${String(diagnostic['filename'])}: ${String(diagnostic['message'])}`);
    } else {
      counts[diagnostic['code']] = (counts[diagnostic['code']] ?? 0) + 1;
    }
  }
  return { counts, errors };
}

function main(argv: readonly string[]): number {
  const update = argv.includes('--update');
  const baseline = readBaseline();
  const { counts, errors } = runStrictLint();

  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
  const rules = [...new Set([...Object.keys(baseline.counts), ...Object.keys(counts)])].sort();
  const grew: string[] = [];
  const shrank: string[] = [];
  console.log('lint ratchet (src/, .oxlintrc.strict.json): rule baseline -> current');
  for (const rule of rules) {
    const before = baseline.counts[rule];
    const now = counts[rule] ?? 0;
    if (before === undefined) {
      grew.push(`${rule}: no baseline entry, now ${now} (new strict rule? add a baseline entry deliberately)`);
      console.log(`  ${rule}: (none) -> ${now}  NEW`);
    } else if (now > before) {
      grew.push(`${rule}: ${before} -> ${now}`);
      console.log(`  ${rule}: ${before} -> ${now}  GREW`);
    } else if (now < before) {
      shrank.push(`${rule}: ${before} -> ${now}`);
      console.log(`  ${rule}: ${before} -> ${now}  shrank`);
    } else {
      console.log(`  ${rule}: ${before} -> ${now}`);
    }
  }

  if (errors.length > 0) {
    console.error(`\nlint ratchet: oxlint reported ${errors.length} error(s); fix them before ratcheting:`);
    for (const error of errors.slice(0, 20)) console.error(`  ${error}`);
    return 1;
  }
  if (grew.length > 0) {
    console.error('\nlint ratchet FAILED: strict-rule counts grew (baseline can only shrink):');
    for (const line of grew) console.error(`  ${line}`);
    console.error('Fix the new violations, or record a deliberate baseline change in docs/DECISIONS.md.');
    return 1;
  }
  if (update) {
    const lowered: Record<string, number> = {};
    for (const rule of rules) lowered[rule] = counts[rule] ?? 0;
    writeFileSync(BASELINE_PATH, `${JSON.stringify({ scope: baseline.scope, counts: lowered }, null, 2)}\n`);
    console.log(
      shrank.length > 0
        ? `\nlint ratchet: baseline lowered (${shrank.length} rule(s)); commit lint-ratchet.json with the fix.`
        : '\nlint ratchet: baseline already matches current counts.',
    );
    return 0;
  }
  if (shrank.length > 0) {
    console.error('\nlint ratchet FAILED: counts shrank but the baseline was not lowered:');
    for (const line of shrank) console.error(`  ${line}`);
    console.error('Run `bun run lint:ratchet -- --update` and commit lint-ratchet.json with the fix.');
    return 1;
  }
  console.log('\nlint ratchet: counts match the baseline (shrink-only).');
  return 0;
}

process.exitCode = main(process.argv.slice(2));
