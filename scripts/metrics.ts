/**
 * Code-quality metrics: reproducible line-based counts for before/after
 * comparison across the code-quality wave.
 *
 * Method (fixed; change only with a baseline note): walk the given roots
 * (default `src`) for `*.ts`/`*.tsx` files, sorted by path. Every metric
 * counts LINES matching its regex (not occurrences), case-sensitive unless
 * marked /i. Regexes match raw text, so comments and strings count too —
 * that is deliberate: the numbers are a stable proxy, not an AST audit.
 * Comment lines are lines whose first non-space token is `//`, `/*`, or
 * `*` (block interiors); trailing comments are not counted.
 *
 * Usage: bun scripts/metrics.ts [--json] [root ...]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { measureAst, type AstCounts } from './metrics-ast';

interface MetricDef {
  readonly name: string;
  readonly pattern: RegExp;
}

const METRICS: readonly MetricDef[] = [
  { name: 'commentLines', pattern: /^\s*(\/\/|\/\*|\*)/ },
  { name: 'thisLines', pattern: /\bthis\b/ },
  { name: 'documentLines', pattern: /document\./ },
  { name: 'domApiLines', pattern: /createElement|appendChild|innerHTML|querySelector|getElementById/ },
  { name: 'factoryLines', pattern: /factory/i },
  { name: 'renderLines', pattern: /render/i },
  { name: 'survivalCreativeLines', pattern: /survival|creative/i },
  { name: 'anyLines', pattern: /\bany\b/ },
  { name: 'asLines', pattern: /\bas\b/ },
  { name: 'optionalChainLines', pattern: /\?\./ },
  { name: 'nullishLines', pattern: /\?\?/ },
  { name: 'optionalMemberLines', pattern: /\w\?:/ },
  { name: 'nonNullAssertLines', pattern: /[\w)\]]!(?!=)/ },
];

const LARGE_FILE_LINES = 150;

function collectFiles(root: string, out: string[]): void {
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
  for (const name of readdirSync(root).sort()) {
    const path = join(root, name);
    if (statSync(path).isDirectory()) collectFiles(path, out);
    else if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(path);
  }
}

interface Report {
  readonly roots: readonly string[];
  readonly files: number;
  readonly totalLines: number;
  readonly counts: Readonly<Record<string, number>>;
  readonly commentPct: number;
  readonly filesOver150: readonly { readonly path: string; readonly lines: number }[];
  readonly ast: AstCounts;
}

function measure(roots: readonly string[]): Report {
  const files: string[] = [];
  for (const root of roots) collectFiles(root, files);
  const counts: Record<string, number> = {};
  for (const metric of METRICS) counts[metric.name] = 0;
  const large: { path: string; lines: number }[] = [];
  let totalLines = 0;
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n');
    // A trailing newline yields a final empty element, not a line.
    const lineCount = lines.length > 0 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
    totalLines += lineCount;
    if (lineCount > LARGE_FILE_LINES) large.push({ path: file, lines: lineCount });
    for (const line of lines) {
      for (const metric of METRICS) {
        if (metric.pattern.test(line)) counts[metric.name] = (counts[metric.name] ?? 0) + 1;
      }
    }
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
  large.sort((a, b) => b.lines - a.lines);
  const commentLines = counts['commentLines'] ?? 0;
  return {
    roots,
    files: files.length,
    totalLines,
    counts,
    commentPct: totalLines === 0 ? 0 : Math.round((commentLines / totalLines) * 1000) / 10,
    filesOver150: large,
    ast: measureAst(files, (path) => readFileSync(path, 'utf8')),
  };
}

function main(): void {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const roots = args.filter((arg) => arg !== '--json');
  const report = measure(roots.length > 0 ? roots : ['src']);
  if (json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`roots: ${report.roots.join(', ')}`);
  console.log(`files: ${report.files}`);
  console.log(`totalLines: ${report.totalLines}`);
  for (const metric of METRICS) {
    const suffix = metric.name === 'commentLines' ? ` (${report.commentPct}%)` : '';
    console.log(`${metric.name}: ${report.counts[metric.name] ?? 0}${suffix}`);
  }
  console.log(`filesOver${LARGE_FILE_LINES}Lines: ${report.filesOver150.length}`);
  for (const file of report.filesOver150.slice(0, 5)) console.log(`  ${file.lines} ${file.path}`);
  const ast = report.ast;
  console.log(
    `numericLiterals: ${ast.numericTotal} (config ${ast.numericInConfig}, legitimate ${ast.numericLegitimate}, magic ${ast.numericMagic})`,
  );
  console.log(`topMagicNumbers: ${ast.topMagicNumbers.map(([v, n]) => `${v}x${n}`).join(' ')}`);
  console.log(`stringLiterals: ${ast.stringTotal} (named ${ast.stringNamed}, other ${ast.stringOther})`);
  console.log(`topRepeatedStrings: ${ast.topRepeatedStrings.map(([v, n]) => `${JSON.stringify(v)}x${n}`).join(' ')}`);
  console.log(
    `classes: ${ast.classes} constructors: ${ast.constructors} parameterProperties: ${ast.parameterProperties}`,
  );
  console.log(
    `fields: publicMutable ${ast.publicMutableFields}, readonly ${ast.readonlyFields}, private ${ast.privateFields}`,
  );
  console.log(`twoPhaseMethods(init/start/setup/boot/begin): ${ast.twoPhaseMethods}`);
  console.log(
    `vagueIdentifiers: ${ast.vagueIdentifiers} (${ast.topVagueIdentifiers.map(([v, n]) => `${v}x${n}`).join(' ')})`,
  );
  console.log(
    `crypticIdentifiers: ${ast.crypticIdentifiers} (${ast.topCrypticIdentifiers.map(([v, n]) => `${v}x${n}`).join(' ')})`,
  );
}

main();
