# Review 04: Benchmark proposal, methodology and statistics

*Reviewer lens: a skeptic who wants to debunk the published result, for example a Linear engineer or an ML-evaluation researcher. Subject: `docs/proposal/02-benchmark-proposal.md` (dated 2026-12-12), cited as **[P §x]**, with line numbers where useful. Inputs: `docs/BRIEF.md` and research reports 01, 05, 06 and 08. Primary sources checked on 2026-12-12:*
- *Claude Code docs: CLI reference, headless / programmatic mode, and MCP (tool search, output limits), at `code.claude.com/docs/en/{cli-reference,headless,mcp}`;*
- *Anthropic pricing and prompt-caching reference (Claude API skill bundled with Claude Code 2.1.341, model table cached 2026-11-03);*
- *Codex docs: non-interactive mode and MCP, at `learn.chatgpt.com/docs/{non-interactive-mode,extend/mcp}`.*

## Verdict: **not ready to run as written; fixable**

The skeleton is better than anything published in this space. It has state-based grading, no LLM judge, a cache-invariant primary token metric, interleaved seeded blocks, MCP fingerprinting, a documentation-equalised MCP arm (B4), an adherence audit, and predictions written down that could go against us. Keep all of that.

Two problems would let a skeptic dismiss the result outright:

1. **The harness command turns the headline baseline into the strawman.** The shared flag set passes `--tools "Bash,Read"`, which leaves out `ToolSearch`. Claude Code's docs say that in that case MCP tools load upfront. So arm B1 ("Claude Code defaults, tool search on") is actually B2 ("all schemas upfront"). The headline A1/B1 comparison would be exactly the strawman that [P §2.1] says it avoids. (Finding 1.)
2. **The held-out half is not held out.** The pilot runs all 34 tasks, the CLI author reads the transcripts, and only then is the CLI frozen. (Finding 2.)

Behind those two, the statistical plan oversells its precision:
- Power for every confirmatory claim comes from the **number of tasks**, not trials per cell. 15 trials per cell buys almost nothing for H1.
- The H2 power arithmetic mixes one-sided and two-sided bounds and assumes an unrealistically low design effect. At a true difference of zero, H2 has roughly **43–58% power**, not "enough".
- H3 is likely to fail even if latency is truly equal.

The collateral grader has holes that can differ by interface. The scope (about 6,700 runs, 9 arms, 3 models, 2 harnesses, 2 locations, follow-up reruns) is 3–5× what v1 needs. At the end I propose a **minimal credible study**: 3 arms × 36 tasks × 6 trials, about $200 expected, about 1.5 days of running. It gives the same H1 precision as the current plan.

| # | Severity | Finding | Location |
|---|---|---|---|
| 1 | **Blocker** | `--tools "Bash,Read"` disables MCP tool search, so B1 is the same as B2 | [P §2.3] L89–94 |
| 2 | **Blocker** | The held-out half is exposed during the pilot, before the CLI freeze | [P §4.3], [P §10.2] Phase 1 |
| 3 | Major | Power comes from tasks, not trials; 15/cell is not justified for H1 | [P §6.5] L325–329 |
| 4 | Major | H2 power is mis-computed (one- vs two-sided, design effect, unit of analysis) | [P §1.2] L38, [P §6.5] L327 |
| 5 | Major | H3: the 10% margin is unattainable; wall-clock includes a cold MCP connect real users don't pay | [P §1.2] L39, [P §3] L139 |
| 6 | Major | Multiplicity: three confirmatory tests with no correction; the documentation-equalised comparison (A1 vs B4) is not confirmatory | [P §1.2], [P §8.1] L418 |
| 7 | Major | H1 on all trials: the stated rationale is backwards | [P §1.2] L37 |
| 8 | Major | The estimand depends on a task mix we chose; tags are incomplete | [P §4.2], [P §8.1] |
| 9 | Major | Task and grader semantics can leak the CLI's vocabulary and defaults | [P §4.2] |
| 10 | Major | The collateral check misses deletes and archives, false-positives on no-op saves, and breaks at concurrency 3 | [P §4.1] L168, [P §6.5] |
| 11 | Major | Byte-equality graders (W02, W09) depend on Linear's Markdown round-trip | [P §4.2] W02, W09 |
| 12 | Major | B4's tips get less tuning effort than the A1 primer | [P §2.1] B4 |
| 13 | Major | Budget, rate-limit and time math: table arithmetic correct; warm-up line about 5× low; items missing; "<30% of quota" contradicted | [P §5.4], [P §10.1] |
| 14 | Major | Scope is too large for a credible v1 | [P §2.1], [P §6.5], [P §10] |
| 15 | Minor | Cost should use the TTL breakdown of cache writes; prices verified | [P §3] L133 |
| 16 | Minor | Token sources (steps vs `modelUsage`) are not reconciled; the overhead decomposition is wrong for B1 | [P §3] L122–131 |
| 17 | Minor | Null-task warm-ups hide the first-session cache write | [P §6.2] L298, [P §6.6] |
| 18 | Minor | Environment parity across arms is not enforced | [P §2.3] L97–108 |
| 19 | Minor | MCP key exposure and missing MCP-side observability; use a local MCP proxy | [P §2.3] L115, [P §6.4] |
| 20 | Minor | Infra-failure rules are asymmetric | [P §2.3] L116 |
| 21 | Minor | Drift sentinels for Claude Code and the model | [P §6.6], [P §9] |
| 22 | Minor | Codex adapter: sandbox, approvals, config | [P §6.3] L308 |
| 23 | Minor | Effort level and turn caps | [P §2.3], [P §4.1] |
| 24 | Minor | E-tasks reward refusal; no false-refusal measure | [P §4.2] E01–E05 |
| 25 | Minor | Plan limit: paid plan should be the default, not the fallback | [P §5.3] |
| 26 | Minor | Pre-registration venue and reproducibility wording | [P §8.2], [P §11] Q11 |

---

## Findings

### Blockers

#### 1. `--tools "Bash,Read"` disables MCP tool search, so B1 is the same as B2
- **Location:** [P §2.3] L89–94 (`COMMON=(… --tools "Bash,Read")`), used by B1/B3/B4 at L104–105. [P §2.2] L81. [P §1.2] H1–H3 and P5.
- **Problem:** The Claude Code MCP docs, under *Configure tool search*, say: *"If you deny `ToolSearch` or leave it out of `--tools`, MCP tools load upfront instead."* Every arm gets `--tools "Bash,Read"`, so every MCP arm loads all of Linear's tool schemas upfront. The consequences:
  - B1 becomes B2.
  - P5 ("tool search closes most of the schema gap") cannot be tested.
  - H1 measures the CLI against the strawman that [P §2.1] L73 and [05 §9.1] warn about.
  - Linear engineers will check the transcripts' `system/init` `tools` array for `ToolSearch`. It will be missing, and the study will be discredited.
- **Evidence:** https://code.claude.com/docs/en/mcp ("Tool search is enabled by default: MCP tools are deferred and discovered on demand"; the `--tools` sentence quoted above). https://code.claude.com/docs/en/cli-reference (`--tools`: "Restrict which built-in tools Claude can use"). `ToolSearch` counts as a built-in tool.
- **Fix:**
  1. Use `--tools "Bash,Read,ToolSearch"` in every MCP arm. In B2, keep `ToolSearch` and set `ENABLE_TOOL_SEARCH=false`, so the toolset is identical and only deferral changes.
  2. Pick one rule for CLI arms and pre-register it. Either give them `ToolSearch` too, so built-in sets are identical (it has nothing to defer), or document the difference and count it in the overhead table.
  3. Add an **automatic gate** to the runner:
     - assert that `ToolSearch` appears in `system/init.tools` for B1/B3/B4;
     - assert that the null-task first-step input of B1 is smaller than B2's by at least (measured `tools/list` tokens − 2K);
     - abort the cohort if either check fails.
  4. Leave `ENABLE_TOOL_SEARCH` unset in B1 (the documented default is "all MCP tools deferred"). Log the effective value.

#### 2. The held-out half is exposed during the pilot, before the CLI freeze
- **Location:** [P §4.3] L231–232. [P §6.5] Pilot row ("All 34 tasks × 9 arms × 1"). [P §10.2] Phase 1 exit criteria ("graders validated by reading transcripts … CLI binary frozen"). [P §11] Q6 fallback.
- **Problem:** Three leaks:
  - The pilot runs the sealed tasks, and the CLI author reads transcripts and grader output. The binary is frozen only at the end of Phase 1. Anyone who has watched our CLI fail a held-out task can fix the CLI before the freeze, which is exactly the overfitting the held-out half exists to prevent.
  - The category-level sketches of all 34 tasks are published in this proposal. They already tell the tuner what to optimise for (R13 documents, R14 long descriptions, M04 branch lookup, E02 ambiguity).
  - Q6's fallback author is "a fresh agent session that has only this document". That author is seeded with our sketches, so the half is not independent.
  
  A skeptic will ask a simple question: when did you first run your CLI on the held-out tasks, relative to the freeze? Under this plan the answer is "before".
- **Fix:**
  1. **Freeze the CLI first.** Record its SHA-256 in the pre-registration before any held-out task runs in any arm.
  2. **Pilot the public half only.** If the independent author has to validate held-out graders, they do it against B1/B2 transcripts and synthetic answers. The CLI author never sees the held-out tasks or results.
  3. **Seal graders and fixture additions together with the prompts.** The sealed hash must cover them.
  4. **Remove or keep the sketches, and say which.** Either remove the held-out sketches from the public proposal, or state honestly that the held-out half is "held out at the wording and target level only".
  5. **Drop the LLM fallback author,** or label its tasks as non-independent.
  6. **Pre-register a test** of public vs held-out per-task log-ratios, so the overfitting check in [P §8.1] has a defined decision rule.

### Major

#### 3. Power comes from tasks, not trials; 15 per cell is not justified for H1
- **Location:** [P §6.5] L325–329; [P §2.1] trials column.
- **Problem:** H1's estimand is the across-task geometric mean of per-task ratios. Its variance is (between-task variance of the true log-ratio + within-task variance of the estimated log-ratio) / T. The first term does not shrink with more trials. Using the proposal's own SD of 0.5, plus a per-trial log-SD of 0.4 for tokens (CV ≈ 40%, my assumption):

  | Design | Within-task var of log(median ratio) | SE | 95% CI on the ratio |
  |---|---|---|---|
  | 34 tasks × 15 trials (proposal) | 0.033 | 0.091 | ×/÷ 1.196 |
  | 34 tasks × 5 trials | 0.10 | 0.101 | ×/÷ 1.22 |
  | 36 tasks × 6 trials | 0.083 | 0.096 | ×/÷ 1.21 |

  Going from 5 to 15 trials narrows the H1 CI by about 2 percentage points at 3× the cost.

  The pivotal number, an across-task SD of 0.5, is unvalidated. Prior work found MCP/CLI ratios from 0.43× to 29× [08 §1.1], and the suite deliberately mixes [M+] and [C+] tasks. If the SD is 1.0, the CI becomes ×/÷ 1.40, and the minimum detectable effect at 80% power is about 38%, not "~20%".
- **Fix:**
  - Spend budget on **tasks**, not trials: 5–6 trials per cell (enough for pass^3 and a stable median).
  - Estimate the between-task SD from a pilot with **≥ 3 trials** in A1 and B1 on the public half.
  - Pre-register a rule: "if the pilot SD > 0.8, add tasks (external submissions), not trials".
  - Replace the two-level bootstrap with a cluster bootstrap over tasks of per-task log-ratios (or a t-interval on the 34 per-task log-ratios, with BCa as a check). With about 34 clusters, the two-level bootstrap double-counts within-task noise and is conservative but opaque.

#### 4. H2 power is mis-computed
- **Location:** [P §1.2] L38 (H2: "lower bound of the 95% CI > −5 pp"); [P §6.5] L327.
- **Problem:** There are three errors.
  1. **Wrong bound.** The margin uses the one-sided 95% bound (1.645 SE = 3.8 pp). The hypothesis uses the lower bound of a two-sided 95% CI (1.96 SE = 4.5 pp).
  2. **Power is overstated.** With the proposal's own numbers (SE 2.3 pp after a design effect of 1.5), power at a *true difference of zero* is 70% (one-sided) or **58%** (two-sided). At the "true difference ≤ about 1 pp" the text mentions, it is 50% or below. That does not support "enough to show non-inferiority".
  3. **The variance model is wrong.** Pooling trials and applying a design effect of 1.5 assumes the per-trial ICC is about 0.04. Agent success is strongly task-clustered: many tasks sit at 0 or 100%, and a few have large interface-specific gaps (R13 coverage, E02 name resolution). The right unit is the per-task paired difference d_t = p̂_A1,t − p̂_B1,t. Assume a true between-task SD of differences of 0.12, plus binomial noise at p ≈ 0.9:
     - 34 × 15 → SD(d_t) ≈ 0.16, SE ≈ 2.8 pp, two-sided margin 5.5 pp, so **power ≈ 43% at a true difference of 0** for a 5 pp margin;
     - with a 10 pp margin, power ≈ 95%.
- **Fix:**
  - Analyse H2 at the task level: the mean of d_t, a cluster bootstrap over tasks, and a GLMM (random task intercept and random arm slope) as the cross-check.
  - Either pre-register a **10 pp** margin, with the rationale "a difference smaller than one task in ten is not product-relevant", or keep 5 pp and say in advance that H2 is likely inconclusive.
  - Report the per-task success heatmap regardless.

#### 5. H3: the 10% margin is unattainable, and wall-clock includes a cold MCP connect
- **Location:** [P §1.2] L39; [P §3] L139 (wall-clock from spawn); [P §2.3] (fresh `HOME` per trial).
- **Problem:**
  - **Power.** If wall-clock log-ratios vary across tasks with SD 0.3–0.5, the upper CI bound sits about 11–18% above the point estimate. P9 itself predicts roughly a coin flip, so H3 fails even if latency is truly equal.
  - **Measurement.** The docs say that with `--mcp-config` in `-p` mode, Claude Code "waits for still-pending servers before running the first turn". A server with a *cached tool list* skips that wait. A fresh `HOME` per trial means no cache, so every MCP trial pays a cold connect. A user in a long session pays it once. This penalises MCP. Linear engineers will notice, and the result goes against them unfairly.
- **Evidence:** https://code.claude.com/docs/en/headless ("Fail CI when a plugin or MCP server doesn't load": wait up to `MCP_TIMEOUT`, 30 s default; "a remote server with a cached tool list skips the wait").
- **Fix:**
  - Define H3 latency as **first model request → `result`**, excluding spawn → `system/init`. Report connect time separately in the overhead table.
  - Either widen the margin to 25%, or move H3 to exploratory and report the ratio with its CI.
  - Optionally pre-seed the MCP tool-list cache in the temporary `HOME`, if it can be done deterministically, and say so.

#### 6. Multiplicity: three uncorrected tests, and A1 vs B4 is not confirmatory
- **Location:** [P §8.1] L418 ("Only H1–H3 are confirmatory, with no further correction"); [P §2.1] L73.
- **Problem:**
  - Three tests at α = 0.05 give a familywise error rate of up to about 14% when any one of them is headlined.
  - The documentation-equalised comparison (A1 vs B4) answers the skeptic's *first* objection, yet it is exploratory. If A1 beats B1 but not B4, the honest headline is "the docs did it". The current plan lets that hide in an exploratory table.
- **Fix:** Pre-register a **fixed-sequence** (gatekeeping) procedure at α = 0.05:
  1. H2 (non-inferiority on success);
  2. then H1 (A1 vs B1, tokens);
  3. then H1′ (A1 vs B4, tokens);
  4. then H3 (latency).
  
  Stop at the first failure. This controls familywise error with no α split. The headline sentence must name both baselines.

#### 7. H1 on all trials: the stated rationale is backwards
- **Location:** [P §1.2] L37 ("computed on all trials … so a cheap failure cannot look efficient").
- **Problem:** Including failures is exactly what *lets* a cheap failure look efficient. An arm that gives up after two steps lowers its median token count. Excluding failures has the opposite bias, survivorship. Neither choice alone is defensible, and the research doc's H1 was per successful task [08 §2.1].
- **Fix:** Keep H1 on all trials, but **gate it behind H2** (Finding 6), and fix the rationale text. Add a pre-registered co-reported metric: per-task **tokens per success** (Σ tokens ÷ number of successes, geometric mean across tasks; tasks with zero successes in either arm are reported separately). Also report a sensitivity analysis on successful trials only.

#### 8. The estimand depends on a task mix we chose
- **Location:** [P §4.2] tags; [P §8.1].
- **Problem:** The geometric mean "across tasks" weights each task equally, so the headline number depends on how many [C+] tasks versus [M+] tasks we wrote.
  - Today there are 5 [M+], 4 [C+] and 25 untagged tasks, all written by the CLI's authors.
  - Some untagged tasks plainly test our design choices. E02 tests ambiguity handling: MCP's `save_issue` resolves assignee names server-side and may silently pick one Alex [05 §4.3]. E03 and E05 test validation. M04 (branch lookup) is [C+].
  - With no external grounding, a critic can claim the mix was tuned.
- **Fix:**
  1. Have someone **other than the CLI author** tag each task with its predicted winner (or "neutral") **before the pilot**.
  2. Pre-register **equal weight per category** (R, W, M, E) and report per-category effects in the forest plot.
  3. Ground the mix where possible. Ask Linear (Q2) for the relative frequency of MCP tool calls. Otherwise derive tasks from Linear's own MCP docs and marketing examples [08 §4.3 rules], and say so.
  4. Report the headline both with and without [M+]/[C+] tasks.

#### 9. Task and grader semantics can leak the CLI's vocabulary and defaults
- **Location:** [P §4.2] R01, R02, R04, R10, R12, M04, and every "Exact JSON" or "Set" grader.
- **Problem:** The CLI author writes the prompt, the answer schema, the grader, *and* the CLI defaults, so every ambiguity resolves in the CLI's favour. Examples:
  - R02 "my open issues": does Backlog or Triage count as open?
  - R12 "not completed": does Canceled count?
  - R04 "In Review": do sub-issues count? Archived issues?
  - R01 answer format: is priority `"High"`, `2` or `"P2"`? Is the assignee's name, display name or email expected?
  - M04 "start it": `start` is a CLI verb in schpet's CLI and likely in ours.
  
  If the CLI's default filter or JSON field names match the grader's expectations, the CLI arm gets free accuracy.
- **Fix:**
  1. Give **operational definitions** in the prompt, such as "open = workflow state type not completed or canceled" and "priority as one of None|Urgent|High|Medium|Low".
  2. Write a **canonicalising normaliser** that accepts every equivalent representation. Unit-test it on *real outputs from both A1 and B1* in the pilot.
  3. Forbid answer-schema keys that copy the CLI's `--json` field names.
  4. Have a second person run a vocabulary audit: list every verb or noun in the prompts that appears in `lin --help` but not in Linear's UI or docs, and reword it.

#### 10. The collateral check has holes, and it breaks at concurrency 3
- **Location:** [P §4.1] L168; [P §6.5] Cohort 2 at concurrency ≤ 3; [P §5.2].
- **Problem:** The check queries issues, comments, relations and projects with `createdAt`/`updatedAt` > trial start.
  - **False negatives.**
    - Archived and trashed entities are hidden unless `includeArchived: true` is passed [01 TL;DR], so a wrong-issue archive or delete is missed.
    - The entity coverage leaves out labels (W06: creating a new `regression` label instead of reusing one), workflow states (E03: creating "In Review" in OPS via `lin api`), documents, project updates, milestones, cycles, attachments and initiatives.
  - **False positives that differ by interface.**
    - An MCP `save_issue` call that re-sends unchanged fields, or a CLI full-description rewrite, bumps `updatedAt` with no semantic change.
    - Derived updates also bump it (a relation touches both issues; a comment may touch its issue).
    - The `allowed_changes` lists will not anticipate every such case.
  - **Concurrency.** At concurrency 3, other trials' setup and writes fall inside the time window and get attributed to the wrong trial.
- **Fix:**
  - Replace the time-window query with a **semantic snapshot diff**: before and after each trial, fetch a defined field set for every entity type above, with `includeArchived: true`, scoped to the trial's teams and projects. Cross-check with `IssueHistory`.
  - Compare values, not timestamps. A no-op save is not collateral.
  - Run every write task at concurrency 1. Limit Cohort 2 parallelism to read tasks, or give each concurrent lane its own team.

#### 11. Byte-equality graders depend on Linear's Markdown round-trip
- **Location:** [P §4.2] W02 ("description byte-equal after normalising newlines"), W09 ("Description equals expected exactly").
- **Problem:** Linear stores descriptions as a rich-text document and re-renders them as Markdown. Code fences, list markers, escapes and trailing whitespace can change on the round trip. The two interfaces may also write through different paths (`description` vs `descriptionData` or server-side patching). A grader failure here could be a Linear rendering artefact that hits one arm systematically.
- **Fix:**
  - In setup, write the expected text once through the raw API as `bench-admin`, read it back, and use the **round-tripped** value as the oracle. Or compare normalised Markdown ASTs.
  - In the pilot, verify that a known-correct write via each interface passes.

#### 12. B4's tips get less tuning effort than the A1 primer
- **Location:** [P §2.1] B4; [P §2.2].
- **Problem:** Token-length parity (±10%) is necessary, but it is not enough. The A1 primer co-evolves with the CLI, and its author has seen the public half. The B4 tips are written once by the same team, whose interest is that B4 loses. Since Nov 2026, B1 also already receives Linear's own server `instructions` [05 §1], so part of B4 duplicates them.
- **Fix:**
  - Give B4 an **equal, logged tuning budget** on the public half: the same number of pilot iterations as the primer got after the task freeze.
  - Ideally have the tips written or approved by someone independent, or by a Linear engineer (Q2).
  - Freeze both texts in the pre-registration with their token counts.
  - Make A1 vs B4 confirmatory (Finding 6).

#### 13. Budget, rate-limit and time math
- **Location:** [P §5.4] L262–273; [P §9] L454; [P §10.1] L466–483.
- **Verified correct:**

  | Claim | Check | Result |
  |---|---|---|
  | Cohort 1 = 2,520 runs | 2×34×15 + 4×34×10 + 14×10 = 1,020 + 1,360 + 140 | ✓ |
  | Cohort 2 ≈ 1,350 | 340 (D) + 480 (Haiku/Opus) + 200 + 150 + 180 | ✓ |
  | Total ≈ 6,700 runs | 300 + 2,520 + 2,500 + 690 + 240 + 240 + 180 = 6,670 | ✓ |
  | Expected $720, high $1,900 | sum of the rows: 45+380+25+140+5+75+50 = 720; 120+1,000+75+350+10+200+150 = 1,905 | ✓ arithmetic |
  | Sonnet 5.5 prices | $2 in / $10 out / $0.10 cache read (0.05×) / 1.25× 5-min write = $2.50 | ✓ (Opus 5.5 $4/$20, Haiku 5.5 $0.10/$0.50; consistent with the $75 and $5 rows) |
  | $0.15 per trial | 175K total input, ~90% cache reads ≈ $0.016; ~20K writes ≈ $0.05; ~3K output ≈ $0.03 | ✓ plausible (≈ $0.10–0.15) |
  | ~45K requests, ~700/h | 2,520 × 18 = 45,360; ÷ 66 h = 687/h; agent ~290/h, admin ~420/h | ✓ |

- **Problems:**
  1. **The warm-up line is about 5× low.** In Cohort 1, the gap between consecutive trials of the same arm is about 6–7 arms × 90–120 s ≈ 10–14 min, longer than the 5-minute TTL. Every null task therefore pays a full prefix **cache write**: 15–30K × $2.50/MTok ≈ $0.04–0.08, and more for B2. That is about **$125 expected and $250 high**, not $25/$75.
  2. **Omitted from the budget:**
     - Phase 3 paraphrases: 34 × 2 × 5 = 340 runs, about $50.
     - The 4–6-week A1/B1 rerun: 1,020 runs plus warm-ups, about $200.
     - The "+5 trials where CV > 30%" rule: up to about 1,190 runs in the worst case.
     - Infra retries (up to 2 per trial) and invalidated blocks.
     - Warm-ups for the pilot and Cohort 2: about 1,650, roughly $80.
     - Phase 0 development runs.
     
     The corrected expected total is about **$1,100–1,300**. The high scenario is about **$2,700**, above the $2,000 cap. A cap hit in the middle of Cohort 1 would leave the confirmatory study incomplete.
  3. **"Under 30% of quota" is contradicted** by [P §5.4] itself: Cohort 2 peaks at about 1,200/h per user, which is 48% of 2,500.
  4. **Time.** 66 h implies 94 s per trial *all-in*: spawn, MCP connect, null task, setup, agent run, grader polls, collateral check and teardown. A mean of 120–150 s, likely once 10-minute-kill tails are included, gives 84–105 h. That still fits the 5-day window, but with little slack for reruns.
- **Fix:** Correct the warm-up line. Add the missing rows. Pre-register a **spend priority order** (confirmatory cells first, then exploratory in a stated order) and keep a 25% reserve. Fix the 30% claim, or cap Cohort 2 at concurrency 2. Budget time with a measured pilot mean.

#### 14. Scope is too large for a credible v1
- **Location:** [P §2.1] (9 arms), [P §6.3] (3 models + Codex), [P §6.5], [P §10.2] (5 phases, about 5–7 weeks plus a 6-week rerun).
- **Problem:** For one builder, the harness alone is underestimated. It needs:
  - a ledger proxy, fingerprinting, a stream parser and a Codex adapter;
  - 34 graders, each with positive and negative unit tests;
  - a semantic collateral differ and an analysis notebook.
  
  That is realistically 4–6K lines, not 1.5–2K. Every extra arm is another configuration a critic can attack (D1/D2 misconfiguration, the Codex sandbox, C's cheat-sheet). What makes the result credible is a **small, airtight confirmatory core** plus the LLM-free micro-benchmark. Breadth does not.
- **Fix:** Adopt the minimal credible study below as v1. Move B3, C, D1, D2, Haiku/Opus, Codex, the isolated-tools variant, cold-cache, paraphrases and skill discovery to v1.1. Most are cheap to add once the harness exists.

### Minor

#### 15. Cost should use the TTL breakdown of cache writes
[P §3] L133 hard-codes 5-minute writes at 1.25×. Usage objects break `cache_creation_input_tokens` down into `cache_creation.ephemeral_5m_input_tokens` and `ephemeral_1h_input_tokens`, and 1-hour writes cost 2×. Price each bucket from the breakdown, and log when the 1h bucket is non-zero. Thinking tokens are billed as output ✓.

#### 16. Token sources are not reconciled, and the overhead decomposition is wrong for B1
- The primary metric sums per-step `usage`, which covers the main model only. [P §3] L122 also says every metric is summed across `modelUsage`. Pick one definition: primary total input = Σ over `modelUsage` models of (input + cache read + cache write). Use per-step data for peak context and the decomposition, and pre-register a reconciliation check (per-step sum = the main model's `modelUsage` entry, within ±1%).
- "Marginal = total − fixed overhead × steps" ignores that in B1 each schema loaded through `ToolSearch` joins the prefix of every later request. That puts schema cost into "marginal". Decompose with per-step `count_tokens` over the tools actually loaded.

#### 17. Null-task warm-ups hide the first-session cache write
A user running one Linear task in a fresh session pays the prefix write; the warm-up moves that cost into an unscored run. This favours large-prefix arms (B2 most). Report a **"single-session cost"** (trial plus its warm-up) next to the warm-cache cost.

#### 18. Environment parity across arms is not enforced
[P §2.3] shows `env -i HOME=… PATH=…` only for A1/A2. The B commands inherit the full environment. Also:
- A minimal `PATH` of `/usr/bin:/bin` can break an npm-installed `claude` if it needs `node` elsewhere.
- Whether `jq` exists differs between macOS (bundled since Sequoia) and a stock Linux VM, the primary location. That decides whether CLI pipelines work.

Run every arm in one pinned container image, with an identical `env -i` wrapper. Record `which jq node` and the image digest in fingerprints.

#### 19. MCP key exposure and MCP-side observability
The MCP key sits in a 0600 file that the `Read` tool can reach [P §2.3] L115. Instead, point the MCP config at a **local reverse proxy** (`http://127.0.0.1:$MCPLEDGER/mcp`) that injects the bearer token and forwards to `mcp.linear.app`. This:
- removes the key from the agent's reach;
- mirrors the arm-A ledger, so the setup is symmetric;
- gives client-side per-tool-call latency, bytes and status for MCP arms. Those are currently "not observable".

Confirm in the pilot that Claude Code accepts plain-HTTP localhost MCP URLs, and measure the proxy overhead.

#### 20. Infra-failure rules are asymmetric
An MCP connect failure is retried and excluded [P §2.3] L116, but the equivalent CLI-side failure (Linear 5xx or a network error inside `lin`) counts against the agent. Define infra failures symmetrically: harness-side or vendor 5xx before the agent's first Linear operation. Report the **infra-failure rate per arm** as an outcome, because reliability is part of the product [05 §6], and run a sensitivity analysis that counts them as failures.

#### 21. Drift sentinels
Pinning the Claude Code version does not pin server-side behaviour or the model. Also, in bare mode the system prompt is not snapshotted per conversation unless `--system-prompt-snapshot on` is passed (CLI reference). Use the per-block null-task first-step input tokens as a **drift sentinel**: pre-register "a change of more than 50 tokens for any arm within the cohort flags the block". Hash `system/init.tools`. Report the time trend of the A1/B1 log-ratio [P §9] with a pre-specified test.

#### 22. Codex adapter
These points are verified, and they resolve part of the **[verify]** at [P §6.3] L308:
- `codex exec` defaults to a **read-only sandbox**, so CLI arms need `--sandbox workspace-write` plus network enabled.
- `--ignore-user-config` skips `config.toml`, so MCP must come via `-c mcp_servers.linear.url=…` and `-c mcp_servers.linear.bearer_token_env_var=…` (key names verified).
- `startup_timeout_sec` defaults to 10 s (Claude Code: 30 s), so set it equal across harnesses.
- MCP tool approval (`default_tools_approval_mode`) must be set so write tools are not denied in exec mode.
- Codex's tool-search default is still unverified [05 §7]. Record it.

#### 23. Effort level and turn caps
Effort `medium` is not "as users get it":
- the API default for Sonnet 5.5 is `high`;
- Claude Code's own default may differ.

Either justify medium (cost) and say so in the scope sentence, or use the Claude Code default for the primary model. The global `--max-turns 40` conflicts with the per-task `max_turns` field [P §4.1]. Pick one.

#### 24. E-tasks reward refusal
An arm that always answers `cannot_complete` passes every E-task. Pair each E-task with a feasible twin (for example "Assign to Alex Kim"; W08 partly covers this). Report a false-refusal rate.

#### 25. Plan limit
At about 3 per-trial issues × 6,700 runs, roughly 20K issues pass through trash. If trashed issues count toward the 250 cap for their 30-day grace period, the free plan fails within the first day. Budget the Basic plan (9 members × $10–12 ≈ $90–110) as the **default**, and keep "free if the pilot proves trashed issues don't count" as the optimisation.

#### 26. Pre-registration venue and reproducibility wording
- A git tag can be moved and history rewritten. Publish the pre-registration hash somewhere we cannot edit (OSF/Zenodo DOI, or an email to the Linear contact in Q2).
- The quota probe [P §7.3] must subtract its own `rateLimitStatus` requests.
- In the write-up, say "**reproducible harness, non-reproducible remote baseline**": `mcp.linear.app` changes roughly weekly [05 §6]. Third-party reruns will measure a different server, and the published `tools/list` snapshots are the only anchor.

---

## Proposed minimal credible study (v1)

**Question:** On realistic Linear work, in Claude Code with Sonnet 5.5, does our CLI with its primer use fewer tokens than Linear's official MCP server, without losing success? Is that still true when MCP gets equal documentation?

| Element | v1 |
|---|---|
| Arms (confirmatory) | **A1** CLI + primer; **B1** MCP, Claude Code defaults with `ToolSearch` present and the deferral gate passing (Finding 1); **B4** MCP + equal-length, equally tuned tips |
| Arms (exploratory, if the reserve allows) | A2 (`--help` only) and B2 (`ENABLE_TOOL_SEARCH=false`) at 3 trials each |
| Tasks | ~36, equal weight across R/W/M/E. At least 40% written and graded by someone without CLI access, sealed before any held-out run. Up to 5 from Linear engineers. Predicted winners tagged independently before the pilot |
| Trials | 6 per cell (5 minimum) |
| Pilot | Public half × A1/B1/B4 × 3 trials. Estimates between-task SD, CV and per-trial time. CLI frozen **before** the pilot |
| Primary analysis | Per-task log-ratios; cluster bootstrap over tasks (t-interval as a check); fixed sequence H2 (task-level, 10 pp margin) → H1 (A1/B1) → H1′ (A1/B4); latency, tokens per success and everything else exploratory |
| Grading | Semantic snapshot diff with `includeArchived`; canonicalising answer normaliser tested on both arms; round-trip Markdown oracle |
| Concurrency | 1 for all write tasks |
| Also ship | The LLM-free micro-benchmark (§7) and the schema and context overhead table (§7.4). They are cheap, deterministic and the most persuasive panel |

**Expected precision, under the same assumptions as Findings 3 and 4:**
- H1: 95% CI about ×/÷ 1.21, versus ×/÷ 1.20 for the 34 × 15 plan.
- H2 (10 pp margin, true difference 0): power about 81%.

**Cost and time:**
- Runs: 648 confirmatory + 216 exploratory + 162 pilot ≈ **1,030** agent runs, plus about 1,030 warm-ups.
- Model spend: about $155 for runs + $50 for warm-ups ≈ **$205 expected**, about $510 high. Proposed cap: **$750**.
- Running time: about 30–35 h at concurrency 1.
- Linear load: about 18.5K requests over 30 h, roughly 600/h, about 12% of one user's quota per role.

**v1.1, after publication:** B3, C, D1/D2, Haiku/Opus, Codex, the isolated-tools variant, cold-cache, paraphrases, skill discovery and the 4–6-week drift rerun. These are run with the same frozen harness and reported as exploratory addenda.
