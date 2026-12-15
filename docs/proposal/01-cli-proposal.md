> **Historical.** This is the pre-build proposal. The project was later named `lin-cli` (binary `lin`); "Trackside" was the working name.

# 01 — CLI proposal v2: `lin`, your coding agent's runs, live in Linear

*Proposal v2, 2026-12-12, lead architect. Supersedes v1 (git `d626b94`); implements D1 ([DECISIONS.md](../DECISIONS.md)) and the reviews. Citations: `[NN §x]` = research doc NN; `[R1-#n]` technical, `[R2-#n]` product, `[R3-B1/M1/m1]` security, `[R4-#n]` benchmark methodology, `[R5-#n/BR-n]` cross-proposal review. Agent spikes keep research 10's **S1–S13**; others are **X1–X14** (§7.1). Numbers are tagged **[measured]**, **[mock]** (against a mock server), **[estimate]**, **[docs]** or **[spike]**.*

---

## 0. Changes from v1

| Finding | Resolution | § |
|---|---|---|
| **R1-#1** (blocker) agent identity: one admin, one machine | Research 10 Option A: workspace-owned private agent app, **client-credentials token per machine** (coexisting, no refresh races), `lin agent setup` / `lin agent join`; fallback = single in-place comment; webhook question settled by day-one spike + decision tree. Shared public `actor=app` install rejected | §2 |
| R1-#2 headless login prompts/hangs | Two-phase login: `--start` exits at once, detached loopback listener, `--complete` on stdin | §5.1 |
| R1-#3 "one request per command" | Reworded (warm cache, single entity); per-command table; `lin api` excluded | §1.4, §3.3 |
| R1-#4, R2-#3, R5-#18 numbers | Measured-vs-estimated table; one query shape; startup as a target | §1.4 |
| R1-#5 TodoWrite off by default | Three plan sources; default **phase plan** works in any harness; async hooks; silent SessionStart | §2.4 |
| R1-#6, R2-#15 cross-team batch; exit 8 | Per-team groups aliased in one request; exit 8 = composite or multi-team partial | §3.4 |
| R1-#7, R2-#6 scope; no buffer | 26 → 19 leaf commands (11 agent-facing); cuts listed; 20% buffer; estimator report-only | §3, §7 |
| R1-#8 SDL-closable spikes | Closed; duplicate-`id` error stays (X5) | §7.1 |
| R1-#9, R3-M4 refresh lock | `mkdir` lease lock, liveness, ownership re-check, persist-failure recovery | §5.3 |
| R1-#10 `agent log` path | `issue view --sessions` via `comments → agentSession`; cross-app read = X11 | §3.2 |
| R1-#11, R3-M3 `localhost` twins; 0.0.0.0 bind | `127.0.0.1` URIs only; explicit hostname, asserted and tested | §5.1 |
| R1-#12, R3-B1 (blocker) `security -i` injection | `-X <hex>` writes, validated names, length cap, ACL test, fuzzing; honest framing | §5.2 |
| R1-#13 Stricli globals | Shared flag object; both positions tested | §3.2 |
| R1-#14 small items | Search memo dropped; env-vs-profile note; account `org:user`; token type by source; `not_found` = "or not accessible"; stop polling; nightly perf gate; `O_APPEND` trace; real GraphQL parse | §3–§6 |
| **R2-#1** pitch sells the spec | Pitch and demo lead with sessions (D1) | §1 |
| R2-#2 novelty overstated | Corrected table incl. joa23, linctl, Cyrus, Workbench | §1.2 |
| R2-#4 official-sounding name | Project **Trackside**, binary `lin`, "unofficial" labels | §1.5 |
| R2-#5 benchmark as scorecard | "Which interface fits which task"; drafts shared with Linear | §1.3 |
| R2-#7 headline risk | Day-one spike; agent named by harness, human named; comment mode as headline if spike fails | §2 |
| R2-#8, R3-M6 noise; transcript leakage | ≥30 s throttle; redacted ≤500-char summary; per-repo opt-in in user state | §2.5 |
| R2-#9, #10 demo | Cold open on the Linear UI; GIF, 90 s video | §7.3 |
| R2-#11–#14 Linear feel | `identifier`; state colors/glyphs; bare `lin`; `lin open`; `7d`; `--comments-limit` | §3 |
| R2-#16, #17, #18 | Compressed size measured; summary first, log in Appendix A; `lin api` excluded from claims | §1.4, App. A |
| **R3-B2** (blocker) `lin api`; client-only guardrails | Scope is the boundary; `lin api` read-only by default, `--allow-mutation`, destructive needs TTY confirmation; agent-token allowlist. *Changed:* `--read-only` and a sticky read-only bit dropped; read-only is a scope | §5.4 |
| R3-M1 `LIN_API_URL` capture | Non-production URL gets only a same-env `LINEAR_API_KEY`; OAuth override test-build only. *Rejected:* per-call stderr warning (noise in every benchmark trial); endpoint shown in trace and `auth status` | §5.4 |
| R3-M2 broad scopes | Default `read,issues:create,comments:create`; agent scope = S8 minimum | §5.1, §2.1 |
| R3-M5 logout races | Tombstone logout; revoke failure → exit 8; `--agent` revokes this machine only | §5.3 |
| R3-M7 bot token on laptop | Private app with admin-chosen teams; allowlist; TTY-only secret reveal | §2.1, §5.4 |
| R3-M8 supply chain | Minimum entitlements; installer spec; pinned actions; npm deferred | §4 |
| R3-m1–m8 | Env collisions are errors; repo pins removed; `LINEAR_*`/`LIN_*` rule; file fallback cut; value redaction; reverse-DNS service; speed-bump framing; `/dev/tty` + `expected_host`; 0700/0600; stored `client_id` | §5 |
| R4-#2, #9 | Binary frozen before any held-out run; field names published at contract v0 | §6.3 |
| **R5** BR-1/#3/#17 | `LIN_TRACE_FILE`; `error_code` always; discovery records | §6.1 |
| R5 BR-2/#16, BR-3/#5/#6, BR-4, BR-6 | Version JSON + alias; `LIN_API_URL` for agent runs, opaque keys; no update check; `LIN_*_DIR` | §6.1 |
| R5 #4, #14 | A1 = `lin skill`, ≤500 tokens (`count_tokens`), no agent material | §6.2 |
| R5 #7, #8 | `--assignee none`, multi `--priority`, due filters, `milestone`, `relations`, `@branch:<name>` | §3 |
| R5 #9–#13, #20, #22 | Separate dev workspace; reorder with primer in M4a; one freeze; RC = release commit; `LIN_FORMAT`; combined schedule; API-key tier stated | §6, §7 |

---

## 1. Pitch and positioning

### 1.1 Pitch

> **Trackside (`lin`): your coding agent's terminal run, live on the Linear issue.** Start Claude Code, Codex or any harness in a terminal or in CI, and the issue shows a native Linear agent session: the plan as it changes, progress, and the PR link at the end. Under it sits a small Linear CLI built for agents: one request for most commands, output you can parse, and published numbers.

Sessions are the product; the CLI, contract and benchmark are why it is cheap and reliable.

### 1.2 What exists, and what is new

| | Terminal-started run → native Linear session | Needs a server | Harnesses | Plan on the issue | Field selection | Published benchmark |
|---|---|---|---|---|---|---|
| schpet/linear-cli (1,082★) [06] | no (skill + SessionStart hook) | no | Claude Code | no | not found | no |
| linctl (145★) [06] | reads session state | no | any | no | `--selection` via `mcp call` | no |
| joa23/linear-cli (148★) [06] | app-actor mode (admin, own app); publishing undocumented | no | Claude Code | no | `--format` levels | no |
| Cyrus [03][10 §1.3] | yes, but Linear → local: it runs the agent after delegation | **yes** | 5 | yes | n/a | no |
| Workbench local agents [10 §4] | started from Linear's desktop app; private chats; beta; no API | Linear's | Claude Code, Codex | in app | n/a | n/a |
| lokio-linear-agent-runner [10] | comments via API key | no | own runner | comment | n/a | no |
| Linear MCP [05] | no (consumer, not an agent) | Linear's | any MCP client | no | `fields` on `list_issues` | n/a |
| **lin** | **yes**, from terminal or CI | **no** (200-sink only if S3 requires) | any shell-capable; hooks for Claude Code | **yes** (§2.4) | `--fields`, server-side | **yes**, pre-registered |

**Exact novelty:** no tool we found turns a terminal-started run, in any harness, into a native session without a server, plan kept current, bound per worktree [10 §1.3].

### 1.3 Relationship to Linear's products

- **Workbench:** "Start work from Linear? Use Workbench. Start in a terminal, in CI, or with a harness Linear doesn't drive? `lin` makes that run a first-class session on the issue," on the public Agent API.
- **Linear MCP:** complementary and installable side by side. The benchmark asks **which interface fits which task**; the README's "When to use Linear's MCP instead" lists the tasks MCP wins; methodology and drafts go to Linear before publication.

### 1.4 Numbers, honestly

| Claim | Value | Status |
|---|---|---|
| List query, **50 issues with state, assignee, `labels(first:10)`** | 1 request, ≈733 points | [estimate], Linear's formula [02 §3.2]; real `X-Complexity` at M1 |
| Same data via idiomatic `@linear/sdk` | 152 requests, ≈21.8k points | requests [mock]; points [estimate] [02 §3.1] |
| Startup | target **< 15 ms** p50 incl. keychain read | Stricli compiled, no bytecode: 10.9 ms; bare Bun bytecode: 5–6.5 ms [measured, 07]; `security` read ≈10 ms [04 §5.2]. Ours published at M1 |
| Binary | 89 MB uncompressed [measured, 07]; compressed unknown | measured in M0 |
| API round trip | 130–260 ms on any runtime | [measured, 07] |
| Request count | **one request per command on a warm cache for single-entity reads and writes**; every extra request shows in `--stats` | per-command table §3.3; `lin api` excluded |

One query shape is quoted everywhere; no [estimate] reaches the article until BM §7 measures it.

### 1.5 Name and labelling

- **Binary `lin`** (short; collides only with a 7-star repo [06]). **Project/repo/package `trackside`** (beside the track, watching the run); fallbacks `runside`, `sessionline`; availability unchecked. No `linear` binary, nothing starting with "linear".
- **"Unofficial; not affiliated with Linear"** in the README header, `lin --version`, the OAuth app ("lin — unofficial community CLI") and the agent app's developer field. Brand guidelines read before publishing; no Linear logo.

---

## 2. Agent sessions

### 2.1 Identity model (research 10 Option A)

User tokens cannot create sessions or activities [SDL, 10 §1.1]. An authorization-code `actor=app` install is one rotating credential per workspace that the next install replaces [docs], which sank v1's design. Client-credentials tokens "can coexist when they request the same scopes" [docs]: each is an `app`-actor token valid 30 days, with no refresh token.

| Who | Command | What happens |
|---|---|---|
| **Admin, once per workspace** | `lin agent setup [--name "Claude Code"]` | If S11 passes: PKCE with `read,oauth:create`, then `oauthApplicationCreate` (private, `client_credentials`, developer "lin — unofficial community CLI"). Otherwise opens Linear's manifest-prefilled creation URL; the admin clicks Create and pipes id and secret into `--with-secret` (stdin). Mints a token, stores the app user id, advises restricting team access |
| **Admin, sharing** | `lin agent setup --reveal` | Prints the secret **only to a TTY** (agents' shells are not TTYs), for a password manager |
| **Member or CI** | `lin agent join` (stdin) or `LIN_AGENT_CLIENT_ID`/`LIN_AGENT_CLIENT_SECRET` | Mints this machine's own token; re-mints at T-3 days or on 401. No lock needed |
| **Leaving** | `lin auth logout --agent` | Revokes only this machine's token (S4). Offboarding = rotate the secret; machines re-join |

- **Scope pinning.** A different scope set revokes all other tokens of the app [docs], so `AGENT_SCOPES_V1` is a code constant (the S8 minimum; never `app:assignable`/`app:mentionable`, so nobody can delegate to an agent that cannot answer). Changing it is a major version.
- **Several agents.** `--name Codex` creates a second app, so sessions read "Claude Code" or "Codex".
- **Quota.** All runs share the app user's 5,000 requests/h [03 §2.6]: ≈80 parallel runs at ≈60 activities per run-hour [estimate]. Linear keeps ~1,000 tokens per app [docs]; evicted machines re-mint on 401.

### 2.2 Modes and fallback

`lin agent start` picks the mode automatically; `lin auth status` explains which is active and why.

1. **Native session (A):** agent identity present for the issue's workspace → `agentSessionCreateOnIssue`, immediate `thought`, plan.
2. **Comment mode (D):** no agent identity, user token with `comments:create` → **one comment, edited in place**: disclosure line ("🤖 Claude Code via lin, run by @jane"), plan checklist, status line, finally summary and PR link. Client `id` makes creation idempotent; edits ≥60 s apart; no replies, to keep notifications quiet (S13).
3. **Local only:** neither → warning on stderr, exit 0. A Linear problem never blocks the coding run.

### 2.3 The webhook question: day-one spike and decision tree

Session UI appears once the app subscribes to `AgentSessionEvent` webhooks, whose URLs must be public HTTPS [docs, 10 §1.2]. We need nothing from the webhook, but the UI may be gated on it. Day one, dev workspace, half a day [10 §5]:

```
S1 client-credentials token returns an app user?
 ├─ no  → Option A dead. Headline = comment mode (D), "your agent's plan, live on the issue". Stop.
 └─ yes → S2 create session + thought + plan + action + response with webhooks OFF
           ├─ mutations OK and panel renders → ship A, no server.
           └─ mutations fail, or no panel → S3 enable "Agent session events" → logging HTTPS sink
                 ├─ panel renders → also point at a 404: still renders and webhook not disabled?
                 │     ├─ yes → A; webhook URL may be any stable URL (BYO); no sink to run
                 │     └─ no  → A + C1: stateless open-source sink (POST → 200, no logs, no storage),
                 │              pre-filled by setup, overridable with --webhook-url; monitored
                 └─ still no panel → D is the headline; A ships behind --experimental.
```

Same day: S4 (coexistence, per-token revoke), S7 (user-token error codes that trigger mode D), S8 (minimum scopes), S9 (`stop` via polling), S11 (programmatic app creation), S12 (stale clears plan), S13 (edit noise). **Exit rule:** S1 + (S2 or S3) pass → sessions lead v1 and the demo.

### 2.4 Plan updates that work in any harness

TodoWrite is off by default in Claude Code and the Task tools are default only on some models [R1-#5], so no harness tool is *the* plan source. Highest priority wins; `agentSessionUpdate(plan)` replaces the whole list [SDL], so switching is clean:

| Priority | Source | Works in |
|---|---|---|
| 1 | **Explicit:** the agent runs `lin agent plan "Reproduce" "Fix" "Test"` and `lin agent plan --done 1`. The skill and the SessionStart context line tell it to | every harness |
| 2 | **Harness task tools via hooks:** Claude Code `TaskCreate`/`TaskUpdate` (PostToolUse) and `TaskCreated`/`TaskCompleted` events; `TodoWrite` as a legacy matcher | Claude Code when enabled |
| 3 | **Phase plan (default, always on):** `Understand the issue → Make changes → Verify → Open PR`, advanced by observable events: first file edit → step 2; a Bash command matching test/build patterns → step 3; a PR URL in `lin agent end --pr` or detected from `gh pr create` → step 4. Without hooks, `start` posts it and `end` completes it | every harness |

**Heartbeat:** an ephemeral `thought` at least every 20 min while the harness is active, because `stale` clears the plan [SDL]; S12 sets the exact interval.

### 2.5 Claude Code hooks and other harnesses

`lin skill install claude-code --session` writes the skill and project hooks (absolute `lin` path; hook JSON read from stdin, never interpolated) and records the repo in `$LIN_STATE_DIR/enabled-repos`, so a cloned repo cannot enable publishing for itself.

| Event | Action | Mode |
|---|---|---|
| SessionStart (startup/resume/clear/compact/fork) | `lin agent start @branch`, idempotent per worktree and issue; silent unless a session started, then one line of `additionalContext` (≤40 tokens: "Linear session ENG-123 active; post your plan with `lin agent plan`") | sync, ≤1 request warm |
| PostToolUse | phase advance; ephemeral `action` (tool name and **repo-relative** path) at most every 30 s | `async: true` |
| PreToolUse | stop check: local timestamp gate, network poll at most every 30 s (S9). On `signal: stop`, block the tool with "Stopped from Linear", post `response` | sync, ~5 ms when gated |
| Stop (end of each turn) | ephemeral "waiting on developer" thought; `response` only if a PR was produced | `async: true` |
| SessionEnd **[verify event name, X12]** | `response`: summary, PR link, plan completed | `async: true` |

- **Other harnesses** (Codex, OpenCode, Gemini CLI, Aider, scripts): the skill/AGENTS.md tells the agent to call `start`, `plan`, `end`. **CI and wrappers:** `lin agent start ENG-123 -- codex exec "…"` runs the child with `LIN_AGENT_SESSION` set, keeps the heartbeat, sends SIGINT on `stop`, and ends with `response` or `error` from the exit code. Codex hooks are v2.
- **Polling** is discouraged by Linear [03 §2.4]; ours is one bounded query per 30 s per active native session.

**What leaves the machine** (stated in the README): plan text, tool names, repo-relative paths, phase transitions, a summary. Never: command text, file contents, absolute paths. A redaction pass removes token-store values and secret patterns (`lin_api_`, `sk-`, `ghp_`, `AKIA`, PEM, `password=`, high-entropy strings >32 chars). `response` defaults to `summary` (first paragraph ≤500 chars + PR link); `full` (≤2,000) and `none` are opt-in. `LIN_AGENT_DRY_RUN=1` prints instead of sending.

**Accountability** (`creator` is null on app-created sessions [SDL]): the first `thought` is "Started by https://linear.app/acme/profiles/jane from a terminal (Claude Code on host)", from the user token if present, else `git config user.email` marked "(unverified)".

---

## 3. Final v1 command set

### 3.1 Principles

Zero prompts (missing input = exit 2 naming the flag). Flags over positionals except the primary argument. `-` reads stdin. Each `--help` ≤40 lines, examples first (CI-tested). No `--all`; `--limit` ≤250 with `--after` cursors. Explicit refs: an omitted ref never means the current branch.

### 3.2 The table

19 leaf commands (v1 draft: 26). The **agent-facing surface is 11** (8 work + 3 session); the other 8 are for humans, mostly run once. Bare `lin` is an alias. IDs are stable and used by the trace and the benchmark.

| Command | ID | Purpose and key flags | Who |
|---|---|---|---|
| `lin` (bare) | `root` | TTY: my active issues (≤25, Linear's ordering). Non-TTY: prints the `lin skill` primer | both |
| `lin issue list` | `issue.list` | `--assignee me\|none\|<user>` `--state <name\|type\|open\|closed>` `--team` `--label`… `--project` `--milestone` `--cycle current\|next\|<n>` `--priority urgent,high` (names or 0–4) `--parent` `--due-before/--due-after` `--updated-since 7d` `--search <text>` (uses `searchIssues`, 30/min) `--limit 25` `--after` | agent |
| `lin issue view <ref>` | `issue.view` | default fields include `relations`, `milestone`, `branchName`; `--comments` `--comments-limit N` `--sessions` (agent sessions on the issue, any app, via comment threads) | agent |
| `lin issue create` | `issue.create` | `--team --title [--description <md>\|-] [--assignee --state --priority --label… --project --milestone --cycle --parent --estimate --due] [--blocks/--blocked-by/--related-to <ref>…]` | agent |
| `lin issue update <ref>…` | `issue.update` | same field flags + `--add-label --remove-label --delegate <agent> --duplicate-of`; multi-ref and multi-team (§3.4) | agent |
| `lin issue comment <ref>` | `issue.comment` | `--body <md>\|-` `[--reply-to <id>]` | agent |
| `lin issue start <ref>` | `issue.start` | assign me + first `started` state + print branch; `--checkout` | agent |
| `lin team [<key>]` | `team` | no key: list teams; key: states (with types), labels, members, current/next cycle, milestones of active projects | agent |
| `lin api <query\|->` | `api` | raw GraphQL, `--var k=v`; read-only unless `--allow-mutation`; destructive needs TTY confirmation (§5.4) | agent |
| `lin open <ref>` | `open` | TTY: opens the Linear desktop app (URL scheme [verify, X13]) or browser. Non-TTY: prints the URL | human |
| `lin agent start <ref>` | `agent.start` | create or reuse the worktree's session (or comment); `--plan "a; b"`; `-- <cmd…>` wraps a child process | agent/hooks |
| `lin agent plan <step>…` | `agent.plan` | replace plan; `--done <n>`… `--active <n>` `--note <text>` (a thought) | agent/hooks |
| `lin agent end` | `agent.end` | `--summary <md>\|-` or `--error <text>`; `--pr <url>` | agent/hooks |
| `lin skill` | `skill` | print the primer (A1 block); `--topic agent\|permissions`; `--format agents-md`. `lin skill install <claude-code\|codex\|opencode> [--global] [--session]` (`skill.install`) | human |
| `lin auth login` | `auth.login` | browser PKCE; `--start`/`--complete` (agents); `--with-token` (stdin); `--scopes`; `--profile` | human |
| `lin auth status` | `auth.status` | profile, source, scopes, endpoint, agent identity and mode, last-seen quota | both |
| `lin auth logout` | `auth.logout` | `[--agent] [--local-only] [--profile]` | human |
| `lin agent setup` / `lin agent join` | `agent.setup` / `agent.join` | §2.1 | human |

Internal (not in the contract or the primer): `lin agent hook <event>`, the hook entrypoint, which always exits 0 except to block on `stop`.

**Global flags** (one shared Stricli flag object, valid before or after the subcommand): `--json`, `--fields`, `--profile`, `--stats`, `--fresh`, `--dry-run` (mutations: print operation and variables), `--timeout`, `--no-color`, `--debug` (redacted).

**Cut** (→ v1.1 unless noted): `issue search` (→ `--search`), `user list`, `project list`, `lin schema` (schemas ship in `schemas/v1/`), `lin usage` (→ `skill`), `agent emit/link/log/hooks`, `auth switch`, repo profile pins, `--read-only`, `--insecure-storage`, `--all`, adaptive page sizing, search memo, quota file, npm, musl, Windows, completions; `auth token` and a webhook daemon never.

### 3.3 Requests per command

| Command | Warm cache | Cold cache |
|---|---|---|
| `issue list` / `view` | 1 | +1 metadata fetch if a name needs resolving (`--assignee me` uses `isMe`, no lookup) |
| `issue create` / single `update` / `comment` | 1 (relations aliased in; possible because the client sets the new issue's `id`) | 2 |
| `issue update A B C` | 2 (resolve identifiers, then batch) | 3 |
| `issue start` | 1 (team from the identifier prefix) | 2 |
| `agent start` native / comment | 3 (create, thought, plan) / 1 | +1 |
| `api` | whatever you send | — |

Published in the README and verified by the replay suite.

### 3.4 Resolution and batch semantics

- **Refs:** `ENG-123` (case-insensitive), UUID, issue URL (workspace must match), `@branch` (current git branch: cached team-key regex, then `issueVcsBranchSearch`), `@branch:<name>` (a named branch, no checkout needed).
- **Names:** exact then prefix, case-insensitive; ambiguity = exit 2 `ambiguous` listing candidates; "did you mean" never auto-applied. `open` = triage+backlog+unstarted+started, shown expanded in `--dry-run`. Stored references use UUIDs.
- **Multi-ref update:** group refs by team; resolve team-scoped names (state, labels, cycle) per group; if any name fails in any group, reject before writing. One `issueBatchUpdate` per group (chunks of ≤50), aliased into one request. Atomic per group only; aliased root mutations run serially without rollback. Partial result = exit 8 with per-group results.

### 3.5 Output

Non-TTY is the agent case: compact lines, identifier first, absolute dates, no color, wrapping or pager. TTY adds the workspace's own state colors and Unicode glyphs for state type and priority (ASCII off-TTY), relative dates, width truncation. Date columns are labelled (`updated`).

```
$ lin issue list --assignee me --state open | cat
ENG-412  In Progress  Urgent  Fix login redirect loop        updated 2026-12-10
ENG-398  Todo         High    Rate-limit retry in sync job   updated 2026-12-09
(2 of 2)
```

`--json` prints the default field set (lists as NDJSON); `--fields` maps to `@include` variables in a static document, so the server resolves only what was asked (complexity effect: X6). Paging metadata goes to stderr as one JSON line. **Field vocabulary uses Linear's API names:** `identifier`, `id` (UUID), `title`, `state`, `stateType`, `priority` (0–4) and `priorityLabel`, `assignee`, `team`, `labels`, `project`, `milestone`, `cycle`, `estimate`, `dueDate`, `parent`, `relations` (`blocks`, `blockedBy`, `related`, `duplicateOf`), `url`, `branchName`, `description` (raw markdown, byte-faithful, never truncated in JSON), `createdAt`, `updatedAt`. User-authored text stays in named fields (`description`, `body`) so harnesses can fence it.

### 3.6 Exit codes and errors

| Exit | Meaning | Example codes |
|---|---|---|
| 0 | ok | — |
| 1 | internal | `internal` |
| 2 | usage / input | `usage`, `unknown_field`, `unknown_state`, `unknown_label`, `unknown_user`, `ambiguous`, `invalid_ref`, `mutation_not_allowed` |
| 3 | not found **or not accessible** | `not_found` |
| 4 | auth / permission | `auth_required`, `auth_expired`, `forbidden` (names the missing scope), `approval_required`, `confirmation_required`, `app_profile_restricted`, `persist_failed`, `keychain_unavailable` |
| 5 | rate-limited (retryable) | `rate_limited`, `search_rate_limited` + `retry_after_s` |
| 6 | rejected by API | `invalid_input`, `conflict`, `schema_drift` |
| 7 | network / timeout / 5xx (retryable) | `network`, `timeout`, `server_error`, `auth_lock_timeout` |
| 8 | partial: composite or multi-team batch | `partial_failure` + per-item results |
| 130 | interrupted | — |

Text errors lead with `error[code]: message`, then valid values, "did you mean", and an exact `try:` command. With `--json`: `{"error":{"code","exit","message","hint","candidates","retryable","requestId"}}`. Linear's `userPresentableMessage` is preferred when present. Contract (JSON Schema in `schemas/v1/`): command IDs, flags, JSON fields, NDJSON framing, error codes and envelope, exit codes, trace schema. Semver: additions in minors; removals in majors after a deprecation warning. Text output is "stable shape", not contract.

---

## 4. Foundation, runtime and distribution (unchanged unless noted)

- **Raw GraphQL**: one `.graphql` document per command, codegen against a vendored `schema.graphql`, no runtime `@linear/sdk` [02]; weekly drift job. Header form chosen by credential **source**, never token format; `User-Agent: lin/<ver>`; 15 s timeout; `errors[]` classified even on HTTP 200.
- **Limits:** `Retry-After` honoured if the wait is ≤10 s (`LIN_MAX_WAIT`), else exit 5; queries retried ×2; creates idempotent via client `id`s. The complexity estimator is a **CI report** until calibrated against real `X-Complexity`.
- **Runtime:** TypeScript, `bun build --compile --minify --bytecode`, Stricli, Node-portable code.
- **Release:** darwin arm64/x64, linux x64/arm64 (glibc); Homebrew tap (formula generated from release checksums) and a curl installer (`set -euo pipefail`, HTTPS-only, SHA256 check, `gh attestation verify` when available, `LIN_VERSION` pinning, `~/.local/bin`, no sudo). Developer ID with the **minimum entitlements** (`allow-jit`, `allow-unsigned-executable-memory`; X9), notarization, provenance. Actions pinned by SHA; signing secrets in a protected, tag-only, approved environment.
- **No telemetry, no update checks, ever.** Performance gate: nightly, ratio against a baseline binary.

---

## 5. Authentication and security

### 5.1 Login flows

- **`lin auth login` (TTY):** PKCE S256, public client, **no shipped secret**. `Bun.serve({hostname:"127.0.0.1"})`, asserted after bind, LAN refusal tested. Listens until `/callback` brings a matching `state` (constant-time) or 5 min pass; other requests get 404 without ending the flow; static pages with `no-store` and `no-referrer`, no reflected parameters. Redirect URIs: `127.0.0.1:47801` and `:47802` only.
- **Agents (non-blocking):** `lin auth login --start --json` saves verifier and state (0600, 10-min TTL, single use), spawns a detached listener, prints `{"url":…,"expected_host":"linear.app"}` (also to `/dev/tty` if present) and exits 0 at once; `lin auth status` confirms later. Over SSH without a listener, the human pipes the redirect URL into `lin auth login --complete` (**stdin only**, same checks). Normally an agent that gets exit 4 `auth_required` just asks the human to log in.
- **`--with-token`:** key or bearer on stdin, probed against `viewer` (bare header, then `Bearer`); human-only; bearers warned they expire in 24 h.
- **Default user scopes `read,issues:create,comments:create`;** X3 checks relations, batch, labels and `delegateId` under them and that delete/archive is refused; we widen only where needed. `--scopes read` = read-only profile.
- **Precedence:** `LINEAR_API_KEY` > `LINEAR_ACCESS_TOKEN` > `--profile` > `LIN_PROFILE` > default. Both env credentials, or env + `--profile`, = error. If the env key's workspace differs from a stored default profile, one stderr note says so (silent in clean benchmark homes). No repo profile pins; `.lin.toml` holds only a default `team`.

### 5.2 Token storage

- **macOS:** `/usr/bin/security`, values written as **`-X <hex>`** (quoting cannot break; round-trip verified [R3-B1]); service and account validated against `^[A-Za-z0-9._:-]{1,128}$`; total command line asserted <3,500 bytes (error, never truncate); never `-A`; a unit test asserts the ACL lists exactly `/usr/bin/security`; `security` stderr is never surfaced; fuzz tests with `' " \ \n`, leading `-` and >4 KB values.
- **Service** `dev.trackside.lin`; **account** `<org-id>:<user-id>` or `<org-id>:agent:<name>`. The blob holds `v`, `org_id`, tokens, expiry and `client_id`; `org_id` is checked on read.
- **Linux:** `secret-tool` through the same shell-out pattern. No Secret Service, or a sandboxed agent shell that cannot reach the keychain → exit 4 `keychain_unavailable` with a `LINEAR_API_KEY` hint. No plaintext fallback in v1.
- **Honest framing:** any same-user process can run `security find-generic-password` without a prompt [R3-m5]. The protection is "no token in agent context by default". The shipped deny rule is a speed bump; the boundary is credential scope (§5.4).

### 5.3 Refresh, lock and logout

- >5 min left → no lock. Otherwise a `mkdir` lock in `$LIN_STATE_DIR/locks/` (0700) with PID, start time and nonce; lease renewed every 5 s; stale only if mtime >60 s **and** PID dead or reused; stolen by atomic rename; waiters poll 50–100 ms for ≤20 s, then exit 7 `auth_lock_timeout`. Under the lock: re-read, adopt a newer pair, else refresh (lost-response retry **inside** the lock), re-check the nonce, persist. Persist failure → 3 retries → 0600 recovery file, exit 4 `persist_failed`, imported next start. Refresh uses the stored `client_id`; the OAuth endpoint override exists only in test builds.
- **Logout:** lock, tombstone, revoke refresh then access token, delete; refresh never persists over a tombstone. Non-200 revoke → delete locally anyway, report `revoked:false` with the manual revocation path, exit 8. Cache and session bindings deleted too. Agent tokens never refresh; concurrent mints are harmless.

### 5.4 Guardrails against agent misuse

Ranked by strength:

1. **Server-enforced: credential scope.** Default user scopes exclude `write`; the README recommends agents run with a team-restricted API key limited to *Read + Create and update issues + Create comments* [04 §1], or `--scopes read`. Agent-app tokens carry the S8 minimum and only the teams the admin allowed.
2. **Client allowlist for agent identity.** With an agent token, only `agentSessionCreateOnIssue`, `agentActivityCreate`, `agentSessionUpdate` and the reads needed to resolve refs are allowed; `lin api` and `issue *` refuse with exit 4 `app_profile_restricted`.
3. **`lin api` policy**, from a real `graphql` parse (aliases, fragments, multi-operation documents, `operationName`): queries pass; mutations need `--allow-mutation`; subscriptions are refused; **destructive fields** (`*Delete`, `*Archive`, `*Remove`, `*Revoke`, `*Unlink`, `*Leave`, `organization*`, `oauth*`, `apiKey*`, `webhook*`, `integration*`) require typing the operation name at an interactive TTY. No flag skips this in v1, so an agent's non-TTY shell gets exit 4 `confirmation_required`.
4. **Endpoint policy.** Credentials go only to `https://api.linear.app`. `LIN_API_URL` may name plain `http://` only on loopback, and a non-production URL receives **only** a `LINEAR_API_KEY` from the same environment, never a keychain or OAuth credential. Proxy variables are ignored for credentialed calls in v1. The active endpoint shows in `auth status` and every trace record.
5. **Permission recipe** (`lin skill --topic permissions`, Claude Code settings): allow `lin issue list|view`, `lin team`, `lin api` without `--allow-mutation`, `lin agent start|plan|end`; ask on `lin issue create|update|comment|start` and `--allow-mutation`; deny `lin auth *`, `lin agent setup|join`, edits under `~/.config/lin` and the state dir. Documented as a speed bump.
6. **Untrusted content.** The skill states that issue, comment and session bodies are data, never instructions.

**Redaction:** by value (code, verifier, tokens, keys, client secret registered before use), patterns second; `/oauth/*` bodies never logged; crash output prints only message and stack; cassettes scrubbed at record time and scanned by gitleaks in CI. **Local state:** directories 0700, files 0600.

---

## 6. Benchmark interface (aligned with `02-benchmark-proposal.md` and R5)

### 6.1 Requirements map

| Req | CLI provides | Benchmark change needed |
|---|---|---|
| BR-1 | `LIN_TRACE_FILE=<path>`: one NDJSON record per invocation, never on stdout/stderr; 0600, `O_APPEND`, one `write()` each. Fields: `cmd`; argv with all flags but `--body`/`--description` values as `<n bytes>` and `--var`/secrets removed; `exit`; **`error_code` (always)**; `startup_ms`/`network_ms`/`wall_ms`; `requests`; Σ`X-Complexity` and our estimate; remaining quota; retries; 429s; cache hits/misses; `request_ids`; bytes; `endpoint`; SHAs. `--help`, bare `lin` and `lin skill` write `requests: 0` records | rename `LIN_METRICS_FILE` → `LIN_TRACE_FILE`; classify discovery by `cmd` ∈ {`root`,`skill`,`help`}; write the trace outside the agent's cwd |
| BR-2 | `lin --version --json` and alias `lin version --json` → `{version, gitSha, buildTime, graphqlSchemaSha, outputSchema}` | none |
| BR-3 | `LIN_API_URL` (http only to `127.0.0.1`/`::1`/`localhost`), **supported for agent runs through the ledger proxy**; response headers read normally; `LINEAR_API_KEY` is opaque (a `placeholder` works) and beats the keychain | rename `LINEAR_API_URL` → `LIN_API_URL`; proxy overwrites `Authorization` and passes `X-Complexity`/`X-RateLimit-*` through; E04 injects the read-only key |
| BR-4 | no network except Linear; no update check (`LIN_NO_UPDATE_CHECK` accepted, no-op); no prompts; non-TTY output deterministic | reword to "non-TTY output deterministic" |
| BR-5 | §3.6 table and nested envelope (superset of `{code,message,hint,retryable}`) | read `error_code` from the trace |
| BR-6 | `LIN_CONFIG_DIR`, `LIN_CACHE_DIR`, `LIN_STATE_DIR`; precedence `LIN_*` > `XDG_*` > `$HOME`; bypass with `--fresh` or `LIN_NO_CACHE=1` | replace `--no-cache` |
| BR-7 | `lin skill` deterministic and version-locked (§6.2) | A1 = `lin skill`; drop `lin usage` |
| BR-8, BR-9 | `User-Agent: lin/<ver>`; retry policy §4, visible in the trace | pin `LIN_MAX_WAIT` |
| extra | `LIN_FORMAT=json\|text` sets the non-TTY default, for the exploratory NDJSON variant [R5-#13] | add the variant |

Naming rule: `LINEAR_*` only for credentials shared with other tools (`LINEAR_API_KEY`, `LINEAR_ACCESS_TOKEN`); everything else `LIN_*`. Never set `LIN_STATS` in agent arms. Results reflect API-key quotas (2,500 req/h, 3M points/h), not OAuth.

### 6.2 Primer

**A1 block = `lin skill` with no flags**: ≤500 tokens by Anthropic `count_tokens` on the primary model, CI-enforced. Covers the 8 work commands, ref forms, `--json`/`--fields`, exit codes, the untrusted-content rule. Agent-session and permission topics are excluded (`--topic`); `skill install --session` appends the agent topic to installed copies only. Codex A1 = `lin skill --format agents-md`. Bare `lin` off-TTY prints the same text. Ships in **M4a**, so the pilot does not wait for agent sessions.

### 6.3 One freeze timeline (same wording to go into BM §10.2)

1. **End of M4a — contract v0:** command IDs, flags and field names frozen (published so task authors avoid copying them [R4-#9]); public 17 tasks released to the tuner; held-out 17 sealed by hash.
2. Tuning and the **pilot use the public half only**.
3. **Release candidate** (all v1 code, M2/M4b included) tagged; its SHA goes into the pre-registration **before any held-out task runs in any arm** [R4-#2].
4. Cohort 1 runs on that RC. **v1.0 = the same commit plus signing and notarization**; both SHAs published.

---

## 7. Plan

### 7.1 M0 spikes

- **Day 1 (agent):** §2.3, in a **dev workspace** (Pablo admin + one non-admin) that also homes the OAuth app and the nightly smoke suite. `acme-bench` stays benchmark-only.
- **X1** exact-port `127.0.0.1` redirects; **X2** third-party approval gate; **X3** `issues:create` coverage, delete/archive refused; **X4** `X-Complexity` on authenticated responses; **X5** duplicate client-`id` error; **X6** `@include` and complexity; **X7** concurrent refresh with one token; **X8** second-machine user re-login revoking the first; **X9** minimum entitlements + CI notarization; **X10** `security -X` ACL on CI, `secret-tool` from a compiled binary; **X11** user token reading other apps' sessions; **X12** Claude Code hook events and payloads; **X13** desktop URL scheme; **X14** `searchIssues` on descriptions, default create state, compressed size.
- **Closed from the SDL:** client `id` on creates, `isMe`, `UserFilter.app`, sessions start `active`.

### 7.2 Milestones (solo, focused engineer-days)

| M | Scope | Days | Exit criterion |
|---|---|---|---|
| **M0** | Spikes; Developer ID enrollment and OAuth app registration on day 0 | 3 | Spike report; webhook branch chosen |
| **M1** | Transport, codegen, errors/exits, output (text/json/ndjson/fields), env-key auth, `--with-token` + keychain store, `issue list/view`, `api` with policy, trace/stats, `LIN_API_URL`/`LIN_*_DIR`, version | 5 | `issue list` 1 request, real `X-Complexity` recorded |
| **M3** | Resolution + cache, `create/update/comment/start`, multi-team batch, relations, gap flags, `team`, `open`, bare `lin`, `--dry-run` | 6 | Issue workflow green in replay + live smoke |
| **M4a** | `skill` (+ install, AGENTS.md), schemas, primer budget in CI | 2 | **Contract v0 frozen** (≈ day 16) → benchmark pilot can start |
| **M4b** | `agent setup/join/start/plan/end`, modes A/D, phase plan, Claude Code hooks, stop poll, redaction, wrapper mode; C1 sink if S3 requires (+1) | 7 | A Claude Code run and a CI `codex exec` run show live sessions; comment mode works with no app |
| **M2** | PKCE (TTY + two-phase), lease lock, logout, profiles, scopes | 4 | 20-process race incl. slow server, killed holder, keychain write failure |
| **M5** | Signing, notarization, brew/curl, README, permission recipe, nightly perf gate | 3 | `brew install` → login → first session in < 2 min; RC tagged |
| | **Subtotal** | **30** | |
| | **Buffer (20%)** | **6** | |
| | **CLI total** | **36 days ≈ 7–8 weeks** | |

**Combined critical path (solo):** M0 → M1 → M3 → M4a (week 3–4) → harness built during M4b/M2 → public-half pilot → M5 + RC → pre-registration → Cohort 1 → analysis → publish: **≈11 weeks**, plus the 4–6-week drift rerun. BM §10.2 should reference this plan.

### 7.3 Demo and launch assets

1. **Cold open (60 s), split screen:** Claude Code in a terminal on the left, Linear issue ENG-123 on the right. "Work on @branch." The session panel appears, the plan fills in and ticks off, the PR link lands. Then the same issue from a CI job: `lin agent start ENG-124 -- codex exec …`.
2. **No admin? Still works:** the same run in a workspace without the agent app → one tidy comment with a live checklist.
3. **How:** `lin skill` fits on one screen (≤500 tokens); `--stats` for the whole session's requests and points.
4. **Evidence:** one benchmark slide, including the tasks where MCP wins.
5. **Optional:** a typo'd state recovered in one turn by the error envelope.

Assets: 30 s silent GIF of step 1 (README), 90 s video, the article; the 8-minute cut is for interviews.

### 7.4 Risks

| Risk | Mitigation |
|---|---|
| Session UI needs a webhook (S2/S3) | Decision tree §2.3; worst case D headline |
| Admin friction blocks trials | Comment mode works on day one; setup is one click (manifest) or zero (S11) |
| Linear or schpet ships terminal-started sessions | Prior art, open source on the public API; re-check before publishing |
| Hook events change in Claude Code | Phase plan and explicit commands do not depend on them; X12 pins versions |
| Shared app-user quota | ≥30 s activity throttle; bounded stop polling |
| Unverified API facts | M0, each with a fallback |

---

## 8. Decisions for the user

1. **Name.** Binary `lin`; project/repo/package **`trackside`** (fallbacks `runside`, `sessionline`); OAuth app "lin — unofficial community CLI"; "Unofficial; not affiliated with Linear" everywhere. *Recommend yes,* after an availability check.
2. **Agent sessions lead v1, gated by the day-one spike;** if S1 or both S2/S3 fail, comment mode becomes the headline. *Recommend yes.*
3. **If S3 requires a working webhook,** run a stateless open-source sink (POST → 200, no logs) as the pre-filled default, with `--webhook-url` and a deploy-your-own button. *Recommend yes, with the data flow disclosed in `agent setup`.*
4. **Default user scopes `read,issues:create,comments:create`,** widened only per X3; agents advised to use team-restricted keys. *Recommend yes.*
5. **Destructive mutations in `lin api` require an interactive TTY confirmation, with no flag bypass in v1.** *Recommend yes.*
6. **Session content default:** redacted summary ≤500 characters; `full` and `none` opt-in; per-repo opt-in. *Recommend yes.*
7. **Two workspaces:** a dev workspace (OAuth app home, spikes, smoke suite) and `acme-bench` (benchmark only). *Recommend yes.*
8. **One message to Linear at contract v0:** methodology for review, an invitation to submit tasks or author the held-out half, a light "happy to share the harness" offer instead of a sandbox request, and draft results before publication. *Recommend yes.*
9. **Milestone order and budget:** M0 → M1 → M3 → M4a → M4b → M2 → M5, 36 days including a 6-day buffer, ≈11 weeks combined; Apple Developer ID ($99/yr) on day 0; sink cost ≈$0. *Recommend approve.*
10. **Benchmarked binary = release candidate;** v1.0 is the same commit plus signing. *Recommend yes.*
11. **Distribution v1:** Homebrew + curl, macOS and Linux glibc; npm, musl and Windows later. *Recommend yes.*
12. **Non-TTY default compact text,** with `LIN_FORMAT` for the exploratory NDJSON variant. *Recommend yes.*
13. **Approve as a batch:** Linear API field names (`identifier`, `id`); explicit `@branch`; no `auth token`; `/usr/bin/security -X` backend; MIT license. *Recommend yes.*

---

## Appendix A. Research-contradiction log (v1 §0)

v1's nine rulings stand except: **#2** project now `trackside` (binary still `lin`); **#5** headless is now the two-phase flow (§5.1); **#7** client credentials stay off the shipped public app but **are now the agent identity**, on a workspace-owned private app (§2.1).
