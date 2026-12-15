# Build plan: from proof of concept to v1

Started 2026-12-14. Source of truth for scope: `proposal/01-cli-proposal.md` §3 (command set), as narrowed by `DECISIONS.md`.
Research for this phase: `research/11-schema-notes.md`, `12-harness-integration.md`, `13-implementation-notes.md`.

## Ground rules

- Commit early and often. Pablo is the only author: no co-author trailers.
- Every milestone keeps `npx tsc --noEmit` and `npx bun test` green and adds tests against the fake server (`test/mock-linear.ts`).
- Live checks touch only the test issue **MYP-13** (team MYP). No new issues unless a milestone needs one, and then title it "lin test … (safe to delete)".
- Nothing is pushed. There is no remote.
- Benchmark spend stays on hold.

## Milestones

| # | Milestone | Owner | Status |
|---|---|---|---|
| F | Foundation: cache, retries, global flags, versioned build | lead | done (d48a8e7) |
| R | Research wave: schema, harness integration, OAuth/codegen/api policy | 3 agents | done (research 11–13) |
| M2 | Issue completeness: labels, project, cycle, milestone, estimate, due, parent, relations, `--search`, `--fields`, multi-ref update (`issueBatchUpdate`), `issue start` (+ `--checkout`), `@branch` refs; typed GraphQL via codegen | Opus | done (M2 merge) |
| M3 | `lin api` (parsed query policy, destructive-mutation guard) and `lin open` | Opus | done (b43f102) |
| M4 | Browser login: OAuth PKCE on loopback, refresh with lock, logout with revoke; Linux `secret-tool` | Opus | done (26ff10f) |
| M5 | Harness integration: `lin skill install`, `lin agent hook`, phase plan from hooks; update `skills/linear` with a `lin` section | Opus | done (D5–D10) |
| M6 | Contract and packaging: `schemas/v1`, help-length and primer-size checks, CI workflow, release script, Homebrew formula draft | Sonnet | done (schemas/v1, contract tests, release script, CI; primer-size check in test/cli.test.ts, < 2,200 bytes) |
| M7 | Independent review (security + code), fixes, live end-to-end run on MYP-13, rerun the MCP comparison | Opus | done (reviews 8da6b62, 9dfb01f; fixes 5d63d3e, 11a64d6; live run and comparison 2026-12-15) |

Native agent sessions (mode A) stay out until there is a registered agent app and the webhook spike has run.
