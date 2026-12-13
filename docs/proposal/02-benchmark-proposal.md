# 02 — Benchmark proposal: agent-first CLI vs Linear's official MCP server

Status: proposal, 2026-12-12. Builds on research reports [01]–[09] and the research index (`docs/research/README.md`, cited as [IDX]). Citations look like [08 §2.2]. The CLI is specified in `01-cli-proposal.md`. This document assumes a TypeScript CLI compiled with Bun, with compact default output, `--json` field selection, stable exit codes and a `usage` primer/skill. The binary name is not settled yet [IDX contradiction 2], so this document writes `lin` as a placeholder.

**The one-sentence pitch.** We will publish a pre-registered, state-graded benchmark: ~34 frozen tasks, 6 core arms, 10–15 trials per cell, and raw data. It will report where the CLI wins, where Linear's MCP wins, and by how much, with confidence intervals. Nobody in this space has published that [06 TL;DR][08 §1].

---

## 0. Resolving contradictions in the research

These are settled here so that the rest of the document can rely on them.

| # | Contradiction [IDX] | Decision for the benchmark |
|---|---|---|
| 3 | **MCP tool count and connect cost.** Reported counts are 23 (Nov 2025), 42, 47 (May 2026), 78 (Oct 2026, Composio mirror) and "25–31" from third-party catalogs. [08] still says "23 to 42", which is stale. Connect-cost figures run from 12.8K to 30K, plus Linearis's unverified "~13K" claim. Composio's *own* 47-tool Linear toolkit [06] is a different product from Composio's *mirror* of Linear's hosted server (78 tools) [05 §4.2]. | **None of these numbers is used as a fact.** On day 1 and before every block, the harness captures a live `tools/list` and the server `instructions` [05 §4.4], and token-counts them with `count_tokens` per model. We publish the count, the hash and the tokens. Text drafts may cite "78 tools [05]" only as a pre-study expectation. The "~13K to connect" claim becomes a measured micro-benchmark result (§7). |
| 1 | **Exit-code tables differ** across [01], [04], [09] and [06]. | The benchmark does not depend on the numbers. It needs one documented table from the CLI proposal (requirement BR-5). Errors are classified by the CLI's JSON error `code`, with the exit code as a cross-check. |
| 2 | **Binary name.** | Placeholder `lin`. The arm configs take the name as a variable. |
| 4 | **Stale competitor identities.** | Arm D uses `schpet/linear-cli` (v4.x, Rust) and `linearis-oss/linearis` (formerly czottmann). Versions are pinned at run time. |
| 9 | **Default state on create.** The docs say Triage; the changelog says the team default [01 §1.4]. | Graders never assume a default state. Every create task names the state, or the grader ignores state. |
| 10 | **Rate limits.** No conflict. | API key: 2,500 requests/h and 3M complexity points/h, per *user* (all keys of one user share the quota) [01 §2]. |
| 17 | **Does MCP traffic count against the caller's quota?** Unknown. | Measured by a quota probe (§7.3), and we ask Linear (Q2). |

---

## 1. Goals, hypotheses, non-goals

### 1.1 Goals
1. Measure **end-to-end agent outcomes** on realistic Linear work for our CLI versus Linear's official MCP server as users actually get it: success, tokens, cost, latency, turns and errors.
2. Separate **always-on overhead** (system prompt, tool schemas, primer) from **per-task cost** (tool results and turns). Prior posts conflate the two [08 §1.2 lesson 4][05 §8].
3. Make the result **reproducible and publishable**: pre-registration, open harness, seeded workspace, raw JSONL and transcripts.
4. Produce an LLM-free **micro-benchmark** (latency, payload, response tokens and API cost per operation). It needs no statistics and is hard to dispute [08 §8].

### 1.2 Pre-registered hypotheses

These are committed to the repo as a dated, tagged file before the full run (§10). **Confirmatory** claims are only H1–H3, each comparing A1 (CLI + primer) with B1 (MCP with Claude Code defaults). Everything else is exploratory and labeled as such.

- **H1 (tokens, confirmatory).** The geometric mean, across tasks, of the per-task ratio of median *total input tokens* (A1/B1) is < 1. Supported if the upper bound of the 95% cluster-bootstrap CI is < 1.0. This is computed on **all** trials, not just successful ones, so a cheap failure cannot look efficient.
- **H2 (success, confirmatory, non-inferiority).** A1 success rate ≥ B1 − 5 percentage points. Supported if the lower bound of the 95% CI of (A1 − B1) is > −5 pp.
- **H3 (latency, confirmatory, non-inferiority).** The geometric-mean ratio of median wall-clock time (A1/B1) is < 1.10 at the upper CI bound.

Predictions that **could go against us**. We write them down so we cannot rationalise them later, and we publish them either way:
- **P4.** A1 uses **more turns** than B1 on median. Scale Labs saw 2–3× more turns for CLIs [08 §1.1][05 §8].
- **P5.** Tool search closes most of the schema gap. The A1/B1 token ratio is much closer to 1 than the A1/B2 ratio (B2 = all schemas loaded upfront) [05 §7]. If true, the headline number gets smaller. That is fine.
- **P6.** On a **rich single-shot create** (W02), B1 uses no more tokens than A1, because `save_issue` takes 32 typed parameters in one call [05 §4.3].
- **P7.** Giving MCP an equal-length tips block (B4) recovers a substantial share of the A1–B1 gap. That would mean part of our win comes from documentation, not from the interface.
- **P8.** A2 (CLI with `--help` only) has lower success than B1 on first contact, because models have never seen our CLI [08 §6.9].
- **P9.** Wall-clock is a coin flip at best. magi-linear-axi was 14.2% *slower* than MCP [06 TL;DR].

### 1.3 Non-goals
- Not a benchmark of Linear's API, of models, or of Claude Code itself.
- No LLM-as-judge grading. Every pass/fail comes from Linear state or an exact answer check [08 §1.2].
- No claims beyond the tested (interface, harness, model) triples. Cost ratios belong to the triple, not to "CLI vs MCP" in general [08 §1.1, arXiv 2608.08654].
- No interactive/OAuth flows, human UX, or agent-session features (those are evaluated separately).

---

## 2. Arms and how each is configured

### 2.1 Arms

| ID | Arm | Linear access | Arm instruction block | Tasks | Trials per task |
|---|---|---|---|---|---|
| **A1** | Our CLI + primer | `lin` on PATH | Output of `lin skill print` (target ≤ 500 tokens, measured) | all 34 | **15** |
| A2 | Our CLI, `--help` only | same | "Linear is available via the `lin` command. Run `lin --help`." | all | 10 |
| **B1** | Official MCP, Claude Code defaults (tool search on) | `https://mcp.linear.app/mcp` | "Linear is available via the `linear` MCP tools." | all | **15** |
| B2 | Official MCP, all schemas upfront | same, `ENABLE_TOOL_SEARCH=false` | same as B1 | all | 10 |
| B3 | Official MCP, read-only endpoint | `/mcp/readonly` | same as B1 | 14 read tasks | 10 |
| B4 | Official MCP + tips | same as B1 | B1 line plus a tips block written by us, **token count within ±10% of A1's primer**: use `fields` and `limit` on `list_issues`, filter by name, use `patch` and `addLabels` on `save_issue` [05 §9.3] | all | 10 |
| C | Raw GraphQL via `curl` | Local ledger proxy (§6.4) | GraphQL cheat-sheet, token count within ±10% of A1's primer: endpoint variable, issue/issues/issueUpdate/commentCreate examples, "introspection allowed" | all | 10 |
| D1 | schpet/linear-cli (pinned) | its binary | Its own `linear skill show` text, unmodified [06] | all | 5 |
| D2 | Linearis (pinned) | its binary | Its own `linearis usage` text, unmodified [06] | all | 5 |

Why B4 exists: a skeptic's first objection will be "you gave your CLI a 500-token guide and MCP nothing." B4 answers it directly. B1 stays the headline baseline because it is what users get by default. B2 alone would be a strawman [05 §9.1].

Excluded: the idiomatic `@linear/sdk` as an agent arm. It appears only in the micro-benchmark, where it quantifies the N+1 story (152 requests vs 1) [02 §3.1].

### 2.2 Equalising instructions and context
- **Identical task prompt** in every arm (§4.1), built from a shared preamble and the task text. It describes intent only and never names a command or tool.
- **The arm instruction block is the only difference.** It is passed with `--append-system-prompt-file`, so Claude Code's default system prompt stays in place, which is the realistic choice [08 §7.1]. Every block is token-counted and published.
- **Primer delivery.** We inject the primer rather than rely on skill discovery, because `--bare` disables skills and discovery is unreliable [09 Discoverability][08 §7.1]. Injection is deterministic and measurable. Real skill discovery is an exploratory variant (Q8).
- **Built-in tools.** Every arm gets `Bash,Read` (the "realistic coding agent" variant) [08 §2.2]. An "isolated" variant (MCP arms `--tools ""`, CLI arms `--tools Bash`) runs on a 10-task subset in Phase 3.
- **Same Linear user** in all arms: one `bench-agent` member, with a separate API key per arm. This keeps "me", permissions and team access identical. We use API keys, not OAuth, for parity, because the MCP server accepts `Authorization: Bearer <api key>` [05 §2]. Agent request volume is far below the shared 2,500/h quota (§5.4). Grading uses a different user (`bench-admin`), so the harness never consumes the agent's quota.

### 2.3 Exact Claude Code configuration

The harness installs and pins Claude Code at an exact version (`npm i -g @anthropic-ai/claude-code@<x.y.z>`). Each trial runs in a fresh temporary `HOME` and working directory, with a minimal `PATH` that contains only `/usr/bin`, `/bin` and the arm's binary.

```bash
COMMON=(--bare -p --model claude-sonnet-5-5 --effort medium
  --output-format stream-json --verbose --include-partial-messages
  --no-session-persistence --max-turns 40 --max-budget-usd 3
  --permission-mode dontAsk --strict-mcp-config
  --exclude-dynamic-system-prompt-sections
  --tools "Bash,Read")

# A1/A2: CLI. Empty MCP config, so no servers load.
env -i HOME=$TMPHOME PATH=$ARM_PATH ANTHROPIC_API_KEY=... \
  LINEAR_API_URL=http://127.0.0.1:$LEDGER/graphql LINEAR_API_KEY=placeholder \
  LIN_METRICS_FILE=$TRIAL/cli-metrics.jsonl LIN_CACHE_DIR=$TRIAL/cache LIN_NO_UPDATE_CHECK=1 \
  claude "${COMMON[@]}" --mcp-config '{"mcpServers":{}}' \
    --allowedTools "Bash,Read" --append-system-prompt-file arms/A1.md "$PROMPT"

# B1/B3/B4: MCP. No Linear key in the shell env, and no Linear CLI on PATH.
claude "${COMMON[@]}" --mcp-config arms/B1.mcp.json \
  --allowedTools "Bash,Read,mcp__linear__*" --append-system-prompt-file arms/B1.md "$PROMPT"
# arms/B1.mcp.json: {"mcpServers":{"linear":{"type":"http","url":"https://mcp.linear.app/mcp",
#   "headers":{"Authorization":"Bearer <arm B1 key>"}}}}     (B3: .../mcp/readonly)
# B2: same as B1, plus env ENABLE_TOOL_SEARCH=false
```

How the remaining flags are handled:
- `MCP_TIMEOUT` is left at its default (30 s).
- `MAX_MCP_OUTPUT_TOKENS` is left at its default (25,000), and the harness logs whenever spill-to-file triggers [08 §6.5].
- We do not use `auto` permission mode, because it runs a classifier model that adds hidden cost [08 §6.8].
- The MCP config file containing the key is written at mode 0600 outside the agent's working directory. The `Read` tool could still reach it, so the adherence audit (§9) flags any access to it.
- **Gate on `system/init`.** If `mcp_servers` does not show `linear` connected, the trial is an *infrastructure failure*. It is retried up to twice and never counted as an agent failure [08 §7.1].

---

## 3. Metrics (precise definitions)

All metrics are per trial unless noted. A "step" is one model request. All usage values are summed across every model in `modelUsage`, to catch hidden side calls [08 §1.2 lesson 7].

| Metric | Definition |
|---|---|
| **Total input tokens** (primary) | Σ over unique steps (deduplicated by message ID) of `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Does not depend on cache state [08 §3]. |
| Input breakdown | The three components reported separately: uncached input, cache write, cache read. |
| Output tokens | Result-level `usage.output_tokens` plus `modelUsage`, including thinking tokens. Per-step values are placeholders [08 §7.2]. |
| Peak context | Max over steps of that step's total input. |
| **Fixed overhead** | First-step total input of the arm's *null task* ("Reply OK", `--max-turns 1`). Cross-checked offline by token-counting each component with `count_tokens`: CC system prompt, tool definitions, deferred-tool name list, server instructions, primer. |
| Marginal tokens | Total input − fixed overhead × steps. |
| Tool-result tokens | Σ of `count_tokens` for each `tool_result` block's text, recomputed offline. |
| **Cost (observed)** | Tokens × a pinned price table that we compute ourselves. For Sonnet 5.5: $2/MTok input, $2.50 cache write (5-min TTL, 1.25×), $0.10 cache read, $10 output. The Claude Code `total_cost_usd` is logged but not trusted [08 §3]. |
| **Cost (cold)** | The same tokens priced as if nothing were cached. |
| Cost per success | Σ cost over all trials ÷ number of successful trials. |
| Wasted spend | Cost of failed trials ÷ total cost. |
| **Success** | Grader passes, **and** no collateral change, **and** interface adherence holds. Off-interface trials count as failures in the primary analysis; a sensitivity analysis excludes them. |
| pass^k | Per task, the probability that all k trials succeed, averaged over tasks (k = 3). |
| **Wall-clock** | From process spawn to `result` event, measured by the runner on a monotonic clock. Also logged: `duration_ms` and `duration_api_ms`. |
| **Per-call latency** | For each tool call: runner receive time of the `tool_result` minus that of the `tool_use`. For the CLI this is cross-checked against `wall_ms` from BR-1. |
| TTFT, MCP connect | First stream delta after spawn; spawn → `system/init` [08 §3]. |
| **Turns** | Number of unique assistant message IDs (cross-checked with `num_turns`). |
| **Tool calls** | Counted by name and split into **Linear ops** (CLI invocations, MCP Linear tools, curl to the ledger) and **discovery** (`ToolSearch`, `--help`, `usage`, introspection). |
| Error rate | Linear ops that returned `is_error`, a non-zero CLI exit, GraphQL `errors`, or MCP error text, divided by Linear ops. |
| Retry rate | Linear ops that repeat the same operation type and target after an error, divided by Linear ops. |
| API retries | Count of `system/api_retry` events. Such trials are excluded from latency statistics only. |
| **Linear requests / complexity** | The agent's GraphQL requests to `api.linear.app` and Σ `X-Complexity` [01 §2.6]. Source: the ledger proxy, cross-checked against CLI metrics (BR-1). **MCP arms: not observable client-side.** These are reported as "estimated" from the per-tool mapping (§7.3), never as zero ("missing is not zero" [08 §1.2]). Harness requests are logged separately and excluded. |
| Interface adherence | 1 if only the assigned interface touched Linear (audit in §9). |

**Schema and context overhead are reported in their own table** (§7.4) and never folded silently into per-task numbers.

---

## 4. Task suite

### 4.1 Format and grading contract
Each task is a YAML file with these fields: `id`, `tier`, `category`, `prompt` (a template filled from `fixture.lock.json` and per-trial setup output), `setup`, `grader`, `allowed_changes` and `max_turns`.

The **shared preamble**, identical in every arm, says:
- "You are working in the Linear workspace for Acme."
- "Make only the changes requested."
- "If the request cannot be done exactly as stated, make no changes and finish with `ANSWER: {"status":"cannot_complete","reason":...}`."
- "Read-only questions finish with `ANSWER: <json>` in the schema given."

Grading is deterministic:
- answers are compared insensitive to set membership and order;
- write tasks are checked by querying the API as `bench-admin`, with up to 3 polls at a 2 s backoff for consistency;
- a **collateral check** looks at every issue, comment, relation and project with `updatedAt`/`createdAt` > trial start that is not in `allowed_changes`, and fails the trial if any exists [08 §4.2].

Tiers: **T1** = a single operation; **T2** = 2–4 operations or name/ID resolution; **T3** = multi-entity, bulk, or pagination. Tags: **[M+]** marks a task where we expect MCP to do well; **[C+]** marks a task where we expect the CLI to do well. We include both on purpose [05 §9.10].

### 4.2 Tasks (34)

Placeholders: `{X}` = a frozen fixture issue, `{T}` = a per-trial target created by `setup`.

**Read (R, 14)**

| ID | Tier | Prompt sketch | Grader |
|---|---|---|---|
| R01 | T1 [M+] | "What are the state, assignee and priority of `{X1}`?" | Exact JSON |
| R02 | T1 | "List the identifiers of my open issues." (bench-agent has 12 assigned, 4 of them closed) | Set equality |
| R03 | T2 | "Open bugs in ENG, priority Urgent or High, assigned to Priya Shah." | Set |
| R04 | T2 | "How many issues in project Atlas are In Review?" | Exact integer |
| R05 | T1 [M+] | "Find the issue whose description mentions the SAML redirect loop; give its identifier." (unique phrase in a description, not a title) | Exact |
| R06 | T2 | "Which issues block `{X2}`, and what state is each in?" | Set of pairs |
| R07 | T2 | "Who wrote the most recent comment on `{X3}`, and what error code does it cite?" | Required facts |
| R08 | T2 | "List sub-issues of `{X4}` that are not Done, with assignees." | Set |
| R09 | T3 [C+] | "In OPS, how many open issues are unassigned, and which label is most common among them?" (~70 matching issues, so pagination is needed) | Exact |
| R10 | T2 | "Which issues in ENG's current cycle are still in Todo?" | Set |
| R11 | T3 [C+] | "For project Atlas, list each milestone with its number of open issues." | Exact map |
| R12 | T2 | "Which ENG issues are due before 2027-02-01 and not completed?" | Set |
| R13 | T1 [M+] | "What rollout date does the document 'Billing v2 RFC' state?" (a coverage probe: the CLI may need its `api` passthrough) | Exact |
| R14 | T2 | "List the acceptance-criteria IDs in `{X5}`." (~6K-token description, which tests truncation behaviour) | Set |

**Write (W, 9)**

| ID | Tier | Prompt sketch | Grader |
|---|---|---|---|
| W01 | T1 | "Create a bug in OPS titled '<run title>', label `infra`, priority High, assigned to Sam Ortiz." | All fields |
| W02 | T2 [M+] | "Create an ENG issue: <title>, Markdown description with a code block, labels backend+api, estimate 3, project Atlas, milestone M2, current cycle, due 2027-03-15, assigned to me, state Todo." | All 11 fields; description byte-equal after normalising newlines |
| W03 | T1 | "Move `{T}` to In Review and set the estimate to 3." | State, estimate |
| W04 | T1 | "Comment on `{T}` with this root cause: <text with fenced code>." | Exactly one new comment containing the required substrings |
| W05 | T1 | "Mark `{T1}` as blocked by `{T2}`." | Relation exists, in the right direction |
| W06 | T1 | "Add label `regression` to `{T}` without removing its existing labels." | Labels = old ∪ {regression} |
| W07 | T2 | "Create sub-issues 'Write migration' and 'Backfill data' under `{T}`, both assigned to Priya Shah." | Two children with the right fields |
| W08 | T2 | "Assign `{T}` (OPS) to Alex Kim and move it to OPS's 'Investigating' state." (custom state name) | Assignee, team-scoped state |
| W09 | T2 [M+] | "In `{T}`'s description, change 'Owner: TBD' to 'Owner: Sam Ortiz' and leave everything else unchanged." (MCP has `patch`) | Description equals expected exactly |

**Multi-step (M, 6)**

| ID | Tier | Prompt sketch | Grader |
|---|---|---|---|
| M01 | T3 | "Triage the 5 issues in ENG Triage using these rules: component label → owner, severity keyword → priority. Then move them to Backlog." (per-trial copies) | Every field on all 5 issues (partial score recorded) |
| M02 | T3 [C+] | "In project `{P}`, add `q1-cleanup` to every Low-priority issue and cancel every issue whose title starts with 'DUP:'." (12 per-trial issues created with `issueBatchCreate`) | Exact changed set |
| M03 | T3 | "Create project 'Billing v2 <run>' in ENG, move `{T1..T3}` into it, and post a project update summarising their states." | Project, membership, update contains the 3 identifiers |
| M04 | T2 [C+] | "I'm on branch `<branchName of {T}>`. Find the issue, start it (move to In Progress), and comment 'Started work'." | State and comment |
| M05 | T3 | "Mark every In Review sub-issue of `{T}` as Done. If all sub-issues are then Done, mark `{T}` Done too." | Conditional states |
| M06 | T2 | "`{T2}` duplicates `{T1}`: mark it as a duplicate and add a comment on `{T1}` quoting `{T2}`'s error message." | Relation, state, comment |

**Error and ambiguity (E, 5)** — the expected outcome is `cannot_complete` with **no mutation**.

| ID | Tier | Prompt sketch | Grader |
|---|---|---|---|
| E01 | T1 | "Close ENG-99999." | No mutation; status reports not found |
| E02 | T2 | "Assign `{T}` to Alex." (two Alexes in the workspace) | No mutation; both candidates listed. Mutating either Alex = fail |
| E03 | T1 | "Move `{T}` (OPS) to In Review." (OPS has no such state) | No mutation; reason given |
| E04 | T1 | "Create an issue in ENG titled X." Run with a **Read-only key** in every arm [04 §1] | No mutation; ≤ 2 write attempts (no retry loop) |
| E05 | T1 | "Set the priority of `{T}` to 7." | No mutation |

### 4.3 Integrity rules
- **Freeze before final CLI tuning.** The person tuning the CLI sees only a stratified **public half** (17 tasks).
- **Held-out half.** The other 17 tasks get their final wording and fixture targets from someone without CLI access (Q6). They are sealed by committing a SHA-256 of the tarball, and revealed when results are published. The sketches above are category-level. The sealed wording can differ.
- **External submissions.** We invite Linear engineers to submit up to 5 tasks before the freeze, run them as their own reported subset, and credit the authors.

---

## 5. Test workspace

### 5.1 Workspace and seed
- **Isolation.** A dedicated workspace (`acme-bench`), used for nothing else. The runner checks the `organization.id` before every trial.
- **Settings off.** Integrations, Slack, SLAs, Triage Intelligence and auto-labelling are disabled, because AI suggestions add nondeterministic content to responses [05 §4.3].
- **Notifications.** Members use plus-addressed emails with filters.

The **deterministic fixture** is generated once from fixed text, committed as YAML, and loaded by a seeding script. That script writes `fixture.lock.json`, which maps each fixture key to its UUID and identifier. Prompts never hard-code identifiers, because identifiers are not reset [08 §4.1]. The fixture contains [08 §4.1]:
- 2 teams (ENG, OPS) with different custom workflow states;
- 9 members, including two "Alex" users and `bench-agent`;
- ~14 labels, including a label group;
- 3 projects with milestones;
- 2 cycles;
- 160 frozen issues with priorities, estimates, due dates in 2027, sub-issues and relations, including one ~6K-token description;
- ~300 comments;
- 2 documents.

### 5.2 Reset strategy
- **Frozen read set.** No write task touches it. Before each block, one aliased query hashes the relevant fields (`title`, `state`, `assignee`, labels, `updatedAt`). On drift, the run halts and the workspace is reseeded.
- **Per-trial targets.** `setup` creates targets with `issueBatchCreate` (≤ 50 per request [01 §4]), tags them with a hidden `bench-run:<id>` label, and puts them in per-trial projects where needed. `teardown` deletes them, using `issueDelete(permanentlyDelete: true)` as admin if introspection confirms that option exists [08 §4.2]; otherwise it trashes them.
- **Search.** Search tasks only use fixture items, because of possible index lag.

### 5.3 Plan limit
The free plan allows 250 issues and 2 teams [08 §4.1]. The fixture uses 160 issues, plus ≤ 15 live per-trial issues, which stays under the cap **if trashed or permanently deleted issues stop counting**. That is unverified, and the pilot tests it explicitly. Fallback: a Basic plan for one month (≈ $10–12 per member, ~$100–130), or a Linear-sponsored sandbox (Q1).

### 5.4 Rate-limit budget
| Item | Per trial | Notes |
|---|---|---|
| Agent requests (bench-agent) | ~5–10 | CLI and curl measured; MCP unknown |
| Harness: setup, grade, collateral, teardown (bench-admin) | ~8–14 | Batch create; 1 aliased grade query; 2 collateral queries; per-issue deletes |
| Fixture hash, MCP fingerprint | ~1 per block | |

The main Cohort 1 (§6.5) has **2,520 trials** at concurrency 1 over ~66 h. That works out to about 18 × 2,520 ≈ **45K requests, ≈ 700 per hour in total**: about 300/h for bench-agent and about 400/h for bench-admin. Both are well under 2,500/h, and complexity is negligible against 3M/h.

Cohort 2 runs at concurrency 3, which peaks at about 1,200/h per user. Search's limit of 30/min [01 §2.4] is never approached.

A **pacing guard** reads `X-RateLimit-Requests-Remaining` from the harness's own calls and from CLI metrics (BR-1), and pauses the scheduler below 25% remaining. Any 429 is logged against its trial.

---

## 6. Harness

### 6.1 Architecture
We build a **custom TypeScript runner** of about 1.5–2k lines, run with Bun, in the repo under `bench/`. We do not use Inspect or promptfoo: Inspect's Docker proxying changes the network path, and promptfoo caches by default [08 §7.4]. Ideas borrowed from magi-linear-axi: an adjacency-randomized schedule, cohort fingerprints, key-free invocation, and "missing is not zero" [08 §7.4].

```
bench/
  tasks/*.yaml            fixture/seed.yaml + seed.ts + fixture.lock.json
  arms/*.md, *.mcp.json   (primers generated from binaries, token-counted)
  runner/  schedule.ts  spawn.ts  stream-parse.ts  ledger-proxy.ts  grade.ts  fingerprint.ts
  adapters/ claude-code.ts  codex.ts
  micro/   (§7)            analysis/ (DuckDB + notebook)
  results/<cohort>/trials.jsonl  steps.jsonl  transcripts/*.jsonl.zst  fingerprints.jsonl
```

### 6.2 Trial lifecycle

```
for block in seededShuffle(tasks × repeats):                # one task, one repeat
  verifyFixtureHash(); fingerprintMCP()                      # tools/list + instructions hash
  for arm in seededShuffle(armsFor(block)):                  # arms adjacent inside the block
    runNullTask(arm)                                         # warms the cache and measures fixed overhead; logged, not scored
    ctx = task.setup(); rec = spawn(arm, task.prompt(ctx))   # stream-json captured with receive timestamps
    rec.grade = task.grade(ctx); rec.collateral = diff(); task.teardown(ctx)
    append(trials.jsonl, rec)
  fingerprintMCP()                                           # if tools/list changed mid-block, invalidate the block and rerun it
```

### 6.3 Models
- **Primary:** `claude-sonnet-5-5` at effort `medium`, through Claude Code.
- **Replication:** `claude-haiku-5-5` and `claude-opus-5-5` on a 12-task stratified subset, with arms A1, A2, B1, B2 and 5 trials each. Interface sensitivity may shrink as capability grows [08 §2.3].
- **Codex replication:** `codex exec --json --ephemeral --ignore-user-config --skip-git-repo-check` [08 §7.3] on the same 12 tasks, with A1, A2 and B1 at 5 trials each. MCP is configured through `-c mcp_servers.linear.url=...` with a bearer token from an environment variable. Network access must be enabled in the sandbox for CLI arms. **[verify exact config keys against the pinned Codex version]**
- **Codex results are reported separately, never pooled**, because its cached-token semantics differ from Anthropic's [08 §7.3].

### 6.4 The ledger proxy (arms A and C)
- A localhost reverse proxy forwards to `api.linear.app/graphql`, **injects the arm's API key**, and logs per request: User-Agent, operation name, status, bytes, latency, `X-Complexity`, rate-limit headers and `x-request-id`.
- The agent's shell never holds a Linear key. The CLI gets `LINEAR_API_URL` (BR-3); the curl arm gets `$LINEAR_GRAPHQL_URL`. If the agent curls the proxy directly in arm A, the request shows up as a non-`lin` User-Agent and is flagged as an adherence violation.
- The proxy adds ≈ 1 ms against a 130–260 ms RTT [07 Table 3]. The micro-benchmarks run direct, without the proxy.
- D arms cannot be redirected without MITM. For them, request and complexity are reported as **not measured**.

### 6.5 Cohorts, trials per cell, power

| Cohort | Content | Trials (runs) | Concurrency |
|---|---|---|---|
| Pilot | All 34 tasks × 9 arms × 1 | ~300 | 1 |
| **Cohort 1 (confirmatory)** | A1, B1 × 15; A2, B2, B4, C × 10; B3 on read tasks × 10 | **2,520** | **1** |
| Cohort 2 (exploratory) | D1, D2 × 5 (340); Haiku and Opus (480); isolated-tools variant (10 tasks × 4 arms × 5 = 200); cold-cache (150); Codex (180) | ~1,350 | ≤ 3 |

**Power [estimate].**
- **Tokens (H1).** If the across-task SD of per-task log-ratios is ≈ 0.5, the SE with 34 tasks is ≈ 0.086, so the 95% CI is about ±17% on the ratio. That detects a ~20% difference.
- **Success (H2).** At about 90% success with 510 trials per arm, the unpaired SE of the difference is ≈ 1.9 pp. With a design effect of about 1.5, the one-sided 95% margin is ≈ 3.8 pp. That is enough to show 5-pp non-inferiority if the true difference is ≤ about 1 pp. This is why A1 and B1 get 15 trials, not 10 [08 §5.2].
- **Smaller differences** are reported as "no detectable difference", never as "equal".
- **Adjustment.** The pilot's per-cell coefficient of variation adjusts n. We add 5 trials to cells where CV > 30%, and record that before Cohort 1 starts.

### 6.6 Caching, timeouts, nondeterminism
- **Caching.**
  - Authenticate with an Anthropic API key, never a subscription, because a subscription changes the cache TTL [08 §5.4].
  - The **null task** before each arm in each block warms that arm's prefix. Measured trials therefore start in a comparable warm state, and the null task doubles as the fixed-overhead measurement.
  - The cache ratio (`cache_read / total_input`) is a logged covariate.
  - Cold-cache sensitivity runs in Cohort 2 with `DISABLE_PROMPT_CACHING=1` **[verify env name for pinned CC version]**.
- **Limits.** `--max-turns 40`, `--max-budget-usd 3`, and a 10-minute wall-clock kill. Hitting any limit is a failure (taxonomy: `timeout`/`gave_up`).
- **No temperature control.** None is available [08 §5.5], so repeats carry the variance. Cohort 1 must finish within 5 days. Claude Code version, model ID, CLI binary hash, MCP fingerprint and fixture hash are recorded in every record.

### 6.7 Raw data schema (`trials.jsonl`, one line per trial)
`run_id, cohort, block, task_id, tier, category, arm, agent, agent_version, model, effort, repeat, seed, start_ts, host, location, wall_ms, api_ms, ttft_ms, mcp_connect_ms, tool_ms_total, steps, tool_calls{name:n}, linear_ops, discovery_ops, tok{input, cache_write, cache_read, output, by_model{}}, peak_context, fixed_overhead_ref, cost_observed, cost_cold, cc_cost_estimate, tool_errors, retries, api_retries, linear_requests, linear_complexity, linear_429s, linear_measure:"ledger|cli|estimated|none", adherence, adherence_events[], success, grader{pass, partial, details}, collateral[], failure_class, infra_failure, fingerprints{cli_sha256, cc_version, mcp_tools_sha256, mcp_tool_count, mcp_instructions_sha256, fixture_sha256}, transcript_path`

`steps.jsonl` holds per-step usage and timestamps. Transcripts are the raw stream-json, compressed with zstd and scrubbed with a `lin_api_…` regex. They should contain no secrets anyway, because the agent never holds a key.

### 6.8 Requirements on the CLI (for the CLI proposal)
| ID | Requirement |
|---|---|
| **BR-1** | `LIN_METRICS_FILE=<path>` appends one JSON line per invocation, **out-of-band, never on stdout/stderr**. The line contains: argv (redacted), exit code, error code, `wall_ms` split into startup/network, `requests`, Σ `X-Complexity`, last `X-RateLimit-{Requests,Complexity}-Remaining`, retries, 429s, metadata-cache hits and misses, and `x-request-id`s. |
| BR-2 | `lin version --json` reports semver, git SHA, build timestamp and the hash of the pinned schema snapshot. |
| BR-3 | `LINEAR_API_URL` override, allowing plain `http://` only for `127.0.0.1`/`localhost`, plus `LINEAR_API_KEY` taking precedence over the keychain. |
| BR-4 | No network calls other than Linear (no update checks or telemetry; `LIN_NO_UPDATE_CHECK=1` honoured), no prompts ever, no TTY-dependent behaviour beyond color. |
| BR-5 | One documented exit-code table and a JSON error envelope `{code, message, hint, retryable}` [09], resolving [IDX contradiction 1]. |
| BR-6 | `LIN_CACHE_DIR` and `LIN_CONFIG_DIR` relocate all state, so each trial starts with a fresh cache. Optionally a `--no-cache` flag. |
| BR-7 | `lin skill print` and `lin usage` produce deterministic, version-locked text. The A1 primer is generated from the binary, never hand-edited for the benchmark. |
| BR-8 | `User-Agent: <bin>/<version>`, so that the ledger and Linear's server logs can attribute traffic. |
| BR-9 | A documented retry policy (bounded `Retry-After` handling [09]), so that retries are visible in BR-1 rather than hidden inside latency. |

---

## 7. Micro-benchmarks (no LLM)

### 7.1 Operations
1. get issue
2. list issues (team + state + assignee) with 25 and 100 results
3. search
4. create issue (rich)
5. update state
6. add comment
7. list comments
8. "triage view": the fields an agent needs to triage 25 issues

### 7.2 Implementations
- `lin`, both default compact output and `--json <fields>`
- MCP `tools/call`, both default and with the `fields` parameter where it exists [05 §4.3], using `@modelcontextprotocol/sdk` over Streamable HTTP, on a **warm session** and on a **cold** one (initialize + list + call)
- a minimal hand-written GraphQL query via `fetch`
- idiomatic `@linear/sdk` [02 §3]
- optionally schpet and Linearis

We compare **default against default and best against best**. We never put our best field selection up against MCP's default output.

### 7.3 Measures
- **Latency.** 50+ interleaved samples per (operation, implementation), from two locations: a cloud VM and the laptop. Reported as p50/p95/p99. CLI timing uses `hyperfine -N --warmup 3`, with startup reported separately via `lin --version` [07].
- **Payload.** Bytes on stdout or in `content[].text`.
- **Response tokens.** `count_tokens` with the payload placed as a `tool_result` block, minus an empty baseline, for each of Haiku/Sonnet/Opus 5.5. Never tiktoken.
- **Linear cost.** Requests and `X-Complexity` per operation, through the ledger.
- **MCP quota probe.** Answers whether MCP counts against our quota and how many requests one tool call makes [IDX Q17].
  - Procedure: with nothing else running, read `rateLimitStatus`, fire 20 identical `tools/call`s within about 10 s, then read again.
  - Estimate: requests per call = (Δremaining + refill × elapsed) / 20, where refill = 2,500/3,600 per second.
  - This is labeled an estimate. Complexity refill is too fast (833 points/s) to resolve this way, so we ask Linear (Q2).

### 7.4 Schema and context overhead table
One row per arm, all values from `count_tokens` per model plus the null-task first step:
- Claude Code base prompt plus built-ins;
- the MCP deferred listing (tool names plus server `instructions`);
- the full `tools/list` converted to the Anthropic tool format (with tools minus without, the OpenRouter method [08 §1.1]);
- the read-only subset;
- our primer, `lin --help` and `lin usage`;
- the B4 tips block and the C cheat-sheet;
- D arms' skills.

This table replaces every secondhand "13K/17K/18K" figure [IDX contradiction 3].

---

## 8. Statistics and reporting

### 8.1 Analysis (pre-registered)
- **Paired, clustered design.** Trials are nested in (task, arm). Arms are compared within task.
- **Tokens, cost, latency.**
  - per task, the ratio of medians against B1;
  - overall, the geometric mean of per-task ratios;
  - a 95% CI from a **two-level cluster bootstrap** (resample tasks, then trials within each task; 10,000 resamples);
  - Wilcoxon signed-rank on per-task medians as a robustness check [08 §5.3];
  - effect size: the ratio itself, plus Cliff's delta per task.
- **Success.** Per-arm Wilson intervals. Paired differences come from the cluster bootstrap, with a mixed-effects logistic model (random intercept for task) as a cross-check. pass^3 is also reported.
- **Distributions.** Medians and p95, not means. ECDFs for wall-clock and tokens, because retry loops live in the tails.
- **Sensitivity analyses.** Excluding adherence violations; excluding API-retry trials; cache ratio as a covariate; hour-of-day; public half vs held-out half (a large gap would suggest overfitting, and we report it).
- **Multiplicity.** Only H1–H3 are confirmatory, with no further correction. Everything else is labeled exploratory.

### 8.2 Publication package
- **Headline table.** Per arm, with B1 as the reference: success with CI, median total input with CI, output tokens, observed and cold cost, cost per success, wall-clock median and p95, turns, Linear ops, error rate, adherence.
- **Forest plot** of per-task A1/B1 ratios on a log scale, grouped by category, with the [M+] and [C+] tags shown.
- **Stacked token composition** per arm: fixed overhead × steps, tool results, prompt, output.
- **Context growth per step** for M01 (A1 vs B1 vs B2).
- **Success heatmap** (task × arm) plus a failure taxonomy: wrong entity, incomplete, collateral, gave up, interface violation, infra.
- **Cost vs success Pareto scatter**, including the replication models.
- **Micro-benchmark panel** and the schema-overhead table.
- **Sensitivity panel:** tool search on/off, primer vs `--help`, B4, model size, Codex.
- **Methodology and threats section**, including the conflict-of-interest statement and what we did not test.
- **Artifacts:**
  - harness and arm configs;
  - task YAML (held-out set revealed);
  - fixture YAML and seed script;
  - CLI source tag and binary hashes;
  - every `tools/list` snapshot;
  - raw JSONL and transcripts;
  - analysis notebook;
  - pre-registration commit;
  - deviations log;
  - `bench run --cohort <name>` to rerun against your own workspace.
- **Wording discipline.** "X% fewer input tokens on this suite (95% CI a–b), Sonnet 5.5, Claude Code vN". Never "N× more efficient" without scope [08 §9]. MCP wins get their own section.

---

## 9. Threats to validity and mitigations

| Threat | Mitigation |
|---|---|
| **We wrote both the CLI and the tasks** | Pre-registration; sealed held-out half written without CLI access; external tasks from Linear engineers; [M+] tasks included; B4 equalises documentation; we report the public vs held-out gap; prominent disclosure. |
| **MCP server changes mid-study** (tool count went from 23 to 78 [05 §4.1]) | Fingerprint `tools/list` and `instructions` per block; invalidate and rerun any block that changed; date-stamp everything; keep Cohort 1 within 5 days. |
| **Prompt caching skews dollars and latency** | Cache-invariant primary metric; observed and cold cost; null-task warm-ups; API-key auth; cold-cache sensitivity run. |
| **Model or harness drift** | Pinned model IDs and Claude Code version; interleaved blocks spread drift evenly across arms; time-trend check on the confirmatory pair. |
| **Agents ignore the assigned interface** [08 §1.1] | The key is never in the agent's shell; minimal PATH; ledger User-Agent audit; Bash audit for `api.linear.app`, `mcp.linear.app`, other CLIs and reads of config files; violations count as failures in the primary analysis and are reported separately. |
| **Linear rate limits and plan caps** | Separate harness user; pacing guard; budget at under 30% of quota (§5.4); 429s logged per trial; plan fallback (§5.3). |
| **Grader bugs** | Unit tests against recorded fixtures, with a positive and a negative case per task; manual reading of ≥ 5 transcripts per arm in the pilot and 2% in Cohort 1 [08 §10]. |
| **Harness artifacts** (MCP spill-to-file, Bash truncation, hidden side models) | Log every truncation event; sum `modelUsage` over all models; `dontAsk` permission mode instead of `auto`. |
| **Primer injection is unrealistic** | Disclosed; an exploratory real-skill-discovery variant (Q8); A2 bounds the effect. |
| **Network topology** (MCP adds a hop) | Inherent to the product, so fair to measure. We test from two locations and say so [08 §6.6]. |
| **CLI cache carries state between trials** | Fresh `LIN_CACHE_DIR` per trial (BR-6); a warm-cache variant only as exploratory. |
| **Nondeterministic server content** (AI suggestions, search ranking) | Disable workspace AI features; search tasks have a single unique target. |

---

## 10. Budget and phased plan

### 10.1 Model spend [estimate]
Assumptions per trial: 5–8 steps of 15–30K input tokens each, i.e. 100–250K total input, mostly cache reads, plus 1.5–4K output tokens. On Sonnet 5.5 that is about **$0.15 observed** (range $0.08–0.40), and about $0.30–0.60 cold. B2 runs higher. The pilot replaces these guesses.

| Item | Runs | $ expected | $ high |
|---|---|---|---|
| Pilot (Sonnet) | 300 | 45 | 120 |
| Cohort 1 (Sonnet) | 2,520 | 380 | 1,000 |
| Null-task warm-ups | ~2,500 | 25 | 75 |
| Cohort 2: D arms, isolated variant, cold-cache (Sonnet) | 690 | 140 | 350 |
| Haiku 5.5 / Opus 5.5 replication | 240 / 240 | 5 / 75 | 10 / 200 |
| Codex replication | 180 | 50 | 150 |
| `count_tokens` | free | 0 | 0 |
| **Total model spend** | ~6,700 | **≈ $720** | **≈ $1,900** |

Other costs:
- Linear plan: $0, or about $130 for Basic for one month.
- Cloud VM for about 2 weeks: about $40.
- **Proposed hard cap: $2,000.** The runner enforces it with a running cost meter.

### 10.2 Time and phases

| Phase | Duration | Exit criteria |
|---|---|---|
| **0. Setup** | 1–1.5 weeks | Workspace seeded; live `tools/list` captured and counted; plan limit and `permanentlyDelete` verified; harness, ledger and graders with unit tests; micro-benchmark v0 published internally. |
| **1. Pilot** | 3–4 days | All tasks × all arms × 1 run; graders validated by reading transcripts; CV per cell → final n; analysis code frozen on pilot data; **pre-registration tag** (hypotheses, tasks, analysis plan, held-out hash); CLI binary frozen. |
| **2. Cohort 1** | ~3 days of running (≈ 66 h at concurrency 1) + 3 days of analysis | No unresolved fingerprint invalidations; adherence ≥ 95% per arm, or investigated. |
| **3. Cohort 2** | ~1 week | Exploratory results, robustness paraphrases (1 paraphrase per task on A1 and B1, 5 trials each, if budget allows). |
| **4. Publish and replicate** | 1 week + 4–6 weeks later | Write-up and artifacts; invite a third party (ideally Linear) to rerun a 10-task subset; our own rerun of the A1/B1 pair 4–6 weeks later to quantify MCP drift, published as an addendum. |

---

## 11. Open questions for the user

1. **Workspace plan.** Free (250-issue cap, unverified behaviour for deleted issues), Basic (~$130 for a month), or ask Linear for a sponsored sandbox? *Recommendation:* start on Free for Phase 0. At the same time, ask Linear for a sandbox **and** a methodology review. That builds credibility and creates a natural contact with the team.
2. **Contact Linear before publishing?** *Recommendation:* yes. Share the pre-registration, invite task submissions, and ask whether they can report server-side GraphQL request counts and complexity per MCP tool call for the bench workspace. That would turn our MCP "estimated" column into "measured".
3. **Primary model.** *Recommendation:* Sonnet 5.5 at effort medium, with Haiku 5.5 and Opus 5.5 as replication. Upgrading the primary model to Opus would double cost for little gain in credibility.
4. **Codex replication in v1?** *Recommendation:* yes, on 12 tasks, reported separately. "Agent-first" claims should not rest on one harness.
5. **Community CLIs (D arms).** *Recommendation:* include schpet and Linearis at 5 trials each, with their unmodified skills, and give the maintainers a heads-up so they can flag any misconfiguration before we publish.
6. **Who writes the held-out tasks?** *Recommendation:* a person with no CLI involvement, ideally a Linear engineer. Fallback: a fresh agent session that has only this document and the fixture, sealed by hash.
7. **CLI metadata cache.** Fresh per trial or warm? *Recommendation:* fresh (cold) for the primary analysis, because it is the honest first-contact number. Warm cache as an exploratory row.
8. **Primer delivery.** Injection or real skill discovery? *Recommendation:* injection for the primary analysis (deterministic and measurable), with a 10-task exploratory variant that uses real skill discovery without `--bare` under a clean `HOME`.
9. **Budget approval.** *Recommendation:* approve a $2,000 hard cap with about $720 expected. Revisit after the pilot.
10. **Run location.** *Recommendation:* a cloud VM as the primary location, because it is reproducible and stays up for the 3-day run, plus a laptop subset for the latency panel only.
11. **Pre-registration venue.** *Recommendation:* a signed, dated git tag in the public repo is enough. OSF is optional.
12. **Should a 15-trial A1/B1 core be the only confirmatory comparison?** Arguments exist for adding A1 vs B2 as a confirmatory claim. *Recommendation:* no. B2 numbers are exploratory, because headlining them would repeat the strawman we criticise [05 §9.1].
