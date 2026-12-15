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
| `lin agent start ENG-1` | post the run comment (`--plan "a; b"`, `--agent`) | 2 |
| `lin agent plan` | replace steps, `--done N`, `--active N`, `--note` | 1 |
| `lin agent end` | `--summary md\|-` or `--error`, `--pr URL` | 1 |
| `lin skill` | the primer for agents (~300 tokens); `--topic agent\|permissions` | 0 |
| `lin skill install <harness>` | skill (and hooks) for Claude Code, Codex or OpenCode; `uninstall` | 0 |
| `lin auth login\|status\|logout` | key in the macOS keychain | 1 / 1 / 0 |

Every write takes `--dry-run`. Every command takes `--json` (lists are one object per line) and `--help`.
Bare `lin` with no TTY prints the primer.

**Exit codes:** 0 ok · 2 bad input (the message lists valid values) · 3 not found · 4 auth · 5 rate-limited ·
6 rejected by Linear · 7 network. With `--json`, errors go to stderr as `{"error":{"code","exit","message","hint","retryable"}}`.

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
and keeps a `.lin-backup` of the first version it changed.

**What the hooks do,** in an enabled repo, on a branch named like `ENG-123` (`feat/ENG-123-login`, `jane/eng-123-fix`):

| Event | Effect on the issue |
|---|---|
| Session starts | Nothing on Linear. The agent gets one line of context (Claude Code, Codex) |
| First file edit | Posts the run comment: plan *Understand the issue → Make changes → Verify → Open PR* |
| A test, lint or build command | Moves to *Verify* |
| `gh pr create` prints a PR URL | Moves to *Open PR* and links it |
| The agent's task list (TodoWrite, Tasks, Codex `update_plan`) | Becomes the plan, unless the agent ran `lin agent plan` |
| The agent stops and waits | "Waiting on the developer since …" |
| Session ends | "⏸ Paused"; the next session in that worktree picks the run up again |
| `lin agent end --summary … --pr URL` | Done. Only this finishes a run |

The comment is edited at most once a minute, and only when it would change. Hooks always exit 0 and print nothing
(errors go to `~/.local/state/lin/hook.log`), so a Linear problem never gets in the agent's way. `LIN_HOOKS=0` turns them off;
`lin agent hook status` shows what the current repo's run looks like.

**What leaves the machine:** plan text, status, notes, the summary and the PR URL. Never command text, file contents or paths.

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
`issue start`, `lin api`, `lin open`, multi-issue updates, labels and
projects, generated GraphQL types, Linux keychain, signed releases.

## Development

```sh
npm test                 # bun test: fake Linear server, no network
LIN_TEST_KEYCHAIN=1 npm test   # also round-trips hostile values through the real keychain
npm run typecheck
npm run lin -- issue list      # run from source
```
