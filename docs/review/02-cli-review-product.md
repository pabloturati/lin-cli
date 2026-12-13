# 02 — Product review of `01-cli-proposal.md`

*Reviewer stance: role-play of a senior Linear engineer who cares about product craft, plus the hiring manager reading this as a portfolio piece. Date: 2026-12-12. Scope: positioning, v1 cut, ergonomics, brand risk, demo. This review does not cover auth or transport correctness except where they affect the product. The proposal itself was not edited.*

---

## Verdict

**The engineering is strong, the product is blurry, and the most impressive idea is buried.**

As a hiring signal, this document shows someone who reads API docs closely, respects rate limits, thinks about failure modes, and is honest about weak evidence. That is real and rare. Read as a product, though, it pitches a *spec* ("output you can treat as a contract, and published numbers") and not a thing someone would want. A Linear engineer skimming §1 sees a table where the column for us wins on "published JSON Schemas" and "complexity budget enforced in CI". Those are good engineering habits, not reasons to switch from schpet/linear-cli, which already has 1k stars, OAuth, a keyring, a skill, hooks and exit codes.

The one feature that would make someone at Linear lean forward is in row 6 of the table and §5.8, gated behind a spike: **a local Claude Code run shows up in Linear as a native agent session, and Claude's todo list becomes the Linear plan as it works.** That is the product. Everything else (contracts, receipts, benchmark) is the proof that it is built well. Right now the hierarchy is upside down.

Second problem: v1 is not "small and excellent". It is 20+ commands, four auth flows, multi-profile support, three keychain backends, six release channels, a schema command, a skill installer, hooks and a benchmark harness, estimated at 31 engineer-days, which is optimistic. "~20 commands vs 100+" is a nice line in a table, but the *system* is large.

**Would it impress Linear?** The craft habits would. As written, the positioning would get "nice, another Linear CLI, with a benchmark". With the reframe below, it could get "wait, how did you get Claude Code sessions into the agent panel?"

---

## Top 5 recommendations

1. **Make one product claim, and lead with it.** Rewrite the pitch around the outcome: *"Your local coding agent, working in Linear like a teammate: its plan, progress and PR show up on the issue, live."* The CLI commands, contract and benchmark come second, as the reasons the agent can do this cheaply and reliably. Open the demo with the Linear UI, not the terminal (finding 1, 9).
2. **Fix naming and the "official" posture before anything goes public.** Drop "linear" from the repo/package name, give the OAuth app a name that reads as unofficial on the consent screen, add a one-line "not affiliated with Linear" disclaimer, and present the benchmark as complementary to Linear's MCP, shared with Linear before it is published (findings 4, 5, 10).
3. **Cut v1 to about 12 commands and one auth path for each identity.** Defer multi-profile, `auth switch`, `--insecure-storage`, Linux musl, npm per-platform packages, `lin schema` as a command, `project list`, `user list` and raw `agent emit`/`agent plan`/`agent link`. Spend the saved days on making the session feature excellent (finding 6).
4. **Correct the competitive table and reconcile the numbers.** joa23 already has an app-actor mode and linctl already reads agent sessions. Linear also has first-party coding-agent integrations (verify which ones are current). The demo's "~185 points" contradicts §1.3's "~733 points". A Linear engineer will check these, and one wrong number costs more credibility than ten right ones earn (findings 2, 3).
5. **Add a thin layer of human delight that feels like Linear.** Bare `lin` should show my issues. In a TTY, use the workspace's own state colors and Linear's priority glyphs, add `lin open <ref>` to deep-link into the desktop app, accept `7d` for durations, and use Linear's vocabulary (`identifier`, not `key`). It costs only a few days, and it is the difference between "agent tool" and "something I'd use myself" (findings 11–14).

---

## Findings

### Positioning and differentiation

**1. [major] The headline sells the spec, not the product.** *Location:* §1.1 pitch, §1.2 table, §1.3.
"One request per command, output you can treat as a contract, and published numbers behind every claim" describes properties, and no user problem. The §1.3 list ("it respects their API", "it uses their toolchain") reads as flattering the audience, and Linear engineers will notice that. The real differentiator (local agent runs as native Linear agent sessions) is row 6 of 7.
*Fix:* Rewrite §1.1 as an outcome: *"`lin` lets the coding agent on your laptop work in Linear the way cloud agents do: it picks up the issue, posts its plan, streams progress, and links the PR, all from the terminal and cheaply."* Move contract rigor and receipts into a "why it's reliable" subsection. Replace §1.3 with 2–3 sentences that show rather than tell.

**2. [major] The competitive claim on agent sessions overstates novelty.** *Location:* §1.2 table, "Agent platform" row; §9 Risks "our moat".
Research [06 TL;DR, joa23, linctl] says joa23 has an "Agent/App" actor mode and linctl has agent-session commands. Neither appears in the table, so "nobody combines" reads as unresearched to anyone who knows the space. It also does not address Linear's own first-party coding-agent integrations, which a Linear engineer will think of first.
*Fix:* Add joa23 and linctl columns, or a footnote, and say exactly what is new: *proactive* sessions created from a *local* run, with the plan driven by the agent's own todo list and bound per worktree. Add a sentence on how this relates to Linear's official agent integrations: they run in the cloud and are delegated from Linear, while this covers the local session they cannot see. That is a sharp, honest angle. Verify the current list of official integrations before writing it.

**3. [major] Numbers that contradict each other.** *Location:* §1.3 item 1 ("~733 points") vs §8 demo step 3 ("~185 points").
Research [README] says ~185 points is the query *without* labels, and ~735 with `labels(first: 10)`. The demo would show the cheaper, less realistic number next to an SDK comparison that includes labels. That is the apples-to-oranges move the proposal criticizes in others.
*Fix:* Use one query shape, state it ("50 issues with state, assignee and 10 labels"), and use the same figure everywhere. Prefer the measured `X-Complexity` value from M1 over the estimate.

**4. [major] Naming invites "is this official?" confusion and overlaps Linear's terminology.** *Location:* §0 #2, §3.3 ("lin CLI" OAuth app), §9 decision 1.
`linear-agent-cli` puts Linear's trademark at the front, and "Agent" collides with Linear's own Agent platform vocabulary. `juanbermudez/linear-agent-cli` already exists [06]. The OAuth consent screen will say "lin CLI wants to access your workspace" with no hint that it is a third-party community project. Admins approving third-party apps [04 §2.7] will ask exactly that. `lin` is a good binary name. The rest is not.
*Fix:* Give the repo/package a distinct name that describes the product and doesn't start with "linear" (e.g. something about "session" or "relay"; it should not include "Linear"). Name the OAuth app something like "lin (community CLI)", and set its description and homepage to the repo. Put "Unofficial; not affiliated with Linear" in the README header and in `lin --version`. Read Linear's brand guidelines on third-party use of its name and logo before choosing.

**5. [major] The benchmark framing risks reading as "we beat Linear's MCP".** *Location:* §1.2 "Honest framing", §8 demo step 4, §9 decision 5.
The proposal is commendably honest ("publish the tasks MCP wins"). But a public chart titled "CLI vs Linear's official MCP" will be read as a scorecard against Linear's own product, by a candidate who wants to work there. Asking Linear for a sponsored sandbox (decision 5) *and* publishing a head-to-head is awkward if Linear has no say.
*Fix:* Frame it as "which interface fits which agent task" with MCP as a peer. Recommend MCP where it wins, in the README. Send Linear the methodology and draft results before publishing. Drop the sandbox ask, or make it a light "happy to share our harness" offer, not a request.

### Scope: is v1 the right "small and excellent" cut?

**6. [major] v1 is broad in infrastructure even though the command list is small.** *Location:* §3 (4 login flows, profiles, 3 storage backends), §4.3 (6 release channels incl. musl), §5.2 (20+ commands), §8 (31 days).
For a portfolio piece, every week before the demo works is a week the incumbent ships (schpet released 4.2 alphas daily [06]). Several items have little product value in v1:
- `auth switch`, multi-profile and `.lin.toml` profile pins: most users have one workspace.
- `--insecure-storage`, Linux musl builds, npm per-platform `optionalDependencies` packages.
- `lin schema` as a command: publishing `schemas/v1/*.json` in the repo is enough.
- `project list` and `user list`: name resolution already removes the lookup turns these exist for.
- `agent emit|plan|link` as public commands: if the hooks do it, agents should not hand-craft protocol messages. They add surface area, docs and contract obligations.
- `issue search` vs `issue list`: consider `issue list --query`, so there is one list command to learn.

*Fix:* v1 = `issue list/view/create/update/comment/start`, `team view`, `api`, `auth login/status/logout`, `agent start` + `agent hooks install` + `agent log`, `usage`, `skill install`. That is about 12 commands. Move everything else to v1.1. Re-estimate honestly; 31 days for this scope plus signing and notarization of a Bun binary is optimistic.

**7. [major] The "wow" feature carries the most risk and has the weakest fallback.** *Location:* §2.6 spike, §3.6, §5.8, §9 decision 3.
The session feature depends on (a) `agentSessionCreateOnIssue` working without a webhook, (b) a workspace *admin* installing a third-party app with `actor=app`, and (c) Claude Code hook payloads being stable. Point (b) is a serious adoption problem: an individual engineer at a 200-person company cannot try the headline feature without asking IT. And every session in every workspace would appear as authored by "lin", not by "Claude Code" or "Codex", which is confusing in Linear's UI.
*Fix:* Treat the spike as the first thing done (day 1–2), before M1. Document a "bring your own app" path (`LINEAR_OAUTH_CLIENT_ID`, already in §3.3) so a user can register an app named after their agent ("Claude Code — Pablo"), and say so in the README. Show the agent name in the session's first `thought` ("Claude Code (local) is working on this"). If the spike fails, stop calling it v1 and change the pitch, rather than shipping a CLI whose headline is missing.

**8. [minor] Activity volume may become noise in Linear's UI and load on the API.** *Location:* §5.8 item 2 (PostToolUse ephemeral action, ≤1 per 5 s; Stop uses the last assistant message).
An hour-long Claude Code run with one ephemeral activity every 5 s is up to 720 activity writes per session. Ephemeral activities are replaced in the UI, but they still cost requests. Using the last assistant message as `response` can post long, code-heavy text, or text that is sensitive to the user, into a shared workspace.
*Fix:* Emit actions only on plan-step transitions or at most every 30–60 s. Cap and summarize the `response` (first paragraph plus PR link, max ~500 chars) and make the full text opt-in. Say in the README exactly what leaves the machine.

### Demo

**9. [major] The demo runs inside-out.** *Location:* §8 "Demo to Linear".
It opens with install and `lin issue list` (which every CLI has), spends a step on receipts, and ends with `lin schema` and reading generated codegen types. That last step is interesting to a reviewer of the code, not to a viewer of the demo. The memorable moment is step 2, and it should be the first 60 seconds.
*Fix:* (1) Cold open: split screen, Claude Code in a terminal, the Linear issue on the right; type "work on @branch". The agent panel lights up, the plan appears and ticks off live, the PR link lands. (2) "How": `lin usage` is 300 tokens and the whole skill fits on one screen. (3) Receipts: `--stats` on the same workflow, total requests and points for the entire session. (4) One benchmark slide including where MCP wins. (5) Optional: the error envelope recovering a typo'd state in one turn. Cut the codegen read; link it in the README. Make a 30-second silent GIF of (1) for the README, since that GIF *is* the marketing.

**10. [minor] The demo assumes Linear's attention.** *Location:* §8 heading "Demo to Linear (8 minutes)".
Nobody at Linear will give eight minutes before seeing a 30-second clip. Plan for an async first impression.
*Fix:* Plan for a README GIF, a 90-second video and the article. The 8-minute version is for an interview loop.

### Ergonomics, defaults, output: does it feel like Linear?

**11. [minor] Jira vocabulary in a Linear tool.** *Location:* §5.5 field vocabulary (`key`), §9 decision 12.
Linear calls `ENG-123` the issue **identifier** (the API field is `identifier`); "key" is Jira's term. A Linear engineer will notice in the first `--json` example. Also `stateType` mixes naming styles with the flat fields.
*Fix:* Use `identifier` (or `id` for the human ID and `uuid` for the UUID, which is shortest for agents; pick one and document it). Keep everything else Linear-native: `status`/`state` as the UI says, `priority` with Linear's labels (No priority, Urgent, High, Medium, Low).

**12. [minor] The text output is correct but has no Linear feel.** *Location:* §5.4.
The piped output is right for agents. The TTY version is described only as "same columns, state colored". Linear's identity is its visual language: the workflow state's *own* color and type glyph (backlog, unstarted, started, completed, canceled circles), priority bars, and an assignee shown compactly. The date column in the list example has no header or label, so it is unclear whether it is updated, created or due.
*Fix:* In a TTY, use each workflow state's configured color (already in the cached team metadata) and Unicode glyphs close to Linear's status and priority icons, and fall back to ASCII off-TTY. Label the date implicitly ("2d ago" in the TTY, `updated` in `--fields`) and document which date it is. Put a TTY screenshot in the proposal, because taste is judged visually.

**13. [minor] Missing the opinionated default.** *Location:* §5.2.
Linear's home is "My issues". The fastest, most Linear-like default would be that bare `lin` (or `lin my`) shows my active issues in the current cycle, sorted the way Linear sorts them. Today `lin` with no arguments presumably prints help.
*Fix:* Bare `lin` in a TTY = my active issues (one request, ≤25 rows). Off-TTY it prints the ≤300-token `usage` primer instead, which also fixes agent discovery. Add `lin open <ref>` (opens the Linear desktop app via its URL scheme, falling back to the browser). It is tiny and keyboard-first, and humans will love it.

**14. [minor] Small ergonomic rough edges.** *Location:* §5.2 flags.
- `--updated-since -P7D` exposes the ISO-8601 duration syntax. Accept `7d`, `2w` and `yesterday`, and pass `-P7D` to the API.
- `--state open|closed`: Linear has no "open/closed"; it has state types. Keep the aliases, but document them as `open = triage+backlog+unstarted+started`, and show the expansion in `--dry-run`.
- `issue view` prints `state: In Progress (started)`. The type in parentheses is API noise for humans; show it only in `--json`.
- `--comments [N]` with an optional value is a known parsing trap (`--comments ENG-1`). Use `--comments` plus `--comments-limit`.

**15. [minor] Exit code 8 contradicts the batch semantics.** *Location:* §5.2 ("issueBatchUpdate … one transaction") vs §5.6 (exit 8 "partial success (batch or composite)").
If the batch is one transaction, it cannot partially succeed. The composite case (aliased `issueUpdate` + `issueRelationCreate` in one document) *can*, because mutation fields run serially without rollback.
*Fix:* Limit exit 8 to composites, and spell out the per-item result shape in the error schema.

**16. [minor] An 89 MB binary will be noticed.** *Location:* §4.1 accepted costs.
A Linear engineer who cares about craft will compare it with schpet's Rust binary (~2 MB class). The decision is defensible (TypeScript is Linear's stack, readability, codegen), but "accepted costs" undersells how visible it is in `brew info`.
*Fix:* Measure the compressed download now and state it in the README with the reason in one sentence. Watch Bun size flags, and keep the Node-portable path real so a `node`-based install exists for people who care.

### Document as a portfolio artifact

**17. [minor] The document opens with internal bookkeeping.** *Location:* §0 decision log before §1.
A hiring manager reads the first screen and decides whether to continue. Opening with "nine inconsistencies across the reports" signals process, not product. The dense `[04 §2.5]` citations are right for an internal spec but heavy for a reader outside the project.
*Fix:* Put a one-page summary first (pitch, the demo GIF frame, the 12 commands, the one number) and move §0 to an appendix. Keep the citations, but in footnote style.

**18. [minor] `lin api` sits awkwardly next to the cost claims.** *Location:* §5.2 `lin api`, §1.2 "1 request per command".
A raw passthrough can issue any query at any cost. That is fine as an escape hatch, but the "complexity budget enforced in CI" claim does not cover it.
*Fix:* Exclude `api` from the claim explicitly, print `X-Complexity` on stderr in a TTY for `api` calls, and have the skill tell agents to prefer typed commands.

---

## What's already great

- **Honesty as a feature.** The admission that the "13K tokens" argument is mostly obsolete, that prior studies found CLIs take more turns, and that MCP will win some tasks (§1.2) is exactly the intellectual posture Linear hires for. Keep it prominent.
- **It respects Linear's API.** `first` on every connection, complexity budgets in CI, bounded retries that honor `Retry-After`, a 60 s memo for the 30/min search limit, and quota state persisted so `auth status` costs nothing. Nobody at Linear will worry this tool hurts their infrastructure.
- **Taste in what to leave out.** No delete or archive, no `auth token`, no TUI, no telemetry, no daemon, no prompts. Explicit `@branch` instead of implicit current-issue inference is the right, slightly unfashionable call.
- **Errors are excellent.** `error[unknown_state]` with valid values, a did-you-mean suggestion and an exact `try:` command, in one turn, is better than anything in the current landscape.
- **Worktree-bound sessions.** Binding the session to the worktree hash so parallel agents just work is a detail that shows real use of agents, and none of the competitors document it [06 idea 4].
- **`issue start` as a composite** (assign, first started state by position, branch name) is the right kind of command: one opinionated verb that replaces three tool calls.
- **Idempotent creates via a client-generated `id`** (pending the spike) and set-semantics updates show careful thinking about agents retrying.
- **The TodoWrite → Linear plan idea** is the best idea in the document. Build the product around it.
