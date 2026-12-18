# Code disciplines

Jo's rule (2026-12-19): every discipline exists in three layers where
feasible — skill (judgment), git hooks (local gates), oxlint rules
(machine enforcement) — mirrored in CI so a local bypass is not a gate
bypass. This file is only a pointer map; the sources below are canonical
and this file must not duplicate their detail.

## Single sources of truth

| Layer                                    | Source                                                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Judgment (what good looks like, and why) | `software_project_delivery` skill, "Code disciplines" section (Jo's custom skill, outside this repo)                                                                |
| Local gates                              | `.githooks/pre-commit`, `.githooks/pre-push` (enable: `bun run setup:hooks`)                                                                                        |
| Machine rules (error gate)               | `.oxlintrc.json` — run by `bun run lint`                                                                                                                            |
| Machine rules (shrink-only ratchet)      | `.oxlintrc.strict.json` + `lint-ratchet.json` baseline, counted by `scripts/lint-ratchet.ts` — run by `bun run lint:ratchet`, inspected by `bun run lint:strict`    |
| Dead code                                | `knip.json` — run by `bun run knip`                                                                                                                                 |
| Formatting                               | `.oxfmtrc.json` — run by `bun run format:check`                                                                                                                     |
| CI mirror                                | `.github/workflows/ci.yml` (quality/unit/build/e2e jobs), `.github/workflows/pages.yml` (deploy gate = full check), `.github/workflows/release.yml` (check + build) |
| Decisions and justified exceptions       | `docs/DECISIONS.md` (append-only, timestamped)                                                                                                                      |
| Architecture and layer intent            | `docs/ARCHITECTURE.md`                                                                                                                                              |

## The disciplines, briefly

- Strictest TypeScript: no `any`, no `as` casts (`as const` allowed), no
  non-null `!`, no excessive `?`/`?.`/`??` null-escaping; model absence
  explicitly. Machine layer: error rules in `.oxlintrc.json`, with the
  remaining assertion seams counted in the ratchet.
- Files at most 150 lines, tiny functions, few parameters, bounded
  complexity and nesting. Machine layer: `max-lines` is an error with an
  explicit exception list in `.oxlintrc.json`; function size, complexity,
  parameter count and depth are ratchet counts.
- Indicative names; kebab-case file names. Machine layer: filename-case
  is an error (four pre-existing PascalCase component files excepted).
  Oxlint has no naming-convention rule, so identifier naming stays a
  skill/review discipline.
- Constructors: explicit DI, invariants at birth, no side effects or
  two-phase init; functions plus state records by default.
- Config lives in config: no magic numbers/strings outside named
  constants, const objects, unions and registries. Machine layer:
  tuned `no-magic-numbers` ratchet (0/1/-1, indices, defaults and
  `src/config` data tables exempt).
- No globals; DOM only at true seams behind adapters. Machine layer:
  restricted-globals (and `globalThis.*` properties) errors per layer,
  with named seam-file exceptions in `.oxlintrc.json`.
- Layer boundaries: dependencies point inward. Machine layer:
  restricted-imports errors per layer, with named composition/port
  exceptions in `.oxlintrc.json`.
- Explicit state machines over boolean soup; evaluate libraries for fit,
  never add by default.
- SOLID/DRY/YAGNI verified, not asserted; dead code verified with knip.
- Async correctness: no floating promises; type-aware lint is on
  (`options.typeAware` in `.oxlintrc.json`).
- Comments truthful and local (why/invariants); documentation lives in
  docs, not comments.

## Gates

- `bun run setup:hooks` once per clone sets `core.hooksPath=.githooks`
  (`bun install` also tries via the `prepare` script, best-effort).
- Pre-commit: oxfmt check + type-aware oxlint on staged files, knip,
  unit tests related to staged files (full suite when package/config
  files are staged).
- Pre-push: `bun run check` (typecheck, lint, format check, knip, lint
  ratchet, unit tests) plus `bun run build`.
- Ratchet: strict-rule warning counts in `src/` must match
  `lint-ratchet.json` exactly. Improving a count requires lowering the
  baseline in the same change (`bun run lint:ratchet -- --update`);
  growing a count fails. A deliberate baseline increase needs a
  `docs/DECISIONS.md` entry.
- Every lint exception is narrow (named files), justified in
  `docs/DECISIONS.md`, and expected to shrink, never grow silently.
