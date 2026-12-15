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

## D3 (2026-12-14): the installed skill is named `linear-cli`

Not `linear`: that name is taken by our MCP skill and by OpenAI's curated Codex skill, and Codex 0.176+ lists skills by name only, so the name has to say what it does (research 12 §2.2, §4.1). Same directory name in every harness.

## D4 (2026-12-14): hooks post the run comment on the first file edit

Not at session start. Until the first edit (or an explicit `lin agent start|plan|end`), the run is local only, so opening a session on a feature branch to ask a question posts nothing. `LIN_AGENT_AUTOSTART=off` stops hooks from starting runs at all.

## D5 (2026-12-14): session end pauses a run; only `lin agent end` finishes it

When the harness session ends, the comment shows "⏸ Paused, session ended" (sent by a detached process, because the SessionEnd budget is 1–3 s). The next session in that worktree reattaches. A run that was never posted is simply dropped.

## D6 (2026-12-14): hooks are installed per user and enabled per repo

`lin skill install <harness> --global` installs the skill and the hooks (`--no-hooks` skips them). Hooks do nothing until a human runs `lin agent hook enable` inside a repo (`disable`, `status`). The list is keyed by the main repo, so its worktrees count too. A cloned repo can't enable itself, nothing is committed, and no hook is registered twice.

## D7 (2026-12-14): the MCP skill stays, and defers to `lin` for everyday issue work

`skills/linear/SKILL.md` (Linear's MCP) gets a short section: when `lin` and the `linear-cli` skill are installed, use them for issue list/view/create/update/comment and for runs; use the MCP for everything else. The installed copy in `~/.claude/skills/linear/` was updated to match.

## D8 (2026-12-14): implementation choices in M5

- **Throttle:** hooks edit the comment at most once per 60 s (`LIN_HOOK_THROTTLE_MS`), and only when the rendered comment would change. Exceptions: posting it (first edit) and the session-end flush. A throttled Stop schedules one detached flush for when the window opens, so "waiting on the developer" still shows.
- **Explicit commands are not throttled:** `lin agent start|plan|end` always send, because the agent asked for it and, without hooks, nothing else would.
- **Plan priority:** any `lin agent plan` makes the plan `explicit`; hooks then never replace it. Task tools (TodoWrite, TaskCreated/TaskUpdate/TaskCompleted, Codex `update_plan`) replace the phase plan.
- **State lock:** one O_EXCL lock file in the state dir, with stale-lock recovery (dead pid or older than 30 s). Network calls happen outside the lock.
- **Permission recipes** ship as `references/permissions.md` next to the skill (and `lin skill --topic permissions`), not in SKILL.md, to keep the skill short. `--permissions` merges the Claude Code recipe into settings; Codex always gets `~/.codex/rules/lin.rules`.
