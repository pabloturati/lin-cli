# `lin` vs Linear's official MCP server: measurements

> **Measured with `lin` 0.2.0 (JSON contract 1), not with 0.3.0 (contract 2).** Contract 2 has not been benchmarked yet.
>
> **As of 2026-12-15.** All figures in sections 1 to 4 come from one live run on 2026-12-15, 12:40–12:43 UTC, against Linear's hosted MCP server (`https://mcp.linear.app/mcp`, server version 1.0.2, 66 tools) and `lin` 0.2.0 (tag `v0.2.0`, commit `9d7ee7e`). Figures labelled "v1 run" come from an earlier run the same day (03:53 UTC); that run and the first proof of concept are summarised in [section 5](#5-earlier-runs).
>
> **What this covers:** what each number means, how far it can be pushed, and which chart goes with it. For the CLI itself, see the [README](../../README.md). For Linear's MCP server (its tools, auth and history), see [research 05](../research/05-official-mcp-server.md). For the scripts, see [`bench/README.md`](../../bench/README.md).
>
> **No model was in the loop.** A script made known-correct calls and measured what an agent would have to read and write: sizes, call counts, errors and wall time. It says nothing about whether a model would choose those calls, how often it succeeds, or what it costs in dollars. For that, see [what a real agent costs](agent-cost.md).
>
> **Anonymised.** The workspace's name and URL slug, issue titles, descriptions, comment text, branch names, attachment titles and people's names and emails were replaced with placeholders ("Issue A", "Example Workspace", "Pablo", `user@example.com`) in every stored file. Sizes were measured on the real responses *before* that replacement. Issue keys like `MYP-13` (a team key plus a number) were kept. A leak checker ([`bench/leak-check.ts`](../../bench/leak-check.ts)) scanned every new file, every chart and this document for the private strings and for the API key: none found.

**Token unit.** "~tokens" means UTF-8 bytes ÷ 4, the method of the earlier runs, kept so the numbers stay comparable. Where it matters, an **o200k** column gives counts from an offline tokenizer (OpenAI's o200k_base, via the `gpt-tokenizer` npm package) as a cross-check. Neither is Claude's tokenizer. No paid API was used, and nothing was sent to a token-counting endpoint. [Section 3.9](#39-tokenizer-cross-check) shows how far bytes ÷ 4 is off and why the ratios survive.

**Contents:** [1. Headline findings](#1-headline-findings) · [2. Methodology](#2-methodology) · [3. Detailed results](#3-detailed-results) · [4. Where MCP wins or ties](#4-honest-caveats-where-mcp-wins-or-ties) · [5. Earlier runs](#5-earlier-runs) · [6. How to read these numbers](#6-how-to-read-these-numbers) · [7. Raw data and reproduction](#7-raw-data-and-reproduction) · [8. Charts index](#8-charts-index-with-mermaid-versions)

---

## 1. Headline findings

Each finding gives its number, the caveat that has to travel with it, and its chart. The charts are standalone SVGs in [`charts/`](charts/), each in a dark (`<name>.svg`) and a light (`<name>-light.svg`) variant; GitHub shows the one that matches your theme.

### F1. Before doing anything, the full MCP tool set takes 12.9% of a 200k context window. `lin`'s primer takes 0.25%.

- **Number:** all 66 MCP tool definitions plus the server instructions come to **25,887 ~tokens** (103.5 KB). The `lin` primer (`lin skill`) is **490 ~tokens** (1,957 bytes), **53× smaller**. With the deferred loading Claude Code uses by default, MCP starts at **1,303** (66 tool names plus instructions) and grows to **6,827** once the 6 tools an issue workflow needs are loaded (**14×** the primer).
- **Caveat:** Claude Code defers MCP schemas by default, so in Claude Code "26k" is the worst case, not the norm. For other clients, and for Claude Code with tool search off, it is the real figure. The deferred figure leaves out the tool-search tool and the extra turns it takes, which makes it a best case for MCP. Under o200k the ratio is **43×** (23,929 vs 558): bytes ÷ 4 overstates prose-heavy definitions a little and understates the primer.
- **Chart:** [`charts/01-upfront-context.svg`](charts/01-upfront-context.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/01-upfront-context-light.svg">
  <img alt="What an agent loads before its first Linear call" src="charts/01-upfront-context.svg">
</picture>

### F2. Over a 20-step issue session, the agent reads 8× more from MCP's default output, and holds 13× more Linear context at the end.

- **Number:** the same scripted 20-step workflow (12 reads, 8 writes on one test issue) ran live once per arm. Responses came to **lin 3,275 ~tokens vs MCP 26,661: 8.1×** (o200k: 4,432 vs 38,906, 8.8×). Adding definitions and requests, the Linear context after step 20 was:

  | Arm | Context after 20 steps | Share of 200k |
  |---|---:|---:|
  | lin, compact text | **3,965** | 2.0% |
  | lin --json | 9,531 | 4.8% |
  | MCP with fields, deferred tools (MCP's best case) | 15,194 | 7.6% |
  | MCP default output, deferred tools (Claude Code's default) | 33,792 | 16.9% |
  | MCP default output, all tools upfront | **52,852** | 26.4% |

- **Caveat:** step 1 and step 18 ("list my open issues") use MCP's one-call version, which returns all 14 of the user's issues (closed ones too), because MCP has no "open" filter. With the exact four-call equivalent, MCP's responses total 20,813: **6.4×**, not 8.1×. One workspace, one run per arm. The deferred arms leave out the tool-search overhead.
- **Chart:** [`charts/03-session-context.svg`](charts/03-session-context.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/03-session-context-light.svg">
  <img alt="Linear context in a scripted 20-step issue session" src="charts/03-session-context.svg">
</picture>

### F3. Most of the response gap is a default, not a capability: MCP's own `fields` option removes 3.6× of a 6.5× gap.

- **Number:** four reads that return the same issues in every mode (my open issues, one issue, one issue with comments, a team's Done issues):

  | Mode | ~tokens | Step |
  |---|---:|---|
  | MCP default | 7,140 | |
  | MCP with `fields` | 1,991 | **3.6×** smaller: MCP's default verbosity |
  | `lin --json --fields` (same fields) | 1,503 | **1.3×**: mostly `list_comments`, which has no `fields` option |
  | `lin` compact text | 1,097 | **1.4×**: JSON objects become one text line per issue |

  End to end that is 6.5×. Where both sides can select fields (leaving out the comments read), MCP with `fields` and `lin --json --fields` are **within 10%** (833 vs 760 ~tokens; 13% under o200k).
- **Caveat:** "my open issues" on the MCP side here is the exact four-call version. `lin --json` (full JSON, no field selection) is *larger* than MCP with `fields` (2,784 vs 1,991). This is the honest centre of the comparison: the CLI wins on what it does by default, not on what the protocol allows.
- **Chart:** [`charts/07-output-modes.svg`](charts/07-output-modes.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/07-output-modes-light.svg">
  <img alt="Same four reads, five output modes" src="charts/07-output-modes.svg">
</picture>

### F4. Each extra issue in a list costs MCP's default output about 327 ~tokens, and `lin`'s default about 22.

- **Number:** listing the first N issues of a team (N = 1, 2, 5, 10, 18; same issues, same order in every mode) is linear in N (R² ≥ 0.998). The least-squares cost of each extra issue: **MCP default 327 ~tokens (1,308 bytes), `lin --json` 125, MCP `fields` 44, `lin --json --fields` 43, `lin` compact 22 (90 bytes).** MCP's default list includes each issue's description, which in list results appears to be cut at about 500 characters. Per issue, MCP's default cost grows with the description: about 983 bytes plus 0.9 bytes per description byte.
- **Projection (not measured):** at MCP's default page of 50 issues, the default response would be about **16,300 ~tokens (8% of 200k)**. At the maximum page size of 250 it would be about **81,700 ~tokens (41%)**; under o200k, about 22,700 and 113,800. `lin` at 250 issues would be about 5,600 ~tokens; its default page is 25 (about 580).
- **Caveat:** the team has only 18 issues, so 50 and 250 are straight-line extrapolations. Descriptions here run from 39 to 2,719 characters. Teams with longer descriptions would sit near the ~500-character cap, so their cost per issue would be higher; teams with short ones, lower.
- **Charts:** [`charts/05-scaling.svg`](charts/05-scaling.svg), [`charts/06-per-issue-cost.svg`](charts/06-per-issue-cost.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/05-scaling-light.svg">
  <img alt="Response size as a list grows" src="charts/05-scaling.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/06-per-issue-cost-light.svg">
  <img alt="What one issue costs in a list, by description length" src="charts/06-per-issue-cost.svg">
</picture>

### F5. In 5 of 12 common mistakes, MCP answers "no issues" without an error. `lin` does that once.

- **Number:** for a state the team does not have, the word "open", a lowercase state prefix ("in prog"), an unknown team key and an unknown label, MCP's `list_issues` returned `{"issues":[],"hasNextPage":false}` with `isError: false`. An agent would read that as "there are none". For the same five, `lin` answered two with exit 2 and the list of valid values, understood two ("open" returned the 6 open issues; "in prog" matched "In Progress"), and returned an empty list for the fifth (the unknown team). **`lin` named the valid values in 6 of 12 cases, MCP in 1** (a schema error for an unknown field).
- **Caveat:** these 12 cases were chosen by hand, not sampled. `lin` has its own silent case: an unknown team key (`lin issue list --team NOPE`) prints `(0)` and exits 0. Both sides rejected the bad writes (unknown state, unknown user), and no bad write landed. Being explicit costs a few tokens: about 31 for `lin`'s error versus 9 for MCP's empty list. *Fixed after this run (not in the 0.2.1 figures): `lin issue list --team NOPE` now exits 3 with `team not found: NOPE`.*
- **Chart:** [`charts/09-error-outcomes.svg`](charts/09-error-outcomes.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/09-error-outcomes-light.svg">
  <img alt="Twelve common mistakes" src="charts/09-error-outcomes.svg">
</picture>

### F6. A `lin` read took about half the time of the matching MCP call, and the 20-step session took 4.0 s against 10.3 s.

- **Number:** the median (p50) for reading one issue was **151 ms with `lin` vs 285 ms with MCP**, and p95 was **211 vs 583 ms** (n = 20 each, interleaved). Listing a team's Done issues: 156 vs 278 ms p50 (n = 15). `lin` with a cold cache (it first resolves team and state names, so 2 requests): 252 ms p50. Starting a new MCP session (connect, `tools/list`, first call): 839 ms p50. Summed over the 20-step session: **4.0 s for `lin`, 10.3 s for MCP** (2.6×).
- **Caveat:** one machine, one network, one afternoon. The two take different paths: `lin` calls `api.linear.app` directly, while MCP calls go to `mcp.linear.app`, a hosted worker that calls Linear's API and builds a richer default response. `lin` pays about 7 ms of process start per call. One cold `lin` run took 1,879 ms; it is that series' p95 and max (n = 10). These timings describe this setup, not the protocol.
- **Chart:** [`charts/08-latency.svg`](charts/08-latency.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/08-latency-light.svg">
  <img alt="Wall time per call" src="charts/08-latency.svg">
</picture>

### F7. With every MCP tool loaded upfront, the tool manual is still half of the Linear context after 19 steps of real work.

- **Number:** with default outputs, the definitions' share of the context falls below half at **step ~19**. With `fields`, the projection is **step ~62**. With deferred loading and `fields`, it is step ~16. `lin`'s primer drops below half by **step ~3**. Where MCP with `fields` is leaner per step than `lin --json` (418 vs 452 ~tokens per step in this session), its definitions take about **190 steps (deferred) to 750 steps (all upfront)** to pay back.
- **Caveat:** steps 0–20 are measured. Everything past step 20, including the 62-step figure and both break-even figures, is projected from this session's mean cost per step. The break-even rests on a 34-token difference per step, so treat it as "hundreds of steps", not as a precise number.
- **Chart:** [`charts/04-definitions-share.svg`](charts/04-definitions-share.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/04-definitions-share-light.svg">
  <img alt="How much of the Linear context is the tool manual" src="charts/04-definitions-share.svg">
</picture>

### F8. Bytes ÷ 4 is the wrong count but the right ratio.

- **Number:** under an offline o200k tokenizer, JSON responses come to **1.36–1.46× the bytes ÷ 4 estimate**, `lin`'s compact text to 1.35×, and MCP's prose-heavy tool definitions to 0.93×. The headline ratios survive: session responses MCP/`lin` are **8.1× (bytes ÷ 4) vs 8.8× (o200k)**; upfront is 53× vs 43×. Anthropic's legacy tokenizer gives the same picture (1.37–1.51× on responses).
- **Caveat:** neither tokenizer is the one current Claude models use, so absolute counts stay approximate. Quote ratios rather than raw token counts.
- **Chart:** [`charts/10-tokenizer-check.svg`](charts/10-tokenizer-check.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/10-tokenizer-check-light.svg">
  <img alt="How far off is bytes divided by 4" src="charts/10-tokenizer-check.svg">
</picture>

---

## 2. Methodology

### Environment

| Item | Value |
|---|---|
| Date | 2026-12-15. Main run 12:40:55–12:43:17 UTC ([`bench/results/2026-12-15T12-40-55Z-experiments.json`](../../bench/results/2026-12-15T12-40-55Z-experiments.json)). An earlier anatomy-only trial (same numbers) was written to a scratch folder and discarded. |
| Machine | macOS, Apple Silicon (darwin arm64), Bun 1.4.5, home network |
| lin | 0.2.0, commit `9d7ee7e04de5` (tag `v0.2.0`), compiled single binary built from the tag for this run |
| MCP server | `https://mcp.linear.app/mcp`, Streamable HTTP, `serverInfo.version` 1.0.2, 66 tools in one `tools/list` page. Read-only endpoint `/mcp/readonly`: 36 tools. |
| MCP client | `@modelcontextprotocol/sdk` `StreamableHTTPClientTransport`, personal API key as `Authorization: Bearer` (the server accepts it; no OAuth flow) |
| Workspace | One personal workspace, one team, **18 issues** (8 completed, 4 started, 4 canceled, 2 unstarted), 2 users (Pablo, and Linear's built-in app user). Issue descriptions 39–2,719 characters (median about 480). The test issue had 9 comments. |

### What was run

| Experiment | What | Repetitions |
|---|---|---|
| Anatomy | `tools/list` on `/mcp` and `/mcp/readonly`, each definition serialized the way Claude Code passes it (`mcp__linear__` prefix, description, input schema). `lin skill`, the installed skill's metadata and body, and all 19 `--help` pages (no network). | once |
| Output modes | 5 read tasks in every mode each side offers: `lin`, `lin --json`, `lin --json --fields`, MCP default, MCP `fields`, and MCP's exact four-call "open issues". | once (sizes are deterministic, see 3.10) |
| Scaling | `lin issue list --team MYP --limit N` vs `list_issues {team, limit: N}` for N = 1, 2, 5, 10, 18, in 5 modes. The same issues in the same order on both sides for every N (checked). | once |
| Errors | 12 mistakes, the same on each side (table in 3.8). | once |
| Session | 20 scripted steps (3.4), once per arm: `lin`, `lin --json`, MCP default, MCP `fields`. | once per arm |
| Latency | `issue view` vs `get_issue`, and a filtered list. Interleaved, order alternated per repetition, with a 150 ms pause between calls. | 20 / 15 / 10 (cold) / 6 (new MCP sessions) / 10 (`lin --version`) |

### Token method

- **Primary:** UTF-8 bytes ÷ 4, rounded up per tool result, then summed (each result is a separate block in an agent's context).
- **Cross-checks, offline:** `gpt-tokenizer` 4.1.2 (o200k_base) and `@anthropic-ai/tokenizer` 0.0.4 (Anthropic's legacy, pre-Claude 3 tokenizer). Both were installed into a scratch folder, not the repo, and loaded through `TOKENIZER_DIR`.
- **Not counted, for either side:** the shell tool's own definition (lin runs through it, and an agent has it anyway), the tool-use wrappers around calls and results, Claude Code's tool-search tool, and the model's own text.

### Writes and safety

- **Writes touched one test issue (`MYP-13`) only:** state, labels, due date, assignee attempts and comments. A guard in [`bench/lib/harness.ts`](../../bench/lib/harness.ts) refuses any other write: any other issue, any create, `lin api` mutations, other MCP write tools, and deleting any comment the run did not create.
- **Every comment the run posted was deleted** again, 2 per session arm, 8 in all, matched by a per-run stamp.
- **The test issue was put back and checked** after the error experiment, after every session arm and at the end: In Progress, assigned to Pablo, no labels, no due date, priority Medium. It was verified again independently after the run.

### API footprint (main run)

| Call type | Count |
|---|---:|
| GraphQL requests from `lin` | 145 |
| MCP tool calls | 141 |
| MCP sessions (initialize) | 9 |
| `tools/list` | 8 |

The anatomy trial and setup checks added about 20 more requests. That is far below Linear's published limit for an API key (2,500 requests an hour). No request was rate-limited or retried.

### Limitations

1. **No model in the loop.** Measures the cost of a known-correct call sequence, not agent behaviour. Not measured: discovery turns (`--help`, tool search), retries, wrong calls, answer quality and dollars.
2. **One small workspace:** one team and 18 issues, so the data sizes are small. Projections to 50 or 250 issues are extrapolations.
3. **One run per arm** for sizes. Sizes are deterministic for unchanged data, and the v1 numbers reproduced exactly (3.10). Timings come from one machine and one network.
4. **Equivalence is approximate**: MCP has no "open" filter; `get_issue` has no comments; `lin team` returns labels and members as well as states; search semantics differ (3.4). Each is noted where it matters.
5. **The tokenizers are not Claude's.** Ratios are robust (3.9); absolute counts are approximate.
6. **MCP's server-side work is invisible.** It reports no GraphQL complexity and no request count. `lin`'s trace reports its own.
7. **The author of `lin` ran the bench.** The harness is in this repo and reruns with one command ([section 7](#7-raw-data-and-reproduction)).

---

## 3. Detailed results

### 3.1 Upfront context and the anatomy of the tool definitions

| What the agent loads | Bytes | ~tokens | o200k | Share of 200k |
|---|---:|---:|---:|---:|
| lin: skill name + description (what Claude Code loads upfront for an installed skill) | 349 | 88 | 80 | 0.04% |
| lin: primer (`lin skill`) | 1,957 | 490 | 558 | 0.25% |
| lin: installed `SKILL.md` (primer + agent topic, loaded when the skill is used) | 4,010 | 1,003 | 1,060 | 0.5% |
| lin: whole manual (primer + all 19 `--help` pages) | 15,665 | 3,924 | 4,002 | 2.0% |
| MCP: deferred listing (66 names + server instructions) | 5,208 | 1,303 | 1,243 | 0.65% |
| MCP: deferred + the 6 tools this workflow uses | 27,289 | 6,827 | 6,515 | 3.4% |
| MCP: read-only endpoint, 36 tools + its instructions | 39,401 | 9,851 | 8,919 | 4.9% |
| MCP: all 66 tools + instructions | 103,544 | 25,887 | 23,929 | 12.9% |

`lin`'s entire manual, all 19 help pages included, is smaller than MCP's read-only tool set, and about 15% of the full one.

**Inside the 66 definitions**

- **Mostly schema:** 73.8 KB of the 100.3 KB is JSON input schema and 21.5 KB is description text. `save_issue` alone has 32 parameters and a 9.3 KB schema.
- **Concentrated:** the 5 largest definitions (`save_issue` 2,427, `save_document` 1,951, `save_project` 1,859, `save_comment` 960, `save_release_note` 957 ~tokens) are 32.5% of the total. The median tool is 224 ~tokens, and 35 of the 66 are under 250.
- **Write-heavy:** the 30 write tools are 15,628 ~tokens and the 36 read-only tools 9,446.
- **Little of it is used:** the 6 tools a typical issue workflow uses (`list_issues`, `get_issue`, `list_comments`, `list_issue_statuses`, `save_issue`, `save_comment`) are **5,524 ~tokens, 22% of the total**, and 9% of the tools. `save_issue` alone is 44% of that.
- **Unchanged since the v1 run:** 100,283 bytes of definitions in both. Two tools are marked deprecated (`create_attachment`, `create_issue_label`) and still cost 898 and 183 ~tokens.

| Rank | Tool | Read-only | Params | ~tokens | o200k | Description bytes | Schema bytes |
|---:|---|---|---:|---:|---:|---:|---:|
| 1 | save_issue | no | 32 | 2,427 | 2,421 | 303 | 9,334 |
| 2 | save_document | no | 17 | 1,951 | 1,827 | 744 | 6,990 |
| 3 | save_project | no | 24 | 1,859 | 1,731 | 523 | 6,843 |
| 4 | save_comment | no | 10 | 960 | 859 | 1,812 | 1,956 |
| 5 | save_release_note | no | 8 | 957 | 878 | 293 | 3,458 |
| 6 | list_issues | yes | 23 | 932 | 914 | 246 | 3,405 |
| 7 | create_attachment (deprecated) | no | 8 | 898 | 881 | 2,365 | 1,105 |
| 8 | prepare_attachment_upload | no | 6 | 722 | 661 | 1,935 | 833 |
| 9 | list_comments | yes | 10 | 689 | 610 | 967 | 1,718 |
| 10 | list_projects | yes | 17 | 639 | 590 | 44 | 2,441 |
| … | | | | | | | |
| 17 | get_issue | yes | 5 | 436 | 395 | | |
| 64 | list_issue_statuses | yes | 1 | 80 | 73 | | |
| 66 | get_workspace | yes | 0 | 49 | 44 | | |

Histogram of definition sizes (~tokens): 0–249: 35 tools · 250–499: 18 · 500–749: 6 · 750–999: 4 · 1,000–1,749: 0 · 1,750–1,999: 2 · 2,250–2,499: 1.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="charts/02-tool-definitions-light.svg">
  <img alt="Linear MCP: the 20 largest of 66 tool definitions" src="charts/02-tool-definitions.svg">
</picture>

### 3.2 Output-mode spectrum, per task

| Task | Mode | Calls | Items | Bytes | ~tokens | o200k |
|---|---|---:|---:|---:|---:|---:|
| My open issues | lin | 1 | 6 | 540 | 135 | 195 |
| | lin --json | 1 | 6 | 2,960 | 740 | 1,028 |
| | lin --json --fields | 1 | 6 | 1,034 | 259 | 330 |
| | MCP default (1 call: all my issues) | 1 | **14** | 18,355 | 4,589 | 6,514 |
| | MCP fields (1 call: all my issues) | 1 | **14** | 2,647 | 662 | 843 |
| | MCP default, exact (1 call per open state type) | 4 | 6 | 6,651 | 1,665 | 2,427 |
| | MCP fields, exact | 4 | 6 | 1,206 | 304 | 396 |
| View one issue | lin | 1 | | 414 | 104 | 128 |
| | lin --json | 1 | | 741 | 186 | 234 |
| | lin --json --fields | 1 | | 517 | 130 | 160 |
| | MCP default | 1 | | 2,988 | 747 | 1,254 |
| | MCP fields | 1 | | 543 | 136 | 170 |
| View one issue + comments | lin | 1 | | 2,605 | 652 | 972 |
| | lin --json | 1 | | 3,194 | 799 | 1,206 |
| | lin --json --fields | 1 | | 2,970 | 743 | 1,133 |
| | MCP default (`get_issue` + `list_comments`) | 2 | | 7,073 | 1,769 | 2,897 |
| | MCP fields (`list_comments` has no `fields`) | 2 | | 4,628 | 1,158 | 1,813 |
| Team's workflow states | lin (also prints labels and members) | 1 | 7 | 238 | 60 | 64 |
| | lin --json | 1 | 7 | 436 | 109 | 125 |
| | MCP (states with UUIDs; no `fields` option) | 1 | 7 | 571 | 143 | 249 |
| Team's Done issues | lin | 1 | 8 | 821 | 206 | 265 |
| | lin --json | 1 | 8 | 4,235 | 1,059 | 1,393 |
| | lin --json --fields | 1 | 8 | 1,483 | 371 | 446 |
| | MCP default | 1 | 8 | 11,834 | 2,959 | 4,129 |
| | MCP fields | 1 | 8 | 1,571 | 393 | 489 |

**Notes**

- **No "open" filter on MCP.** `list_issues` takes one state, so "my open issues" is either one call that returns all 14 of the user's issues (8 of them closed, which the agent then has to filter out) or four calls, one per open state type (triage, backlog, unstarted, started), that return the same 6 as `lin`.
- **Field sets.** The `fields` variants ask for roughly what `lin` prints: `id, title, status, priority, assignee, updatedAt` for lists, and 14 fields for a single issue. The `lin --json --fields` variants ask for the same fields in `lin`'s own names.
- **What MCP's default adds.** Its default issue object includes the description, UUID, URL, git branch name, 6 timestamps, 4 SLA fields and nested objects. `get_issue` adds state history, attachments and documents.

**Where the gap comes from** (the four comparable reads, exact parity for "open"):

| Mode | ~tokens | o200k | Bytes | Calls |
|---|---:|---:|---:|---:|
| MCP default | 7,140 | 10,707 | 28,546 | 8 |
| lin --json | 2,784 | 3,861 | 11,130 | 4 |
| MCP fields | 1,991 | 2,868 | 7,948 | 8 |
| lin --json --fields | 1,503 | 2,069 | 6,004 | 4 |
| lin | 1,097 | 1,560 | 4,380 | 4 |

The gap decomposes as MCP default → MCP fields **3.59×** × MCP fields → `lin --json --fields` **1.32×** × JSON → compact text **1.37×**, which gives **6.51×** end to end. Under o200k the same steps are 3.73 × 1.39 × 1.33 = 6.86×.

### 3.3 Scaling with result size

The responses below are ~tokens, with bytes in brackets. One team, its issues in update order. Both sides returned the same identifiers in the same order for every N.

| N | lin | lin --json --fields | MCP fields | lin --json | MCP default |
|---:|---:|---:|---:|---:|---:|
| 1 | 38 (151 B) | 45 (178 B) | 66 (264 B) | 126 (504 B) | 257 (1,027 B) |
| 2 | 66 (264 B) | 94 (374 B) | 117 (467 B) | 266 (1,061 B) | 563 (2,252 B) |
| 5 | 141 (562 B) | 231 (921 B) | 259 (1,035 B) | 652 (2,608 B) | 1,582 (6,328 B) |
| 10 | 250 (999 B) | 438 (1,750 B) | 475 (1,899 B) | 1,255 (5,020 B) | 3,218 (12,870 B) |
| 18 (all) | 422 (1,685 B) | 786 (3,144 B) | 826 (3,302 B) | 2,260 (9,040 B) | 5,804 (23,215 B) |

Least-squares fit, cost of each extra issue, and the projection at larger pages. **Projections are not measured.**

| Mode | Bytes/issue | ~tokens/issue | o200k/issue | R² | At 25 | At 50 | At 250 | At 250 (o200k) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| MCP default | 1,308 | 327 | 456 | 0.9999 | 8,105 | **16,279** | **81,671** | 113,807 |
| lin --json | 500 | 125 | 169 | 0.9999 | 3,134 | 6,256 | 31,228 | 42,158 |
| MCP fields | 178 | 44 | 56 | 0.9997 | 1,140 | 2,252 | 11,147 | 14,164 |
| lin --json --fields | 173 | 43 | 54 | 0.9998 | 1,090 | 2,173 | 10,837 | 13,385 |
| lin | 90 | 22 | 30 | 0.9988 | **583** | 1,143 | 5,628 | 7,440 |

**Per issue, at N = 18**

- **Mean bytes per issue:** MCP default 1,287, `lin --json` 501, MCP fields 181, `lin` 92.
- **MCP default grows with the description:** a linear fit gives about 983 bytes plus 0.9 per description byte. Its range here is 946–1,706 bytes.
- **Descriptions appear capped in list results:** a 2,719-character description took 616 bytes in the list response, and a 1,440-character one 503 bytes. The full description comes back from `get_issue`.
- **Default page sizes differ:** 50 for MCP, 25 for `lin` (both max 250). On a team with 50 or more matching issues, the default calls return different amounts of data before any formatting.

### 3.4 The 20-step session

**The script, the same 20 steps for each arm**

| # | Step | lin | MCP |
|---:|---|---|---|
| 1 | List my open issues | `lin issue list --assignee me --state open` | `list_issues {assignee: "me"}` (all my issues; no open filter) |
| 2 | Read the test issue and its comments | `lin issue view MYP-13 --comments` | `get_issue` + `list_comments` |
| 3 | Check the team's states | `lin team MYP` | `list_issue_statuses` |
| 4 | Move it to In Review | `lin issue update … --state "In Review"` | `save_issue {state}` |
| 5 | Comment that work started | `lin issue comment … --body …` | `save_comment` |
| 6 | Search for a keyword | `lin issue list --search test` | `list_issues {query: "test"}` |
| 7 | List the team's Done issues | `--team MYP --state Done` | `{team, state: "Done"}` |
| 8–9 | Read two related issues | `lin issue view MYP-11`, `MYP-10` | `get_issue` ×2 |
| 10 | Add the Bug label | `--add-label Bug` | `{addLabels: ["Bug"]}` |
| 11 | Set a due date | `--due 2026-12-22` | `{dueDate}` |
| 12 | List the team's Bug issues | `--label Bug` | `{label: "Bug"}` |
| 13 | List issues updated in the last 7 days | `--updated-since 7d` | `{updatedAt: "-P7D"}` |
| 14 | Re-read the test issue | `lin issue view MYP-13` | `get_issue` |
| 15 | Comment on progress | `lin issue comment` | `save_comment` |
| 16–17 | Remove the label, clear the due date | `--remove-label Bug`, `--due none` | `{removeLabels}`, `{dueDate: null}` |
| 18 | List my open issues again | as step 1 | as step 1 |
| 19 | Move it back to In Progress | `--state "In Progress"` | `{state}` |
| 20 | Read the test issue and its comments again | as step 2 | as step 2 |

The "MCP fields" arm adds `fields` wherever a tool offers it (`list_issues`, `get_issue`). The "lin --json" arm adds `--json` to every command. All 80 steps succeeded.

**Response ~tokens per step**

| # | Step | lin | lin --json | MCP fields | MCP default |
|---:|---|---:|---:|---:|---:|
| 1 | My open issues | 135 | 740 | 662 | 4,589 |
| 2 | Issue + comments | 652 | 799 | 1,158 | 1,854 |
| 3 | Team states | 60 | 109 | 143 | 143 |
| 4 | → In Review (write) | 24 | 141 | 245 | 245 |
| 5 | Comment (write) | 25 | 38 | 87 | 85 |
| 6 | Search | 44 | 239 | 94 | 547 |
| 7 | Done issues | 206 | 1,059 | 393 | 2,959 |
| 8 | Related issue 1 | 202 | 278 | 226 | 535 |
| 9 | Related issue 2 | 377 | 450 | 428 | 758 |
| 10 | Add label (write) | 24 | 142 | 246 | 246 |
| 11 | Due date (write) | 24 | 144 | 248 | 248 |
| 12 | Bug issues | 25 | 129 | 54 | 248 |
| 13 | Updated in 7 days (18 issues) | 421 | 2,263 | 825 | 5,807 |
| 14 | Re-read issue | 107 | 188 | 137 | 877 |
| 15 | Comment (write) | 25 | 38 | 87 | 86 |
| 16 | Remove label (write) | 24 | 143 | 247 | 247 |
| 17 | Clear due date (write) | 24 | 141 | 245 | 245 |
| 18 | My open issues | 135 | 740 | 662 | 4,589 |
| 19 | → In Progress (write) | 24 | 141 | 245 | 245 |
| 20 | Issue + comments | 717 | 884 | 1,332 | 2,108 |

**Totals**

| Arm | Calls | Requests written (~tokens) | Responses (~tokens) | o200k | Of which 8 writes | Sum of call times |
|---|---:|---:|---:|---:|---:|---:|
| lin | 20 | 200 | **3,275** | 4,432 | 194 | **4.0 s** |
| lin --json | 20 | 235 | 8,806 | 11,998 | 928 | 3.8 s |
| MCP fields | 22 | 603 | 7,764 | 10,931 | 1,650 | 10.5 s |
| MCP default | 22 | 304 | **26,661** | 38,906 | 1,647 | **10.3 s** |

- **Writes:** a `lin` update prints one line (about 24 ~tokens). MCP's `save_issue` returns the whole updated issue (about 245), and has no `fields` option. Over 8 writes that is 194 vs 1,647 (8.5×).
- **Requests:** `fields` makes MCP's requests longer (603 vs 304 ~tokens), but that is small next to what it saves in responses.
- **API complexity:** the `lin` arms used 20 GraphQL requests and 1,140 complexity points in all. Their cache was warm from the earlier experiments, so each update cost one request. MCP's server-side requests are not visible.
- **Equivalence:** steps 1 and 18 on MCP return 14 issues against `lin`'s 6 (no "open" filter). With the exact four-call version, MCP default totals about 20,813 (6.4× `lin`) and MCP fields about 7,048, at 28 calls instead of 22. Step 6 uses different search engines: `lin --search` is Linear's text-plus-semantic search, MCP `query` searches titles and descriptions. Their result counts were not recorded, so treat step 6 as unmatched.

**Context after each step** (~tokens; upfront + definitions loaded so far + requests + responses)

| Arm | Step 0 | 5 | 10 | 15 | 20 | Share of 200k at 20 |
|---|---:|---:|---:|---:|---:|---:|
| lin | 490 | 1,439 | 2,331 | 2,990 | 3,965 | 2.0% |
| lin --json | 490 | 2,380 | 4,595 | 7,423 | 9,531 | 4.8% |
| MCP fields, deferred | 1,303 | 9,265 | 10,823 | 12,328 | 15,194 | 7.6% |
| MCP default, deferred | 1,303 | 13,828 | 18,933 | 26,279 | 33,792 | 16.9% |
| MCP fields, all upfront | 25,887 | 28,325 | 29,883 | 31,388 | 34,254 | 17.1% |
| MCP default, all upfront | 25,887 | 32,888 | 37,993 | 45,339 | 52,852 | 26.4% |

"Deferred" adds each tool's definition at the step that first uses it (`list_issues` at 1; `get_issue` and `list_comments` at 2; `list_issue_statuses` at 3; `save_issue` at 4; `save_comment` at 5).

### 3.5 Context-budget arithmetic (derived from 3.1 and 3.4)

**Input read across the whole session.** Each step is one model turn that re-reads the context so far, plus one final turn: 21 turns in all. This is before any prompt-caching discount. Caching makes re-reads cheaper, but the tokens still occupy the window.

| Arm | Linear tokens read over 21 turns (~tokens) | vs lin |
|---|---:|---:|
| lin | 46,376 | 1.0× |
| lin --json | 103,549 | 2.2× |
| MCP fields, deferred | 209,927 | 4.5× |
| MCP default, deferred | 408,467 | 8.8× |
| MCP fields, all upfront | 628,117 | 13.5× |
| MCP default, all upfront | 826,657 | 17.8× |

Under o200k: lin 59,275 vs MCP default all upfront 913,359 (15.4×), and MCP fields deferred 236,228 (4.0×).

**When the manual stops dominating.** These are the steps at which definitions (MCP) or the primer (`lin`) fall below half the Linear context, using each arm's mean cost per step from the session:

| Arm | Definitions | Mean per step | Half at step |
|---|---:|---:|---:|
| lin (primer) | 490 | 174 | ~3 |
| lin --json (primer) | 490 | 452 | ~1 |
| MCP default, deferred | 6,827 | 1,348 | ~5 |
| MCP fields, deferred | 6,827 | 418 | ~16 |
| MCP default, all upfront | 25,887 | 1,348 | **~19** (measured: 49% at step 20) |
| MCP fields, all upfront | 25,887 | 418 | **~62** (projected) |

**Break-even.** MCP with `fields` cost slightly less per step than `lin --json` (418.4 vs 452.1 ~tokens; o200k 582.8 vs 614.2). Its larger upfront pays back after about **188 steps** with deferred tools (o200k: 190), or **754 steps** with all tools upfront (o200k: 744). Against `lin`'s compact default there is no break-even: MCP costs more both upfront and per step.

### 3.6 Latency

The table gives ms per call. Read-only calls, interleaved with the order alternated, 150 ms between calls.

| Series | n | min | p50 | p90 | p95 | max | mean |
|---|---:|---:|---:|---:|---:|---:|---:|
| lin issue view | 20 | 128 | **151** | 209 | **211** | 235 | 166 |
| MCP get_issue | 20 | 221 | **285** | 370 | **583** | 832 | 327 |
| lin issue list --team --state (warm cache, 1 request) | 15 | 139 | 156 | 212 | 252 | 252 | 168 |
| lin issue list (cold cache, 2 requests) | 10 | 218 | 252 | 304 | 1,879 | 1,879 | 414 |
| MCP list_issues {team, state} | 15 | 245 | 278 | 423 | 537 | 537 | 317 |
| MCP connect + initialize | 6 | 320 | 340 | 399 | 399 | 399 | 352 |
| MCP tools/list | 6 | 223 | 231 | 436 | 436 | 436 | 266 |
| MCP first call on a new session | 6 | 241 | 254 | 541 | 541 | 541 | 356 |
| MCP new session total (connect + list + first call) | 6 | 821 | 839 | 1,176 | 1,176 | 1,176 | 974 |
| lin --version (no network) | 10 | 7 | 7 | 14 | 24 | 24 | 10 |

**Where `lin`'s time goes** (from its own trace, `issue view`, n = 20): process start, p50 7.8 ms; network, p50 126 ms. The rest is formatting and exit.

**Caveats**

- **p95 rests on few samples:** with n = 15–20, p95 is the second-highest or highest value.
- **Different routes:** `lin` goes straight to `api.linear.app`; MCP goes through Linear's hosted worker, which does its own API calls.
- **`lin` reconnects every time:** each call is a new process with a new TLS connection, while MCP keeps one HTTP session open.
- **Session sums:** in the 20-step session, the per-step call times summed to 4.0 s (`lin`) against 10.3 s (MCP default) and 10.5 s (MCP fields).

### 3.7 Round trips and API complexity

| Task | Agent calls, lin / MCP | lin GraphQL requests | lin complexity points | Bytes lin received from the API | Bytes lin printed |
|---|---|---:|---:|---:|---:|
| My open issues | 1 / 1 (4 for exact parity) | 1 | 11 (8 with `--fields`) | 3,472 | 540 |
| View one issue | 1 / 1 | 1 | 124 (10 with `--fields`) | 793 | 414 |
| View issue + comments | 1 / 2 | 1 | 127 (14 with `--fields`) | 3,580 | 2,605 |
| Team states | 1 / 1 | 1 | 352 | 851 | 238 |
| Done issues, cold cache | 1 / 1 | 2 (resolves names first) | 683 | 6,439 | 821 |
| Done issues, warm cache | 1 / 1 | 1 | 11 | 4,831 | 4,235 (`--json`) |

- **Round trips:** `lin` makes one agent-visible call per job. MCP needs two to read an issue with its comments, and four for an exact "my open issues".
- **Two kinds of saving:** `lin`'s `--fields` cuts the GraphQL query itself (complexity 124 → 10), not just the printing. Its compact format cuts what the agent reads by 6× (3,472 bytes received → 540 printed).
- **What `lin` used of its budget:** the whole 20-step session used 1,140 complexity points. An API key's budget is 3,000,000 points an hour.
- **MCP's side is invisible:** it reports no request count or complexity, so its load on Linear's API was not measured.

### 3.8 Error ergonomics

The same mistake on each side; outputs are verbatim apart from anonymisation.

| Mistake | lin: exit, what it prints | MCP: isError, what it returns | Outcome (lin / MCP) |
|---|---|---|---|
| View an issue that does not exist (`MYP-9999`) | 3 · `error[not_found]: Could not find referenced Issue.` | true · `{"error":"invalid_request","message":"Could not find referenced Issue.","status":400,…}` | plain error / plain error |
| Malformed reference (`MYP13`) | 2 · `error[invalid_ref]: not an issue reference: MYP13` + `hint: use ENG-123, a UUID, an issue URL, @branch or @branch:<name>` (no request sent) | true · the same "Could not find referenced Issue." as a missing issue | names valid forms / plain error |
| Move to a state the team lacks ("Shipped") | 2 · `error[unknown_state]: unknown state: Shipped` + `hint: valid: In Review, Backlog, Todo, Canceled, In Progress, Duplicate, Done` | true · `Error: Could not find state "Shipped"` | names valid values / plain error |
| Filter by a state the team lacks | 2 · same as above | **false** · `{"issues":[],"hasNextPage":false}` | names valid values / **silent empty** |
| Ask for "open" issues | 0 · the 6 open issues | **false** · `{"issues":[],"hasNextPage":false}` | understood / **silent empty** |
| Lowercase prefix "in prog" | 0 · the 4 In Progress issues | **false** · empty list | understood / **silent empty** |
| Unknown team key "NOPE" | **0 · `(0)`** | **false** · empty list | **silent empty** / **silent empty** |
| Unknown label | 2 · `error[unknown_label]: unknown label: Nonexistent` + `hint: valid: Article, Feature, Bug, Improvement` | **false** · empty list | names valid values / **silent empty** |
| Assign to an unknown user | 2 · `error[unknown_user]: unknown user: nobody-xyz` + `hint: valid: pablo, me, none` | true · `Error: Could not find user "nobody-xyz" for assignee` | names valid values / plain error |
| Unknown field | 2 · JSON error with `"hint":"valid: identifier, id, title, …"` and a `candidates` array | true · `Input validation error: … expected one of "id"\|"uuid"\|"title"…` | both name valid values |
| Missing issue reference | 2 · `error[usage]: missing issue reference, e.g. ENG-123` | true · `Input validation error: … id: Invalid input: expected string, received undefined` | plain error (with example) / plain error |
| Invalid API key | 4 · `error[auth_expired]: You need to authenticate to access this operation.` + `hint: check LINEAR_API_KEY or run: lin auth login` | thrown by the MCP client at connect: `Streamable HTTP error: Error POSTing to endpoint: {"error":"invalid_token","error_description":"Invalid access token"}` | plain error (with remedy) / plain error |

*Fixed after this run: the "NOPE" row is 0.2.1 as measured; `lin` now exits 3 with `team not found`.*

**Counts**

| Outcome | lin | MCP |
|---|---:|---:|
| Understood, right answer | 2 | 0 |
| Error naming the valid values | 6 | 1 |
| Plain error | 3 | 6 |
| Silent empty list | 1 | 5 |

**What else to know about these errors**

- **Exit codes:** `lin` uses distinct codes (2 bad input, 3 not found, 4 auth, and others), so a script or agent can branch on the number without parsing text. MCP gives one `isError` boolean plus text. In the empty-list cases it gives `isError: false`, so there is nothing to branch on.
- **No bad write landed:** neither the unknown state nor the unknown user changed the test issue on either side (verified). The two write errors also differ in kind: `lin` checks every name before it writes, while MCP tries the write and returns the error.
- **Two mistakes, one error:** a malformed reference and a missing issue look identical through MCP ("Could not find referenced Issue."). Fiberplane's November 2025 analysis, cited in [research 05](../research/05-official-mcp-server.md), noted the same thing with an older wording ("Entity not found").

### 3.9 Tokenizer cross-check

| Text | Bytes ÷ 4 | o200k | o200k ÷ estimate | Legacy Claude ÷ estimate |
|---|---:|---:|---:|---:|
| MCP tool definitions (66) | 25,071 | 23,263 | 0.93 | 0.96 |
| MCP server instructions | 816 | 666 | 0.82 | 0.87 |
| lin primer | 490 | 558 | 1.14 | 1.10 |
| lin compact output (20-step session) | 3,275 | 4,432 | 1.35 | 1.37 |
| lin --json output (session) | 8,806 | 11,998 | 1.36 | 1.45 |
| MCP fields output (session) | 7,764 | 10,931 | 1.41 | 1.45 |
| MCP default output (session) | 26,661 | 38,906 | 1.46 | 1.51 |

- **The pattern:** prose comes out under the estimate, and IDs, timestamps and short JSON keys come out over it. MCP's default output, the densest JSON, is furthest over, so bytes ÷ 4 slightly *understates* the response gap: 8.1× under the estimate, 8.8× under o200k.
- **Where it cuts the other way:** for upfront context, bytes ÷ 4 overstates MCP's definitions and understates `lin`'s primer, so the upfront ratio falls from 53× to 43×.

The chart for this section is under [F8](#f8-bytes--4-is-the-wrong-count-but-the-right-ratio).

### 3.10 Continuity with the v1 run, and why the viewed issue grew

**Reproduced exactly.** Where the data did not change, these figures match the v1 run (03:53 UTC):

| Task | lin | MCP |
|---|---:|---:|
| My open issues | 135 | 4,589 |
| Done issues | 206 | 2,959 |
| Team states | 60 | 143 |
| MCP tool definitions | | 100,283 bytes |

That shows the measurement is deterministic.

**Moved, because of the bench itself.** The primer moved from 487 to 490 ~tokens: its text changed by 12 bytes between the two builds. "View issue with comments" grew from 582 to 652 (lin) and from 1,426 to 1,769 (MCP). The test issue now has **9 comments**: 4 from 00:00 UTC, 1 from 02:00 and 4 from 03:00. Four of the nine are `compare-mcp` bench comments, because each earlier run posted 2 and did not remove them. That also fits the growth of the same read between the PoC and v1 runs ([section 5](#5-earlier-runs)). The comments are timestamped, not attributed to a run, so treat this as the likely explanation, not a proven one. This run deleted its own comments, so the next run starts from the same 9.

### 3.11 One question, three ways: raw GraphQL, `lin` and MCP

A spot check added after the main run. It asks one question: which of the team's issues are Done (8 issues)? It asks it three ways and compares only the size of the request and of the reply.

| Way | Request | Request bytes | Reply bytes | ~tokens |
|---|---|---:|---:|---:|
| Raw GraphQL (sent with `lin api`) | the query below | 170 | 1,705 | 426 |
| `lin` | `lin issue list --team MYP --state Done` | 38 | 821 | 206 |
| MCP default | `list_issues` with team and state | 54 | 11,834 | 2,959 |

The GraphQL query asks for exactly the fields `lin` prints:

```graphql
{ issues(filter: {team: {key: {eq: "MYP"}}, state: {name: {eq: "Done"}}}) { nodes { identifier title priorityLabel updatedAt state { name } assignee { displayName } } } }
```

- **Reading it.** `lin`'s reply is about half the size of the raw GraphQL reply (48%), and about 7% of MCP's default reply. GraphQL returns only what it is asked for, so the remaining difference is the JSON keys and nesting; `lin` prints one line per issue. The GraphQL reply is measured as compact JSON with no trailing newline.
- **What it does not show.** This is one question in one small workspace, measured once (2026-12-15). It compares sizes only. No real agent was measured writing or using raw GraphQL, so it says nothing about how often an agent would get the query right, or what it costs to look up the schema, the filter syntax or, for writes, the IDs (a status change needs the team's state UUID, not its name).
- **Reproduce.** Run the query with `lin api '<query>'` and count the bytes of the compact JSON. Run the `lin` command and count its bytes. The MCP figure is the "Team's Done issues, MCP default" row of [3.2](#32-output-mode-spectrum-per-task); a separate live call the same day returned the same 11,834 bytes.

---

## 4. Honest caveats: where MCP wins or ties

1. **Field selection makes it a tie.** Asked for the same fields, MCP and `lin --json --fields` are within about 10% (3.2). Over the session, MCP with `fields` returned *less* than `lin --json` (7,764 vs 8,806 ~tokens). The large ratios are against MCP's **default** output: the difference comes down to a default somebody chose, not to the protocol.
2. **Breadth.** MCP has 66 tools: documents, projects, milestones, status updates, releases and release notes, attachments and file uploads, images, notifications, templates, custom views, agent skills and Linear's own docs search. `lin` 0.2.0 has first-class commands for issues, teams, comments and the agent run comment. Everything else goes through `lin api`, which reads any GraphQL but runs only 11 allowlisted mutations unattended. A workflow that touches documents or projects needs MCP (or a human at the terminal).
3. **No install, OAuth and governance.** MCP is hosted by Linear: add a URL, sign in on a consent screen, choose read-only and the teams to share. A read-only endpoint exists, and admins can see and revoke connections. `lin` is a 92 MB binary to install, plus an API key or its own OAuth login. (At the time of this run, 0.2.0, that login had no registered app; 0.2.1 release builds include one, so `lin auth login` works out of the box.)
4. **Works where there is no shell.** Claude.ai, Claude Desktop and other chat clients can use MCP. `lin` needs an agent with a shell tool.
5. **Self-describing.** MCP's schemas tell the model what each tool takes. With `lin`, the agent depends on the primer and `--help`: discovery turns this bench did not count. The `lin` manual is small (3,924 ~tokens for all of it), but reading it costs turns.
6. **Deferred loading narrows the upfront gap.** In Claude Code's default mode, MCP starts at 1,303 ~tokens and loads the 6 tools a workflow uses for 5,524 more: 14× the primer, not 53×.
7. **Cheaper errors.** An empty list is 9 ~tokens. Being explicit cost `lin` about 20 more per mistake.
8. **`lin` has a silent case too.** An unknown `--team` key returns `(0)` with exit 0. *Fixed after this run: `lin` now exits 3 with `team not found: NOPE`; the result above is 0.2.1 as measured.*
9. **One connection.** MCP pays its connection cost once per session (839 ms p50 to connect, list and make the first call). `lin` pays a process start (about 7 ms) and a new TLS handshake on every call. On this network, `lin` was still faster per call, but a slower link would narrow or reverse that.
10. **Same data, same trust problem.** Both read text people wrote. Prompt injection through issue text is equally possible either way. `lin`'s primer reminds the model that titles and comments are data, and MCP's instructions do not mention it, but a sentence is not a defence.
11. **Fair setup, not a blind test.** The `lin` author wrote the harness and chose the tasks and the 12 mistakes. Everything is reproducible from this repo.

---

## 5. Earlier runs

Two shorter runs of the task-by-task comparison ([`bench/compare-mcp.ts`](../../bench/compare-mcp.ts)) came before the main run, on the same workspace and the same MCP server. Each measured six tasks (my open issues, view an issue with comments, team states, a team's Done issues, one comment, two state changes) with 3 repeats per read. Neither measured scaling, errors, a long session or a tokenizer cross-check, and their wall times are medians of 3.

| | PoC run | v1 run |
|---|---|---|
| Report | [`bench/results/2026-12-15T00-25-36Z.md`](../../bench/results/2026-12-15T00-25-36Z.md) | [`bench/results/2026-12-15T03-53-59Z.md`](../../bench/results/2026-12-15T03-53-59Z.md) |
| `lin` primer | 289 ~tokens (1,155 bytes) | 487 ~tokens (1,945 bytes) |
| MCP upfront, all 66 tools | 25,887 (89.6× the primer) | 25,887 (53.2×) |
| MCP upfront, deferred + 6 tools | 6,825 (23.6×) | 6,825 (14.0×) |
| Six tasks, responses, `lin` vs MCP default | 717 vs 6,259 (8.7×) | 1,167 vs 9,688 (8.3×) |
| Six tasks, responses, MCP `fields` | 1,831 | 2,751 |
| One pass, upfront + requests + responses: `lin` / MCP all upfront / MCP deferred | 1,081 / 32,262 / 13,200 | 1,729 / 35,691 / 16,629 |

- **The primer grew** between the two builds, from 289 to 487 ~tokens, which is why the upfront ratio fell from 89.6× to 53.2×. The MCP side did not change: 100,283 bytes of tool definitions in all three runs.
- **The data grew too:** MCP's one-call "my issues" returned 9 issues in the PoC and 14 in v1 and the main run. "View issue with comments" grew from 261 to 582 (`lin`) and from 605 to 1,426 (MCP), most likely because each run left its 2 bench comments on the test issue (3.10).
- **The headline held:** responses were 8.7×, 8.3× and, in the main run's 20-step session, 8.1× larger with MCP's default output.
- **Their `.json` files**, next to each report, hold the per-call data with anonymised response samples.

---

## 6. How to read these numbers

### What the numbers support

- **Defaults are a design decision.** The same four reads cost 7,140 ~tokens with MCP's defaults and 1,991 with its `fields` option: 3.6× from a default somebody chose. Then 1,097 with the CLI's compact text. (F3)
- **The manual can be bigger than the work.** With every MCP tool loaded, the tool definitions are still half of everything Linear put in the context after 19 steps of real work. `lin`'s primer is under half by step 3. (F1, F7)
- **A CLI is documentation that loads lazily.** A 490-token primer, with `--help` on demand (3,924 ~tokens for the whole manual), is the shell's version of deferred tool loading. Claude Code's deferral brings MCP to the same idea. (3.1)
- **Text is denser than JSON.** The same fields as JSON cost 1.4× more than one line of text per issue. (F3, 3.2)
- **Errors are part of the interface.** An unknown label returns `exit 2` and the list of valid labels from the CLI, and an empty list with no error from MCP, from which an agent concludes there are no such issues. (F5)
- **Small lists hide the cost.** Every extra issue in MCP's default list adds about 327 ~tokens against `lin`'s 22. At MCP's maximum page of 250, the projection is about 82,000 ~tokens, roughly 41% of a 200k window, in one call. (F4, projection)

### What they do not show

- **The protocol:** "MCP uses 8× more tokens" is only true "with default output". The protocol is not the cause, and with `fields` the two are close.
- **Outcomes:** nothing here says agents are more accurate, more successful or cheaper in dollars with `lin`. No model was in the loop. A small follow-up with a real agent is in [agent-cost.md](agent-cost.md).
- **Claude Code's default:** "MCP loads 26,000 tokens" holds for Claude Code only "if all tools are loaded upfront"; Claude Code defers them by default.
- **Token counts:** no token count here is an exact Claude token count. Read them as "about", and prefer ratios.
- **Projections:** the 50/250-issue figures, the step-62 point and the 190/750-step break-even are projected, not measured.
- **Latency:** it does not generalise. It is one network, and the two take different paths to Linear.
- **Silent errors:** MCP does not "return wrong data". It returns an empty result for filter values it does not recognise. And `lin` is not free of silent failures: it has one for an unknown team. *(Fixed after this run: `lin` now exits 3 with `team not found`; 0.2.1 as measured.)*
- **CLIs in general:** this is not "CLIs beat MCP". It is one CLI against one MCP server, in one small workspace.

---

## 7. Raw data and reproduction

Paths are relative to the repo root.

| File | What |
|---|---|
| [`bench/results/2026-12-15T12-40-55Z-experiments.json`](../../bench/results/2026-12-15T12-40-55Z-experiments.json) | **The main run, anonymised.** Every experiment: per-tool definitions, spectrum (with anonymised samples), scaling (with per-issue sizes), errors (verbatim, anonymised), session per step per arm, latency samples, API counts, the test issue's state before and after. |
| [`bench/results/2026-12-15T12-40-55Z-derived.json`](../../bench/results/2026-12-15T12-40-55Z-derived.json) | Derived numbers: upfront, session curves (~tokens and o200k), half-points, break-even, decomposition, scaling fits and projections, error outcome counts, tokenizer ratios. |
| [`bench/experiments.ts`](../../bench/experiments.ts) | The live experiments (the write guard is in `bench/lib/harness.ts`). |
| [`bench/charts.ts`](../../bench/charts.ts) | Derived numbers and the SVG charts (no network). |
| [`bench/leak-check.ts`](../../bench/leak-check.ts) | Scans files for the workspace's private strings and the API key. |
| [`bench/lib/harness.ts`](../../bench/lib/harness.ts) | Shared code: lin runner with trace, MCP client, write guard, tokenizers, anonymiser. |
| [`bench/results/2026-12-15T03-53-59Z.md`](../../bench/results/2026-12-15T03-53-59Z.md) / `.json` | The v1 run (`bench/compare-mcp.ts`): report, and per-call data with anonymised samples. |
| [`bench/results/2026-12-15T00-25-36Z.md`](../../bench/results/2026-12-15T00-25-36Z.md) / `.json` | The PoC run, in the same format. |
| [`docs/experiments/charts/*.svg`](charts/) | The 10 charts, each dark (`<name>.svg`) and light (`<name>-light.svg`). |

To reproduce (needs `LINEAR_API_KEY` in `.env`, and a workspace with a test issue you are willing to change; the harness's write guard and test-issue key live in `bench/lib/harness.ts` and `bench/experiments.ts`, and its writes are undone). See [`bench/README.md`](../../bench/README.md) for every script and flag.

```sh
cd lin-cli && set -a; . ./.env; set +a
npm run build                                          # bin/lin from the current commit
TOKENIZER_DIR=/path/with/gpt-tokenizer npx bun bench/experiments.ts      # optional cross-check tokenizers
npx bun bench/charts.ts bench/results/<stamp>-experiments.json --charts <dir>
npx bun bench/leak-check.ts bench/results/<stamp>-*.json <dir>/*.svg
```

---

## 8. Charts index, with Mermaid versions

| File | Shows | Finding |
|---|---|---|
| [`01-upfront-context.svg`](charts/01-upfront-context.svg) | What each side loads before the first call | F1 |
| [`02-tool-definitions.svg`](charts/02-tool-definitions.svg) | The 20 largest MCP definitions, the used ones highlighted | 3.1 |
| [`03-session-context.svg`](charts/03-session-context.svg) | Context over the 20-step session, 5 arms | F2 |
| [`04-definitions-share.svg`](charts/04-definitions-share.svg) | Share of the context that is definitions or primer, steps 0–80 (21–80 projected) | F7 |
| [`05-scaling.svg`](charts/05-scaling.svg) | Response vs N issues, 5 modes | F4 |
| [`06-per-issue-cost.svg`](charts/06-per-issue-cost.svg) | Per-issue bytes vs description length | F4 |
| [`07-output-modes.svg`](charts/07-output-modes.svg) | Four reads in five modes | F3 |
| [`08-latency.svg`](charts/08-latency.svg) | Every latency sample, p50 and p95 | F6 |
| [`09-error-outcomes.svg`](charts/09-error-outcomes.svg) | 12 mistakes, outcome per side | F5 |
| [`10-tokenizer-check.svg`](charts/10-tokenizer-check.svg) | o200k ÷ bytes/4 per kind of text | F8 |

The Mermaid versions below render where SVG images do not. Mermaid `xychart-beta` has no legends, so each chart is single-series or says its series order in the caption.

**Upfront context (~tokens)**

```mermaid
xychart-beta
    title "Loaded before the first Linear call (~tokens)"
    x-axis ["lin primer", "lin full manual", "MCP deferred list", "MCP deferred + 6 tools", "MCP read-only (36)", "MCP all 66"]
    y-axis "~tokens" 0 --> 28000
    bar [490, 3924, 1303, 6827, 9851, 25887]
```

**Context over the 20-step session (~tokens).** Lines, top to bottom: MCP default with all tools upfront; MCP with `fields` and deferred tools; `lin`.

```mermaid
xychart-beta
    title "Linear context after each step (~tokens)"
    x-axis "Step" 0 --> 20
    y-axis "~tokens" 0 --> 56000
    line [25887, 30487, 32363, 32518, 32778, 32888, 33446, 36419, 36964, 37732, 37993, 38257, 38519, 44341, 45228, 45339, 45602, 45861, 50461, 50722, 52852]
    line [1303, 2925, 5269, 5504, 8191, 9265, 9386, 9810, 10085, 10562, 10823, 11087, 11171, 12028, 12214, 12328, 12591, 12850, 13540, 13801, 15194]
    line [490, 636, 1296, 1359, 1394, 1439, 1490, 1706, 1914, 2297, 2331, 2365, 2400, 2832, 2945, 2990, 3025, 3058, 3204, 3240, 3965]
```

**Four reads, five output modes (~tokens)**

```mermaid
xychart-beta
    title "Same four reads, five output modes (~tokens)"
    x-axis ["MCP default", "lin --json", "MCP fields", "lin --json --fields", "lin"]
    y-axis "~tokens" 0 --> 8000
    bar [7140, 2784, 1991, 1503, 1097]
```

**Response vs issues listed (~tokens).** Lines, top to bottom: MCP default, `lin --json`, `lin` compact.

```mermaid
xychart-beta
    title "Listing N issues (~tokens)"
    x-axis "Issues" [1, 2, 5, 10, 18]
    y-axis "~tokens" 0 --> 6000
    line [257, 563, 1582, 3218, 5804]
    line [126, 266, 652, 1255, 2260]
    line [38, 66, 141, 250, 422]
```

**Median latency (ms)**

```mermaid
xychart-beta
    title "Median wall time per call (ms)"
    x-axis ["lin view", "MCP get_issue", "lin list (warm)", "lin list (cold)", "MCP list_issues", "MCP new session + call"]
    y-axis "ms" 0 --> 900
    bar [151, 285, 156, 252, 278, 839]
```
