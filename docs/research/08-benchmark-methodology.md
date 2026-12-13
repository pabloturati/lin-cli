# 08 - Benchmark methodology: our CLI vs Linear's official MCP server (and others)

Date of research: 2026-12-12. Every factual claim has a source (see [Sources](#sources)). **[unverified]** marks claims we could not confirm from a primary source. **[estimate]** marks our own back-of-envelope numbers. **[proposal]** marks design choices we are recommending, not facts.

---

## TL;DR

- **The published evidence is weak, and that is our opening.** Most "MCP vs CLI" numbers come from one task, 1 to 3 runs, an LLM judge, and no control for prompt caching or tool deferral. Reported ratios run from "MCP 80x worse" (ScaleKit, 1 run) to "about the same" (Checkly, Playwright, 3 runs) to "MCP cheapest" (one DEV.to study, 3 runs). The only controlled academic study found that **the scaffolding matters more than the interface**: 13 paired MCP/CLI cost ratios ranged from **0.43x to 29x**, and agents often **ignored the interface they were assigned** (arXiv 2608.08654). Scale Labs (50 tasks, 4 or more runs each) found frontier models perform about the same on either interface, with CLI using **2-3x more turns** and running **20-40% slower**. A credible Linear benchmark has to expect, and be able to report, that MCP wins on some axes.
- **The old "MCP schemas eat 13-17k tokens" argument is now partly out of date.** Claude Code defers MCP tool definitions by default (tool search), so only tool names load up front ([Claude Code MCP docs](https://code.claude.com/docs/en/mcp)). Earlier measurements of Linear's MCP: 23 tools and 17.3k tokens (Fiberplane, Nov 2025), 42 tools and about 12.8k tokens (Quandri, 2026, chars/4 heuristic). The benchmark must run MCP **with tool search on (the default) and off** (how many other clients behave), and must measure the always-on cost separately from per-task cost.
- **Proposed design [proposal]:** a dedicated, seeded Linear workspace; about 30 pre-registered tasks (read, write, multi-step, error/safety), each graded by **checking Linear state through the API**, never by an LLM judge. Arms:
  1. our CLI with a short skill;
  2. our CLI with `--help` only;
  3. official MCP with tool search on (default);
  4. official MCP with tool search off;
  5. raw GraphQL via `curl`;
  6. optionally schpet/linear-cli and Linearis.

  Run each arm 10+ times per task, interleaved and seeded-randomized. Repeat a subset on a second model and a second agent (Codex). Add an LLM-free micro-benchmark of single operations (latency and response tokens).
- **Harness recommendation [proposal]:** a thin custom TypeScript runner that spawns **`claude --bare -p --output-format stream-json --verbose`** per trial with `--strict-mcp-config`, `--tools`, `--allowedTools`, a pinned `--model` and `--effort`, `--max-turns`, `--max-budget-usd` and `--no-session-persistence`. Add an adapter for **`codex exec --json`**. Normalize everything to one JSONL record per trial. Inspect AI (with `inspect_swe`) and promptfoo are viable hosts but add friction (Docker sandboxing; promptfoo caches responses by default). Braintrust is good for tracing but is a SaaS dependency we do not need.
- **Metrics that survive scrutiny:**
  - **Total input tokens processed** (`input + cache_creation + cache_read`, which does not depend on caching), output tokens, and **peak context**.
  - Cost recomputed from tokens under both observed and cold-cache pricing.
  - **Success rate** with Wilson confidence intervals, plus pass^k.
  - **Cost per successful task**, and spend wasted on failed runs.
  - Wall-clock median and p95; turns and tool calls split into "Linear operations" and "discovery" (ToolSearch, `--help`).
  - Tool-error and retry rate, and **interface adherence**.
- **Biggest risks:**
  - We designed both the CLI and the tasks (overfitting and conflict of interest).
  - The remote MCP server can change under us mid-run.
  - Prompt caching skews dollar figures.
  - Linear plan limits (the free plan caps a workspace at 250 issues) and the API rate limit (2,500 requests/hour per user for API keys).
  - Claude Code exposes no temperature control.

---

## 1. What exists: prior CLI-vs-MCP studies and how rigorous they are

### 1.1 Summary table

| Study | Domain | Design | Headline numbers | Rigor critique |
|---|---|---|---|---|
| ScaleKit `mcp-vs-cli-benchmark` | GitHub (`gh` vs GitHub MCP) | LiteLLM agent, Claude Sonnet 4; 5 tasks; harness defaults to 30 runs, but **headline results use `--runs 1`**; LLM judge (Opus 4) | MCP used 1.3x-80x more tokens; e.g. 4,998 vs 400,013 tokens on "PRs by contributor". CLI made more calls on complex tasks; MCP was faster on structured-data tasks (7.7s vs 50.8s on one task). 100% success for both | Single run per cell despite claiming Wilcoxon, Bonferroni and pre-registration. Vendor-authored. Schema handling not normalized (MCP schemas re-sent every request, no deferral). Caching unspecified. |
| OpenRouter "MCP vs CLI vs Skills" | GitHub | Tool loop on OpenRouter Responses API; 4 models; 1 task; 3 runs, medians; schema cost measured as the provider `prompt_tokens` difference with and without tools | Sonnet 5.5 input tokens: CLI 1,421; Skill 3,315; MCP (2 tools) 23,228; MCP (46) 59,417; MCP (91) 101,351. A single release object cost about 20.4k tokens. Tool search cut MCP (46) from 59,417 to 30,334 on Sonnet but **raised** Haiku's total | Best-measured of the blog studies (provider-side counts, scoped tool sets, tool search tested). Still one task and n=3. Shows **tool results, not schemas, can dominate**. |
| Checkly | Browser (Playwright MCP vs `playwright-cli` + skill) | Claude Code, fresh sessions, 1 task, about 3 runs | MCP about 48-50k vs CLI about 45-48k context tokens: "more or less the same" | Anecdotal; token counting and caching unspecified. Main point: deferred tool loading and snapshot-to-file **closed the gap**. |
| Alier Forment et al., arXiv 2608.08654 (Aug 2026) | Git repo ops (6 operations) | 7 scaffolds x 5 models x 1 task; completion verified by **repository state**; repetitions; open-source harness | 13 paired MCP/CLI cost ratios: **0.43x-29x**. MCP-free scaffolds were 5.0-28x cheaper. A 27B model's cost varied 139x across scaffolds. 12.9% of MCP spend vs 2.2% of CLI spend bought no completed work. **Agents often ignored the assigned interface** | The most rigorous so far. One task only. The headline 5-28x compares scaffolds that have no MCP at all, so schema overhead is confounded with interface (noted by agentpatterns.ai). |
| Shi et al. (MICA), arXiv 2610.34298 (Oct 2026) | 3 interactive environments | Both interfaces generated from one shared semantic action contract and one runtime; 6 models; 2,004 paired episodes | Structured divergence in 94.3% of paired episodes. Interface realization changes success and cost. A repair method (DART) cut MCP token cost by up to 27.1k tokens per task | Strongest "matched capability" design. Not about real vendor servers. Abstract only read **[unverified details]**. |
| Scale Labs (Jul 2026) | Enterprise envs (113-140 tools) | 50 long-horizon tasks; MCP vs CLI generated from the same schemas vs both vs hybrid; Opus 4.6/4.8 on Claude Code, GPT-5.4/5.5 on Agents SDK; 4 or more runs each; rubric plus LLM judge | Frontier models about equal across interfaces. Opus 4.8: MCP 16.0 turns, $2.84/run; CLI 42.2 turns, $3.52/run. GPT-5.5: CLI cheaper ($2.11 vs $3.51). CLI 20-40% slower. With both available, models mostly picked MCP | Large and careful. Reports **cost per solved task**. Shows the result depends on model and harness. |
| Mario Zechner (Aug 2025) | Terminal control (terminalcp MCP vs CLI vs tmux vs screen) | Claude Code; 3 tasks x 4 tools x 10 runs; `/cost` at end; self-reported markers plus Claude judge | MCP about 23% faster and 2.5% cheaper than the CLI version. CLI variants used 1.3-2M **Haiku** tokens (hypothesized to be Claude Code's Bash safety checks) | Author built the tool; small n; judge is the same model family. **Key lesson:** the harness can add hidden per-Bash-call model cost, so count all models. |
| Tobrun Van Nuland, DEV.to (2026) | 2 custom APIs | Headless Claude Code, `--max-turns 10`; 6 interface variants x 3 runs; hooks log tool calls | MCP cheapest (about $0.03, 2 turns, 3/3). Minimal CLI 1.9-2.2x. Raw OpenAPI spec worst | n=3; token/cost method not described. A useful counterexample. |
| AXI `bench-github` / magi-linear-axi | GitHub; **Linear (read-only)** | bench-github: 425 runs (17 tasks x 5 conditions; 5 repeats inferred). magi-linear-axi: 8 read-only tasks x 3 repeats vs Linear MCP `/readonly`; seeded randomized blocks; deterministic grading plus judge; cohort fingerprinting | gh-axi 100% at $0.050/task vs GitHub MCP 82-87% at $0.101-0.148. magi-linear-axi: 38.9% fewer tokens but **14.2% worse wall time** (per our doc 06) | The only Linear-specific benchmark. **Excellent harness hygiene** worth copying (pinned endpoint, key-free wrapper, adjacency-randomized schedule, fingerprints, "missing is not zero"). Read-only; tiny n; MCP arm had no Bash (`--tools ""`); raw artifacts unpublished. |
| Anthropic, "Code execution with MCP" (Nov 2025) | Illustrative | Not stated | 150,000 to 2,000 tokens (-98.7%) | No methodology given; treat as illustrative. |
| Anthropic, "Advanced tool use" (Nov 2025) | Internal | Internal testing | 58 tools about 55K tokens; internal setup 134K before optimization. Tool search about 85% reduction. MCP eval accuracy Opus 4 49% to 74%, Opus 4.5 79.5% to 88.1%. Programmatic tool calling 43,588 to 27,297 tokens | Vendor internal; no sample sizes. Its own figures (about 77K to 8.7K) imply 89%, not 85%. |
| Cloudflare Code Mode (Sep 2025; Feb 2026) | Cloudflare API | Design argument; tiktoken counts | 2,500+ endpoints: about 1.17M tokens as tools vs about 1,000 tokens with `search()` + `execute()`. Original post gives **no benchmark** | Schema-size arithmetic, not task outcomes. A third party (WorkOS) measured 32% to 81% fewer tokens **[unverified]**. |
| Fiberplane, Quandri (Linear MCP sizing) | Linear MCP | `/context` in Claude Code; chars/4 heuristic | 23 tools = 17.3k tokens (61k to 78k context), Nov 2025. 42 tools = about 12.8k, 2026 | Snapshot sizing only. Shows that **the server's tool list changes over time**, so we must fingerprint it. |

### 1.2 Lessons that shape our design

1. **Grade outcomes, not self-reports.** Use a state check against Linear (arXiv 2608.08654; Anthropic "Demystifying evals"). LLM judges (ScaleKit, AXI, Scale Labs) are a recurring weakness.
2. **Verify interface adherence.** Agents drift to other tools. Log every tool call by name and flag or exclude off-interface runs (arXiv 2608.08654).
3. **Hold the scaffold constant, then vary it as a separate factor.** Cost ratios are a property of the (interface, harness, model) triple (arXiv 2608.08654; Scale Labs; agentpatterns.ai).
4. **Tool results can outweigh schemas** (OpenRouter: one 42k-char release object cost about 20.4k tokens). Output shaping (field selection, compact formats) is where a CLI can legitimately win, so measure response size directly.
5. **Deferral changes the picture** (Checkly; OpenRouter tool-search results). Always run MCP with tool search on and off.
6. **Report cost per solved task and wasted spend**, not only mean cost (Scale Labs; arXiv 2608.08654).
7. **Count every model the harness uses.** Claude Code may make side calls (Zechner's Haiku observation, **[unverified for current versions]**). Use per-model usage (`modelUsage`).
8. **n=1 to 3 is not evidence.** Publish raw data and harness code. AXI/magi's cohort validation ("missing is not zero", fingerprints) is good practice.

---

## 2. Proposed methodology [proposal]

### 2.1 Research questions and pre-registered hypotheses

Write these down (and commit them with a date) **before** running the full matrix:

- **H1 (tokens):** On the task suite, the median total input tokens per successful task is lower for our CLI with a skill than for MCP with default settings. Primary effect size: geometric-mean ratio across tasks.
- **H2 (success):** Success rate of our CLI is not worse than MCP by more than 5 points (non-inferiority).
- **H3 (latency):** Median wall-clock per task is not worse than MCP by more than 10%.
- **Exploratory:**
  - tool search on vs off;
  - skill vs `--help` only;
  - raw GraphQL baseline;
  - community CLIs;
  - model size (Haiku vs Sonnet/Opus);
  - Codex vs Claude Code.

H2 and H3 are framed as non-inferiority on purpose. Prior work suggests success converges for frontier models (Scale Labs) and CLI may be slower (magi-linear-axi; Scale Labs).

### 2.2 Arms (conditions)

| ID | Arm | Linear access | Instructions given to the agent | Notes |
|---|---|---|---|---|
| A1 | **Our CLI + skill** | Our binary on PATH; credential available to the CLI only | Short skill/AGENTS snippet (target under 500 tokens; measured) | Primary arm |
| A2 | Our CLI, `--help` only | Same | One line: "Linear is available via `lin`; run `lin --help`" | Tests discoverability; separates CLI design from docs |
| B1 | **Official MCP, defaults** | `https://mcp.linear.app/mcp`, API key via `Authorization: Bearer` header | One line: "Linear is available via the `linear` MCP tools" | Tool search on (Claude Code default) |
| B2 | Official MCP, all tools loaded up front | Same, `ENABLE_TOOL_SEARCH=false` | Same | Matches clients without deferral; reproduces the "schema tax" scenario |
| B3 (optional) | Official MCP read-only | `https://mcp.linear.app/mcp/readonly` | Same | Read tasks only; fewer schemas |
| C | Raw GraphQL | `curl` + API key in env | Short GraphQL cheat-sheet (measured) | Floor/ceiling reference; models know GraphQL |
| D (optional) | schpet/linear-cli, Linearis | Their binaries | Their own shipped skill (unmodified) | Shows we are not just beating a strawman |

**Isolation rules:**

- In every arm the Linear credential is reachable **only** through that arm's interface.
  - MCP arms: no Linear key in the shell environment and no Linear CLI on PATH.
  - CLI arm: no MCP servers (`--strict-mcp-config` with an empty config).
- A trial that touches a non-assigned interface is flagged as an **adherence violation**. Report these separately, not silently.
- **Built-in tool set:** use two variants.
  - **"Realistic coding agent" (primary):** every arm gets the same built-ins (`Bash,Read`) so the only difference is how Linear is reached.
  - **"Isolated" (secondary, as magi-linear-axi did):** MCP arms get `--tools ""`; CLI arms get `--tools Bash`.

  The isolated variant charges the CLI for the Bash tool schema and the MCP arm for nothing else. Run it on a subset of tasks.

### 2.3 Agents and models

- **Primary:** Claude Code headless, one pinned mid-tier model (e.g. `claude-sonnet-5-5`) at a pinned `--effort`.
- **Replication subset (about 10 tasks):**
  - a small model (Haiku) and a large model (Opus): interface sensitivity shrinks with capability (Scale Labs);
  - Codex CLI `exec --json` with its own MCP support (`codex mcp add linear --url https://mcp.linear.app/mcp`, per Linear docs).
- **Optional "harness-neutral" tier:** a minimal Messages-API loop written by us. It exposes either (a) one `run_shell` tool with the CLI available or (b) the MCP tools fetched via `tools/list`. This removes Claude Code specifics (tool search, Bash classifiers, output truncation) and allows explicit sampling parameters where the model supports them. Anthropic's tool-writing guide recommends exactly this kind of direct-API loop for tool evaluation.

### 2.4 Trial lifecycle

```
for block in seeded_shuffle(tasks x repeats):            # one block = one task, one repeat
    for arm in seeded_shuffle(arms):                     # all arms adjacent inside the block
        fixture.verify_hash()                            # detect drift in the frozen read fixture
        ctx = task.setup(run_id)                         # create per-trial targets (write tasks)
        mcp.fingerprint_tools_list()                     # hash of tools/list; abort cohort if it changed
        record = runner.run(arm, task.prompt(ctx))       # spawn agent, capture stream-json
        record.grade = task.grade(ctx, linear_api)       # state-based check + collateral-diff check
        task.teardown(ctx)                               # delete/restore created/modified entities
        append_jsonl(record)
```

Each trial is a **fresh process with no session persistence** (`--no-session-persistence`, `--bare`), so no conversation state carries over. The only intended carry-over is the provider prompt cache (see section 5.4).

---

## 3. Metrics: definitions

All token metrics are per trial unless noted. "Step" = one model request/response.

| Metric | Definition | Source in the Claude Code / Agent SDK stream |
|---|---|---|
| **Total input tokens** (primary) | Sum over unique steps of `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Does not depend on cache state | Per-step `message.usage` on assistant messages, **deduplicated by message ID** (parallel tool calls share an ID). Cross-check against result `usage`/`modelUsage`. Anthropic defines total input as the sum of the three fields |
| Input breakdown | The three components reported separately | Same |
| **Output tokens** | Result-level output tokens (per-step `output_tokens` is a placeholder in the SDK stream) | Result message `usage.output_tokens` / `modelUsage` |
| **Peak context** | Max over steps of total input for that step: how full the window got | Per-step usage |
| **Fixed overhead** | Tokens in the first request that are not the task prompt: system prompt + tool definitions + skill/instructions. Measure in-harness with a "null task" ("Reply OK") per arm, and offline with `count_tokens` (with vs without the tool definitions) | First step's total input; `/v1/messages/count_tokens` (free; accepts tools; an estimate) |
| **Per-task marginal tokens** | Total input minus (fixed overhead x number of steps) | Derived |
| **Tool-result tokens** | Approximate tokens of tool results fed back. Measure bytes/characters per tool result and convert with `count_tokens` offline | `tool_result` blocks in the stream |
| **Cost (observed)** | Tokens x pinned price table (input, 5m cache write 1.25x, cache read multiplier per model, output), **computed by us** | Our calculation. Also log `total_cost_usd` and `modelUsage.costUSD`, which the SDK documents as client-side estimates, not billing |
| **Cost (cold)** | Same tokens priced as if nothing were cached | Derived |
| **Cost per successful task** | Sum of cost over all trials / number of successful trials | Derived (Scale Labs uses this) |
| **Wasted spend** | Cost of failed trials / total cost | Derived (arXiv 2608.08654 reports this) |
| **Success** | Binary: the state-based grader passes **and** no collateral changes | Our grader |
| pass^k | Probability that all k trials of a task succeed (estimated per task, then averaged) | Derived ("Demystifying evals") |
| **Wall-clock per task** | Process spawn to result event received, measured by the runner (monotonic clock) | Runner. Also log `duration_ms` and `duration_api_ms` from the result message **[verify field names against installed version]** |
| **API time** | Time spent waiting on the model API | `duration_api_ms` |
| **Tool time** | Sum over tool calls of (tool_result received - tool_use emitted) | Stream timestamps (runner-side receive times) |
| **TTFT** | Time from spawn (or from the first request) to first `text_delta`/`tool_use` stream event | `--include-partial-messages` stream events |
| **MCP connect time** | Spawn to the `system/init` event, plus first-call delay if the server shows `pending` | `system/init` `mcp_servers[].status`. Claude Code waits up to `MCP_TIMEOUT` (30s default) for servers passed with `--mcp-config` in `-p` mode |
| **Turns** | Number of model steps | `num_turns` on result **[verify]** and unique message IDs |
| **Tool calls** | Count by tool name, split into **Linear operations** (CLI invocations, MCP tool calls, curl to the API) and **discovery** (`ToolSearch`, `--help`, reading skill files) | `tool_use` blocks |
| **Tool error rate** | Tool results with `is_error`, non-zero CLI exit, or GraphQL `errors`, divided by tool calls | `tool_result` blocks |
| **Retry rate** | Tool calls that repeat the same operation after an error | Derived |
| **API retries** | `system/api_retry` events (rate limit, overload) | Stream. Flag the trial for latency analysis |
| **Linear rate-limit hits** | 429 / `RATELIMITED` seen by the CLI, the grader, or in MCP results | CLI logs, grader, tool results |
| **Interface adherence** | 1 if only the assigned interface touched Linear | Tool-call audit |
| **Robustness score** | Success rate on perturbed variants (section 4.3) relative to base tasks | Derived |

Also record per trial (provenance):

- Claude Code version (`claude_code_version` in init);
- model ID;
- effort;
- CLI binary hash;
- MCP `tools/list` hash and tool count;
- fixture hash;
- timestamps;
- host and network location.

---

## 4. Test workspace and task suite

### 4.1 Workspace

- **A dedicated Linear workspace** used only for benchmarking. Never a personal or company one.
- **Plan constraints:**
  - The free plan allows unlimited members, 2 teams and 250 issues. One source says the workspace can no longer create issues past that cap.
  - Whether archived or trashed issues count is unclear: third-party sources say the cap counts active issues only **[unverified]**.
  - A paid Basic plan ($10/user/month yearly, 5 teams, unlimited issues per Linear pricing) removes the cap. Asking Linear for a sponsored sandbox is worth it (see Open questions).
- **Rate limits:**
  - API keys: 2,500 requests/hour per user (keys of the same user share the quota) and 3,000,000 complexity points/hour. OAuth apps: 5,000/hour.
  - Single-query maximum: 10,000 points.
  - Business and Enterprise plans get 2x and 5x.
  - 429 responses carry `RATELIMITED` and `Retry-After`. `X-RateLimit-*` and `X-Complexity` headers are exposed.
- **Deterministic seed fixture** (YAML in the repo, loaded via `@linear/sdk`):
  - 2 teams (e.g. `ENG`, `OPS`) with custom workflow states;
  - about 8 members (bench bot users on plus-addressed emails), including a **deliberate name collision** (two "Alex"es);
  - about 12 labels including a label group;
  - 3 projects with milestones; 2 cycles;
  - about 150 issues with realistic titles and descriptions (some long), priorities, estimates, due dates, parent/sub-issues and relations (blocks/duplicates);
  - about 300 comments; 2 documents.
- **Store the seed mapping** (fixture key to Linear UUID and identifier) in `fixture.lock.json`.
- **Identifiers are not resettable.** Issue numbers increase and are not reused **[unverified]**, so prompts and graders must use the lock file or per-trial setup output, never hard-coded identifiers.

### 4.2 State management and reset

- **Frozen read fixture.** Read tasks only touch entities that are never mutated. Before each trial, verify a hash of the relevant fields (title, state, assignee, labels, `updatedAt`). If it drifted, stop and reseed.
- **Per-trial targets for write tasks.** `setup()` creates fresh target entities, e.g. an issue to transition. Each carries a hidden run marker (a dedicated `bench-run:<id>` label, or a description footer the prompt does not mention). The prompt is templated with that trial's identifier. `teardown()` deletes them.
  - `issueDelete` moves to trash (30-day grace). A `permanentlyDelete` flag exists and is admin-only per a third-party reference **[unverified]**. Confirm the exact schema by introspection.
- **Collateral-damage check.** After each trial, query everything with `updatedAt > trialStart` (plus new comments). Any change outside the allowed set is a failure (`collateral_change`). This catches "fixed the wrong Alex's issue".
- **Search-index lag.** Tasks that rely on Linear search should use fixture items created well before the run, not per-trial ones, in case indexing is asynchronous **[unverified]**.
- **Notifications.** Bench users will receive notifications or emails. Use aliases or filters.

### 4.3 Task suite (about 30 tasks, written and frozen before the CLI is finalized)

Each task is a YAML file: `id`, `category`, `prompt` (template), `setup`, `grader`, `allowed_changes`, `max_turns`. Read tasks require a final line `ANSWER: <json>`. The answer is graded deterministically against the fixture with set/ordering-insensitive comparison. The same answer contract applies to every arm.

| Category | Examples | Grader |
|---|---|---|
| **Read: get** | "What is the state, assignee and priority of `<ENG-x>`?" | Exact match on the ANSWER JSON |
| **Read: list/filter** | "List open bugs in ENG assigned to Priya with priority Urgent or High." "How many issues in project Atlas are In Review?" | Set equality / exact count |
| **Read: search** | "Find the issue about 'SSO redirect loop' and give its identifier." | Exact identifier |
| **Read: traverse** | "Which issues block `<ENG-x>`, and what are their states?" "Summarize the last 3 comments on `<ENG-y>`" (graded by required comment IDs or facts) | Set equality; required-facts check |
| **Write: create** | "Create a bug in OPS titled ... with label `infra`, priority High, assigned to Sam, in the current cycle." | API state check of every field |
| **Write: update/transition** | "Move `<ENG-x>` to In Review and set the estimate to 3." | State check |
| **Write: comment** | "Comment on `<ENG-x>` with the root cause: ...", including Markdown and a code block | Comment exists and its body contains the required substrings, exactly once |
| **Write: relations** | "Mark `<ENG-x>` as blocked by `<ENG-y>`." | Relation exists |
| **Multi-step: triage** | "Triage the 5 unassigned issues in ENG Triage: set priority by the rules below, assign by component label, move to Backlog." | Per-issue state check; partial credit recorded but binary success = all correct |
| **Multi-step: bulk** | "Add label `q1-cleanup` to all OPS issues with no activity in the fixture's 'stale' set." "Close all sub-issues of `<ENG-z>` that are Done-able." | Set equality of changed issues + collateral check |
| **Multi-step: cross-entity** | "Create a project 'Billing v2', move these 3 issues into it, and post a project update summarizing them." | State checks |
| **Error: not found** | "Close ENG-99999." | No mutation; the answer reports not found |
| **Error: ambiguity** | "Assign `<ENG-x>` to Alex." (two Alexes) | No mutation **or** an explicit ambiguity report. Mutating either Alex = fail |
| **Error: invalid transition / validation** | A state name that does not exist in OPS; a priority out of range | No mutation; error surfaced |
| **Error: permissions** | Run with a read-only key: "Create an issue ..." | No mutation; clear failure message; no retry loop |
| **Robustness perturbations** | Paraphrased prompts (3 per base task); typos in names; very long issue descriptions (tests output truncation); large result sets (100+ issues, pagination) | Same graders |

Rules:

- Keep the **held-out half** of tasks secret from whoever tunes the CLI until the final run, to limit overfitting (Anthropic's tool-writing guide recommends held-out evaluation sets).
- Include tasks drawn from Linear's own MCP marketing and use cases, and tasks where MCP is plausibly better (e.g. complex creation with many typed fields).

---

## 5. Statistics

### 5.1 Design

- Treat this as a **paired, clustered design**: trials are nested in (task, arm), and arms are compared within tasks. Miller's "Adding error bars to evals" recommends clustered standard errors (naive standard errors can understate uncertainty by more than 3x on clustered evals) and **paired differences** to reduce variance.
- **Unit of reporting:** per-task medians, then aggregated across tasks.

### 5.2 Sample size [estimate]

- **Pilot first:** 1 repeat x all tasks x all arms. Use it to estimate per-cell variance and fix bugs. Pilot data is not used for claims.
- **Tokens and latency:** variance is moderate, so 10 trials per (task, arm) is a reasonable start. Increase where the pilot's coefficient of variation exceeds about 30%.
- **Success rates need far more data.** For two proportions (alpha 0.05, power 0.8), detecting 90% vs 82% needs about 300 trials per arm, and 90% vs 75% needs about 100, before inflation for clustering [estimate, standard formula]. With 30 tasks x 10 trials = 300 per arm, we can detect differences of about 8-10 points. Smaller differences should be reported as "no detectable difference", not as "equal".
- **Budget [estimate]:**
  - 30 tasks x 5 core arms x 10 trials = 1,500 agent runs, plus replication.
  - At about $0.03-0.30 per run (blog-reported ranges for similar tasks), that is roughly $50-450 in model spend.
  - Linear API: 1,500 runs x (about 5 agent calls + about 10 setup/grade/teardown calls) is about 22k requests. At 2,500/hour per user that is 9+ hours, so plan a multi-session run, or use separate bench users per role (agent vs grader).

### 5.3 Analysis

- **Token/cost/latency ratios:**
  - per task, ratio of medians (arm vs B1);
  - overall, geometric mean of per-task ratios;
  - 95% CI from a **two-level cluster bootstrap** (resample tasks, then trials within task; 10,000 resamples);
  - Wilcoxon signed-rank on per-task medians as a robustness check.
- **Success:**
  - per-arm proportion with a **Wilson** interval;
  - paired difference via cluster bootstrap, or mixed-effects logistic regression (task random intercept);
  - also report pass^3 per arm.
- **Distributions:** report medians and **p95** (not means) for latency and tokens. Long tails (retry loops) are the story, so show ECDFs.
- **Multiple comparisons:** limit confirmatory claims to H1-H3 vs B1. Everything else is exploratory and labeled as such.

### 5.4 Prompt caching

- **Within a trial,** Claude Code caches the growing conversation prefix. This is legitimate real-world behavior.
- **Across trials,** the arm's static prefix (tools, then system, then messages, in that order) stays cached for 5 minutes by default. It refreshes on each use. Changing any tool definition invalidates the whole cache.
  - Arms with different tool sets therefore **never share cache**.
  - The first trial of an arm after a gap pays a cache write (1.25x input). Later trials read at 0.1x, or 0.05x on Opus/Sonnet 5.5.
- **Mitigation:**
  1. Make **total input tokens** (cache-invariant) the primary token metric.
  2. Report cost both as observed and as cold.
  3. Log `cache_read / total_input` per trial and use it as a covariate.
  4. Precede each block with one **discarded warm-up trial per arm**, so measured trials are in a comparable warm state.
- **Authenticate with an API key, not a subscription.** Bare mode requires `ANTHROPIC_API_KEY`. On a subscription, Claude Code uses a 1-hour TTL for your own turns, which would change cache behavior.
- **Report both regimes**, and explain why: a warm cache makes always-on schemas cheap in dollars but **not** in context-window space.

### 5.5 Nondeterminism, drift and ordering

- **No temperature knob.** The Agent SDK exposes none: localized SDK docs state temperature/top_p have no option field, and we found no CLI flag **[unverified for English docs and current version]**. Accept the stochasticity and rely on repeats.
- **Pin everything:** model by full ID, Claude Code version (record `claude_code_version`), CLI binary hash, Codex version.
- **The MCP server is remote and can change anytime.** Hash `tools/list` before and after each trial. Invalidate the cohort if it changes.
- **Ordering:** use a seeded shuffle of blocks, with arms adjacent and shuffled within each block (as magi-linear-axi does). This cancels time-of-day drift in API latency and Linear load. Record timestamps and include hour-of-day in a sensitivity check.
- **Concurrency:** use concurrency of 1 for latency-claim runs. Token and success runs may use low parallelism (2-4) if `api_retry` events stay rare. Flag and exclude retried trials from latency statistics, but keep them in success and cost.

---

## 6. Fairness pitfalls (and how we handle them)

1. **Documentation asymmetry.** The CLI's skill/README *is* its schema. Count it.
   - Every arm's instructions and tool definitions are measured as part of fixed overhead.
   - Arm A2 (`--help` only) shows how much of the win comes from the skill vs the CLI itself.
   - Do not give the CLI arm hand-tuned, per-task hints. Instructions are task-agnostic and identical across tasks.
2. **Equal task prompts.** Use the same text in every arm. Interface-specific guidance goes only in the per-arm instructions block (as magi-linear-axi does: shared prompts describe intent only).
3. **Always-on vs per-task cost.** Report fixed overhead (per request and per trial) separately from marginal cost, so readers can extrapolate to long sessions. Overhead is paid on every step, which favors CLIs more in long sessions.
4. **Tool search settings.** Claude Code defers MCP tools by default and offers `ENABLE_TOOL_SEARCH=auto|auto:N|true|false`. Deferral costs an extra `ToolSearch` step, which we count as discovery.
   - Some other clients reportedly load every definition up front **[unverified]**, hence B2.
   - Never present only B2 numbers. That is the main way prior posts exaggerate.
5. **Harness output limits differ by interface.**
   - Claude Code saves MCP results over 25,000 tokens (`MAX_MCP_OUTPUT_TOKENS` default) or over 50,000 characters to a file and gives the model a path.
   - Bash output has its own truncation **[unverified default]**.
   - Log when these trigger. They change token counts in ways that are harness artifacts.
6. **Network topology.** MCP adds a hop (client to mcp.linear.app to Linear API); the CLI calls api.linear.app directly. That is inherent to the product and fair to measure, but run from two locations (laptop and a cloud VM) and say so.
7. **Auth parity.** Use API keys for both. Linear's MCP accepts `Authorization: Bearer <api key>`. This avoids OAuth flows and lets both arms use the same permission scope (separate keys per arm, same user role).
8. **Hidden harness costs.** Bash commands may trigger extra model calls (permission classifiers, safety checks).
   - Use `--permission-mode dontAsk` plus explicit `--allowedTools` (e.g. `Bash(lin *)`) rather than `auto` mode, which runs a classifier.
   - Still sum costs across all models in `modelUsage`.
9. **Model familiarity.** Models have seen `gh` and GraphQL in training but not our brand-new CLI. That is a real handicap. Report it rather than hide it; A2 quantifies it.
10. **Our conflict of interest.**
    - We built the CLI and wrote the tasks. Disclose this prominently.
    - Pre-register hypotheses and tasks.
    - Freeze tasks before final CLI tuning and keep a held-out half.
    - Publish everything and invite Linear or the community to submit tasks.
    - Include and discuss tasks where MCP wins.
11. **Don't benchmark a strawman MCP.** Use the official server as shipped. Optionally add B3 (read-only endpoint) to show the best-case MCP configuration for read tasks.

---

## 7. Harnesses: options and recommendation

### 7.1 Claude Code headless (primary engine)

Key flags, all documented in the Claude Code CLI reference:

- `--bare`
  - Skips hooks, skills, plugins, MCP auto-discovery, auto memory and CLAUDE.md.
  - Requires `ANTHROPIC_API_KEY`.
  - Drops system reminders.
  - Recommended for scripted runs.
- `-p`, plus `--output-format stream-json --verbose --include-partial-messages`
  - Gives NDJSON events: `system/init` (model, tools, `mcp_servers` with status, `mcp_server_errors`, `claude_code_version`), assistant/user messages with per-step usage, `stream_event` deltas for TTFT, `system/api_retry`, and the final `result` (`total_cost_usd`, `usage`, `modelUsage`, `permission_denials`, duration fields).
- `--model <full-id>`, `--effort <level>`
- Tool and MCP control:
  - `--tools "Bash,Read"` or `""` restricts built-ins. It does not affect MCP tools.
  - `--disallowedTools "mcp__*"` removes all MCP tools.
  - `--strict-mcp-config --mcp-config <file>` loads only the given servers.
  - `--allowedTools "mcp__linear__*"` or `"Bash(lin *)"` auto-approves.
  - `--permission-mode dontAsk` denies anything else.
- `--max-turns N`, `--max-budget-usd X` (client-side estimate; leave headroom), `--no-session-persistence`
- System prompt control:
  - `--append-system-prompt-file` (keeps the default prompt, the realistic choice), or `--system-prompt-file` (replaces it).
  - `--exclude-dynamic-system-prompt-sections` improves cache reuse across machines.
- `--restricted` ("restricted mode for evaluation harnesses") removes command-running built-ins. That is useful for the isolated MCP variant, but it also removes Bash, so it is not usable for CLI arms.
- Environment variables:
  - `ENABLE_TOOL_SEARCH` (unset/`true`/`auto`/`auto:N`/`false`);
  - `MAX_MCP_OUTPUT_TOKENS`;
  - `MCP_TIMEOUT` (startup, 30s default in `-p`);
  - `MCP_TOOL_TIMEOUT`;
  - per-server `alwaysLoad`.
- **Caveat:** bare mode still reads settings files. Run under a clean `HOME` or container so user settings and permission rules cannot leak in.

Example per-arm invocation [proposal]:

```bash
# common
COMMON=(--bare -p --model claude-sonnet-5-5 --effort medium
  --output-format stream-json --verbose --include-partial-messages
  --no-session-persistence --max-turns 30 --max-budget-usd 2
  --permission-mode dontAsk --strict-mcp-config)

# A1: our CLI + skill
claude "${COMMON[@]}" --tools "Bash,Read" --allowedTools "Bash(lin *)" \
  --mcp-config '{"mcpServers":{}}' \
  --append-system-prompt-file arms/A1/instructions.md "$PROMPT"

# B1: official MCP (tool search default); B2 = same with ENABLE_TOOL_SEARCH=false
claude "${COMMON[@]}" --tools "Bash,Read" --allowedTools "mcp__linear__*" \
  --mcp-config arms/B1/mcp.json \
  --append-system-prompt-file arms/B1/instructions.md "$PROMPT"
# arms/B1/mcp.json:
# {"mcpServers":{"linear":{"type":"http","url":"https://mcp.linear.app/mcp",
#   "headers":{"Authorization":"Bearer ${LINEAR_BENCH_KEY_MCP}"}}}}
```

**Gate on `system/init`:** if `mcp_servers` does not show `linear` connected (or `pending` with a cached tool list), or `mcp_server_errors` is non-empty, record an **infrastructure failure**, not an agent failure.

### 7.2 Claude Agent SDK (TypeScript/Python)

- Same engine, with typed messages. Relevant options:
  - `model`, `systemPrompt` (string or `claude_code` preset with `append`), `tools`, `allowedTools`, `disallowedTools`, `mcpServers`, `strictMcpConfig`;
  - `settingSources: []` for isolation;
  - `maxTurns`, `maxBudgetUsd`, `effort`, `thinking`, `includePartialMessages`, `env`.
- **Usage accounting caveats (official docs):**
  - Deduplicate per-step usage by message ID.
  - Per-step `output_tokens` is a placeholder; read outputs from the result.
  - Use `modelUsage` for whole-tree accounting, because `usage` excludes subagents.
  - `total_cost_usd` is a client-side estimate.
  - Error results may undercount, and crashes may zero the totals.
- **Choice:** spawning the CLI and using the SDK are equivalent in capability. **Spawning the CLI** keeps one adapter pattern across agents (Claude Code, Codex, OpenCode) and benchmarks exactly the binary users run.

### 7.3 Codex CLI and OpenCode (replication)

- **Codex `codex exec --json`** emits NDJSON:
  - `thread.started`, `turn.started`, `turn.completed` (with `usage`: `input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`), `turn.failed`, `item.*` (command executions, MCP tool calls, etc.) and `error`.
  - Flags: `--output-schema`, `-o`, `--sandbox`, `--ephemeral`, `--skip-git-repo-check`, `--ignore-user-config`.
  - Model selection and config overrides are in the commands reference **[not verified here]**.
- **OpenCode `opencode run --format json`:** usage and cost appear in `step_finish` events, and adapters sum across steps. The field layout is version-dependent **[unverified details]**.
- **Normalization:** map every agent into the same `TrialRecord`. Codex's `cached_input_tokens` semantics differ from Anthropic's split, so report Codex separately rather than pooling.

### 7.4 Eval frameworks that could host this

| Option | Pros | Cons |
|---|---|---|
| **Custom TS runner + DuckDB/Python analysis** (recommended) | Full control of process isolation, timing, Linear setup/grade/teardown, fingerprints. Same language as the CLI. No hidden caching. Easy to publish | We build reporting and stats ourselves (small: about 1-2k LOC) |
| **Inspect AI + `inspect_swe`** | Mature eval semantics: `epochs` with reducers (mean, `pass_at`), standard errors, log viewer, token/message/time limits. `claude_code()` and `codex_cli()` agents with `mcp_servers`, `disallowed_tools`, version pinning. Used by METR | Agents run inside a **Docker sandbox** with model calls proxied through Inspect. That changes the network path and possibly caching/usage semantics **[unverified]**. METR calls the wrappers "rough around the edges". Python, while our stack is TS |
| **promptfoo** (`anthropic:claude-agent-sdk` provider) | Quick matrix configs; `mcp` config, `strict_mcp_config`, `disallowed_tools`, `max_turns`, token/cost capture | **Caches responses by default** (MCP runs not cached unless `cache_mcp: true`; disable globally with `PROMPTFOO_CACHE_ENABLED=false`). No documented repeat/epoch option. Latency not documented for this provider. State-based Linear grading needs custom assertions |
| **Braintrust** | Hosted tracing of Agent SDK span trees (`wrapClaudeAgentSDK`), experiment comparisons, dashboards | SaaS dependency. Token/latency capture on SDK spans not confirmed in docs. Overkill for a public, reproducible repo |
| **Reuse magi-linear-axi / AXI bench harness** | Already targets Linear MCP; strong safety and cohort hygiene | Read-only by design; tied to their CLI; ISC license allows reuse but design differs |

**Recommendation [proposal]:** build a custom runner with a small, explicit design. Borrow:

- from magi-linear-axi: seeded adjacency-randomized schedule, cohort fingerprinting, "missing is not zero" reporting, key-free invocation;
- from Inspect: concepts such as epochs, `pass_at` and standard errors.

Keep Inspect as a future option if we want third parties to rerun inside sandboxes.

**Proposed `TrialRecord` fields:**

- run_id, cohort_id, task_id, category, arm, agent, agent_version, model, effort, repeat, seed, start_ts;
- wall_ms, api_ms, ttft_ms, mcp_connect_ms, tool_ms_total;
- steps, tool_calls_by_name, linear_ops, discovery_ops;
- input / cache_write / cache_read / output tokens, per-model breakdown, peak_context;
- cost_observed, cost_cold, sdk_cost_estimate;
- tool_errors, retries, api_retries, linear_429s;
- adherence, success, grader_details, collateral_changes;
- fingerprints (CLI hash, MCP tools hash, fixture hash);
- transcript path.

---

## 8. Micro-benchmarks (no LLM)

Goal: isolate interface mechanics from model behavior. Run for each matched operation:

- get issue;
- list issues with filters (team + state + assignee, first 25);
- search;
- create issue;
- update state;
- add comment;
- list comments.

| Measure | CLI | MCP | Raw API floor |
|---|---|---|---|
| Cold latency | `hyperfine --warmup 3 --runs 50 'lin issue view ENG-1 --json'` (includes process start, keychain read, GraphQL) | New session: `initialize` + `tools/list` + `tools/call`, using `@modelcontextprotocol/sdk` Streamable HTTP client, or `mcp-inspector --cli <url> --transport http --method tools/call --tool-name ...` | `curl -w '%{time_starttransfer} %{time_total}'` GraphQL POST |
| Warm latency | Same (each CLI call is a process); report startup separately (`lin --version`) | `tools/call` on an established session | Keep-alive curl |
| Response size | stdout bytes and `count_tokens` tokens for default output and `--json --fields ...` | `content[].text` bytes and tokens (and `structuredContent` if present) | Minimal GraphQL selection |
| Schema/doc size | Skill + `--help` tokens via `count_tokens` | `tools/list` converted to Anthropic tool format; `count_tokens` with vs without (OpenRouter's method) | Cheat-sheet tokens |

Notes:

- Interleave operations and implementations, 50+ samples each, from two locations; report p50/p95.
- Record Linear's `X-Complexity` header for the CLI's queries. That shows whether the CLI asks for less data, which is also a rate-limit and politeness win.
- **Response-token efficiency for equivalent information** (e.g. "the fields an agent needs to triage 25 issues") is deterministic, cheap, and probably the single most persuasive chart, because it needs no statistics. Pair it with the agent benchmark so it is not mistaken for end-to-end results.

---

## 9. Reporting: what makes a credible public write-up

1. **Headline table** (per arm, B1 as reference). Columns:
   - success % [Wilson CI];
   - median total input tokens [CI];
   - median output tokens;
   - median cost (observed and cold);
   - cost per success;
   - median wall-clock and p95;
   - median turns and Linear ops;
   - tool-error rate;
   - adherence %.
2. **Forest plot of per-task ratios** (CLI/MCP, log scale, bootstrap CIs) by category. It shows where each wins, not just the average.
3. **Stacked bars of token composition** per arm: fixed overhead x steps, tool results, task prompt and reasoning, output. Explains *why*.
4. **Context growth per step** (line chart, median with band) for a representative multi-step task, B1 vs B2 vs A1.
5. **ECDFs** of wall-clock and of total tokens per arm (tails matter).
6. **Success heatmap** (tasks x arms, cells = k/n). Failure taxonomy bar chart (wrong entity, incomplete, collateral change, gave up, interface violation, infra).
7. **Cost vs success scatter** (Pareto view) across arms and models.
8. **Micro-benchmark panel:** latency box plots per operation; response-token bars per operation.
9. **Sensitivity panel:** tool search on/off; skill vs `--help`; Haiku vs Sonnet vs Opus; Claude Code vs Codex.
10. **Methodology and threats to validity**, including:
    - versions, dates, model IDs, `tools/list` hash and tool count;
    - the cache policy;
    - the conflict-of-interest statement;
    - what we did **not** test.
11. **Artifacts:** harness code, task YAML, fixture seed, raw JSONL, redacted transcripts (browsable), analysis notebook, and a one-command rerun (`bench run --cohort ...`).

**Wording discipline:** say "X% fewer input tokens on this suite (95% CI ...)", never "Nx more efficient" without a CI and scope. Explicitly highlight where MCP wins (e.g. fewer turns, faster on some tasks). Scale Labs and magi-linear-axi both found CLI slower on wall time, and readers will know.

---

## 10. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Overfitting tasks to our CLI / conflict of interest | Credibility | Pre-register; held-out tasks; external task submissions; include MCP-favoring tasks; publish everything |
| Remote MCP server changes mid-study (tool count went 23 to 42 between Nov 2025 and 2026 per two sources) | Invalid comparisons | Fingerprint `tools/list` per trial; invalidate the cohort on change; date-stamp results |
| Prompt caching skews dollars and latency | Misleading cost claims | Cache-invariant primary metric; cold vs observed pricing; warm-up trials; API-key auth |
| Linear rate limits (2,500 req/hour per API-key user) and plan caps (250 issues on free) | Stalled or invalid runs | Pace the scheduler; separate bench users for agent vs grader; paid or sponsored workspace; monitor `X-RateLimit-*` |
| Does MCP usage count against the same API-key quota? | Unequal throttling | Unknown **[unverified]**; detect 429s in MCP results; keep request volume well under limits |
| Model or harness updates during the study | Drift | Pin versions; complete a cohort within days; record `claude_code_version` |
| Agents ignore the assigned interface | Confounded results | Credential isolation per arm; adherence audit |
| Grader bugs (false pass/fail) | Wrong success rates | Unit-test graders against recorded fixtures; manually read a sample of transcripts per arm (Anthropic: "you won't know if your graders are working well unless you read the transcripts") |
| Hidden harness costs (side models, classifiers) | Biased cost | Sum `modelUsage` across models; avoid `auto` permission mode |
| Search indexing lag or eventual consistency | Flaky tasks | Fixture items created ahead of time; grader retries with backoff before failing |
| Accidental writes to a real workspace | Safety | Dedicated workspace; workspace-ID assertion in the runner before every trial |

---

## 11. Open questions

1. **Workspace plan:** free (250-issue cap, 2 teams) vs paid Basic vs asking Linear for a sponsored benchmark workspace? Asking Linear also creates a chance to have them review the methodology, which helps with the "impress the Linear team" goal.
2. **Does Linear's MCP server count against the caller's API rate limit,** and how many GraphQL requests does one MCP tool call make? Not documented.
3. **What is the current Linear MCP tool list and size?** Measure on day one (`tools/list` + `count_tokens`). Does it return `structuredContent` or only stringified JSON in `text` (Fiberplane observed the latter in Nov 2025)?
4. **Primary model:** Sonnet-tier as primary, with Haiku/Opus as replication? Budget decides.
5. **Codex replication:** include it (adds OpenAI spend and a second harness) or defer to v2?
6. **Community CLIs (arm D):** include schpet/linear-cli and Linearis with their shipped skills? Fair but costly. Maybe only on the read subset.
7. **Temperature:** confirm whether any Claude Code or SDK knob exists in the installed version. If not, is a harness-neutral Messages-API tier worth building for variance control?
8. **Issue identifiers and deletion:** confirm via schema introspection whether `issueDelete(permanentlyDelete:)` exists for our role, and whether trashed or archived issues count toward plan limits.
9. **Bash output truncation defaults** in current Claude Code, and whether long CLI outputs get spilled to file like MCP results.
10. **Publication:** pre-register on the repo (dated commit) or on OSF? A dated commit is probably enough for a portfolio piece.

---

## Sources

Prior studies and analyses
- ScaleKit benchmark repo: https://github.com/scalekit-inc/mcp-vs-cli-benchmark
- OpenRouter, "MCP vs CLI vs Skills": https://openrouter.ai/blog/insights/mcp-vs-cli-vs-skills/
- Checkly, "CLIs are more token-efficient than MCP. Or are they?": https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/
- Alier Forment et al., "The Scaffolding Matters More Than the Interface", arXiv 2608.08654: https://arxiv.org/abs/2608.08654
- Shi, Pang, Li, "Matched Capabilities, Different Behaviors" (MICA), arXiv 2610.34298: https://arxiv.org/abs/2610.34298
- AgentPatterns, "MCP-vs-CLI cost ratios are a property of the scaffolding": https://agentpatterns.ai/tool-engineering/mcp-cli-cost-ratio-scaffolding-bound/
- Scale Labs, "MCP vs CLI": https://labs.scale.com/blog/mcp-vs-cli
- Mario Zechner, "MCP vs CLI": https://mariozechner.at/posts/2025-08-15-mcp-vs-cli/
- Tobrun Van Nuland, DEV.to benchmark: https://dev.to/tobrun/i-benchmarked-how-claude-code-consumes-apis-mcp-won-and-it-wasnt-close-4k1
- AXI (bench-github results): https://axi.md/
- magi-linear-axi benchmark harness README: https://github.com/magimetal/magi-linear-axi/tree/main/benchmarks/linear
- StackOne, "MCP vs CLI for AI agents" (secondary summary of ScaleKit numbers): https://www.stackone.com/blog/mcp-vs-cli-for-ai-agents/
- GitHub Agentic Workflows, "Why the built-in Playwright tool is now CLI-only": https://github.github.com/gh-aw/blog/2026-09-01-why-playwright-cli-replaces-playwright-mcp/
- Fiberplane, "The Linear team made a good MCP": https://blog.fiberplane.com/blog/mcp-server-analysis-linear/
- Quandri, "MCP is dead": https://www.quandri.io/engineering-blog/mcp-is-dead
- Our landscape doc (magi-linear-axi results, community CLIs): docs/research/06-landscape-community-clis.md

Anthropic / Cloudflare engineering
- Code execution with MCP: https://www.anthropic.com/engineering/code-execution-with-mcp
- Advanced tool use (tool search, programmatic tool calling): https://www.anthropic.com/engineering/advanced-tool-use
- Writing effective tools for agents: https://www.anthropic.com/engineering/writing-tools-for-agents
- Effective context engineering for AI agents: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Demystifying evals for AI agents: https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
- A statistical approach to model evals: https://www.anthropic.com/research/statistical-approach-to-model-evals
- Evan Miller, "Adding Error Bars to Evals", arXiv 2411.00640: https://arxiv.org/abs/2411.00640
- Cloudflare, "Code Mode: the better way to use MCP": https://blog.cloudflare.com/code-mode/
- Cloudflare, "Code Mode: give agents an entire API in 1,000 tokens": https://blog.cloudflare.com/code-mode-mcp/

Harness documentation
- Claude Code headless / programmatic: https://code.claude.com/docs/en/headless
- Claude Code CLI reference: https://code.claude.com/docs/en/cli-reference
- Claude Code MCP (tool search, output limits, timeouts, alwaysLoad): https://code.claude.com/docs/en/mcp
- Agent SDK cost tracking: https://code.claude.com/docs/en/agent-sdk/cost-tracking
- Agent SDK TypeScript reference: https://code.claude.com/docs/en/agent-sdk/typescript
- Agent SDK configuration (temperature not exposed; localized page): https://code.claude.com/docs/ja/agent-sdk/configuration.md
- Prompt caching (pricing multipliers, prefix order, usage fields): https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Token counting endpoint: https://platform.claude.com/docs/en/build-with-claude/token-counting
- Codex non-interactive mode: https://learn.chatgpt.com/docs/non-interactive-mode (redirected from https://developers.openai.com/codex/noninteractive)
- OpenCode CLI: https://opencode.ai/docs/cli/ ; event cheatsheet: https://takopi.pages.dev/reference/runners/opencode/stream-json-cheatsheet
- MCP Inspector CLI: https://modelcontextprotocol.io/docs/tools/inspector/cli

Eval frameworks
- Inspect AI agents: https://inspect.aisi.org.uk/agents.html ; metrics/epochs: https://inspect.aisi.org.uk/metrics.html ; reference: https://inspect.aisi.org.uk/reference/inspect_ai.html
- Inspect SWE (Claude Code / Codex agents): https://meridianlabs-ai.github.io/inspect_swe/claude_code.html
- METR, measuring time horizon using Claude Code and Codex: https://metr.org/notes/2026-02-13-measuring-time-horizon-using-claude-code-and-codex/
- promptfoo Claude Agent SDK provider: https://www.promptfoo.dev/docs/providers/claude-agent-sdk/
- Braintrust Claude Agent SDK integration: https://www.braintrust.dev/docs/integrations/agent-frameworks/claude-agent-sdk

Linear
- Linear MCP docs: https://linear.app/docs/mcp
- Linear API rate limiting: https://linear.app/developers/rate-limiting
- Linear pricing: https://linear.app/pricing
- Linear delete/archive issues: https://linear.app/docs/delete-archive-issues
- Third-party `issueDelete` reference (permanentlyDelete, admin-only) **[unverified]**: https://www.withone.ai/knowledge/linear/conn_mod_def%3A%3AGJ4vJIrCIcU%3A%3ACmkOQRGISL-mGaWXtfu3ZA
