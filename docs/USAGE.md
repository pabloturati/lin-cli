# Using `lin`: the full reference

The [README](../README.md) has the short version. This page has every command, the rules for references and names,
retries, exit codes, the agent hooks, the trace and the machine-readable contract. Logging in and the safety model
are in [AUTH.md](AUTH.md). Every command also takes `--help` (at most 40 lines, examples first).

## Demo

Output shape below comes from the project's test suite against a fake Linear server (names and ids are sample data).

```console
$ lin issue list --assignee me --state open
ENG-2  Todo  Medium  test  Crash on save  updated 2026-12-02
ENG-1  In Progress  Medium  test  Fix login loop  updated 2026-12-01
OPS-4  Todo  Medium  test  Rotate keys  updated 2026-11-30
(3)

$ lin issue view ENG-1
ENG-1  Fix login loop
state: In Progress (started)   priority: Medium   assignee: test
team: ENG   labels: Bug
branch: test/eng-1
url: https://linear.app/test/issue/ENG-1
created 2026-12-01   updated 2026-12-01

--- description ---
  Description of Fix login loop

$ lin issue update ENG-2 --state "In Progress"
ENG-2  In Progress  Medium  test  Crash on save  updated 2026-12-02

$ lin agent start ENG-1 --plan "Reproduce; Fix; Add test"
ENG-1: 0/3 steps done · https://linear.app/test/comment/398812fe-4bb7-4185-b135-54a615d7072b

$ lin issue view ENG-999     # exit code 3
error[not_found]: Entity not found: Issue
```

## Commands

Requests are per command with the team metadata cached (warm) / not cached (cold). Team metadata
(states, labels, projects, cycles) is cached for an hour, per credential (each API key or login has its own
cache), and reloaded once if a name misses or Linear rejects an id taken from it. `--fresh` skips the cache for
reads and rewrites it.

| Command | What it does | Requests warm / cold |
|---|---|---|
| `lin issue list` | `--assignee me\|none\|<user> --state open\|closed\|<name> --team KEY --label L… --project P --milestone M --cycle current\|next\|<n> (a number needs --team) --priority urgent,high --parent REF --due-before/--due-after DATE --updated-since 7d --delegate me\|none\|<agent>\|<uuid> --blocked\|--not-blocked --blocking --include-archived --include-similar --limit N --after CURSOR --ndjson` | 1 / 1 (2 cold when names are used; see below) |
| `lin issue list --search TEXT` | same filters, Linear's text + semantic search (30 per minute: exit 5 `search_rate_limited`) | 1 / 1 |
| `lin issue view ENG-1` | description, relations (blocks, blocked by, related, duplicate of, duplicated by; `similar` only with `--include-similar`) and `blocked`, delegate, project, milestone, cycle, estimate, due, parent; `--comments`, `--include-archived` (also reads archived relations) | 1 / 1 |
| `lin issue create` | `--team --title [--id UUID] [--description md\|- (or --description-file PATH) --state --assignee me\|<user> --priority --label… --project --milestone --cycle --estimate --due --parent --delegate <agent>\|<uuid> --blocks/--blocked-by/--related-to REF…]` | 1 / 2 (+1 the first time a project's milestones are needed) |
| `lin issue update ENG-1` | same field flags plus `--title --description (or --description-file PATH) --add-label --remove-label`; `none` clears (`--due none`); prints one line per issue (`lin issue view` for the full block); `--delegate <agent>\|<uuid>` sets it (an agent is an app user, matched by name; `me` is for list filters only), `--delegate none` clears it | 1 / 2 (1 when no names are involved) |
| `lin issue update ENG-1 ENG-2 OPS-3` | multi-ref, multi-team: one `issueBatchUpdate` per team, aliased into one request | 2 / 3 |
| `lin issue start ENG-1` | assign me, move to the team's first started state, print the branch; `--checkout` | 1 / 2 |
| `lin issue comment ENG-1` | `--body md\|- (or --body-file PATH) [--id UUID]` | 1 / 1 |
| `lin team [KEY]` | teams; or one team's states, assignable labels (`Group/Label`) and members (first 50, marked when cut); `--json` adds their ids | 1 |
| `lin api '<graphql>'\|-` | raw GraphQL: `--var k=v`, `--vars-json`, `--operation`; read-only unless `--allow-mutation` | 1 |
| `lin open ENG-1` | Linear desktop app (macOS), else browser; `--web`, `--print`; no TTY prints the URL | 0 warm, 1 cold |
| `lin agent start ENG-1` | post the run comment (`--plan "a; b"`, `--agent`, `--dry-run`) | 2 |
| `lin agent plan` | replace steps, `--done N`, `--active N`, `--note`, `--dry-run` | 1 |
| `lin agent end` | `--summary md\|-` or `--error`, `--pr URL`, `--dry-run` | 1 |
| `lin contract` | the JSON contract: number, schemas, commands and flags; `--schema NAME` prints one schema | 0 |
| `lin skill` | the primer for agents (~450 tokens); `--topic agent\|permissions` | 0 |
| `lin skill install <harness>` | skill (and hooks) for Claude Code, Codex or OpenCode; `uninstall` | 0 |
| `lin auth login` | browser (OAuth PKCE), `--start`/`--complete`, `--with-token`, `--scopes` | 1 + token exchange |
| `lin auth status` | who, credential type, scopes, expiry, refresh state | 1 |
| `lin auth logout` | revoke at Linear, then delete; `--local-only` | 0 + 2 revokes |

Relations ride in the same request as the issue write. A UUID ref costs one extra read for writes that need
names. `@branch` costs one extra read (`issueVcsBranchSearch`) only until the team key is cached.

## References and names

**Refs:** `ENG-123` (any case), a UUID, an issue URL, `@branch` (the current git branch) or `@branch:<name>`.

**Names** (states, labels, projects, milestones, cycles, users): exact, then unique prefix, case-insensitive; a
state also takes its type (`started`). A user (`--assignee`) matches on display name, name or email and must be a
member of the issue's team (lists without `--team`: any active user in the workspace); `me` and `none` are keywords.
An ambiguous name is exit 2 with the candidates, never a guess. Label groups are not assignable; `Group/Child` picks
a child. A label, project or member beyond the team's first page (100 labels, the 50 most recently updated projects,
50 members) costs one extra lookup.

**Multi-ref updates** check every name in every team before writing anything, and `--assignee` must mean the same
person in every team.

**List filters** resolve names by the same rules before the request: from the team with `--team`, else from the
workspace's lists (cached for an hour per credential, one extra request cold). If a workspace list is too long to
hold the name, it is sent as typed (exact, any case) and stderr says so. `--cycle <n>` in a list needs `--team`.

## Retrying writes

Creates and comments carry a client-chosen id. If one fails in flight (timeout, network),
the error is exit 7 with `retryable: false` and a hint with `--id <uuid>`: running the same command with it is
safe, because lin checks for that id first and sends nothing if the first attempt landed. Updates set fields, so a
plain retry is safe; an update that also adds relations is treated like a create.

## Output: `--json`, `--fields`, `--dry-run`

**`--json`** prints one JSON document on stdout, whatever the command: a list command prints `{"items": [...],
"pageInfo": {"hasNextPage", "endCursor"}}` (`issue list`, `issue update`, `team`, `skill install`, `skill uninstall`), the others one
object. Page a list with `--after <endCursor>`. `issue list --ndjson` is the stream form: one issue per line, no
envelope. With `--json`, `--fields` or `--ndjson`, stderr carries only JSON lines: `{"warning": …}` and, on failure,
`{"error": …}`. The full promise is [CONTRACT.md](CONTRACT.md).

**`--fields a,b,c`** (implies `--json`) on issue list/view/create/update/start (other commands refuse it): the fields
switch `@include` variables, so Linear only resolves what was asked (a view drops from ~120 to ~4 complexity points
for `--fields identifier,title`). Unknown names are exit 2 `unknown_field` with the valid list. Fields: `identifier id
title state stateType priority priorityLabel assignee team labels project milestone cycle estimate dueDate parent
relations blocked delegate url branchName description createdAt updatedAt` (and `comments` on view). Stable ids are
opt-in: `teamId stateId assigneeId delegateId projectId milestoneId cycleId parentId labelIds creatorId`, or
`--fields ids` for all of them and `id`. Also opt-in: `number previousIdentifiers creator startedAt completedAt
canceledAt archivedAt triagedAt`. Labels and relations are read in full (up to 2,000 each): if one could not be,
the issue has `"incomplete": ["relations"]` and `blocked` is `null`; do not act on such an issue.

Every Linear write takes `--dry-run` (issue create/update/start/comment, agent start/plan/end, `lin api`).
Every command except `lin skill`, `--help` and bare `lin` takes `--json` (one document; lists, and `issue update` with one ref or several, are one `{items, pageInfo}` document; `lin api` prints Linear's raw `data`) and `--help`;
`lin skill` always prints the primer as text. Global flags (`--json`, `--debug`, `--fresh`, `--timeout`) go before or
after the command. Bare `lin` with no TTY prints the primer. `-` for `--description`, `--body` or `--summary` reads
stdin, and refuses a terminal or empty input (exit 2). `--description-file PATH` and `--body-file PATH` read a file (`-` is stdin); one source per flag ([CONTRACT.md](CONTRACT.md) §10).

## Exit codes

| Code | Meaning |
|---:|---|
| 0 | ok |
| 1 | internal error (a bug in lin) |
| 2 | bad input; the message lists the valid values |
| 3 | not found |
| 4 | auth (missing, expired or refused credential; `confirmation_required` for `lin api`) |
| 5 | rate-limited (`retry_after_s` when Linear sent it) |
| 6 | rejected by Linear (`stale_reference` when a cached id is rejected twice) |
| 7 | network or transient: timeout, 5xx, lin's state lock held by another lin. Retryable unless a write may have landed |
| 8 | partly applied: `partial_failure` with one `results` entry per step (`ok`, `failed`, `not_applied` or `unknown`); or logged out here but Linear did not confirm the revoke. stdout still has the normal output for what landed. Nothing is undone: an issue that `issue start --checkout` started stays started when the checkout fails ([CONTRACT.md](CONTRACT.md) §4.1) |

Linear applies a request with several mutations all or nothing when one of them is invalid (checked live, D4), so
`partial_failure` is rare: it means Linear accepted one group and answered `success: false` for another. With
`--json`, errors go to stderr as one line `{"error":{"code","exit","message","hint","retryable",...}}`, with `requestId` when
Linear sent one. `lin auth status` when logged out prints `{"loggedIn": false, …}` on stdout, exits 4 and writes no error line.

## Use with coding agents

`lin` works in any harness that can run shell commands. For Claude Code, Codex and OpenCode it can
install a skill (`linear-cli`) that teaches the agent the commands, plus hooks that keep the agent's run
visible on the Linear issue without the agent having to remember.

```sh
lin skill install claude-code --global     # or: codex, opencode. --dry-run shows the diff first
cd ~/code/my-repo && lin agent hook enable  # hooks do nothing until you enable a repo
```

| Harness | What `--global` writes |
|---|---|
| Claude Code | `~/.claude/skills/linear-cli/` (skill + a skills-dir plugin with `hooks/hooks.json`). `--permissions` merges the allow/ask/deny recipe into `~/.claude/settings.json`; `--hooks-in-settings` puts the hooks there if your org blocks skills-dir plugins |
| Codex | `~/.agents/skills/linear-cli/`, a short block in `~/.codex/AGENTS.md`, `~/.codex/rules/lin.rules` (lets `lin` reach the network from the sandbox) and lin's entries in `~/.codex/hooks.json`. Then trust the hooks in Codex's `/hooks` |
| OpenCode | `~/.config/opencode/skills/linear-cli/` and a small plugin in `~/.config/opencode/plugins/linear-cli/`. It never creates `~/.config/opencode/AGENTS.md` (that would hide your `~/.claude/CLAUDE.md` from OpenCode) |

Without `--global` it writes only the skill into the current repo (to commit and share); hooks are always per user.
Re-running is safe. Files you edited are never overwritten (`--force` does) and `lin skill uninstall` leaves them in place.
Shared files (settings, `hooks.json`, `AGENTS.md`) must be strict JSON or carry lin's marked block; lin only touches its own entries
and keeps a `.lin-backup` (mode 0600) of the first version it changed. In a repo, lin refuses any file whose path
goes through a symbolic link, and never reads a link's target; in a global install a linked file (dotfiles) is
updated at its target and stays a link.

**What the hooks do,** in an enabled repo, on a branch named like `ENG-123` (`feat/ENG-123-login`, `jane/eng-123-fix`):

| Event | Effect on the issue |
|---|---|
| Session starts | Nothing on Linear. The agent gets one line of context (Claude Code, Codex) when the issue is already known from cached team keys |
| First file edit | Posts the run comment: plan *Understand the issue → Make changes → Verify → Open PR*. The branch is matched like `@branch` (one lookup if the team key isn't cached yet) |
| A test, lint or build command | Moves to *Verify* |
| `gh pr create` prints a PR URL | Moves to *Open PR* and links it |
| The agent's task list (TodoWrite, Tasks, Codex `update_plan`) | Becomes the plan, unless the agent ran `lin agent plan` |
| The agent stops and waits | "Waiting on the developer since …" |
| Session ends | "⏸ Paused"; the next session in that worktree picks the run up again |
| `lin agent end --summary … --pr URL` | Done. Only this finishes a run |

The comment is edited at most once a minute, and only when it would change. Hooks always exit 0 and print nothing
(errors go to `~/.local/state/lin/hook.log`), so a Linear problem never gets in the agent's way. `LIN_HOOKS=0` turns them off;
`lin agent hook status` shows what the current repo's run looks like, and `lin agent hook disable` turns a repo off again.

**What leaves the machine:** plan text, status, notes, the summary and the PR URL. Never command text, file contents or paths. Text that looks like a key or password (`lin_api_`, `sk-`, `ghp_`, `AKIA`, private keys, `password=`) is replaced with `[redacted]` first.

## Measuring: the trace

Set `LIN_TRACE_FILE=/path/trace.ndjson` and every run appends one line: command, exit, error code, wall,
startup and network time, requests, bytes sent and received, bytes printed, Linear's complexity points and
remaining quota. The argv keeps only the command path, flag names, enum-like values (`--state open`, `--limit 5`,
`--team ENG`) and issue refs; every other value (titles, search text, names, plan steps, URLs) is a byte count.
Nothing is ever sent anywhere else. The [benchmark](experiments/lin-vs-mcp.md) reads these records.

## Contract

What a program may rely on is in [CONTRACT.md](CONTRACT.md): the envelopes, stderr lines, warning and error codes,
pagination, completeness and the ids. This is JSON contract 2 (lin 0.3.0 and later); coming from 0.2.x, read
[MIGRATING-TO-CONTRACT-2.md](MIGRATING-TO-CONTRACT-2.md). `lin --version --json` and `lin contract --json` print the
contract number: check it at start-up. `lin contract --schema NAME` prints a schema.

The machine-readable schemas are in [`schemas/v2/`](../schemas/v2/) (JSON Schema, draft 2020-12):

- `error.schema.json`: the `{"error": …}` line on stderr. `warning.schema.json`: the `{"warning": …}` lines.
- `issue.schema.json`, `issue-list.schema.json`: the issue object (the `--fields` vocabulary) and its list envelope.
- `team.schema.json`, `team-list.schema.json`: `lin team KEY` and `lin team`.
- `version.schema.json`: `lin --version --json`. `contract.schema.json`: `lin contract --json`.
- `trace.schema.json`: one `LIN_TRACE_FILE` record per invocation.
- `commands.json`: command IDs, paths and flags, generated from the `COMMANDS` registry by `npm run gen:contract`.

Tests check that every command's `--help` is at most 40 lines and starts with `Examples`, that `commands.json` is
current, and that real trace records, errors, warnings and command output validate against the schemas. Text output
is for people and may change; it is not contract. Additions come in minor versions; a breaking change raises the
contract number.

## Scope

In: the commands above, comment-mode agent runs (by hand or through harness hooks), `lin skill install`, browser
(OAuth) and API-key login with refresh and revoke, macOS and Linux keychains, trace, a fake Linear server (with fake
OAuth endpoints) and tests.

Not yet (from [the proposal](proposal/01-cli-proposal.md)): named profiles beyond `LIN_PROFILE`, native Linear agent
sessions (need a registered agent app), `--duplicate-of`, signed and notarized releases (see
[RELEASING.md](RELEASING.md)).
