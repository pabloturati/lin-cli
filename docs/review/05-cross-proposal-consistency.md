# 05 — Cross-proposal consistency and integration review

*Review, 2026-12-12. Scope: `docs/proposal/01-cli-proposal.md` (cited **CLI §x**) against `docs/proposal/02-benchmark-proposal.md` (cited **BM §x**), checked against `docs/BRIEF.md` and `docs/research/README.md` (**IDX**). Lens: do the two documents describe the same product, the same interfaces and one schedule? Neither proposal was edited. Each fix below says which document should change.*

**Verdict.** The two designs fit together in spirit: same runtime, API-key parity, out-of-band metrics, a frozen surface, and an honest MCP baseline. In the letter they do not. **Five of the nine benchmark requirements (BR-1, BR-2, BR-3, BR-5, BR-6) use names or shapes the CLI does not define.** **9 of the 34 tasks** need commands, flags or fields that are not in v1. The A1 primer is defined differently in each document. Both documents plan to share one workspace, but each assumes it is used for nothing else. The A1 primer ships in CLI M4, which delays the benchmark pilot until about day 27 of the CLI plan. All of these can be fixed on paper before any code is written.

---

## 1. Benchmark requirements mapped to CLI sections

Status: **OK** = satisfied as written; **RENAME** = the capability exists under a different name or shape; **PARTIAL** = part of it is missing; **MISSING** = not in the CLI proposal.

| Req | What the benchmark asks (BM §6.8) | Where the CLI provides it | Status | Fix |
|---|---|---|---|---|
| **BR-1** | `LIN_METRICS_FILE=<path>`: one JSON line per invocation, never on stdout/stderr. Contents: argv (redacted), exit code, error code, `wall_ms` split into startup and network, requests, Σ `X-Complexity`, last remaining requests/complexity, retries, 429s, cache hits/misses, `x-request-id`s | CLI §7.5.2 `LIN_TRACE_FILE`. It has every requested field, plus bytes, the CLI's own complexity estimate and binary/schema SHAs. The schema is published (CLI §6) | **RENAME** | BM: use `LIN_TRACE_FILE` (BM §2.3 env block, §3 metrics table, §5.4, §6.8). CLI §7.5.2: state that "redacted argv" removes only secrets. The benchmark needs the full flags for the adherence audit and for counting discovery calls |
| BR-2 | `lin version --json`: semver, git SHA, build timestamp, schema hash | CLI §6 `lin --version --json` → `{version, outputSchema, graphqlSchemaSha, buildSha}` | **PARTIAL** (form differs; no build timestamp) | CLI §6: add `buildTime`, and accept `lin version` as an alias. BM: write `lin --version --json` |
| BR-3 | `LINEAR_API_URL` override, plain http only to loopback; `LINEAR_API_KEY` beats the keychain | Key precedence: CLI §3.2 and §7.5.6 (OK). URL override: CLI §3.8 and §7.5.8 call it **`LIN_API_URL`** and describe it as being for "replay tests" and "LLM-free micro-benchmarks" | **RENAME + purpose mismatch** | Pick `LIN_API_URL` (the CLI's `LIN_` prefix for tool-specific settings). BM §2.3 and §6.4 change to it. CLI §7.5.8 must change its stated purpose: the benchmark sends **agent arms** through the loopback ledger proxy (BM §6.4), while the micro-benchmarks run **direct** (BM §6.4, 3rd bullet). This is the reverse of what CLI §7.5.8 says. See also mismatch 6 (placeholder key) |
| BR-4 | No network calls except Linear; `LIN_NO_UPDATE_CHECK=1` honoured; no prompts; no TTY-dependent behaviour beyond color | No telemetry (CLI §7.4), zero prompts (CLI §5.1), non-TTY determinism (CLI §7.5.4). There is no update check, so the variable has nothing to switch off. TTY mode adds relative dates and width truncation (CLI §5.4) | **PARTIAL** (only the wording conflicts) | BM: reword the last clause to "non-TTY output is deterministic". The harness is always non-TTY, so TTY-only behaviour does not matter. CLI §7.4: state "no update check, ever", and accept `LIN_NO_UPDATE_CHECK` as a documented no-op |
| BR-5 | One exit-code table; error envelope `{code, message, hint, retryable}` | CLI §5.6 table (0–8, 130). The envelope is **nested and larger**: `{"error":{code, exit, message, hint, candidates, retryable, requestId}}`, and it is printed **only with `--json`** | **PARTIAL** | BM §0 #1 and §6.8: read `error.code`. Take it from the **trace record** (CLI §7.5.2), not from stderr: agents in A1/A2 will often run without `--json`, so stderr will hold text-form errors |
| BR-6 | `LIN_CACHE_DIR` and `LIN_CONFIG_DIR` relocate all state; optional `--no-cache` | `LIN_CONFIG_DIR` and `XDG_*` (CLI §7.3). Cache at `~/.cache/lin/<org-id>/` (CLI §7.2). Bypass with `--fresh` / `LIN_NO_CACHE=1` (CLI §7.2, §7.5.5). **There is no `LIN_CACHE_DIR`** | **PARTIAL** | CLI §7.2: add `LIN_CACHE_DIR`, and resolve `LIN_*` > `XDG_*` > HOME. BM: replace `--no-cache` with `--fresh` / `LIN_NO_CACHE=1`. A fresh `HOME` per trial (BM §2.3) already works through XDG, so this is a hardening step, not a blocker |
| BR-7 | `lin skill print` and `lin usage` are deterministic and version-locked; the A1 primer is generated from the binary | CLI §5.7 and §7.5.7 (fixed per version, rendered from one source) | **OK on determinism; conflict on content and size** | See mismatch 4 |
| BR-8 | `User-Agent: <bin>/<version>` | CLI §2.1 `User-Agent: lin/<ver>` | **OK** | — |
| BR-9 | A documented retry policy whose retries show up in BR-1 | CLI §2.2 (`Retry-After` ≤ 10 s, `LIN_MAX_WAIT`) and §2.4. Retries and 429s are in the trace (CLI §7.5.2) | **OK** | BM §6.8 could cite CLI §2.2/§2.4. The harness should pin `LIN_MAX_WAIT` |

**What the CLI offers that the benchmark does not use yet** (CLI §7.5):

| CLI offer | Used by BM? | Recommendation |
|---|---|---|
| Frozen command IDs at the end of M3 (§7.5.1) | Not referenced | BM §3 should classify "Linear ops" and "discovery" by the trace `cmd` ID: `usage`, `skill.*`, `schema`, help and `--help` count as discovery. CLI §7.5.2 must then **also write a trace record for `--help` and `usage`** (requests = 0) |
| `--stats` / `LIN_STATS=1` on stderr (§7.5.3) | No | BM §2.3: **never** set `LIN_STATS` in agent arms, because it would put text into the agent's context. Use it only for micro-benchmarks |
| `--dry-run` for grader unit tests (§7.5.10) | No | Optional. Useful for grader positive/negative fixtures (BM §9 "Grader bugs") |
| Error taxonomy mapped to failure classes (§7.5.9) | Implicitly (E01–E05) | BM §8.2: map failure classes to CLI codes (`not_found`, `ambiguous`, `unknown_state`, `forbidden`, `usage`) |
| Pre-warmed cache as a factor (§7.5.5) | Yes (Q7, cold-cache row) | OK |

---

## 2. Benchmark tasks vs the CLI's v1 command set

The table maps each task to the v1 commands in CLI §5.2. **Gap** means the task cannot be done in one natural command and needs a workaround (several calls, client-side filtering, or `lin api`).

| Task | v1 path | Gap |
|---|---|---|
| R01, R02, R04, R07, R08, R10, R14 | `issue view` / `issue list` with existing flags | none |
| **R03** | "priority Urgent **or** High" | `--priority` takes one value (CLI §5.2). Needs two calls, or `--all` plus filtering |
| R05 | `issue search` | none, if `searchIssues` matches description text. Confirm in M0 |
| **R06** | "Which issues block X2" | The `issue view` output (CLI §5.4) and the field vocabulary (CLI §5.5) have **no relations**. The agent must use `lin api` |
| **R09** | open **unassigned** OPS issues + most common label | `--assignee` accepts only `me|<user>`; there is no `none`. Workaround: `--all --fields key,assignee,labels` and count locally (~70 rows) |
| **R11** [C+] | milestones of project Atlas with open-issue counts | **No milestone support anywhere in v1** (no flag, no field, `project list` only). The agent must use `lin api`. The **[C+] tag contradicts the v1 scope** |
| **R12** | due before 2027-02-01, not completed | No due-date filter on `issue list`. Workaround: `--all --fields key,dueDate` |
| R13 [M+] | document content | Documents are out of v1 (CLI §5.9, §5.10 #7). Uses `lin api`; BM already flags this as a coverage probe |
| W01, W03–W08 | `issue create/update/comment` | none (W05 via `--blocked-by`, W06 via `--add-label`, W07 via two `create --parent`) |
| **W02** [M+] | "… milestone M2 …" | `issue create` has **no `--milestone`** (CLI §5.2). Needs `lin api` or a follow-up mutation |
| W09 [M+] | edit one line of the description | Possible: `view --json --fields description` → edit → `update --description -`. CLI must guarantee **byte-faithful raw markdown** in JSON output (add to CLI §5.5) |
| M01, M02, M05, M06 | list + batch `update` | none (M02's "title starts with DUP:" is filtered locally) |
| **M03** | create project + post a **project update** | Both are **explicitly out of v1** (CLI §5.9, first bullet). Moving issues uses `--project`; the rest needs `lin api` |
| **M04** [C+] | "I'm on branch X…" → start the issue | `@branch` reads the **current git branch** (CLI §5.3), but the trial cwd is a fresh temporary directory (BM §2.3), not a repo on that branch. A branch name is not an accepted ref form. Also, `issue start` **assigns the issue to me** (CLI §5.2), and that change can fail the collateral check unless `allowed_changes` includes the assignee |
| E01–E03, E05 | exit 3 / exit 2 `ambiguous` / exit 2 `unknown_state` / exit 2 `usage` | none. E05: `--priority 7` is rejected client-side, so the API is never called |
| E04 | read-only key → exit 4 `forbidden` | none. The ledger must inject a **read-only key** for this task in arms A and C (BM §6.4 does not say so) |

**Tasks that need something not in v1: 9** (R03, R06, R09, R11, R12, R13, W02, M03, M04). **Hard gaps that need `lin api`: R06, R11, R13, W02 (milestone), M03.**

---

## 3. Numbered mismatches and concrete fixes

1. **Binary name.** CLI §0 #2 settles on `lin`. BM header and §0 #2 still call `lin` a placeholder. *Fix BM:* adopt `lin`. Keep the name as a config variable in the harness.

2. **Env-var names (BR-1, BR-3, BR-6).** BM uses `LIN_METRICS_FILE`, `LINEAR_API_URL` and `LIN_CACHE_DIR`. CLI uses `LIN_TRACE_FILE` and `LIN_API_URL`, and has no cache-dir variable. *Fix:* one naming rule. `LINEAR_*` is reserved for credentials that other tools share (`LINEAR_API_KEY`, `LINEAR_ACCESS_TOKEN`, `LINEAR_OAUTH_CLIENT_ID`). Everything specific to this tool is `LIN_*`. BM changes its three names. CLI adds `LIN_CACHE_DIR` and lists every variable in one table (new CLI §7.3 row).

3. **Error source for classification (BR-5).** BM §0 #1 classifies errors "by the CLI's JSON error `code`", but the JSON envelope exists only under `--json`. *Fix BM:* read `error_code` from the trace record. *Fix CLI §7.5.2:* guarantee that `error_code` is always present in the trace, whatever the output mode.

4. **Primer identity and size (BR-7).** BM §2.1 makes the A1 block "output of `lin skill print` (target ≤ 500 tokens)". CLI §5.7 budgets only `lin usage` (≤ 300 tokens, topics ≤ 500). The skill's size is not budgeted, and the skill may include agent-session and permission material. CLI CI counts tokens "with a tokenizer" (CLI §7.6), while BM forbids anything but `count_tokens` ("never tiktoken", BM §7.3). The B4 and C blocks are matched to A1 ±10%, so the definition changes three arms. *Fix:* the A1 block is **exactly `lin skill print` with no flags**. The CLI enforces a ≤ 500-token budget for it in CI with Anthropic `count_tokens` on the primary model. It excludes the `agent` and `--permissions` topics, which belong under `lin usage agent` / `skill print --permissions`. `lin usage` (≤ 300) stays a strict subset. For Codex, A1 uses `lin skill print --agents-md` as `AGENTS.md`; BM §6.3 does not say how Codex A1 is primed. *Change both:* CLI §5.7 and §7.6; BM §2.1 and §6.3.

5. **The ledger proxy is not the CLI's replay mode (BR-3).** CLI §7.5.8 says the URL override is "for the LLM-free micro-benchmarks". BM runs micro-benchmarks direct and routes **every agent trial in arm A** through the proxy. *Fix CLI §7.5.8 and §3.8:* the override is a supported benchmark path for agent runs. Plain http is allowed only to loopback. Response headers (`X-Complexity`, `X-RateLimit-*`) are read normally. *Fix BM §6.4:* the proxy must pass those headers through unchanged, or the CLI trace and the pacing guard (BM §5.4) go blind.

6. **Placeholder API key.** BM §2.3 sets `LINEAR_API_KEY=placeholder` and lets the proxy inject the real key. CLI §2.1 picks a bare header or `Bearer` depending on the token type, and `--with-token` validates against `viewer`. If the CLI sniffs a `lin_api_` prefix or validates format locally, `placeholder` will break or change behaviour. *Fix CLI §2.1:* never reject a key on format. Treat env tokens as opaque. *Fix BM §6.4:* the proxy overwrites `Authorization` unconditionally, and for E04 it injects the read-only key.

7. **Nine tasks exceed the v1 surface (§2 above).** R11 is tagged **[C+]** but has no v1 path at all. *Fix CLI §5.2 (cheap, flags and fields only; still 20 commands):* `--assignee none`; repeatable or comma-separated `--priority`; `--due-before/--due-after`; a `milestone` field plus `--milestone` on `create`/`update`; a `relations` field (`blocks`, `blockedBy`, `related`, `duplicateOf`) on `issue view`; accept `0–4` as well as names for `--priority`. *Fix BM §4.2:* retag R11 from [C+] to neutral, or to [M+] if milestones stay out. Keep R13 and M03 as declared **coverage probes**. State in BM §3 "Interface adherence" that `lin api` counts as on-interface, because its User-Agent is `lin`.

8. **M04 cannot exercise `@branch` as written.** *Fix BM §4.2 M04 setup:* `git init` in the trial cwd and check out `<branchName of {T}>`. Add `git` to the minimal PATH (on macOS `/usr/bin/git` is a shim that needs the Xcode command-line tools; on the Linux VM it is fine). Include `assignee=bench-agent` in `allowed_changes`, because `issue start` assigns. *Fix CLI §5.3:* optionally accept `@branch:<name>` so an agent can resolve a branch it was told about without a checkout.

9. **One workspace, two incompatible uses.** CLI §7.6 runs a **nightly live smoke suite** (create → update → relate → comment → batch → session emit) in a sandbox "shared with the benchmark". CLI decision 5 also shares the sponsored sandbox. BM §5.1 requires `acme-bench` to be "used for nothing else". Its collateral check fails a trial on *any* issue or comment changed after trial start (BM §4.1), and the fixture hash halts the run on drift. The free plan allows 250 issues and 2 teams (BM §5.3), and smoke-test issues eat into that. *Fix CLI §7.6 and decision 5:* the smoke suite runs in a **separate dev workspace**, which is also the OAuth app's home (CLI decision 4). `acme-bench` is benchmark-only, and the smoke suite never runs during a cohort.

10. **Milestone dependency: the primer arrives late.** The benchmark needs, at the latest by the pilot: API-key auth, trace, URL override, the error table (CLI M1); the full issue workflow, frozen command IDs, `--read-only` (CLI M3); and **`lin usage` / `lin skill print` (CLI M4)**. M4 is bundled with the agent-session work, which is gated by the riskiest spike. The benchmark does **not** need M2 (OAuth, keychain, refresh lock), because BM §1.3 makes OAuth a non-goal and every arm uses an API key. *Fix CLI §8:* reorder to M0 → M1 → M3 → **M4a (`usage`, `skill`, `schema`, ~2 days)** → benchmark contract v0 frozen → M2 → M4b (agent sessions) → M5. This lets BM Phase 0 harness work overlap M2 and M4b, and the pilot can start at about day 19 instead of about day 27. Also add `LIN_API_URL`, `LIN_CACHE_DIR` and the gap flags from item 7 to M1/M3 explicitly. Today the URL override appears in no milestone.

11. **Two freezes, not aligned.** CLI §7.5.1 freezes command IDs at the end of M3, "before final tuning". BM §4.3 freezes tasks before final tuning, and BM §10.2 freezes the **binary** at the pre-registration tag after the pilot. *Fix both:* one timeline. (a) End of M4a: command IDs and flags frozen (contract v0); the public 17 tasks are released to the tuner; the held-out 17 are sealed by hash. (b) Tuning uses the public half only. (c) Pilot. (d) Pre-registration tag pins the binary SHA. Write this in CLI §7.5.1 and BM §10.2 with the same wording.

12. **The benchmarked binary is not the release binary.** BM freezes the binary at the pilot; CLI M5 later adds signing and notarization, which changes the hash. *Fix both:* run Cohort 1 on a tagged release candidate. v1.0 must be the same source commit with signing only. BM publishes both SHAs (BM §8.2 artifacts), and CLI §4.3 asserts that signing is the only change.

13. **"A/B tested by the benchmark" has no arm.** CLI decision 8 (compact text vs NDJSON default) and CLI §0/§5.4 defer the call to benchmark data. BM has no arm or variant that varies output format. *Fix:* either add an exploratory Cohort 2 variant to BM (A1 with a forced NDJSON default, 10 tasks × 5 trials, about $10), which needs a `LIN_FORMAT=json|text` env default in CLI §5.5; or drop the claim from CLI decision 8. Recommendation: add the variant.

14. **Agent material in the A1 primer.** If `skill print` includes `lin agent …` (CLI M4 content), A1 pays tokens for features the benchmark excludes (BM §1.3 non-goal), and the agent may call `agent start` with no app profile. That would exit 4 and count as an error. Covered by the fix in item 4. Also, BM §2.3 must not install `lin agent hooks`.

15. **TTY wording (BR-4).** BR-4 forbids TTY-dependent behaviour beyond color, but CLI §5.4 adds relative dates and truncation on a TTY by design. *Fix BM §6.8:* require determinism only in non-TTY mode (CLI §7.5.4 already guarantees it).

16. **Version command form (BR-2).** `lin version --json` (BM) vs `lin --version --json` (CLI §6), and the CLI has no build timestamp. *Fix:* the CLI adds `buildTime` and a `version` alias; BM uses the flag form.

17. **Discovery calls are invisible in the trace.** BM §3 splits tool calls into Linear ops and discovery. Help output may not go through the command pipeline (CLI §7.1), so no trace record would exist for it. *Fix CLI §7.5.2:* `--help`, `usage`, `schema` and `skill print` each write a trace record (`requests: 0`). BM uses `cmd` IDs for the split instead of parsing Bash strings.

18. **Claims the micro-benchmark has to back.** CLI §1.3 says a measured example costs "~733 points". CLI §8 (demo) says "~185 points" for the same kind of query, and M1's exit criterion is "≤ 400". BM §7 is where these numbers become measurements. *Fix CLI:* cite one number per query shape, label it "to be measured in BM §7", and replace it with the micro-benchmark value before publishing. The same applies to the "6 ms startup" (BM §7.3 measures it with `hyperfine`).

19. **Budget does not add up to its own cap.** BM §10.1 has a model spend of ≈ $720 expected and ≈ $1,900 high, plus about $130 for Linear Basic and about $40 for the VM, under a "hard cap of $2,000". At the high end that is $2,070. The CLI adds the Developer ID at $99/yr (CLI decision 2). Codex replication is billed by OpenAI, not by Anthropic, but BM counts it in the same total. *Fix BM §10.1:* state that the $2,000 cap covers **Anthropic model spend only**, and list non-model costs separately. Combined project envelope: **≈ $990 expected** ($720 + $130 + $40 + $99), **≈ $2,170 high**, plus about $50–150 of OpenAI spend if Codex replication runs.

20. **Time totals assume two people.** CLI §8: about 31 engineer-days (6–7 weeks) "plus the parallel benchmark work". BM §10.2: about 4.5–5 weeks of active work, plus a rerun 4–6 weeks later. This is a solo portfolio project. Done serially, that is about 11–12 weeks. With the reorder in item 10, about 9–10 weeks to publication: the harness is built during M2/M4b, and the pilot follows M4a. *Fix both:* add one combined Gantt-style table, in CLI §8 or a new shared plan, that shows the critical path: M0 → M1 → M3 → M4a → freeze → pilot → Cohort 1 → analysis → publish, with M2, M4b and M5 in parallel with the benchmark phases.

21. **Pilot arithmetic.** BM §6.5 says "34 tasks × 9 arms × 1 ≈ 300". B3 covers only the 14 read tasks, so the count is 34 × 8 + 14 = 286. This is cosmetic. *Fix BM.* The Cohort 1 total (2,520) and the Cohort 2 total (~1,350) check out.

22. **Rate-limit tier.** Both arms use API keys (2,500 requests/h, 3M points/h), but the CLI's headline auth is OAuth (5,000 requests/h, 2M points/h; CLI §2.2). The ≤ 400-point budget per request is set by the OAuth break-even. *Fix BM §8.2:* the methods section states that results were obtained with API-key auth, so the CLI's OAuth path and its quota profile were not exercised. Nothing changes in the design.

23. **Read access to the trace file.** The trace path sits inside `$TRIAL`, and the agent has `Read` and `Bash`. If the agent reads its own metrics, that pollutes the adherence picture. *Fix BM §2.3:* write the trace outside the agent's cwd, with the same treatment as the 0600 MCP config, and add it to the adherence audit (BM §9).

**No conflict found** on: exit-code numbers (BM delegates them to the CLI); API-key parity (CLI §3.2 env precedence covers the benchmark, and no keychain is touched); non-TTY determinism; User-Agent; retry visibility; no telemetry; Linux binary for a cloud VM (CLI §4.3 builds linux-x64/arm64); shared research decisions (§0 of both docs agree on contradictions 1–4 and 9; BM does not need to resolve 5–8).

---

## 4. Decisions for the user (consolidated and deduplicated)

Each item lists its sources and the recommended answer. Items 1–9 are cross-document. Items 10–11 are single-document decisions that have no conflict, grouped together so you can approve them in one pass.

1. **Name.** [CLI Q1, BM §0 #2] Binary `lin`, repo/package `linear-agent-cli`, OAuth app "lin CLI". *Recommend: yes.* The benchmark drops "placeholder". Choose any final repo rename before going public.

2. **Workspaces and plan.** [CLI Q4, CLI Q5, BM Q1, mismatch 9] *Recommend two workspaces.* (a) `acme-bench`: benchmark only, Free plan for Phase 0, Basic (about $130 for a month) only if the pilot shows that deleted issues still count against the 250 cap. (b) A personal dev workspace that homes the OAuth app and runs the nightly smoke suite. Ask Linear for a sponsored sandbox to replace (a), not to share between the two.

3. **One outreach to Linear, early.** [CLI Q5, BM Q2, BM Q6, BM §4.3 external tasks] *Recommend: yes, one message* at contract-v0 freeze, before the held-out set is sealed. It covers: the sandbox request, a methodology review of the pre-registration, an invitation to submit up to 5 tasks, a request for a Linear engineer to author the held-out half (fallback: a fresh agent session that has only BM and the fixture, sealed by hash), and a request for server-side request and complexity counts per MCP tool call.

4. **The A1 primer.** [BM §2.1, BM Q8, CLI §5.7, mismatch 4] *Recommend:* A1 = `lin skill print` with no flags, ≤ 500 tokens measured with Anthropic `count_tokens`, CI-enforced, with no agent-session or permissions material. `lin usage` (≤ 300) is a subset. Inject it for the primary analysis. Run real skill discovery as a 10-task exploratory variant.

5. **Close the v1 coverage gaps or keep them as probes?** [mismatch 7, CLI §5.2/§5.9, BM §4.2] *Recommend:* add the cheap flags and fields in M3: `--assignee none`, multi-value `--priority`, `--due-before/--due-after`, `milestone` (field and flag), `relations` field. The command count stays at 20. Keep documents (R13) and project creation/updates (M03) out of v1 as declared coverage probes through `lin api`. Retag R11 to neutral.

6. **Reorder the CLI milestones around the benchmark.** [mismatches 10, 11, 20] *Recommend: yes.* M0 → M1 → M3 → M4a (`usage`/`skill`/`schema`) → contract-v0 freeze → M2 (OAuth) → M4b (agent sessions) → M5. The pilot can then start about 8 engineer-days earlier. Agent-session mode (CLI Q3) stays in v1, still gated by its M0 spike, and no longer blocks the benchmark.

7. **Non-TTY default format.** [CLI Q8, mismatch 13] *Recommend:* ship compact text, and add the small exploratory NDJSON variant to Cohort 2 (about $10, needs a `LIN_FORMAT` env default). Otherwise remove "A/B tested by the benchmark" from the CLI doc.

8. **Which binary is benchmarked.** [mismatch 12] *Recommend:* a tagged release candidate pinned at pre-registration. v1.0 is the same commit plus signing and notarization. Both hashes are published.

9. **Budget envelope.** [BM Q9, CLI decision 2, mismatch 19] *Recommend:* approve a **$2,000 hard cap on Anthropic model spend** (≈ $720 expected), plus separately about $270 of fixed costs: Developer ID $99, Linear Basic about $130 if needed, VM about $40. That makes ≈ $990 expected and ≈ $2,270 worst case. Add about $50–150 of OpenAI spend if Codex replication runs. Revisit after the pilot.

10. **Benchmark-only choices (no cross-doc conflict).** Accept as recommended in BM:
    - Sonnet 5.5 at effort medium is primary; Haiku and Opus are replications (Q3).
    - Codex replication on 12 tasks, reported separately (Q4).
    - schpet and Linearis at 5 trials each, with a heads-up to their maintainers (Q5).
    - Fresh CLI cache is primary; warm cache is exploratory (Q7).
    - A cloud VM (Linux) is the primary run location, with a laptop subset for latency (Q10).
    - A signed git tag is the pre-registration (Q11).
    - A1 vs B1 is the only confirmatory comparison (Q12).

11. **CLI-only choices (no cross-doc conflict).** Accept as recommended in CLI:
    - Apple Developer ID: yes (Q2).
    - Omit `auth token` (Q6).
    - Windows out of v1 (Q7).
    - `/usr/bin/security` keychain backend (Q9).
    - MIT license (Q10).
    - Explicit `@branch` (Q11).
    - Flat field names (Q12).
