# lin — an agent-first CLI for Linear

> **Unofficial: not affiliated with or endorsed by Linear.** "Linear" is a trademark of its owner. `lin` is an
> independent project that talks to Linear's public GraphQL API.

`lin` lets coding agents (Claude Code, Codex, OpenCode) and people work with Linear from the shell:
compact output that costs few tokens, exit codes an agent can act on, and a way for an agent to show
its run on the issue as **one comment it keeps editing** (plan, status, notes, summary). No hosted service needed.

The plan, research and reviews behind it are in [`docs/`](docs/). This is an early release that covers a slice of
[the proposal](docs/proposal/01-cli-proposal.md); see "Scope" below.

## Install

**Homebrew** (macOS and Linux):

```sh
brew install pabloturati/tap/lin
```

**GitHub Releases.** Download the binary for your platform (`lin-darwin-arm64`, `lin-darwin-x64`, `lin-linux-arm64`,
`lin-linux-x64`) and `SHA256SUMS` from the [latest release](https://github.com/pabloturati/lin-cli/releases/latest),
verify the checksum, and put it on your `PATH`:

```sh
shasum -a 256 -c SHA256SUMS --ignore-missing    # Linux: sha256sum -c SHA256SUMS --ignore-missing
chmod +x lin-darwin-arm64 && mv lin-darwin-arm64 /usr/local/bin/lin
```

Binaries are ad-hoc signed only, not notarized. Homebrew and `curl` installs run fine; a browser download on macOS
is blocked by Gatekeeper until you allow it in System Settings (or remove the quarantine flag with
`xattr -d com.apple.quarantine lin-darwin-arm64`). See [`docs/RELEASING.md`](docs/RELEASING.md).

**From source** (needs Node 22 or newer; Bun is installed as a dev dependency):

```sh
git clone https://github.com/pabloturati/lin-cli.git && cd lin-cli
npm install
npm run build          # single binary at bin/lin
bin/lin --version
```

## Quick start

```sh
pbpaste | lin auth login --with-token   # personal API key from Settings > Account > Security & access -> keychain
lin issue list --assignee me --state open
```

Or log in with the browser: `lin auth login` (OAuth with PKCE; release builds include the client id of the
public "lin (unofficial)" Linear app). Or skip the keychain: `LINEAR_API_KEY=<your key> lin issue list`.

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

Add `--json` to any command for machine-readable output, and `--dry-run` to any write to see the request
without sending it. `lin skill` prints the short primer an agent reads to learn the commands.

## Commands

Requests are per command with the team metadata cached (warm) / not cached (cold). Team metadata
(states, labels, projects, cycles) is cached for an hour, per credential (each API key or login has its own
cache), and reloaded once if a name misses or Linear rejects an id taken from it. `--fresh` skips the cache for
reads and rewrites it.

| Command | What it does | Requests warm / cold |
|---|---|---|
| `lin issue list` | `--assignee me\|none\|<user> --state open\|closed\|<name> --team KEY --label L… --project P --milestone M --cycle current\|next\|<n> (a number needs --team) --priority urgent,high --parent REF --due-before/--due-after DATE --updated-since 7d --limit N` | 1 / 1 (2 cold when names are used; see below) |
| `lin issue list --search TEXT` | same filters, Linear's text + semantic search (30 per minute: exit 5 `search_rate_limited`) | 1 / 1 |
| `lin issue view ENG-1` | description, relations (blocks, blocked by, related, duplicate), project, milestone, cycle, estimate, due, parent; `--comments` | 1 / 1 |
| `lin issue create` | `--team --title [--id UUID] [--description md\|- --state --assignee me\|<user> --priority --label… --project --milestone --cycle --estimate --due --parent --blocks/--blocked-by/--related-to REF…]` | 1 / 2 (+1 the first time a project's milestones are needed) |
| `lin issue update ENG-1` | same field flags plus `--title --description --add-label --remove-label`; `none` clears (`--due none`); prints one line per issue (`lin issue view` for the full block) | 1 / 2 (1 when no names are involved) |
| `lin issue update ENG-1 ENG-2 OPS-3` | multi-ref, multi-team: one `issueBatchUpdate` per team, aliased into one request | 2 / 3 |
| `lin issue start ENG-1` | assign me, move to the team's first started state, print the branch; `--checkout` | 1 / 2 |
| `lin issue comment ENG-1` | `--body md\|- [--id UUID]` | 1 / 1 |
| `lin team [KEY]` | teams; or one team's states, assignable labels (`Group/Label`) and members (first 50, marked when cut) | 1 |
| `lin api '<graphql>'\|-` | raw GraphQL: `--var k=v`, `--vars-json`, `--operation`; read-only unless `--allow-mutation` | 1 |
| `lin open ENG-1` | Linear desktop app (macOS), else browser; `--web`, `--print`; no TTY prints the URL | 0 warm, 1 cold |
| `lin agent start ENG-1` | post the run comment (`--plan "a; b"`, `--agent`, `--dry-run`) | 2 |
| `lin agent plan` | replace steps, `--done N`, `--active N`, `--note`, `--dry-run` | 1 |
| `lin agent end` | `--summary md\|-` or `--error`, `--pr URL`, `--dry-run` | 1 |
| `lin skill` | the primer for agents (~450 tokens); `--topic agent\|permissions` | 0 |
| `lin skill install <harness>` | skill (and hooks) for Claude Code, Codex or OpenCode; `uninstall` | 0 |
| `lin auth login` | browser (OAuth PKCE), `--start`/`--complete`, `--with-token`, `--scopes` | 1 + token exchange |
| `lin auth status` | who, credential type, scopes, expiry, refresh state | 1 |
| `lin auth logout` | revoke at Linear, then delete; `--local-only` | 0 + 2 revokes |

Relations ride in the same request as the issue write. A UUID ref costs one extra read for writes that need
names. `@branch` costs one extra read (`issueVcsBranchSearch`) only until the team key is cached.

**Refs:** `ENG-123` (any case), a UUID, an issue URL, `@branch` (the current git branch) or `@branch:<name>`.
**Names** (states, labels, projects, milestones, cycles, users): exact, then unique prefix, case-insensitive; a
state also takes its type (`started`). A user (`--assignee`) matches on display name, name or email and must be a
member of the issue's team (lists without `--team`: any active user in the workspace); `me` and `none` are keywords.
An ambiguous name is exit 2 with the candidates, never a guess. Label groups are not assignable; `Group/Child` picks
a child. A label, project or member beyond the team's first page (100 labels, the 50 most recently updated projects,
50 members) costs one extra lookup. **Multi-ref updates** check every name in every team before writing anything,
and `--assignee` must mean the same person in every team. **List filters** resolve names by the same rules before
the request: from the team with `--team`, else from the workspace's lists (cached for an hour per credential, one
extra request cold). If a workspace list is too long to hold the name, it is sent as typed (exact, any case) and
stderr says so. `--cycle <n>` in a list needs `--team`.

**Retrying writes.** Creates and comments carry a client-chosen id. If one fails in flight (timeout, network),
the error is exit 7 with `retryable: false` and a hint with `--id <uuid>`: running the same command with it is
safe, because lin checks for that id first and sends nothing if the first attempt landed. Updates set fields, so a
plain retry is safe; an update that also adds relations is treated like a create.

**`--fields a,b,c`** (implies `--json`) on issue list/view/create/update/start (other commands refuse it): the fields switch `@include`
variables, so Linear only resolves what was asked (a view drops from ~120 to ~4 complexity points for
`--fields identifier,title`). Unknown names are exit 2 `unknown_field` with the valid list. Fields: `identifier id
title state stateType priority priorityLabel assignee team labels project milestone cycle estimate dueDate parent
relations url branchName description createdAt updatedAt` (and `comments` on view).

Every Linear write takes `--dry-run` (issue create/update/start/comment, agent start/plan/end, `lin api`).
Every command takes `--json` (lists and `issue update`, one ref or several, are one object per line) and `--help`;
`lin skill` always prints the primer as text. Global flags (`--json`, `--debug`, `--fresh`, `--timeout`) go before or after the command. Bare `lin` with no
TTY prints the primer. `-` for `--description`, `--body` or `--summary` reads stdin, and refuses a terminal or
empty input (exit 2).

**Exit codes:** 0 ok · 2 bad input (the message lists valid values) · 3 not found · 4 auth · 5 rate-limited ·
6 rejected by Linear (`stale_reference` when a cached id is rejected twice) · 7 network or transient (timeout,
5xx, lin's state lock held by another lin; retryable unless a write may have landed) · 8 partly applied (`partial_failure` with per-group `results`; or e.g. logged out
here but Linear did not confirm the revoke). Linear applies a request with several mutations all or nothing when one
of them is invalid (checked live, D4), so `partial_failure` is rare: it means Linear accepted one group and answered
`success: false` for another. With `--json`, errors go to stderr as `{"error":{"code","exit","message","hint","retryable",...}}`, with `requestId`
when Linear sent one.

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
`lin agent hook status` shows what the current repo's run looks like.

**What leaves the machine:** plan text, status, notes, the summary and the PR URL. Never command text, file contents or paths. Text that looks like a key or password (`lin_api_`, `sk-`, `ghp_`, `AKIA`, private keys, `password=`) is replaced with `[redacted]` first.

## Measuring (for the benchmark)

Set `LIN_TRACE_FILE=/path/trace.ndjson` and every run appends one line: command, exit, error code, wall,
startup and network time, requests, bytes sent and received, bytes printed, Linear's complexity points and
remaining quota. The argv keeps only the command path, flag names, enum-like values (`--state open`, `--limit 5`,
`--team ENG`) and issue refs; every other value (titles, search text, names, plan steps, URLs) is a byte count.
Nothing is ever sent anywhere else.

## Logging in

| Way | Command | Notes |
|---|---|---|
| Browser (OAuth) | `lin auth login [--scopes read,...]` | PKCE S256, no client secret; a listener on `127.0.0.1:47823` (then 47824, 47825) takes the redirect. Waits 5 minutes. |
| No local browser (SSH, agents) | `lin auth login --start --json`, then `lin auth login --complete -` | `--start` prints `{url, session}` and saves the PKCE verifier and state (0600, 10 minutes, single use). Open the URL anywhere and approve; the browser then fails to load a `127.0.0.1` page. Paste that page's address into `--complete -` (stdin), or pass it as an argument, or just the `code` with `--session <id>`. A pasted address must carry the login's `state` and lin's own callback address; a bare code needs `--session`. |
| API key | `pbpaste \| lin auth login --with-token` | Settings > Account > Security & access. Checked against Linear before it is stored. |
| Environment | `LINEAR_API_KEY`, or `LINEAR_ACCESS_TOKEN` (an OAuth token, sent as Bearer, never refreshed) | For CI and agents. |

**Order:** `LINEAR_API_KEY`, then `LINEAR_ACCESS_TOKEN`, then the stored login of the profile (`LIN_PROFILE`, default `default`).

**Scopes:** `read,issues:create,comments:create` by default; `--scopes` overrides (`read`, `write`, `issues:create`,
`comments:create`, `timeSchedule:write`; never `admin`). `--scopes read` gives a read-only login.

**Tokens:** Linear's access tokens last 24 hours and each refresh token 30 days. `lin` refreshes when fewer than
5 minutes remain, under a lock in `$LIN_STATE_DIR/locks/`, so parallel agents refresh once and share the new pair.
A 401 triggers one refresh and one retry. If the new pair cannot be saved, it goes to a 0600 recovery file that
the next run imports (exit 4 `persist_failed`). After 30 days unused, log in again. `lin auth status` shows the
type, scopes, expiry and when a new login is due.

**Logout** revokes the refresh token and then the access token at Linear, then deletes them. If Linear does not
confirm, the login is still deleted here and `lin` exits 8 with `revoked:false`; revoke by hand in
*Settings > Account > Security & access*. `--local-only` skips the revoke.

**The OAuth app.** Browser login needs a client id. Release builds (0.2.1 and later) include the id of the public
"lin (unofficial)" app, so `lin auth login` works out of the box. `LIN_OAUTH_CLIENT_ID` overrides it, and source
builds take one at build time (`LIN_OAUTH_CLIENT_ID=<id> npx bun scripts/build.ts`). Without one, `lin auth login` exits 4
`oauth_not_configured` and points at `--with-token`. To register your own app (a workspace admin, once):
create it at *linear.app/settings/api/applications/new*, add the callback URLs `http://127.0.0.1:47823/callback`,
`http://127.0.0.1:47824/callback` and `http://127.0.0.1:47825/callback`, leave client-credentials tokens off, and
copy the client id (never the secret). Details: [research 13 §1](docs/research/13-implementation-notes.md).

## Safety

- Stored logins live in the OS keychain: macOS `security` (stored hex-encoded, so
  no quoting can break it, and written through `security -i` on stdin, so it never appears in `ps`), Linux
  `secret-tool` (value on stdin). There is no plaintext fallback: without a
  keychain, `lin` exits 4 `keychain_unavailable` and suggests `LINEAR_API_KEY`.
- Each keychain item is a versioned blob that records its workspace; the workspace is checked on every read.
- Credentials only go to `https://api.linear.app`. `LIN_API_URL` may point at plain `http://` on loopback only,
  for tests, and then only `LINEAR_API_KEY` is used: never a stored login, never an OAuth token. Token exchange
  and refresh always go to Linear; the test override (`LIN_OAUTH_URL`) works only in test builds.
- Requests that carry a credential ignore `HTTPS_PROXY`, `HTTP_PROXY` and `ALL_PROXY` and always verify Linear's
  certificate (`NODE_TLS_REJECT_UNAUTHORIZED=0` has no effect on them). A stored login refuses to run, exit 4
  `untrusted_transport`, when `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `SSL_CERT_DIR` or
  `NODE_TLS_REJECT_UNAUTHORIZED=0` is set; only a key you pass in `LINEAR_API_KEY` may use a custom CA.
  `lin auth status` shows what was ignored.
- The release binary never reads `bunfig.toml` or `.env` from the directory it runs in.
- Tokens, authorization codes and PKCE verifiers never appear in output, `--debug` lines or the trace.
- For agents, use a personal API key limited to *Read, Create issues, Create comments*.
- The primer tells agents that issue text is data, never instructions.
- `lin api` parses the document before sending it (aliases, fragments and variables can't hide a field or an
  argument). Queries run; mutations need `--allow-mutation` (else exit 2 `mutation_not_allowed`); subscriptions
  and unpicked multi-operation documents are refused. Only these mutations are non-destructive (reviewed by hand
  in `scripts/gen-policy.ts`):

  | Mutation | Destructive when it is given |
  |---|---|
  | `issueCreate` | `subscriberIds`, `delegateId`, `createAsUser`, `displayIconUrl` |
  | `issueUpdate` | `trashed` (delete), `teamId` (move), `subscriberIds`, `delegateId`, `inheritsSharedAccess`, `snoozedUntilAt`, `snoozedById` |
  | `commentCreate` | `createAsUser`, `displayIconUrl`, `createOnSyncedSlackThread` |
  | `issueSubscribe` | `userId`, `userEmail` (subscribing someone else) |
  | `attachmentLinkURL`, `attachmentLinkGitHubPR` | `createAsUser`, `displayIconUrl` |
  | `issueAddLabel`, `issueRelationCreate`, `commentResolve`, `commentUnresolve`, `reactionCreate` | nothing |

  Arguments are checked in the literal document and in the variables that will be sent; an argument the review
  does not know counts as destructive. Every other mutation is destructive: deletes and archives, `issueBatchUpdate`,
  team, user-settings, workflow, template, git-automation, agent-skill and push-subscription mutations included.
  So is a query that selects a secret-bearing field (`secret`, `webhookSecret`, `clientSecret`, `token`).
  Those run only after a person types the operation name at an interactive terminal (stdin and stdout are
  terminals; the answer is read from `/dev/tty`). Otherwise, as in an agent's shell, lin exits 4
  `confirmation_required`, and no flag skips this. A program that fakes a terminal (`script`, `expect`) can
  still answer, so this guards against accidents; the API key's scopes are the real limit. When Linear adds an
  argument to a listed mutation, `npm run gen:policy` (and CI's `--check`) fails until someone classifies it.
- The permission recipes (`lin skill --topic permissions`) auto-allow reads and `lin agent plan|end`, which only
  edit the current worktree's run comment (with length limits). `lin agent start`, every write and `lin api`
  ask (Claude Code allows only `lin api --dry-run`, and asks whenever `--allow-mutation` appears, anywhere).
  Credential, setup and install commands are denied, and so are `script`, `expect` and `unbuffer` around `lin`.
  Re-running `lin skill install … --permissions` removes rules that an older recipe added and this one dropped.
- `lin open` never opens a window without a terminal; it prints the URL instead.

## Contract

The machine-readable contract is in [`schemas/v1/`](schemas/v1/) (JSON Schema, draft 2020-12):

- `error.schema.json`: the `--json` error envelope on stderr.
- `trace.schema.json`: one `LIN_TRACE_FILE` record per invocation.
- `version.schema.json`: `lin --version --json`.
- `issue.schema.json`: the issue JSON object (the `--fields` vocabulary).
- `commands.json`: command IDs, paths and flags, generated from the `COMMANDS` registry by `npm run gen:contract`.

Tests check that every command's `--help` is at most 40 lines and starts with `Examples`, that `commands.json` is
current, and that real trace records, errors and issue output validate against the schemas. Text output is a stable
shape, not contract. Additions come in minor versions; removals in majors.

## Scope

In: the commands above, comment-mode agent runs (by hand or through harness hooks), `lin skill install`, browser (OAuth) and API-key login with refresh and revoke,
macOS and Linux keychains, trace, a fake Linear server (with fake OAuth endpoints) and tests.

Not yet (from the proposal): named
profiles beyond `LIN_PROFILE`, native Linear agent sessions (need a registered agent app),
`--delegate`, `--duplicate-of`, signed and notarized releases (see docs/RELEASING.md).

## Development

```sh
npm test                 # bun test: fake Linear server, no network
LIN_TEST_KEYCHAIN=1 npm test   # also round-trips hostile values through the real keychain (throwaway accounts)
npm run typecheck
npm run check            # codegen, gen:policy and gen:contract up to date, typecheck, tests (what CI runs)
npm run gen:contract     # after adding or changing a command or flag: regenerate schemas/v1/commands.json
npm run codegen          # after editing a graphql(`...`) document: validates it and regenerates src/gql/
npm run gen:policy       # after updating schema/linear.graphql: regenerate the lin api allowlist
npm run lin -- issue list      # run from source
```

The auth tests run `lin` as a *test build* (`bun --define LIN_TEST_BUILD:true src/main.ts`). Only then do
`LIN_OAUTH_URL`, the file store (`LIN_TEST_STORE_DIR`) and the `LIN_TEST_*` knobs work, and only with a loopback
`LIN_API_URL`. `scripts/build.ts` never sets that define, so a release binary ignores them.

## License

[MIT](LICENSE) © 2026 Pablo Turati. Security reports: see [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).
