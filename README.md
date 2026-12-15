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

| Command | What it does | Requests |
|---|---|---|
| `lin issue list` | `--assignee me\|none --state open\|closed\|<name> --team KEY --limit N` | 1 |
| `lin issue view ENG-1` | description, `--comments` | 1 |
| `lin issue create` | `--team --title [--description md\|- --state --assignee me --priority]` | 2 |
| `lin issue update ENG-1` | `--state --assignee --priority --title --description` | 1, or 2 with names |
| `lin issue comment ENG-1` | `--body md\|-` | 2 |
| `lin team [KEY]` | teams; or one team's states, labels, members | 1 |
| `lin api '<graphql>'\|-` | raw GraphQL: `--var k=v`, `--vars-json`, `--operation`; read-only unless `--allow-mutation` | 1 |
| `lin open ENG-1` | Linear desktop app (macOS), else browser; `--web`, `--print`; no TTY prints the URL | 0 warm, 1 cold |
| `lin agent start ENG-1` | post the run comment (`--plan "a; b"`, `--agent`) | 2 |
| `lin agent plan` | replace steps, `--done N`, `--active N`, `--note` | 1 |
| `lin agent end` | `--summary md\|-` or `--error`, `--pr URL` | 1 |
| `lin skill` | the primer for agents (~350 tokens) | 0 |
| `lin auth login\|status\|logout` | key in the macOS keychain | 1 / 1 / 0 |

Every write takes `--dry-run`. Every command takes `--json` (lists are one object per line) and `--help`.
Bare `lin` with no TTY prints the primer.

**Exit codes:** 0 ok · 2 bad input (the message lists valid values) · 3 not found · 4 auth · 5 rate-limited ·
6 rejected by Linear · 7 network. With `--json`, errors go to stderr as `{"error":{"code","exit","message","hint","retryable"}}`.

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
- `lin api` parses the document before sending it (aliases and fragments can't hide a field). Queries run;
  mutations need `--allow-mutation` (else exit 2 `mutation_not_allowed`); subscriptions and unpicked
  multi-operation documents are refused. A mutation field not on the reviewed allowlist (generated from
  `schema/linear.graphql` by `npm run gen:policy`: `*Create|Update|Upsert` minus workspace, credential and
  access settings) counts as destructive and runs only after a person types the operation name at an
  interactive terminal. With no terminal, as in an agent's shell, it exits 4 `confirmation_required`.
  No flag skips this. It guards against accidents; the API key's scopes are the real limit.
- `lin open` never opens a window without a terminal; it prints the URL instead.

## Scope of this proof of concept

In: the commands above, comment-mode agent runs, keychain login with an API key, trace, a fake Linear server and tests.

Not yet (from the proposal): browser OAuth login, native Linear agent sessions (need a registered agent app),
`issue start`, `skill install`, hooks for Claude Code, multi-issue updates, labels and
projects, generated GraphQL types, Linux keychain, signed releases.

## Development

```sh
npm test                 # bun test: fake Linear server, no network
LIN_TEST_KEYCHAIN=1 npm test   # also round-trips hostile values through the real keychain
npm run typecheck
npm run gen:policy       # after updating schema/linear.graphql: regenerate the lin api allowlist
npm run lin -- issue list      # run from source
```
