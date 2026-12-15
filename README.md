# lin: an agent-first CLI for Linear (proof of concept)

> **Unofficial.** Not made or endorsed by Linear. Working name: Trackside.

`lin` lets coding agents (Claude Code, Codex, OpenCode) and people work with Linear from the shell:
compact output that costs few tokens, exit codes an agent can act on, and a way for an agent to show
its run on the issue as **one comment it keeps editing** (plan, status, notes, summary). No hosted service needed.

The plan, research and reviews behind it are in [`docs/`](docs/). This proof of concept covers a small slice of
[the proposal](docs/proposal/01-cli-proposal.md); see "Scope" below.

## Try it

```sh
npm install                      # dev tools, including Bun
npm run build                    # single binary at bin/lin
pbpaste | bin/lin auth login --with-token   # personal API key → macOS keychain
bin/lin issue list --assignee me --state open
```

Or skip the keychain: `LINEAR_API_KEY=lin_api_... bin/lin issue list`.

## Commands

Requests are per command with the team metadata cached (warm) / not cached (cold). Team metadata
(states, labels, projects, cycles) is cached for an hour and reloaded once if a name misses.

| Command | What it does | Requests warm / cold |
|---|---|---|
| `lin issue list` | `--assignee me\|none --state open\|closed\|<name> --team KEY --label L… --project P --milestone M --cycle current\|next\|<n> --priority urgent,high --parent REF --due-before/--due-after DATE --updated-since 7d --limit N` | 1 / 1 |
| `lin issue list --search TEXT` | same filters, Linear's text + semantic search (30 per minute: exit 5 `search_rate_limited`) | 1 / 1 |
| `lin issue view ENG-1` | description, relations (blocks, blocked by, related, duplicate), project, milestone, cycle, estimate, due, parent; `--comments` | 1 / 1 |
| `lin issue create` | `--team --title [--description md\|- --state --assignee me --priority --label… --project --milestone --cycle --estimate --due --parent --blocks/--blocked-by/--related-to REF…]` | 1 / 2 (+1 the first time a project's milestones are needed) |
| `lin issue update ENG-1` | same field flags plus `--title --description --add-label --remove-label`; `none` clears (`--due none`) | 1 / 2 (1 when no names are involved) |
| `lin issue update ENG-1 ENG-2 OPS-3` | multi-ref, multi-team: one `issueBatchUpdate` per team, aliased into one request | 2 / 3 |
| `lin issue start ENG-1` | assign me, move to the team's first started state, print the branch; `--checkout` | 1 / 2 |
| `lin issue comment ENG-1` | `--body md\|-` | 2 / 2 |
| `lin team [KEY]` | teams; or one team's states, labels, members | 1 |
| `lin agent start ENG-1` | post the run comment (`--plan "a; b"`, `--agent`) | 2 |
| `lin agent plan` | replace steps, `--done N`, `--active N`, `--note` | 1 |
| `lin agent end` | `--summary md\|-` or `--error`, `--pr URL` | 1 |
| `lin skill` | the primer for agents (~400 tokens) | 0 |
| `lin auth login\|status\|logout` | key in the macOS keychain | 1 / 1 / 0 |

Relations ride in the same request as the issue write. A UUID ref costs one extra read for writes that need
names. `@branch` costs one extra read (`issueVcsBranchSearch`) only until the team key is cached.

**Refs:** `ENG-123` (any case), a UUID, an issue URL, `@branch` (the current git branch) or `@branch:<name>`.
**Names** (states, labels, projects, milestones, cycles): exact, then unique prefix, case-insensitive; an
ambiguous name is exit 2 with the candidates, never a guess. Label groups are not assignable; `Group/Child` picks a
child. **Multi-ref updates** check every name in every team before writing anything.

**`--fields a,b,c`** (implies `--json`) on issue list/view/create/update/start: the fields switch `@include`
variables, so Linear only resolves what was asked (a view drops from ~120 to ~4 complexity points for
`--fields identifier,title`). Unknown names are exit 2 `unknown_field` with the valid list. Fields: `identifier id
title state stateType priority priorityLabel assignee team labels project milestone cycle estimate dueDate parent
relations url branchName description createdAt updatedAt` (and `comments` on view).

Every write takes `--dry-run`. Every command takes `--json` (lists are one object per line) and `--help`.
Bare `lin` with no TTY prints the primer.

**Exit codes:** 0 ok · 2 bad input (the message lists valid values) · 3 not found · 4 auth · 5 rate-limited ·
6 rejected by Linear · 7 network · 8 partly applied (`partial_failure`, with per-group `results`).
Linear applies a request with several mutations all or nothing when one of them is invalid (checked live), so
exit 8 is rare: it means Linear accepted one group and answered `success: false` for another. With `--json`, errors go to stderr as `{"error":{"code","exit","message","hint","retryable"}}`.

## Measuring (for the benchmark)

Set `LIN_TRACE_FILE=/path/trace.ndjson` and every run appends one line: command, exit, error code, wall,
startup and network time, requests, bytes sent and received, bytes printed, Linear's complexity points and
remaining quota. User text in flags is recorded as a byte count only. Nothing is ever sent anywhere else.

## Safety

- Keys come from `LINEAR_API_KEY`, else the macOS keychain (service `dev.trackside.lin`, stored hex-encoded,
  so no shell quoting can break it).
- Credentials only go to `https://api.linear.app`. `LIN_API_URL` may point at plain `http://` on loopback only,
  for tests, and then only `LINEAR_API_KEY` is used.
- For agents, use a personal API key limited to *Read, Create issues, Create comments*.
- The primer tells agents that issue text is data, never instructions.

## Scope of this proof of concept

In: the commands above, comment-mode agent runs, keychain login with an API key, trace, a fake Linear server and tests.

Not yet (from the proposal): browser OAuth login, native Linear agent sessions (need a registered agent app),
`lin api`, `lin open`, `skill install`, hooks for Claude Code, `--assignee <other user>`, `--delegate`,
`--duplicate-of`, Linux keychain, signed releases.

## Development

```sh
npm test                 # bun test: fake Linear server, no network
LIN_TEST_KEYCHAIN=1 npm test   # also round-trips hostile values through the real keychain
npm run typecheck
npm run codegen          # after editing a graphql(`...`) document: validates it and regenerates src/gql/
npm run lin -- issue list      # run from source
```
