# Diagnostic logging — record, export, analyze

Purpose (Jo, 2026-12-18): "record and consume logs from users so we can
figure out what fails or doesn't trigger."

## Privacy model (the short version)

- **Client-only, no server.** There is no analytics endpoint and nothing is
  ever uploaded automatically.
- Events live in a **bounded in-memory ring buffer** (2,000 events) on the
  player's device. They are **not persisted to disk** — reloading the page
  starts a fresh log, so export _before_ reloading when reporting a bug.
- Recording is **on by default locally** (a bug you can't reproduce is a bug
  you can't report), but **export is opt-in per report**: data leaves the
  device only when the player clicks _Download logs_ or _Copy bug-report
  code_. Rationale recorded in `docs/DECISIONS.md` (2026-12-18).
- **Opt-out is real:** Settings → Diagnostics → uncheck "Record diagnostic
  log" stops recording _and clears_ what was held. "Clear log" wipes it
  without disabling.
- **Coarse by construction:** device/browser are buckets (`Android /
  Chrome`), never the raw user-agent; world seed/preset/size/mode are
  logged, never the world name; free-text fields (error messages, stacks)
  pass a redaction helper (emails, URL paths/queries, tokens, home paths,
  IPs, long blobs) before storage. The in-app viewer shows exactly what an
  export would contain.

## For players: reporting a bug

1. Reproduce the problem (don't reload first — the log is memory-only).
2. Either:
   - **Pause menu → "Report bug / export logs"** — downloads
     `voxel-sandbox-log-<session>-<time>.json`, or
   - **Settings → Diagnostics & bug reports → "Copy bug-report code"** —
     copies a single-line `VSLOG1G:…` code (gzip + base64url) you can paste
     into chat. "Download logs" there does the same as the pause button.
3. Send the file/code plus one sentence about what you expected vs. what
   happened. The log already contains device, backend (WebGPU/WebGL),
   world settings, every action attempt and why it did/didn't trigger,
   errors, fps samples, and save/load outcomes.

## For us: consuming a log

```sh
bun run logs:analyze <file.json>     # downloaded export
bun run logs:analyze <file.txt>      # pasted VSLOG1/VSLOG1G code (even inside chat text)
bun run logs:analyze -               # stdin
bun run logs:analyze <file> --json   # machine-readable summary
bun run logs:analyze -- --sample     # synthetic demo (place never triggers)
```

Output: app version/session, device + backend, world(s), save/load counts,
fps median/min/max, **chunk deficit** (v2 logs: samples where rendered
chunks fell short of expected, max/mean missing, worst sample with player
position — the hole-chunk signature, also a `CHUNK DEFICIT` timeline
entry), **per-action attempts → successes with failure-reason
counts and a `NEVER TRIGGERED` flag**, error clusters (deduped with
counts), and a notable-events timeline. Exit codes: 0 ok, 1 invalid log,
2 usage.

Reading the action table: every attempt is logged, including ones the game
silently ignores. Outcomes: `success`, `started` (break crack begun;
completion logs its own `success`, so break attempts = started + success +
failures), `no-target` (raycast missed / out of reach), `occupied`,
`player-overlap`, `out-of-bounds`, `empty-hand`, `not-placeable`,
`no-inventory`, `unbreakable`, `cooldown`, `paused`, `dead`, `wrong-mode`,
`unknown-recipe`, `missing-ingredients`, `not-food`, `full`, `blocked`
(detail says why). The `detail` field carries the input source
(`touch`/`desktop`/`hud`/`held-repeat`/`discrete`/`hud-tap`) and item/block
— e.g. `place no-target (touch block:grass)` ×12 with 0 successes is the
"place button does nothing" signature; `held-repeat` failures after a
success usually mean the player held against a wall.

## Schema v2 (analyzer also reads v1)

Envelope (`src/domain/logging.ts`): `{ schema: "voxel-sandbox-log",
version: 2, appVersion, sessionId (random per load), sessionStartedAt,
exportedAt, eventCount, droppedCount, events[] }`. Each event:
`{ seq, t (ms since session start), kind, … }` with kinds `session-start`,
`renderer-ready`, `world-start`, `action`, `error`, `fps`, `save`, `load`,
`lifecycle`, `note`. `droppedCount > 0` means the ring evicted older
events — the analyzer warns. Validation (`infrastructure/logging/schema.ts`)
is strict on the envelope, lenient per-event (malformed entries skipped and
counted) so one corrupt entry never loses a report.

v2 (world-size wave, 2026-12-19) enriches `fps` samples:
`{ kind: "fps", fps, pos: {x, y, z}, chunksExpected, chunksRendered }` —
player position rounded to whole blocks (in-world coordinates only, still
coarse), and how many chunks the render window should show vs actually
rendered. Deficit = expected − rendered; a sustained deficit while moving
is the hole-chunk bug in numbers. The fields are optional in the type so
v1 exports parse unchanged (analyzer reports `chunks: null` for them), and
malformed v2 extras are stripped per-event rather than losing the sample.
The `VSLOG1:`/`VSLOG1G:` code prefixes are unchanged — they version the
code wrapper, the schema version rides inside the payload.

## Where things live

| Piece                                                      | Path                                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Schema + port                                              | `src/domain/logging.ts`                                                            |
| Ring buffer / EventLog / redaction                         | `src/infrastructure/logging/{ring-buffer,event-log,redact}.ts`                     |
| Export codec (VSLOG1 codes)                                | `src/infrastructure/logging/codec.ts`                                              |
| Analyzer core (pure)                                       | `src/infrastructure/logging/analyze.ts`                                            |
| Browser adapter (UA buckets, error capture, download/copy) | `src/infrastructure/logging/browser.ts`                                            |
| Instrumentation                                            | `src/application/game.ts` (`#log`/`#logAction`), `src/main.tsx`                    |
| UI                                                         | `src/presentation/react/LogPanel.tsx` (Settings), pause button in `GameScreen.tsx` |
| CLI                                                        | `scripts/analyze-logs.ts` (`bun run logs:analyze`)                                 |
| Tests                                                      | `tests/logging.test.ts`, `tests/logging-v2.test.ts`                                |

Known limits / future seams: memory-only (a crash/reload loses the log —
persisting a capped tail to storage behind the same port is the obvious
next step if crash reports matter); no screenshot/world snapshot in the
export; `APP_VERSION` in `browser.ts` is hand-synced with `package.json`.
