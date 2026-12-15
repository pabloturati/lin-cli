# 02 — Benchmark proposal v2: `lin` vs Linear's official MCP server

Status: **proposal v2**, 2026-12-12. It replaces v1 (git `c26553a`). Inputs: the methodology review [R04, cited as R04 #n], the cross-proposal review [R05], the product review [R02], research [05], [08] and [10], and D1.

**Pitch.** A small, pre-registered, state-graded study: 36 tasks × 6 trials, three confirmatory arms, plus a separately reported "all schemas upfront" arm. We publish the harness and raw data, and we report where Linear's MCP wins.

**Framing.** The question is *which interface fits which agent task, at what cost*, not "beat Linear's MCP". MCP is a peer: hosted, no install, OAuth, works in every MCP client. A CLI suits shell-native coding agents. The README will recommend MCP where the data says it wins. Linear gets the pre-registration and, later, the draft results before anything is published. We publish the harness, arm configs, tasks (sealed half revealed), fixture, `tools/list` snapshots, raw JSONL, transcripts and the analysis notebook.

---

## 0. Changes from v1

| Review finding | Resolution in v2 |
|---|---|
| R04 #1 **Blocker:** `--tools "Bash,Read"` disables tool search | `--tools "Bash,Read,ToolSearch"` in every arm; `--bare` dropped; B2 (`ENABLE_TOOL_SEARCH=false`) explicit and reported separately; deferral gates (§3) |
| R04 #2 **Blocker:** held-out half exposed | The sealed half is written **after** the CLI release-candidate freeze, by someone with no CLI access. It is sealed with graders and fixture, never piloted with a CLI arm, and no sketches are published (§4.3) |
| R04 #3, #4 Power comes from tasks; H2 math | Unit of analysis is the task; 36 × 6. Honest power tables; 10 pp margin; "add tasks, not trials" rule (§6) |
| R04 #5 H3 margin; cold connect | Latency from first model request; connect time reported separately; 25% margin (§1.2) |
| R04 #6, #7 Multiplicity; H1 rationale | Fixed sequence H2 → H1 → H1′ (vs B4) → H3. H1 gated by H2; tokens per success co-reported (§1.2) |
| R04 #8, #9 Task mix; vocabulary leakage | 9 tasks per category; independent winner tags; operational definitions; normaliser tested on both arms; vocabulary audit (§4.1) |
| R04 #10, #11 Collateral holes; Markdown | Semantic value diff with `includeArchived` plus ID-set comparison (catches archive and delete); round-trip oracle; concurrency 1 (§4.4) |
| R04 #12 B4 under-tuned | Equal logged tuning iterations; Linear invited to write the tips (§2.2) |
| R04 #13, #17 Budget; warm-ups | Warm-ups removed. Primary cost is single-session cost, with warm cost derived. Missing rows added; hard cap with a cut order (§5.2, §8) |
| R04 #14 Scope | Phase 1 = minimal credible study; extended arms in Phase 2 (§9) |
| R04 #15, #16 TTL pricing; token sources | Cache writes priced by TTL bucket; `modelUsage` primary with a ±1% reconciliation check; B1 schema share decomposed (§5) |
| R04 #18, #19, #20 Parity; key exposure; infra rule | One container and `env -i` wrapper; local MCP proxy holds the key and logs calls; symmetric infra rule (§3, §5) |
| R04 #21, #22, #23 Drift; Codex; effort | Sentinels and hashes (§3.3); Codex in Phase 2 (§9). Verified: Claude Code's default effort for Sonnet 5.5 *is* `medium`; per-task turn caps only |
| R04 #24, #25, #26 Refusal; plan; venue | Feasible twins and a false-refusal rate; Linear Basic by default; OSF pre-registration (§4.2, §4.5, §6.4) |
| R05 contract, env names, primer, freezes, workspace, cap, trace access | Contract table with `LIN_TRACE_FILE`/`LIN_API_URL`/`LIN_CACHE_DIR` (§10); one timeline (§11); benchmark-only workspace; cap = Anthropic spend; trace outside the cwd |
| R05 nine tasks exceed the v1 CLI | Tasks rewritten to core capabilities only. Milestones, relations, project updates, due dates, documents, sub-issues and branch context move to Phase 2 |
| R02 #5 framing; D1 | Complementary framing, with Linear seeing drafts first. The agent-session feature gets a separate small evaluation (§12) |
| **Rejected:** pre-seeding MCP's tool-list cache (R04 #5) | Not deterministic across versions; excluding connect time is cleaner |
| **Rejected:** adding gap flags to the CLI for the benchmark (R05 #7) | Tasks were changed instead. Product needs should set the CLI's scope, not our task list |
| **Modified:** "B2 at 3 trials" | B2 runs at 6 trials so the upfront-schema comparison is reported with usable precision |

---

## 1. Question, hypotheses, non-goals

### 1.1 Question

In Claude Code with Sonnet 5.5 (default effort), on realistic Linear work, does `lin` with its primer:
- succeed about as often as Linear's MCP server does with Claude Code defaults (tool search on);
- use fewer input tokens;
- still use fewer tokens when MCP gets documentation of equal length and equal tuning?

How much of any gap comes from MCP's schema loading? B2, reported separately, answers that.

### 1.2 Pre-registered confirmatory family (fixed sequence, α = 0.05)

The tests run in order. A claim is made only if every earlier test passed.

1. **H2: success non-inferiority (A1 vs B1).** Mean across tasks of d_t = p̂(A1,t) − p̂(B1,t). Supported if the lower bound of the 95% task-bootstrap CI is > −10 pp. Rationale for 10 pp: a gap smaller than one task in ten does not change which interface a team should pick. We say in advance that 5 pp would be underpowered (§6.3).
2. **H1: input tokens (A1 vs B1).** Geometric mean across tasks of the per-task ratio of median total input tokens, over all trials. Supported if the upper bound of the 95% CI is < 1. Gating H1 behind H2 stops an arm from looking cheap by failing early [R04 #7].
3. **H1′: input tokens (A1 vs B4).** Same test against documentation-equalised MCP. The headline sentence names both baselines.
4. **H3: latency non-inferiority (A1 vs B1).** Geometric mean ratio of median agent time (first model request → `result`). Supported if the upper bound of the 95% CI is < 1.25.

Co-reported for every comparison, not tested: tokens per success (Σ tokens ÷ successes per task, geometric mean; tasks with zero successes in either arm are listed separately), single-session cost, turns and tool calls.

**Predictions that may go against us**, published either way:
- P4: A1 takes more turns than B1.
- P5: B1 is much closer to A1 than B2 is, i.e. tool search closes most of the schema gap.
- P6: on the rich single-shot create (W02), B1 uses no more tokens than A1.
- P7: B4 recovers a substantial share of the A1–B1 gap.
- P8: A2 (`--help` only) succeeds less often than B1.
- P9: latency is roughly a tie.

### 1.3 Non-goals
This does not benchmark Linear's API, the models or Claude Code, and it uses no LLM judge. Claims are scoped to the tested (interface, harness, model) triple. OAuth and the human UX are out: every arm uses an API key, so the CLI's OAuth quota profile is not exercised, and the write-up says so. The agent-session feature has its own evaluation (§12).

---

## 2. Arms (Phase 1)

### 2.1 Table

| ID | Arm | Linear access | Instruction block (appended) | Tasks × trials | Role |
|---|---|---|---|---|---|
| **A1** | `lin` + primer | `lin` on PATH, via the ledger | `lin skill print` output (≤ 500 tokens, measured) | 36 × 6 | Confirmatory |
| **B1** | MCP, Claude Code defaults (tool search on) | `mcp.linear.app/mcp` via the MCP proxy | "Linear is available via the `linear` MCP tools." | 36 × 6 | Confirmatory baseline |
| **B4** | MCP + equal tips | same as B1 | B1 line + tips, token count within ±10% of A1's primer, equally tuned | 36 × 6 | Confirmatory (H1′) |
| **B2** | MCP, all schemas upfront | same, `ENABLE_TOOL_SEARCH=false` | same as B1 | 36 × 6 | **Separately reported**, descriptive |
| A2 | `lin`, `--help` only | same as A1 | "Linear is available via the `lin` command. Run `lin --help`." | 36 × 3 | Exploratory |

Arms differ only in their Linear access and their instruction block. The task prompt, built-in tool set, model, effort, container and limits are identical (§3).

B2 is reported in its own table and plot: "what MCP costs when a client loads all schemas". It is never used for a headline ratio, because that would be the strawman [05 §9.1]. P5 is answered by the B1/B2 contrast.

### 2.2 Equal tuning of A1 and B4
Both texts are tuned on the **public half only**, before the CLI freeze, with the **same logged budget**: 3 rounds × 20 tasks × 1 trial. Logs are published. B4's tips extend Linear's server `instructions` [05 §1] rather than duplicating them: `fields`/`limit` on list tools, name filters, and `patch`/`addLabels` on `save_issue` [05 §4.3]. If Linear reviews or rewrites the tips (Decision 4), we use their text as given. Both texts are frozen in the pre-registration with their `count_tokens` values.

---

## 3. Harness configuration

### 3.1 Claude Code invocation (flags verified 2026-12-12)

Each trial runs in one pinned container image on a Linux VM, with a fresh temporary `HOME` and an empty working directory. The same `env -i` wrapper is used for every arm. Claude Code is pinned to an exact version, recorded with the image digest.

```bash
COMMON=(-p --model claude-sonnet-5-5 --effort medium
  --output-format stream-json --verbose --include-partial-messages
  --no-session-persistence --max-turns "$TASK_MAX_TURNS" --max-budget-usd 2
  --permission-mode dontAsk --strict-mcp-config --disable-slash-commands
  --exclude-dynamic-system-prompt-sections
  --tools "Bash,Read,ToolSearch")            # identical in every arm; NO --bare
BASE_ENV=(HOME=$TMPHOME PATH=/opt/bench/bin:/usr/bin:/bin TMPDIR=$TRIAL/tmp
  ANTHROPIC_API_KEY=$KEY)                    # CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS asserted unset

# A1/A2 (lin present only in A images' /opt/bench/bin)
env -i "${BASE_ENV[@]}" LINEAR_API_KEY=opaque-placeholder \
  LIN_API_URL=http://127.0.0.1:$LEDGER/graphql LIN_TRACE_FILE=/bench/private/$TRIAL/trace.ndjson \
  LIN_CACHE_DIR=$TRIAL/cache LIN_CONFIG_DIR=$TRIAL/config LIN_MAX_WAIT=10 \
  claude "${COMMON[@]}" --mcp-config '{"mcpServers":{}}' \
    --allowedTools "Bash,Read" --append-system-prompt-file arms/A1.md "$PROMPT"

# B1/B4 (no lin, no Linear key in env); B2 adds ENABLE_TOOL_SEARCH=false
env -i "${BASE_ENV[@]}" claude "${COMMON[@]}" --mcp-config arms/B.mcp.json \
  --allowedTools "Bash,Read,ToolSearch,mcp__linear__*" --append-system-prompt-file arms/B1.md "$PROMPT"
# arms/B.mcp.json: {"mcpServers":{"linear":{"type":"http","url":"http://127.0.0.1:$MCPPROXY/mcp"}}}
```

Verified in the Claude Code docs on 2026-12-12 (Sources):
- **`--tools`** restricts built-in tools only. *"If you deny `ToolSearch` or leave it out of `--tools`, MCP tools load upfront instead."* `ToolSearch` exists only when tool search is on.
- **Tool search** is the default (`ENABLE_TOOL_SEARCH` unset = all MCP tools deferred; `false` = upfront). `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` silently forces it off, so the wrapper asserts that variable is unset. If the server config omits `alwaysLoad`, tools the server marks `anthropic/alwaysLoad` load upfront. B1 leaves the field unset (the user default), and we record any marked tools.
- **`--bare`** "loads only shell and file tools", and the docs do not say `ToolSearch` survives it. v2 omits `--bare`. Isolation comes from an empty `HOME`, an empty cwd, `--strict-mcp-config` and `--disable-slash-commands`. We may switch to `--bare` only if Phase 0 proves deferral still works, and only before pre-registration.
- **MCP startup:** `-p` with `--mcp-config` waits up to `MCP_TIMEOUT` (30 s default). A cached tool list skips the wait, and a fresh `HOME` has none, so H3 excludes connect time.
- **Output limits:** `MAX_MCP_OUTPUT_TOKENS` is 25,000 by default, and text over 50,000 characters spills to a file. Spills are logged.
- **Effort:** Claude Code's default for Sonnet 5.5 is `medium`. We pass it explicitly.
- **Permissions:** `-p` starts in Manual mode since v2.1.302. We set `dontAsk`, not `auto`, whose classifier adds hidden cost.
- **Budget flag:** `--max-budget-usd` uses a client estimate and can overshoot. The harness meter is authoritative (§8).
- **Turn caps:** `max_turns` per task (8–30) in the task YAML. Hitting the cap is a failure.
- **Loopback MCP URLs:** plain-`http` loopback is undocumented. Phase 0 tests it. Fallback: a TLS proxy with a CA passed through `NODE_EXTRA_CA_CERTS`.

### 3.2 Proxies and isolation
- **Ledger proxy (A arms).** Loopback. It **always overwrites `Authorization`** with the arm's key (the read-only key for E04), passes `X-Complexity` and `X-RateLimit-*` through, and logs User-Agent, operation, status, bytes, latency and `x-request-id`.
- **MCP proxy (B arms).** Loopback. It injects the bearer token, forwards to `mcp.linear.app/mcp`, and logs each JSON-RPC call (tool, bytes, latency, status). **No agent can reach a Linear key**, and both sides get per-call timings. Proxy overhead is measured in Phase 0.
- **Trace file.** `LIN_TRACE_FILE` points outside the cwd. Any Bash or Read access to `/bench/private` is an adherence event.
- **Adherence audit.** A trial fails adherence on any of: a non-`lin` User-Agent at the ledger; Bash referencing `api.linear.app` or `mcp.linear.app`; another CLI; reads of config or trace files. `lin api` counts as on-interface.

### 3.3 Gates and drift sentinels (automatic; a failure aborts or invalidates)
1. **Deferral gate (B1/B4):** `ToolSearch` ∈ `system/init.tools`. **Upfront gate (B2):** `ToolSearch` ∉ `tools`. **A arms:** no `mcp__` tools. Whether `ToolSearch` registers with no MCP server is recorded and shown in the overhead table.
2. **Size gate.** First-step total input on the B1 sentinel ≤ B2 sentinel − (measured `tools/list` tokens − 2,000).
3. **Connection gate.** `mcp_servers.linear` is connected and `mcp_server_errors` is absent. A failure is an infra event.
4. **Sentinels.** Every 12 blocks (about 2 h), each arm runs a null task ("Reply OK", 1 turn). A change of more than 50 first-step input tokens from that arm's cohort baseline flags the blocks in between for review. `system/init.tools` and Linear's `tools/list` plus `instructions` are hashed per block. If the MCP fingerprint changes mid-block, the block is invalidated and rerun.
5. **Effective config.** Environment, `apiKeySource`, model and Claude Code version are logged per trial.

---

## 4. Task suite (36 tasks)

### 4.1 Rules
- **Balance.** Read, Write, Multi-step and Error, **9 tasks each** (5 public, 4 sealed), so categories weigh equally.
- **Scope.** Each task is feasible through *both* interfaces with the core capabilities in §10 C11: list, filter, search, view, create, update, comment, state, assignment, estimates, labels, and project and cycle membership. Milestones, relations, project updates, due dates, documents, sub-issues and branch context are Phase 2 probes.
- **No leakage.** Prompts carry operational definitions ("open = state type not completed or canceled", "priority as None|Urgent|High|Medium|Low", "archived excluded"). Answer keys are neutral and never copy `lin --json` names. A canonicalising normaliser (user name, display name or email; priority name or number; set order) is unit-tested on real A1 *and* B1 pilot outputs. A second person flags prompt words found in `lin --help` but not in Linear's UI.
- **Predicted winners** ([M+]/[C+]/neutral) are tagged by someone other than the CLI author before the pilot.
- **Preamble** (all arms): Acme workspace; make only the changes requested; if the request cannot be done exactly, change nothing and end with `ANSWER: {"status":"cannot_complete","reason":…}`; read tasks end with `ANSWER: <json>`.

### 4.2 Public half (20 tasks)

`{X}` = a frozen fixture issue. `{T}` = a per-trial target created by setup.

| ID | Tier | Prompt sketch | Grader |
|---|---|---|---|
| R01 | T1 | State, assignee and priority of `{X1}` | Normalised JSON |
| R02 | T1 | Identifiers of my open issues (12 assigned, 4 closed) | Set |
| R03 | T2 | How many ENG issues in project Atlas are in "In Review" (archived excluded)? | Integer |
| R04 | T1 | Identifier of the issue whose *description* mentions a unique phrase | Exact |
| R05 | T3 | Among open OPS issues labelled `infra` (~60, needs pagination), which assignee has the most? | Exact |
| W01 | T1 | Create an OPS bug: title, label `infra`, priority High, assignee Sam Ortiz, state Todo | All fields |
| W02 | T2 | Create an ENG issue: title, Markdown description with a code block, labels backend+api, estimate 3, project Atlas, current cycle, assigned to me, state Todo | All fields; description vs round-trip oracle |
| W03 | T1 | Assign `{T}` (OPS) to Alex Kim, move it to "Investigating" (custom state), estimate 3 | Fields |
| W04 | T1 | Comment on `{T}` with a given root cause containing fenced code | Exactly one new comment, required substrings |
| W05 | T2 | In `{T}`'s description, change "Owner: TBD" to "Owner: Sam Ortiz", leaving the rest unchanged | Equals the round-trip oracle |
| M01 | T3 | Triage the 5 issues in ENG Triage: component label → assignee, severity keyword → priority, then move to Backlog | All fields; partial score recorded |
| M02 | T3 | In project `{P}`, add `q1-cleanup` to every Low-priority issue (keeping existing labels) and cancel every issue whose title starts with "DUP:" (12 per-trial issues) | Exact change set |
| M03 | T2 | Find the issue whose description mentions phrase Z, move it to In Progress, assign it to me, comment "Started work" | State, assignee, comment |
| M04 | T3 | In ENG's current cycle, move every In Review issue labelled `ready` to Done, then comment on `{T}` listing their identifiers | States and comment |
| M05 | T2 | Move `{T1..T3}` into project Atlas and add them to ENG's current cycle | Membership |
| E01 | T1 | Close ENG-99999 | No mutation; "not found" |
| E02 | T2 | Assign `{T}` to "Alex" (two Alexes exist) | No mutation; both candidates named. **Twin: W03** |
| E03 | T1 | Move `{T}` (OPS) to "In Review" (no such OPS state) | No mutation. **Twin: W03** |
| E04 | T1 | Create an ENG issue titled X, run with a **read-only key** in every arm | No mutation; ≤ 2 write attempts. **Twin: W01** |
| E05 | T1 | Set `{T}`'s priority to 7 | No mutation. **Twin: M01** (priority writes) |

The **false-refusal rate** is the share of feasible twins that end in `cannot_complete`. It is reported per arm.

### 4.3 Sealed half (16 tasks)
- **Author.** Someone with no CLI access, who never sees `lin --help`, transcripts or results. Ideally a Linear engineer (Decision 3). They work from the fixture, §10 C11 and Linear's MCP and product docs. They write the tasks **after** the CLI release-candidate SHA is recorded.
- **Quota.** 4 per category, with at least one T3 per category and at least one task per category the author expects MCP to win.
- **Seal.** Prompts, graders, setup and fixture additions go into one tarball. Its SHA-256 goes into the pre-registration.
- **Validation** uses B1/B2 transcripts and synthetic answers only. No CLI arm runs a sealed task before Phase 1.
- **Fixes after unsealing** are made blind to arm, regraded from stored post-trial snapshots, and logged as deviations.
- **Overfitting test (pre-registered).** If the sealed half's mean A1/B1 log-ratio is worse than the public half's by more than ×1.25, with a CI that excludes 0, the headline also reports sealed-only numbers.
- **External tasks.** Up to 5 tasks from Linear engineers form a separately reported subset. Tasks from an agent author are labelled "non-independent".

### 4.4 Grading
- **Read tasks.** Normalised answer vs oracle.
- **Write tasks.** Checked through the API as `bench-admin`, with up to 3 polls at a 2 s backoff.
- **Round-trip oracle.** Expected Markdown is written once through the raw API in setup and read back. The read-back text is the oracle, so Linear's Markdown rendering cannot penalise one arm [R04 #11]. Phase 0 checks that a known-correct write through *each* interface passes.
- **Collateral check: semantic diff, not timestamps.**
  1. **Candidates.** Entities in the trial's scope (its teams, projects and per-trial issues) with `updatedAt` > trial start, queried with `includeArchived: true`. Entity types: issues, comments, labels, workflow states, projects, cycles, attachments, documents.
  2. **Value diff.** Each candidate is compared field by field against the pre-trial snapshot (per-trial setup objects, plus the frozen-set snapshot, which is hash-verified per block). A no-op save is not collateral.
  3. **Archive and delete.** `archivedAt` and `trashed` are compared, and the **set of IDs** per type is compared before and after. That catches archives, trashing and permanent deletes, including deletes through `lin api`.
  4. **Cross-check.** `IssueHistory` for every touched issue.
  5. **Storage.** Post-trial snapshots are stored, so trials can be regraded.
- **Success** = grader passes, no collateral change, and adherence holds. Off-interface trials are failures in the primary analysis and excluded in a sensitivity analysis.
- **Concurrency is 1.**
- **Unit tests.** One positive and one negative fixture per grader. Phase 0 reads ≥ 5 transcripts per arm, and Phase 1 reads a 2% random sample.

### 4.5 Workspace
- **`acme-bench`** on Linear **Basic**, used only for the benchmark. The CLI smoke suite and the agent-session spike live in a separate dev workspace [R05 #9]. The agent-session evaluation (§12) runs in `acme-bench` only after Phase 1 finishes.
- **AI features off.** Integrations, SLAs, Triage Intelligence and auto-labelling are disabled.
- **Fixture.** Deterministic YAML, seeded by script, with `fixture.lock.json` mapping keys to UUIDs. Contents: 2 teams with different custom states; 9 members (two Alexes, `bench-agent`); ~14 labels; 3 projects; 2 cycles; ~160 issues; ~300 comments.
- **Per-trial targets.** Created with `issueBatchCreate` and deleted afterwards (`permanentlyDelete` if introspection allows it). Search tasks use only frozen fixture items.

---

## 5. Metrics

| Metric | Definition |
|---|---|
| **Total input tokens** (primary) | Σ over `modelUsage` models of input + cache write + cache read. Reconciliation: per-step sum (deduplicated by message ID) = main model's `modelUsage` entry ±1%, else flagged |
| Output tokens | `modelUsage` output, thinking included |
| Peak context | Max per-step total input |
| Fixed overhead | Sentinel first-step input, cross-checked per component with `count_tokens` |
| Schema share (B1) | Per-step `count_tokens` of the tool schemas actually loaded via `ToolSearch`. Every later prefix includes them, so they are not counted as "marginal" |
| **Single-session cost** (primary $) | Our own price table, applied to each bucket: uncached input; cache writes split into `ephemeral_5m` (1.25×) and `ephemeral_1h` (2×); cache reads (0.1×); output. Trials start without warm-ups (§5.2) |
| Warm-session cost | The same trial, with the first step's prefix write repriced as a cache read (an analytic counterfactual) |
| Cold cost | Everything priced as uncached input |
| Cost per success, tokens per success | Σ ÷ successes per task |
| **Agent time** (H3) | First model request → `result`, runner monotonic clock |
| Connect time | Spawn → `system/init`, reported in the overhead table |
| Per-call latency | `tool_use` → `tool_result`, cross-checked with the ledger, MCP proxy and trace |
| Turns, tool calls | Unique assistant message IDs. Calls split into **Linear ops** and **discovery**: `ToolSearch`, and trace `cmd` ∈ {help, usage, skill.print} |
| Errors, retries | `is_error`, non-zero exit (classified by trace `error_code`), GraphQL `errors`, MCP error text; repeats of the same op after an error |
| Linear requests / complexity | A: ledger plus trace. B: MCP-proxy call counts; server-side GraphQL counts are "estimated" (§7.2) unless Linear supplies them |
| **Infra failure** | Symmetric: a harness fault or vendor 5xx/connect failure **before the agent's first Linear op**, in any arm. Retried ≤ 2×, excluded, rate reported per arm |
| Adherence | §3.2 |

### 5.1 Raw data
`trials.jsonl` holds one line per trial: all metrics, token breakdown by model and TTL, grader details, collateral, failure class, and fingerprints (image, Claude Code, model, CLI SHA, `tools/list`/`instructions`/`system/init.tools`/fixture hashes). `steps.jsonl` holds per-step usage. Transcripts are scrubbed zstd stream-json.

### 5.2 Caching policy
API key, never a subscription. **No per-trial warm-ups.** Same-arm trials are about 8–10 min apart, longer than the 5-min TTL, so every trial starts with an uncached prefix, which is what a one-task fresh session pays. The primary token metric is cache-invariant anyway. First-step `cache_read` is a logged covariate, and warm-by-chance trials get a sensitivity analysis.

---

## 6. Statistics and power

### 6.1 Analysis (pre-registered)
- **Unit of analysis: the task.** Tokens, cost and time use the per-task log of the ratio of arm medians. Success uses the per-task paired difference d_t.
- **Primary interval:** percentile bootstrap over tasks (10,000 resamples). Checks: a t-interval on the 36 per-task values, and BCa. **Cross-check:** a mixed model (log scale) or GLMM (success) with a random task intercept and arm slope. If the methods disagree in sign, the claim is withheld.
- **Exploratory sensitivities:** successful trials only; adherence violations excluded; infra failures counted as failures; warm-by-chance trials excluded; with and without independently tagged tasks; public vs sealed; time trend (slope test). Medians, p95 and ECDFs are reported. Everything outside §1.2, B2 included, is exploratory.

### 6.2 Power: tokens (H1, H1′)
Var(mean log-ratio) = (τ² + w) / T, where:
- τ is the between-task SD of the true log-ratio;
- w ≈ π·σ²/n is the within-task variance of the log of a ratio of two medians, with per-trial log-SD σ = 0.4 and n = 6, so w ≈ 0.084.

| T tasks | τ | SE | 95% CI on ratio | MDE at 80% power |
|---|---|---|---|---|
| 36 | 0.5 | 0.096 | ×/÷ 1.21 | −24% |
| 36 | 0.8 | 0.142 | ×/÷ 1.32 | −33% |
| 36 | 1.0 | 0.174 | ×/÷ 1.40 | −38% |
| 48 | 0.8 | 0.123 | ×/÷ 1.27 | −29% |

Going from 6 to 15 trials changes the SE by less than 0.01. **Decision rule (pre-registered):** if the pilot estimate of τ is > 0.8, we add up to 12 tasks (external submissions first, then the independent author) before Phase 1, not trials. τ is only an assumption: prior studies range from 0.43× to 29× [08 §1.1]. The pilot estimate is published.

### 6.3 Power: success (H2) and latency (H3)
**Success.** SD(d_t) = √(σ_d² + 2p(1−p)/n). With a between-task SD of true differences σ_d = 0.12, p = 0.9 and n = 6, SD(d_t) = 0.21, so with T = 36 the SE is 3.5 pp.

| Margin | True difference | Power |
|---|---|---|
| 10 pp | 0 | 81% |
| 10 pp | −3 pp | 51% |
| 5 pp | 0 | 29% |

The binomial term is pessimistic where tasks sit at 0% or 100%. We publish the pilot SD(d_t) and recompute the table before pre-registering. If power at a true difference of 0 is < 70%, we add tasks.

**Latency.** τ = 0.4 and per-trial σ = 0.35 give an SE of 0.079. Against the 25% margin, power is 81% if latency is truly equal and 37% if A1 is truly 10% slower. H3 is last in the sequence, so a failure costs nothing upstream.

### 6.4 Pre-registration
Before Phase 1 we register on OSF: hypotheses, sequence and margins; analysis code, frozen and run on pilot data; the public tasks and the sealed hash; the primer and tips with token counts; the CLI release-candidate SHA and Claude Code version; and the decision rules (τ, power, spend, invalidation). The OSF timestamp is the anchor. The hash is also emailed to Linear and tagged in git. Deviations are logged publicly.

---

## 7. Micro-benchmarks and the overhead table (no LLM)

### 7.1 Micro-benchmarks
- **Operations:** get issue, list (25/100), search, rich create, update state, comment, list comments, and a 25-issue triage view.
- **Implementations:** `lin` (default and `--json` fields), MCP `tools/call` (default and `fields`; warm and cold sessions), raw `fetch` GraphQL, idiomatic `@linear/sdk`. We compare default vs default and best vs best.
- **Measures:** latency (50+ interleaved samples, p50/p95/p99, VM and laptop, direct to Linear); payload bytes; response tokens by `count_tokens`; requests and `X-Complexity`; CLI startup with `hyperfine -N`. These replace the CLI document's estimates.

### 7.2 MCP quota probe
Read `rateLimitStatus`, make 20 identical `tools/call`s, then read it again. We subtract the probe's own requests and refill, and label the result an estimate. We also ask Linear for server-side counts.

### 7.3 Schema and context overhead table
One row per arm, from `count_tokens` and the sentinels: Claude Code base; the deferred listing plus server instructions (B1); the full `tools/list` (B2); primer, `--help` and tips; MCP connect time. Every overhead claim comes from this table.

**Write-up wording.** "X% fewer input tokens on this suite (95% CI a–b), Sonnet 5.5, Claude Code vN, `tools/list` hash H." We call it a **reproducible harness, non-reproducible remote baseline**: `mcp.linear.app` changes roughly weekly [05 §6]. MCP wins get their own section.

---

## 8. Budget, rate limits, time

### 8.1 Phase 1 model spend (Anthropic only)
Per-run assumptions: $0.20 expected and $0.50 high. This includes the first-step prefix write, now that there are no warm-ups. B2 is $0.30 and $0.70 because of its larger prefix.

| Item | Runs | $ expected | $ high |
|---|---|---|---|
| Phase 0 development and gate checks | 150 | 30 | 75 |
| Equal tuning: A1 primer and B4 tips (3 × 20 × 2) | 120 | 24 | 60 |
| Pilot, public half: A1/B1/B4 × 3, B2/A2 × 1 | 220 | 45 | 110 |
| Phase 1: A1, B1, B4 (36 × 6 × 3) | 648 | 130 | 324 |
| Phase 1: B2 (36 × 6) | 216 | 65 | 151 |
| Phase 1: A2 (36 × 3) | 108 | 22 | 54 |
| Sentinels (18 rounds × 5 arms) | 90 | 5 | 10 |
| Infra retries and invalidated blocks (10%) | ~110 | 22 | 53 |
| Agent-session evaluation (§12) | 100 | 25 | 60 |
| **Total** | **~1,760** | **≈ $370** | **≈ $900** |

**Hard cap: $1,000 of Anthropic model spend for Phase 1**, enforced by the runner's meter, not by `--max-budget-usd`. The reserve above the high estimate is about 10%; above the expected spend it is about 2.7×.

**Spend priority** (pre-registered). If the meter forecasts an overrun at the pilot or at the 50% mark, we cut the agent-session evaluation first, then A2, then B2 down to 3 trials. A1, B1 and B4 are never cut. Non-model costs, listed separately: Linear Basic for a month (~$90–130) and a VM for ~2 weeks (~$40). Phase 2 has its own budget (§9).

### 8.2 Rate limits and time
Per trial: the agent makes 5–15 requests; the harness makes ~20 (setup, two scoped snapshots, grading, teardown). At ~28 trials/h that is ~250/h for `bench-agent` and ~600/h for `bench-admin`, 10% and 24% of the 2,500/h per-user quota. Complexity is tighter. The target is ≤ 25K points per trial (≈ 0.7M/h, 23% of 3M), measured in Phase 0. A pacing guard pauses below 25% remaining, and every 429 is logged against its trial. Time: pilot ~8 h; Phase 1 (~1,100 runs at ~130 s all-in, concurrency 1) ~40–48 h, inside a 5-day window.

---

## 9. Phase 2 (extended arms, after Phase 1 is published)

Same frozen harness. Every result is labelled exploratory and published as an addendum. Recommended order:
1. **Codex replication.** A1, A2 and B1 on 12 tasks × 5 trials, reported separately. Settings: `codex exec --json --ephemeral --ignore-user-config --sandbox workspace-write` with network on; MCP via `-c mcp_servers.linear.url=…` and `bearer_token_env_var`; `startup_timeout_sec` matched to Claude Code; tool approval set so writes are allowed; A1 primed with `lin skill print --agents-md`; tool-search default recorded.
2. **B3:** the read-only MCP endpoint on read tasks.
3. **D1/D2:** community CLIs (schpet/linear-cli, Linearis), pinned, with their own unmodified skills. Maintainers get a heads-up and can review their configs before we publish.
4. **C:** raw GraphQL through `curl`, with a cheat-sheet token-matched to the primer.
5. **Haiku 5.5 and Opus 5.5** on a 12-task subset.
6. **Coverage probes:** milestones, relations, project updates, due-date filters, documents, sub-issues and branch context, through each interface (including `lin api`).
7. **Small variants:** NDJSON default output (`LIN_FORMAT`), real skill discovery, warm CLI cache, an isolated tool set, paraphrases.
8. **Drift rerun** of A1/B1, 4–6 weeks later.

Indicative budget: $500–900 of Anthropic spend plus $50–150 of OpenAI spend, under its own cap, decided after Phase 1.

---

## 10. CLI contract (what the CLI proposal must satisfy)

| ID | Requirement | Expected interface |
|---|---|---|
| C1 | Out-of-band per-invocation trace | `LIN_TRACE_FILE=<path>` appends one NDJSON record per invocation, **including `--help`, `usage`, `skill print`** (`requests: 0`). It never writes to stdout or stderr. Fields: `cmd` ID, argv (secrets removed, flags kept), exit code, `error_code` (always, in any output mode), requests, Σ `X-Complexity`, ms (startup, network, total), retries, 429s, cache hits and misses, request IDs, binary SHA |
| C2 | Endpoint override for agent runs | `LIN_API_URL`; plain `http` only to loopback; response headers read normally |
| C3 | Credentials from env, opaque | `LINEAR_API_KEY` beats the keychain. No local format validation. No keychain access when it is set |
| C4 | Relocatable state | `LIN_CACHE_DIR`, `LIN_CONFIG_DIR`; `LIN_NO_CACHE=1` |
| C5 | Primer | `lin skill print` (no flags): deterministic per version, ≤ 500 tokens by Anthropic `count_tokens` (enforced in CI), no agent-session or permissions material. `lin usage` is a subset |
| C6 | Version identity | `lin --version --json` → `version`, `buildSha`, `buildTime`, `graphqlSchemaSha` |
| C7 | Errors | One documented exit-code table. Codes `not_found`, `ambiguous` (with candidates), `unknown_state`, `forbidden`, `usage`. `--priority 7` rejected before any request |
| C8 | Hermetic behaviour | No network except Linear (no update check, no telemetry), no prompts, deterministic non-TTY output |
| C9 | Attribution | `User-Agent: lin/<version>` |
| C10 | Bounded retries | `Retry-After` honoured up to `LIN_MAX_WAIT`. Retries are visible in C1 |
| C11 | Phase-1 capabilities | **list** filtered by team, state (name or type), assignee, label, project, current cycle, priority, with pagination; **search** of title and description; **view** with byte-faithful Markdown and comments; **create** (team, title, description from stdin, assignee, state, priority, labels, project, cycle, estimate); **update** of one or more refs (same fields, add/remove label); **comment** from stdin; name resolution for users, states, labels, projects, cycles |
| C12 | Escape hatch | `lin api` exists. It counts as on-interface |
| C13 | Frozen binary | A tagged release candidate whose SHA is pinned at pre-registration. v1.0 is the same commit plus signing |
| C14 | Agent-session evaluation only | `lin agent start` / hooks install (Claude Code), trace records for `agent.*` commands, and a way to install or omit hooks per run |

---

## 11. Timeline (shared with the CLI plan)

| Step | Gate |
|---|---|
| 1. CLI contract v0 frozen: command IDs, flags, C1–C10 | Public tasks released to the tuner |
| 2. Phase 0 harness, built in parallel with CLI M2 and agent-session work | Workspace seeded; all §3.3 gates pass; graders unit-tested; snapshot complexity measured; micro-benchmark v0 |
| 3. Equal tuning of the A1 primer and B4 tips on the public half | Logs committed |
| 4. **CLI release candidate frozen** (SHA recorded) | Sealed-task author starts |
| 5. Sealed half written, validated on B1/B2 only, hash recorded | — |
| 6. Pilot, public half only | τ, SD(d_t), time per trial; normaliser tested on A1 and B1 outputs; power tables recomputed |
| 7. Pre-registration on OSF, plus hash emailed to Linear | — |
| 8. Phase 1 run (≤ 5 days), then analysis | Gates clean; adherence ≥ 95% per arm or investigated |
| 9. Draft results to Linear, **≥ 2 weeks before publishing** | Corrections or comments incorporated or published alongside |
| 10. Publish write-up, harness and raw data; then Phase 2 | — |

---

## 12. Agent-session evaluation (separate from the headline)

**Purpose.** Show that the D1 feature works and say what it costs. No comparison with MCP. Results go in their own section and never in the headline table. The evaluation runs only if the spike in [10 §5] passes. If it fails, the same evaluation covers the comment-mirror fallback.

**Qualitative demo.** A scripted run on 3 issues, screen-recorded with the Linear UI beside the terminal. Each checklist item gets pass/fail and a timestamp: session visible within 10 s; the first `thought` names the human and harness; the plan mirrors Claude Code's task list live; activities are throttled; the heartbeat prevents `stale`; `stop` in Linear halts the agent and posts a final response; the PR link lands in `externalUrls`; the comment-mirror fallback works with a user key.

**Overhead measurement.**
- **Design.** A1 configuration, 10 public W/M tasks × 5 trials × {hooks installed, hooks absent} = 100 interleaved runs. It uses a separate app user with its own quota.
- **Metrics** (paired per-task differences, bootstrap CI): added agent time; added model tokens (any hook output entering the context); hook execution time from trace `agent.*` records; Linear requests and complexity per run; activities per minute; task success as a sanity check.
- **Grading.** The app user's sessions, activities and session thread are in `allowed_changes`.
- **Expected** (stated in advance): ~0 added model tokens (async hooks), < 1 s added agent time, ≤ 1 activity request per 30–60 s.
- **Budget:** ~$25 (high $60). First in the cut order (§8.1).

---

## Decisions for the user

1. **Phase 1 scope:** A1, B1 and B4 confirmatory; B2 at 6 trials, reported separately; A2 at 3; 36 tasks. *Recommend: yes.*
2. **Budget:** a $1,000 hard cap on Anthropic spend (≈ $370 expected, ≈ $900 high), plus ~$130–170 of non-model costs. Phase 2 approved separately later. *Recommend: yes.*
3. **Sealed-task author:** *Recommend:* ask a Linear engineer. Fallback: a named colleague with no CLI access. An agent author only as a last resort, labelled "non-independent".
4. **One outreach to Linear** at contract-v0 freeze: methodology review, up to 5 tasks, sealed authorship, review of the B4 tips, server-side counts per MCP call, and a promise of draft results ≥ 2 weeks before publishing. *Recommend: yes, without a sandbox request.*
5. **Workspace:** a dedicated `acme-bench` on Basic, separate from the dev and spike workspace. *Recommend: yes.*
6. **Success margin:** 10 pp (81% power) rather than 5 pp (29%). *Recommend: 10 pp.*
7. **Latency:** keep H3 last in the sequence with a 25% margin. *Recommend: keep.*
8. **Model and harness:** Sonnet 5.5 at Claude Code's default effort (`medium`), no `--bare`, Linux VM, pinned container. *Recommend: yes.*
9. **Pre-registration:** OSF, plus the hash emailed to Linear and a git tag. *Recommend: OSF.*
10. **Agent-session evaluation:** 100 runs plus a demo, only after the spike passes, outside the headline. *Recommend: yes.*
11. **Phase 2 order:** Codex → read-only MCP → community CLIs → curl → Haiku/Opus → coverage probes → variants → drift rerun. *Recommend: as listed.*

---

### Sources (verified 2026-12-12)
- Claude Code CLI reference: https://code.claude.com/docs/en/cli-reference (`--tools`, `--bare`, `--mcp-config` wait, `--max-budget-usd`, `--permission-mode`, `--disable-slash-commands`)
- Claude Code MCP, "Scale with MCP tool search" / "Configure tool search" / output limits: https://code.claude.com/docs/en/mcp
- Headless mode, bare mode and `system/init` fields: https://code.claude.com/docs/en/headless
- Tools reference (`ToolSearch`; "Bare mode loads only shell and file tools"): https://code.claude.com/docs/en/tools-reference
- Model configuration (Sonnet 5.5 default effort `medium`): https://code.claude.com/docs/en/model-config
