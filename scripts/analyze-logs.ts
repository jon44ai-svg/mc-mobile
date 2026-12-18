/**
 * Consume a user-exported diagnostic log (see docs/LOGGING.md).
 *
 * Usage:
 *   bun run logs:analyze <file.json|file.txt>   downloaded export or pasted code
 *   bun run logs:analyze -                      read from stdin
 *   bun run logs:analyze -- --sample            synthetic demo session
 *   bun run logs:analyze <file> --json          machine-readable summary
 *
 * Exit codes: 0 ok, 1 unreadable/invalid log, 2 usage error.
 */
import { readFileSync } from 'node:fs';

import { formatSummary, summarizeLog } from '../src/infrastructure/logging/analyze';
import { parseLogText } from '../src/infrastructure/logging/codec';
import { buildSampleLogExport } from '../src/infrastructure/logging/sample';

async function main(argv: string[]): Promise<number> {
  const json = argv.includes('--json');
  const args = argv.filter((a) => a !== '--json');

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.error('usage: bun run logs:analyze <file|-> [--json]   |   bun run logs:analyze -- --sample [--json]');
    return args.length === 0 ? 2 : 0;
  }

  let parsed;
  if (args[0] === '--sample') {
    parsed = { log: buildSampleLogExport(), skippedEvents: 0 };
  } else {
    const path = args[0] as string;
    let text: string;
    try {
      text = path === '-' ? readFileSync(0, 'utf8') : readFileSync(path, 'utf8');
    } catch (err) {
      console.error(`cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
    try {
      parsed = await parseLogText(text);
    } catch (err) {
      console.error(`invalid log: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
  }

  const summary = summarizeLog(parsed.log);
  if (json) {
    console.log(JSON.stringify({ ...summary, skippedEvents: parsed.skippedEvents }, null, 2));
  } else {
    console.log(formatSummary(summary));
    if (parsed.skippedEvents > 0) {
      console.log(`\n(note: ${parsed.skippedEvents} malformed event(s) were skipped during validation)`);
    }
  }
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
