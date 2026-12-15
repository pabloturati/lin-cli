# Decisions log

| # | Date | Decision | Notes |
|---|---|---|---|
| D1 | 2026-12-12 | **Lead the pitch and demo with the agent session feature**: a local coding-agent run (Claude Code, Codex, …) shows up in Linear as an agent session with live plan/activities. | Recommended by the product review (docs/review/02). Technical review (docs/review/01) flags a blocker: as designed it works for one admin on one machine (re-install replaces app credentials; agent apps expect webhooks). Investigation in docs/research/10-agent-session-feasibility.md. |

## D2 (2026-12-14): build a small proof of concept first

- **Scope:** a few commands to prove the idea (issue list/view/create/update/comment, team, agent start/plan/end, skill, auth with an API key). Not the full v1.
- **No hosting:** agent runs use comment mode (one comment edited in place). Native agent sessions wait until we know whether they need a webhook endpoint.
- **Benchmark spend on hold.** The trace file is built in, so we can measure later.
- **Testing:** a fake Linear server for automated tests; a test issue in Pablo's workspace for the live check.
- **Deviations from the proposal, on purpose, for speed:** `node:util` parseArgs instead of Stricli; hand-written GraphQL types instead of codegen; Bun installed as a dev dependency (Homebrew was blocked by an Xcode update).
- **Keychain encoding:** values are stored as `v1:` + hex, because `security -w` prints non-ASCII secrets as hex and would make reads ambiguous.

## D3 (2026-12-15): typed GraphQL via codegen; Linear's aliased mutations are all or nothing

- **Codegen replaces the hand-written types** (D2 deviation undone), as research 13 §2 recommends: `@graphql-codegen/client-preset` in string mode, output committed in `src/gql/`, `npm run codegen` after editing a document. `client.request` still takes plain strings.
- **`--fields`** switches `@include` variables in static documents, so Linear resolves only what was asked. Scalars are always selected (no cost) and filtered client-side.
- **Live finding (MYP-13):** when one aliased mutation in a request fails validation (bad id, self-relation), Linear answers `data: null` with the error's `path` and applies **none** of the request, including aliases that ran before it. So multi-team batches and relations are effectively atomic per request; exit 8 `partial_failure` covers the remaining case (a payload with `success: false` next to a successful one).

