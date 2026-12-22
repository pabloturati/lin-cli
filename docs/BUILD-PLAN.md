# Build plan: from proof of concept to v1

Started 2026-12-14. Source of truth for scope: `proposal/01-cli-proposal.md` §3 (command set), as narrowed by `DECISIONS.md`.
Research for this phase: `research/11-schema-notes.md`, `12-harness-integration.md`, `13-implementation-notes.md`.

## Ground rules

- Commit early and often. Pablo is the only author: no co-author trailers.
- Every milestone keeps `npx tsc --noEmit` and `npx bun test` green and adds tests against the fake server (`test/mock-linear.ts`).
- Live checks touch only the test issue **MYP-13** (team MYP). No new issues unless a milestone needs one, and then title it "lin test … (safe to delete)".
- Pushed to github.com/pabloturati/lin-cli (public since 2026-12-15). Never push workspace data: run `npx bun bench/leak-check.ts <files>` before pushing any bench data ([bench/README.md](../bench/README.md)).
- Benchmark spend stays on hold.

## Milestones

| # | Milestone | Owner | Status |
|---|---|---|---|
| F | Foundation: cache, retries, global flags, versioned build | lead | done (7faaf1b) |
| R | Research wave: schema, harness integration, OAuth/codegen/api policy | 3 agents | done (research 11–13) |
| M2 | Issue completeness: labels, project, cycle, milestone, estimate, due, parent, relations, `--search`, `--fields`, multi-ref update (`issueBatchUpdate`), `issue start` (+ `--checkout`), `@branch` refs; typed GraphQL via codegen | Opus | done (a7d0eaf) |
| M3 | `lin api` (parsed query policy, destructive-mutation guard) and `lin open` | Opus | done (3fb485d) |
| M4 | Browser login: OAuth PKCE on loopback, refresh with lock, logout with revoke; Linux `secret-tool` | Opus | done (7c07f40) |
| M5 | Harness integration: `lin skill install`, `lin agent hook`, phase plan from hooks; update `skills/linear` with a `lin` section | Opus | done (D5–D10) |
| M6 | Contract and packaging: `schemas/v1`, help-length and primer-size checks, CI workflow, release script, Homebrew formula draft | Sonnet | done (schemas/v1, contract tests, release script, CI; primer-size check in test/cli.test.ts, < 2,200 bytes) |
| M7 | Independent review (security + code), fixes, live end-to-end run on MYP-13, rerun the MCP comparison | Opus | done (reviews cafad19, 72cfe23; fixes 4709000 (security), 1762b55 (code); comparison rerun 5f3576c; live run and comparison 2026-12-15) |

Native agent sessions (mode A) stay out until there is a registered agent app and the webhook spike has run.

Commit hashes were rewritten on 2026-12-15 (see P2); the ones above are the current ones, found by commit subject.

What comes after 0.3.0 is in [ROADMAP.md](ROADMAP.md).

## Post-v1 (2026-12-15)

| # | Milestone | Status |
|---|---|---|
| P1 | Post-review fixes and assignee: `--assignee <user>` on `issue list|create|update` (D13, 0621570); review v1 L14, one line per issue from `issue update` (2d0ac03); L15, command modules load lazily (38ddcf3, merge 7179ae8); the `linear` skill expanded to cover `lin` (9f4e1b8) | done |
| P2 | Publishing and history cleanup: name `lin-cli` (binary `lin`), MIT license (8c87caa), release workflow (fec0424), tap and release docs (6d1949d), public README (c8a1b32), SECURITY and CONTRIBUTING (cc71be4), release prep with keychain service `io.github.pabloturati.lin`, HTML report dropped, proposal marked historical (14624c7); history rewritten twice with git filter-repo, force-pushed, v0.2.0 re-released (tag on 9d7ee7e; package.json 9ff2ff6); repo public (D14–D17) | done |
| P3 | Homebrew formula passes `brew audit --strict` (6a75415); public OAuth app "lin (unofficial)", client id baked into releases, v0.2.1 (c292318; D18, D19) | done |
| P4 | Live experiments against Linear's MCP: `bench/experiments.ts`, `charts.ts`, `leak-check.ts`, `lib/harness.ts`, results in `bench/results/2026-12-15T12-40-55Z-*.json` (d3f0321) | done |

Open after P3: token refresh is tested only against the mock (a real token lasts about 24 h), and logout/revoke has not been run live. The PKCE loopback login was tested live on 2026-12-15 (no client secret, scopes `read,write`, token in the keychain).
