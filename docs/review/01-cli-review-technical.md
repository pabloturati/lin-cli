# Review 01: CLI proposal, technical correctness and feasibility

*Reviewer lens: technical correctness and feasibility. Subject: `docs/proposal/01-cli-proposal.md` (dated 2026-12-12). Inputs: `docs/BRIEF.md`, `docs/research/README.md` and reports 01–09, plus primary sources checked on 2026-12-12:*
- *Linear's published SDL (`packages/sdk/src/schema.graphql`, 1,633,303 bytes, fetched 2026-12-12), cited below as **[SDL]**;*
- *Linear developer docs (OAuth, Agents);*
- *Claude Code docs (hooks, tools reference);*
- *Stricli docs and a downstream Stricli user.*

## Verdict: **ready with changes**

The core issue CLI holds up well: raw GraphQL with codegen, the transport, exit codes, output contract, PKCE login with an API-key path, and the cache. Several of its **[spike]** items can be closed today from the SDL.

**Agent-session mode, the flagship demo, is not ready.** Its credential model does not work beyond a single admin on a single machine. Its v1.1 fallback does not fix the underlying problem. Its main hook mapping (TodoWrite → plan) does not fire on current Claude Code defaults. Finding 1 is a blocker for committing M4 as written. It does not block M0–M3.

The headline claims also need tightening: "1 request per command", "~6 ms", and "measured ~733 points". The pitch is "published numbers behind every claim", so any overstatement here costs credibility.

---

## Findings

### Blockers

#### 1. The agent identity model only works for one admin on one machine, and the fallback has the same problem
- **Location:** §0 row 7; §2.6; §3.1 item 4; §3.6; §5.8 (including the "if the spike fails" fallback); §8 M4 and demo step 2.
- **Problem:** v1 agent mode depends on an `actor=app` PKCE install of the shipped public app. Four facts work against it:
  1. **Admin only.** Only a workspace admin can install with `actor=app` [03 §2.1][04 §2.4]. Linear's Agents page says "admin permissions are required". A non-admin developer cannot run `lin auth login --actor app` at all.
  2. **One credential per workspace.** Linear's OAuth page says: "Updating an authorization-code app installation replaces its current access and refresh credentials." A second admin, or the same admin on a second laptop, who runs `--actor app` silently kills the first machine's app token. The refresh lock in §3.5 is per machine, so it cannot protect a credential shared across machines. Every developer's runs would also post as the same app user and share one 5,000 req/h bucket. §2.6 calls that bucket "separate", which hides this.
  3. **Agent apps need webhooks.** The Agents page says an agent app must "enable webhooks and select 'Agent session events'". For our *public* app, that means a webhook URL we own receives `AgentSessionEvent`s from every workspace that installs it. Linear disables webhooks that keep failing [01 §5.1]. So "no server" probably becomes "a tiny always-200 endpoint", which §2.5 rules out.
  4. **The fallback does not escape this.** §5.8 falls back to "v1.1 with a user-registered private app". That app also needs the webhook category, an admin install, and a single per-workspace credential. Only the URL owner changes.
- **Evidence:** https://linear.app/developers/agents ("admin permissions are required"; enable webhooks + "Agent session events"); https://linear.app/developers/oauth-2-0-authentication ("Updating an authorization-code app installation replaces its current access and refresh credentials"; "A client-credentials request replaces an existing authorization-code app installation"); [03 §2.1, §5 Q2]; [04 §2.4].
- **Fix:**
  - (a) State the supported topology plainly: *"agent mode = one workspace admin, one machine, demo/solo use"*. Change §1.2's row "Claude Code runs appear as native Linear agent sessions" to match.
  - (b) Add these to the M0 spike list:
    - a webhook URL is required, and what happens if it 404s;
    - a second `--actor app` install from another machine invalidates the first;
    - session creation works without `app:mentionable` / `app:assignable`.
  - (c) Make the real fallback **user-identity mirroring**: a comment thread on the issue, updated by `lin agent emit` with the human's token. Linear won't render it as a native session, but it works for every user, needs no admin, and needs no webhook.
  - (d) If native sessions stay, budget a stub webhook endpoint (for example a Cloudflare Worker that verifies the signature and returns 200) and say so in §2.5 and §7.4.
  - (e) Keep the multi-user design (per-user app identity) for v2 behind client credentials on a private app. Note that client credentials *replace* the authorization-code install [OAuth docs], so the two modes cannot coexist in one workspace.

### Major

#### 2. Headless login breaks the no-prompt guarantee and hangs agent tool calls
- **Location:** §1.3 point 4 ("The binary never prompts"); §3.1 item 3; §3.9; §5.1 ("Zero prompts, ever").
- **Problem:**
  - Paste-back ("if no callback arrives, the user can paste back the redirect URL") is an interactive stdin prompt. That directly contradicts §1.3 and §5.1.
  - The agent-relay mode (`--json` emits `verification_url`, then *waits on the port* for up to 5 minutes) blocks inside the agent's Bash call. Claude Code's Bash tool times out by default at 2 minutes. Either the call dies with the listener, or the agent session stalls.
- **Evidence:** [04 §4] (paste-back is a prompt in schpet); [09 Input] ("never require a prompt"); proposal §3.1.
- **Fix:** Replace both modes with a **two-phase, prompt-free flow**:
  - `lin auth login --start --json` generates the verifier and `state`, persists them in a 0600 file with a 10-minute TTL, prints the URL, and exits 0 at once.
  - The browser then redirects to a loopback port. That works if a listener is running (for example from a backgrounded `lin auth login --listen`). If nothing listens, the browser shows a connection error but the address bar still holds `code` and `state`.
  - `lin auth login --complete '<redirect-url>'` (argv or stdin) finishes the exchange.

  This also covers SSH with no port-forward. Keep the blocking listener only for interactive TTY use.

#### 3. "One request per command" is the pitch, but several v1 commands cannot meet it
- **Location:** §1.1 pitch; §1.2 table ("1 request per command"); §5.2; §7.2 ("one request when the cache is warm"); §2.3.
- **Problem:** The contract is stated unconditionally, but these cases break it:
  - **Cold cache.** Any name resolution needs a metadata fetch first. Every fresh benchmark arm starts cold (§7.5 point 6).
  - **`issue update A B C`** must resolve identifiers to UUIDs before `issueBatchUpdate`, because `ids: [UUID!]!` [SDL; 01 §3.5].
  - **`agent start`.** `agentSessionCreateOnIssue` then `agentActivityCreate(thought)` cannot be chained in one document. The create input has no client `id`, so the second call needs the returned session id [SDL `AgentSessionCreateOnIssue` = `externalLink, externalUrls, issueId`].
  - **`--limit` above about 170 with labels, or `--all`.** These paginate by design (§2.3).
  - **`@branch`** falls back to `issueVcsBranchSearch`.
  - **`agent log`** needs two hops (see finding 10).
- **Evidence:** [SDL] as cited; proposal §2.3 and §7.2.
- **Fix:**
  - Reword the claim to *"one request per command on a warm cache for single-entity reads and writes; every extra request is visible in `--stats`"*.
  - Publish a per-command table of expected requests (cold and warm) in `lin schema` or the README.
  - Have the benchmark report requests per task, not per command.
  - For `issue create`, document that relations can be aliased into the same request *only* because `IssueCreateInput.id` lets the client know the new UUID in advance (see finding 8).

#### 4. Numbers are misquoted or labelled "measured" when they are estimates
- **Location:** §1.3 point 1; §1.3 point 4; §4.1 table; §8 demo step 3.
- **Problem:**
  - §1.3 says "**Our measured example** is 1 request and ~733 points, against 152 requests and ~21.8k points". Research [02 §3.1–3.2] got 152 requests from a **mock server**. The 733 and 21.8k points are **estimates from our own formula** ("It is still an estimate: the server reports the real value in `X-Complexity`"). [01 §2.6] adds that `X-Complexity` has never been seen on an authenticated response.
  - The demo (§8 step 3) quotes "**~185 points**" for "the same query". 185 is a different shape: [01 §2.5] gives `first: 50` with no labels. So §1.3 and §8 contradict each other, and the demo compares a labels-free query with an SDK run that fetches labels.
  - "Startup is about 6 ms [07 Table 2]" misreads the source. 6.5 ms is a bare `@linear/sdk` import program with no CLI framework. [07 Frameworks] measures Stricli compiled at **10.9 ms without bytecode**, and nobody measured it with bytecode. The per-call `/usr/bin/security` read adds about 10 ms [04 §5.2]. The proposal's own gate is "< 15 ms".
- **Evidence:** [02 §3.1 method, §3.2 caveat]; [01 §2.5–2.6]; [07 Table 2 vs Frameworks table].
- **Fix:**
  - Label these figures as "estimated (mock)" until M0 or M1 captures real `X-Complexity` values.
  - Use one query shape in both places: `first: 50` + `labels(first: 10)` ≈ 733 against the SDK's ≈ 21.8k.
  - Quote startup as "target < 15 ms; measured value published at M1". Include the keychain read in the measured path, or state that it is excluded.

#### 5. The Claude Code hook design targets a tool that is off by default
- **Location:** §5.8 item 2; §8 demo step 2 ("TodoWrite-derived plan").
- **Problem:**
  - Claude Code's tools reference says `TodoWrite` is "Disabled by default in favor of `TaskCreate`, `TaskGet`, `TaskList`, and `TaskUpdate`". Even those task tools "are available by default only on Opus 4.7, Sonnet 4.6, Haiku 4.5, and earlier models". On current default models neither fires unless the user opts in (`CLAUDE_CODE_ENABLE_TODO_TOOLS=1`). A PostToolUse matcher on `TodoWrite` will usually never trigger, and the demo's "plan" would be empty.
  - **SessionStart** fires on `startup`, `resume`, `clear`, `compact` and `fork`, and its plain stdout is **injected into Claude's context**. `lin agent start` called from it must be idempotent (reuse the worktree's session) and silent.
  - **Synchronous network hooks** add 150–250 ms to every tool call. Claude Code supports `"async": true` for command hooks.
- **Evidence:** https://code.claude.com/docs/en/tools-reference (TodoWrite / Task tool availability); https://code.claude.com/docs/en/hooks (`async`, SessionStart sources and stdout-to-context, `last_assistant_message` on Stop).
- **Fix:**
  - Map the plan from `TaskCreate`/`TaskUpdate` (PostToolUse) and the `TaskCreated`/`TaskCompleted` events, with `TodoWrite` as a legacy matcher. Have `hooks install` print a note that the user's model may need task tools enabled.
  - Add an explicit `lin agent plan` path the skill tells the agent to call, so the plan works without hooks.
  - Mark PostToolUse/Stop hooks `async: true`.
  - Make the SessionStart handler emit nothing on stdout, or a deliberate one-line `additionalContext`.
  - Use Stop's `last_assistant_message`. That closes the payload spike for Stop, but truncate it and redact it (it can contain code or secrets). The claim "file bodies are never sent" does not cover the assistant's own text.

#### 6. `issue update` with several refs breaks on cross-team input, and the docs misdescribe its failure mode
- **Location:** §5.2 "How the command set saves turns" (`issueBatchUpdate`); §5.6 exit 8.
- **Problem:**
  - `issueBatchUpdate` "Applies the same update input to one to 50 issues… a failed update rolls back the other updates" [SDL]. `stateId`, `labelIds` and `cycleId` are **team-scoped** [01 §4]. `lin issue update ENG-1 OPS-2 --state "In Progress"` therefore has no single valid `stateId`, and the whole transaction fails.
  - §5.6 lists exit 8 "Partial success (batch or composite)". A batch is all-or-nothing, so only aliased composites can partially succeed. Aliased root mutations run serially and are not transactional.
- **Evidence:** [SDL `issueBatchUpdate` description]; [01 §4 Status/Labels/Cycles rows].
- **Fix:**
  - Group refs by team and resolve team-scoped names per group.
  - Send one `issueBatchUpdate` per team, aliased in one document. Document that atomicity holds *per team group*, and return exit 8 with per-group results.
  - Reject before any write if a name does not resolve in every group.
  - Correct the exit-8 row to read "composite or multi-team batch".

#### 7. The 31-day scope has no buffer and carries v1 machinery a portfolio piece doesn't need
- **Location:** §8 milestones (4+6+5+7+5+4 = 31 days "plus the parallel benchmark work"); §2.2–2.3; §3.3–3.4; §4.3.
- **Problem:**
  - The plan has zero contingency. M0 alone holds about 12 spikes plus external dependencies: Apple Developer enrollment, which can take days; OAuth app registration; a sponsored workspace request.
  - The benchmark proposal adds about 4–5 weeks of the same person's time, overlapping M3–M5 (02-benchmark §"Setup… Pilot… Cohort 1").
  - Several items cost real days for little v1 value:
    - a home-grown complexity estimator used as a **hard CI gate**, even though real `X-Complexity` is unverified [01 §2.6];
    - adaptive page sizing (`floor(2500/est_cost_per_node)`);
    - persisted quota memo, plus a 60 s search memo;
    - **four** secret backends (`security`, `Bun.secrets` on Linux, `secret-tool`, file);
    - three redirect ports plus `localhost` twins;
    - six release targets (darwin ×2, linux glibc/musl ×2) on brew, curl and npm with provenance;
    - `--all`, `.lin.toml`, `--read-only` set in three places.
- **Evidence:** proposal §8; 02-benchmark-proposal timeline (lines 489–493); [01 §2.6]; [07 Open questions 1, 4].
- **Fix:**
  - Hold 20% (about 6 days) as buffer.
  - Cut for v1:
    - npm channel and musl targets;
    - `Bun.secrets` (use `security` on macOS and `secret-tool` on Linux: one shell-out pattern, plus opt-in file);
    - adaptive page sizing (fixed nested `first` values, `--limit` ≤ 100);
    - search memo and quota persistence;
    - the `localhost` twins (see finding 11).
  - Make the complexity check a **report**, not a gate, until M1 calibrates it against real `X-Complexity` captured in replay cassettes.
  - Move Developer ID enrollment to day 0.

### Minor

#### 8. Several M0 spikes can be closed now from the SDL
- **Location:** §2.4; §2.6; §8 M0; §5.3; §3.9.
- **Problem:** Facts the proposal gates on M0 are already settled by the SDL [SDL, fetched 2026-12-12]:
  - `IssueCreateInput.id` and `CommentCreateInput.id` exist: "The identifier in UUID v4 format. If none is provided, the backend will generate one."
  - `IssueRelationCreateInput.id` also exists. That makes relation creates idempotent as well, so §2.4's "never retried blindly" can be relaxed.
  - `UserFilter.isMe: BooleanComparator` exists, which answers [01 Q4]. Use `assignee: { isMe: { eq: true } }`; no `viewer` lookup is needed.
  - `UserFilter.app: BooleanComparator` exists ("installed application rather than a person"). That solves app-user lookup for `--delegate <agent>`, which [03 Q6] left open.
  - `agentSessionCreateOnIssue` "**Starts an active session**…", which answers [03 Q3] about initial status.
  - `IssueRelationCreateInput.issueId` accepts identifiers.
- **Evidence:** [SDL] type definitions named above.
- **Fix:**
  - Mark these resolved in M0, and spend the freed time on finding 1's spikes.
  - Still capture the error returned for a **duplicate client `id`**, so that "already exists" can be recognised (§2.4 assumes a code nobody has observed).

#### 9. The refresh lock is under-specified
- **Location:** §3.5.
- **Problems:**
  - Breaking an `O_EXCL` lock after "30 s stale" is racy: two waiters can both delete and recreate it.
  - Waiters have no specified poll interval or maximum wait.
  - The lock path ignores `LIN_CONFIG_DIR`/`XDG_STATE_HOME`.
  - The mock token server test needs a token-endpoint override that §3.8's endpoint policy does not allow for.
- **Mitigating fact:** Linear's 30-minute rule exists "to recover the replacement credentials". A second refresh with the old token within 30 minutes probably returns the *same* pair, so the race is less fatal than §3.9 assumes. Confirm this in M0 [04 §10 Q2].
- **Evidence:** OAuth docs (30-minute recovery text); [04 §4] ("This needs a design spike").
- **Fix:**
  - Use a `mkdir` lock with the PID and a timestamp, plus a PID-liveness check (`process.kill(pid, 0)`). Steal stale locks by atomic `rename`.
  - Poll every 50–100 ms for up to 20 s, then exit 7 with `code: auth_lock_timeout`.
  - Put the lock under the state dir.
  - Allow a loopback `LIN_OAUTH_URL` for tests only.
- **Related spike to add to M0:** does a *user-actor* re-login on a second machine (with `prompt=consent`) revoke the first machine's grant? The "installation update replaces credentials" rule might apply to it.

#### 10. `agent log <issue>` has no direct query path
- **Location:** §5.2 `agent log`; §2.6.
- **Problem:**
  - `Issue` has no `agentSessions` field, and the root `agentSessions` takes only pagination arguments (`after, before, first, includeArchived, last, orderBy`) with no filter [SDL]. Sessions are reachable only through `Comment.agentSession` ("The earliest agent session associated with this comment").
  - Reading *other apps'* sessions with a user token is still unverified [03 §5 Q5], yet §5.2 states it as fact ("user identity OK").
- **Evidence:** [SDL `type Issue`, `Query.agentSessions`, `Comment.agentSession`].
- **Fix:**
  - Implement it as `issue(id) { comments(first: 25) { nodes { agentSession { id status appUser { name } activities(first: 20) { … } } } } }` in one bounded query, and budget its complexity.
  - Mark the cross-app read as **[spike]**.

#### 11. The `localhost` redirect twins contradict the research and can fail at runtime
- **Location:** §3.3 Redirect URIs.
- **Problem:**
  - [04 §2.5] recommends `127.0.0.1` and calls `localhost` "NOT RECOMMENDED" (RFC 8252 §8.3).
  - The listener binds only `127.0.0.1` (§3.1). A `localhost` redirect can resolve to `::1` and get connection refused.
  - The twins buy nothing, because the CLI chooses which `redirect_uri` to send.
- **Evidence:** [04 §2.5, §9].
- **Fix:** Register only the `127.0.0.1` ports. One or two ports are enough once the two-phase flow from finding 2 exists.

#### 12. Keychain backend details, and the exfiltration framing
- **Location:** §3.4; §3.7 (`auth token` omitted "to prevent exfiltration"); §3.8 permission recipe.
- **Problems:**
  - Items created via `/usr/bin/security` trust that Apple tool, so **any** same-user process can read them without a prompt (`security find-generic-password -s lin -w`). The deny rule in Claude Code is a command-prefix match, and `security -i <<<…` or `sh -c` gets around it. Dropping `auth token` therefore barely raises the bar.
  - The JSON blob contains quotes, which need escaping in `security -i` input.
  - Sandboxed agent shells (Claude Code or Codex sandbox modes) may be unable to reach `securityd` or loopback at all. That is a failure mode the proposal does not mention.
- **Evidence:** [04 §5.1, §9 threat model]; [07 Native modules table].
- **Fix:**
  - State in §3.7 that the protection is "no token in agent context by default", not "agents cannot read the token".
  - Hex-encode the stored value (`-X`), or base64 it.
  - Detect keychain failure and exit 4 with a hint to use `LINEAR_API_KEY`.
  - Revisit per-binary ACLs once Developer ID signing makes the designated requirement stable (§3.4 already plans to).

#### 13. Stricli has no real global flags
- **Location:** §5.2 "Global flags".
- **Problem:** Stricli parses flags at the leaf command. A downstream user (getsentry/cli PR #709) had to add an argv preprocessor so `--verbose` worked before the subcommand. Stricli's integrations offer a `global` option, but what it does needs checking.
- **Evidence:** https://bloomberg.github.io/stricli/docs/features/argument-parsing/flags; getsentry/cli PR #709 (via search).
- **Fix:**
  - Define the global flags as one shared object spread into every command's flag spec, and test that `lin --json issue list` and `lin issue list --json` behave the same.
  - Check that a custom `--version --json` does not clash with Stricli's built-in version handling.
  - Measure the effect of the lazy loader inside a single-file `--compile --bytecode` build in M1. Its benefit there is not measured [07].

#### 14. Smaller inconsistencies and missing failure modes
- **Location and fix, item by item:**
  - **Search memo vs. cache policy.** §2.2's 60-second search memo writes issue data to disk, but §7.2 says "Issues themselves are never cached in v1". Keep the memo in memory only, or drop it (finding 7).
  - **Env key shadows the repo pin.** §3.2: `LINEAR_API_KEY` silently overrides a `.lin.toml` pin, which can write to the wrong workspace. Warn on stderr (or error, as with `--profile`) when the env key's org differs from the pinned profile's org.
  - **Keychain account collisions.** §3.4: account `<org-id>[:app]` collides with two profiles in one org, which [04 §6] allows. Key the account by `<org-id>:<user-id>` or by profile name.
  - **Token type detection.** §3.1 item 2: `--with-token` accepts "an API key (or an OAuth bearer)" but gives no detection rule. The `lin_api_` prefix is unverified [04 §1]. Try the bare header, then retry once with `Bearer` on 401.
  - **Not found vs. forbidden.** §5.6: `issue(id:)` "fails if the issue does not exist or you cannot access it" [01 §3.5]. With team-restricted keys the two look identical. Document `not_found` as "not found or not accessible" instead of promising separate 3/4 exits.
  - **Disengage requests.** §5.8 item 3 claims AIG compliance, but a local CLI cannot receive a human's `stop` signal [03 §2.3–2.4]. Either poll `agentActivities(filter: {agentSessionId, type: prompt})` cheaply from a throttled PreToolUse hook and block on `stop`, or drop "respects disengage" from the compliance claim.
  - **Flaky performance gate.** §4.3: a p50 < 15 ms gate on shared GitHub macOS runners will flake. Each new binary also pays the about 0.75 s first-run scan [07 Table 1]. Run warm-up runs, gate on a ratio against a baseline binary, or move the gate to a nightly job.
  - **Concurrent trace writes.** §7.5 point 2: `LIN_TRACE_FILE` written by parallel processes needs `O_APPEND` and one `write()` per record so lines don't interleave.
  - **`--read-only` for `lin api`.** §3.8 requires parsing the document to find the operation type, including multi-operation documents and `operationName`. Budget a lazy-loaded `graphql` parse, or a strict tokenizer.

---

## What the proposal gets right
- **Raw GraphQL with codegen over a vendored schema.** No runtime `@linear/sdk` dependency. This is well supported by [02 §3]: N+1 requests, over-fetching, and `Unknown` for transport errors.
- **The `@include`-based field selection** keeps documents static and validated. Its complexity accounting is correctly flagged as a spike.
- **Every research contradiction is settled** in §0. The exit-code table is coherent and matches gh/schpet where it matters.
- **Rate-limit facts are quoted correctly:** 2,500/3M and 5,000/2M per hour, 10k per query, search 30/min. The 400-point OAuth break-even is correct arithmetic (2,000,000 / 5,000).
- **Auth fundamentals are right.** Public PKCE client with no secret, S256 only, client credentials permanently off on the shipped app, `--with-token` on stdin with no secret flags, strict profile resolution, opt-in plaintext only.
- **Client UUIDs for idempotent creates** is a good call, and the SDL now confirms it is possible. Aliasing relation mutations into one request is feasible because root mutations run serially and the new issue's UUID is known in advance.
- **Subscriptions, webhooks and daemons are kept out of v1**, with the right reasons (undocumented subscription auth [01 §5.2]; public HTTPS needed for webhooks).
- **Honest positioning:** MCP deferral and `fields` are acknowledged, and the proposal commits to publishing the tasks MCP wins.
- **The benchmark interface points** (trace file, deterministic non-TTY output, cache as an explicit factor, credential isolation) are concrete and testable.
