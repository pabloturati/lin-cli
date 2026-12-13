# 09 - Design principles for CLIs that agents use well (and humans like)

Status: research, 2026-12-12. Claims are cited inline as [S#] (see Sources). Items marked **(unverified)** come from search snippets or vendor self-reports and should be checked before we quote them in the article.

## TL;DR

1. **The agent is a shell user with a tiny budget.** Its costs are tokens, turns and ambiguity. A CLI wins when it reduces turns (one command, one answer) rather than merely emitting JSON [S12]. Cost of an MCP connection is paid every session (Linearis claims ~13k tokens for the official Linear MCP vs. a ~200-token `usage` overview; self-reported, **unverified**) [S9]; Zechner measured 13.7k tokens for Playwright MCP's 21 tools vs. a ~225-token README [S7].
2. **Established guidance already covers 80% of this.** clig.dev: human-first output, `--json`/`--plain` for machines, no color/animation off-TTY, errors to stderr, non-zero on failure, never *require* a prompt, `--no-input`, `--dry-run`, examples-first help [S1]. `gh`: `--json <fields>` + `--jq` + `--template`, and a documented exit-code table [S3, S4].
3. **What is new for agents:** (a) compact-by-default output with an explicit `concise|detailed` knob and readable identifiers, not UUIDs [S2]; (b) truncation that tells the agent how to narrow the query [S2]; (c) actionable, structured errors with stable codes and a `retryable`/`suggestion` hint [S2, S10]; (d) progressive-disclosure docs: a tiny `usage` primer plus an installable Skill / AGENTS.md snippet [S5, S6, S9].
4. **Recommended stance for us:** human-readable compact text on a TTY; **compact line-oriented text by default off-TTY** (not pretty tables, not full JSON); `--json[=fields]` for exact structure; NDJSON for lists; all errors on stderr as one stable line (JSON when `--json`); a small documented exit-code table; zero prompts; `--yes` and `--dry-run` for mutations; accept `ENG-123`, URLs and UUIDs interchangeably; `linear usage` (<=300 tokens) and `linear skill install`.

## Evidence by topic

### Output
- **TTY detection.** clig.dev: decide human vs. machine by whether stdout is a TTY; disable color when not a terminal or when `NO_COLOR`/`--no-color`; no animations if stdout is not interactive; offer `--json` and `--plain` [S1]. `gh` default output is plain line-based text, `--json` takes a comma-separated field list, omitting the list prints the valid fields, and `--jq`/`--template` post-process without requiring external jq [S3].
- **Concise vs. detailed.** Anthropic recommends a response-verbosity parameter; concise mode uses a fraction of the tokens, detailed mode includes the IDs needed for follow-up calls [S2]. Map to: default compact, `--fields`/`--json` or `--full` for more.
- **Readable identifiers.** Anthropic found that resolving opaque UUIDs to semantically meaningful values improved retrieval precision and reduced hallucination [S2]. Linearis accepts `ENG-42`, team name or UUID interchangeably [S9].
- **Truncation/pagination.** Claude Code caps tool responses at 25,000 tokens by default; Anthropic advises sensible defaults for pagination/filtering/truncation and truncation messages that steer the agent to narrower searches [S2]. Linear's API defaults connections to 50 items and cost scales with `first`, so a default limit (e.g. 25) also lowers complexity points [S11].
- **Not-a-TTY is the agent case.** Claude Code runs commands through pipes, so off-TTY behavior *is* the agent UX. Do not rely on `--json` being passed; make the piped default already cheap.
- **kubectl model** (named output modes `-o json|yaml|wide|name|custom-columns|jsonpath|go-template`, `--no-headers`, `--sort-by`) shows the value of a small set of orthogonal output switches [S8]. Note: only part of the page was read; the `json/name/custom-columns/go-template/--no-headers` details are standard kubectl behavior not verified from the fetched excerpt.
- **Composability.** Zechner: CLI output can be redirected to files and chained in one Bash call, whereas MCP results must pass through the agent's context [S7]. Design for `| head`, `| jq`, `> file`.

### Errors
- clig.dev: non-zero on failure, messages on stderr, rewrite errors for humans, most important info last, do not treat stderr as a log [S1].
- Anthropic: errors should say what to fix and show a correctly formed input, not tracebacks/opaque codes [S2].
- `gh` exit codes: 0 success, 1 failure, 2 cancelled, 4 auth required; commands may add their own [S4]. Practitioner specs converge on 2 = usage error, 3 = auth/permission, stable error codes treated as API contract, JSON error object `{code,message,suggestion,retryable}` on stderr **(unverified; from search snippets of blog posts and a community spec, not a standard)** [S10]. Linearis emits JSON errors on stderr and exit code 2 returns a usage envelope with suggested command [S9].
- "Did you mean": clig.dev says suggest corrections but do not auto-run them [S1].

### Input
- Prefer flags to positional args (except one obvious primary arg); support `-` for stdin; never require a prompt; honor `--no-input`; make args/flags order-independent [S1].
- `--dry-run` = describe changes without performing them [S1]. Destructive ops: confirm unless explicitly bypassed [S1]; for agents the bypass must be a flag (`--yes`), and absence of a TTY must produce a clear error, not a hang (clig.dev: only prompt if stdin is a TTY) [S1].
- Multiple ID forms (key, URL, UUID, name): Linearis does this [S9]; Anthropic's readable-identifier finding supports it [S2].
- Idempotency: clig.dev "make it recoverable" so reruns resume [S1]. For us: `issue update` set-semantics (not toggles), `--idempotency-key`/dedupe on `create` is an open question (Linear's API has no documented client idempotency key that we verified).

### Discoverability and docs
- clig.dev: concise help by default with 1-2 examples, full help on `--help`, lead with examples, suggest next commands [S1]. Claude Code: for an unseen CLI, "pointing it at `--help` is enough" [S5].
- **Primer command.** Linearis `usage` (~200 tokens overview, ~300-500 per domain) is the closest precedent for a single "agent primer" [S9].
- **Skill.** SKILL.md: YAML frontmatter (`name`, `description`, ...), `description` always in context (truncated at 1,536 chars with `when_to_use`), body loaded on invocation, supporting files on demand; keep body < 500 lines; Agent Skills is an open standard (agentskills.io) [S6]. Zechner finds skill auto-discovery unreliable and prefers explicit README references [S7] - so ship both a Skill and an AGENTS.md snippet.
- **AGENTS.md**: plain Markdown, no required fields, nearest file wins, read by Codex, Cursor, Copilot, Gemini CLI, opencode, etc. [S13]. Claude Code uses CLAUDE.md [S5]; one `@AGENTS.md` import line bridges them (**unverified** here).
- **llms.txt**: H1 + blockquote summary + H2 link lists; `.md` versions of pages [S14]. Cheap to add for our docs site; low priority for the CLI itself.
- **Completion**: clig.dev has no dedicated section [S1]; still worth shipping (`linear completion zsh|bash|fish`) for humans; low agent value.
- **Stability**: clig.dev: additive changes, warn before breaking, encourage scripts to use `--plain`/`--json` since human output may change [S1]. Treat JSON field names, error codes, exit codes as a versioned contract [S10].

### Safety
- Secrets: clig.dev says do not accept secrets via flags (leak to `ps`/history) and cautions about env vars [S1]. Counterpoint: agents/CI need env (`LINEAR_API_KEY`); support env as a documented fallback, keychain as default, and never print tokens (redact in `--verbose`, errors, and `auth status`).
- Critics note raw CLI access exposes everything the token can do and spreads credentials to sessions, which MCP can broker **(unverified, secondary)** [S7-search]. Mitigations: scoped OAuth tokens, `--read-only` mode / `LINEAR_READONLY=1`, and documenting Claude Code permission allowlists (read commands allowed, mutations prompt) [S5].
- Destructive ops (delete/archive): require `--yes`; consider soft-delete semantics; support `--dry-run`.
- **Rate limits (Linear):** API key 2,500 req/h, OAuth 5,000 req/h; complexity 3M/2M points/h, 10,000 per query; HTTP 429 with `RATELIMITED` and `Retry-After`; `X-RateLimit-*` headers; leaky bucket [S11]. CLI behavior: short automatic retry honoring `Retry-After` (cap, e.g. total wait <= 10s), then fail with exit code 75-ish/own code, `retryable:true`, and `retry_after_s` in the error; never silent multi-minute sleeps (agents will assume a hang; clig.dev: time out, respond fast) [S1].

### Distribution of agent instructions
Ship in the binary so version and docs cannot drift: `linear usage` (primer), `linear skill install [--global|--project]` writing `~/.claude/skills/linear/SKILL.md` or `.claude/skills/linear/SKILL.md` [S6], and `linear skill print --agents-md` emitting an AGENTS.md snippet [S13]. Locations per [S6].

## Adoptable checklist

**Output**
- [ ] TTY: human-friendly compact text; non-TTY default: same content, no color, no spinner, no pager, no hyperlinks/escape codes [S1].
- [ ] Honor `NO_COLOR`, `--no-color`; auto-disable pager off-TTY [S1].
- [ ] `--json` (and `--json id,title,state`) with field discovery by omitting the list, like `gh` [S3]; `--jq` optional [S3].
- [ ] Lists emit NDJSON under `--json` (streamable, `head`-safe); single objects emit one JSON object. (Practitioner convention, **unverified** [S10].)
- [ ] Default `--limit` small (e.g. 25) and a trailer line when truncated: `(25 of 143; use --limit/--after <cursor>)` [S2].
- [ ] Compact identifiers: `ENG-123` not UUID; short state names; relative or `YYYY-MM-DD` dates (no time zones/ms unless `--json`); strip empty fields; bodies are Markdown, hidden from lists, shown with `issue view --body` [S2].
- [ ] Quiet success for mutations: print the identifier + URL only (what the agent needs next).
- [ ] Output schema documented and versioned; additive only [S1].

**Errors**
- [ ] stderr for errors/warnings, stdout for data only [S1].
- [ ] Exit codes: 0 ok; 1 generic; 2 usage; 3 not found; 4 auth (matches `gh`) [S4]; 5 rate-limited; 6 conflict/validation (ours, tentative).
- [ ] Message format: what failed, why, what to do, exact corrected command; "did you mean" for states/labels/teams/users, never auto-applied [S1, S2].
- [ ] With `--json`, errors are JSON on stderr: `{error:{code,message,hint,retryable,retry_after_s}}` [S10 (unverified convention)].
- [ ] Never print tracebacks by default; `--debug` writes details [S1].

**Input**
- [ ] Zero prompts anywhere; missing required input = usage error (exit 2) naming the flag [S1].
- [ ] `--body -` / `--body-file` reads stdin; flags over positionals [S1].
- [ ] Accept issue key, URL, UUID; accept team/state/label/user by name or key, case-insensitive, with ambiguity errors that list candidates [S9, S2].
- [ ] Mutations: `--dry-run`, `--yes` for destructive; update commands are set-semantics/idempotent [S1].
- [ ] Order-independent flags; no arbitrary abbreviations of subcommands [S1].

**Discoverability**
- [ ] `linear --help` fits in ~40 lines; every subcommand `--help` starts with examples [S1].
- [ ] `linear usage` (<300 tokens) and `linear <domain> usage` (<500) [S9].
- [ ] `linear skill install`, `linear skill print`; `completion` for zsh/bash/fish.
- [ ] `--version` plus JSON schema version in `--json` meta where useful.

**Safety**
- [ ] Token in keychain; never in flags; redact in logs/errors; `auth status` shows scope not secret [S1].
- [ ] `--read-only`/env switch to disable mutations.
- [ ] Rate limit: honor `Retry-After`, bounded retry, clear failure with exit 5 [S11].
- [ ] Network timeouts with defaults [S1].

## Examples: `linear issue list` (assigned to me, open)

### Bad (token-wasteful, hard to act on)
```
$ linear issue list | cat
\x1b[1mID\x1b[0m                                    \x1b[1mTitle\x1b[0m                       \x1b[1mState\x1b[0m   ...
┌──────────────────────────────────────┬──────────────────────────────┬─────────────┬────────────────────────┐
│ 8f1c2a7e-3b0d-4a55-9c1e-2d7f6b0a1e11 │ Fix login redirect loop      │ In Progress │ 2026-12-10T14:22:31.482Z│
...  (all 143 issues, full descriptions, no truncation notice)
⠋ Fetching issues...
```
Problems: escape codes and box drawing when piped; UUIDs with no key; verbose ISO timestamps; unbounded output; spinner noise; no "next" hint; uses ~10x tokens [S1, S2].

### Bad (JSON dump)
```
$ linear issue list --json
[{"id":"8f1c...","identifier":"ENG-412","title":"Fix login redirect loop","description":"<2KB markdown>","state":{"id":"...","name":"In Progress","type":"started","color":"#f2c94c",...},"assignee":{...full user...},"team":{...},"labels":{"nodes":[...]},...}]
```
Problems: all fields, nested objects, bodies; agent must filter with jq in another turn.

### Good: default (non-TTY and TTY, compact text)
```
$ linear issue list --assignee me --state open
ENG-412  In Progress  P1  Fix login redirect loop        updated 2026-12-10
ENG-398  Todo         P2  Rate-limit retry in sync job   updated 2026-12-09
ENG-377  In Review    -   Upgrade @linear/sdk            updated 2026-12-07
(3 of 3)
```
Notes: one issue per line, tab/2-space aligned, key first so it can be cut/awk-ed; no color off-TTY; footer states count and, when truncated, the next step: `(25 of 143; narrow with --state/--team/--label or page with --after ENG-212)` [S2].

### Good: selective JSON (NDJSON)
```
$ linear issue list --assignee me --json key,title,state,priority,updated
{"key":"ENG-412","title":"Fix login redirect loop","state":"In Progress","priority":1,"updated":"2026-12-10"}
{"key":"ENG-398","title":"Rate-limit retry in sync job","state":"Todo","priority":2,"updated":"2026-12-09"}
```
`linear issue list --json` with no fields prints the valid field names, like `gh` [S3].

### Good: error
```
$ linear issue list --state Doing
error: unknown state "Doing" for team ENG
  valid states: Backlog, Todo, In Progress, In Review, Done, Canceled
  did you mean: "In Progress"?
  try: linear issue list --state "In Progress"
$ echo $?
2
```
and with `--json`:
```
{"error":{"code":"unknown_state","message":"unknown state \"Doing\" for team ENG","hint":"linear issue list --state \"In Progress\"","retryable":false}}
```

### Good: rate limited
```
error: Linear API rate limit reached (RATELIMITED); retry in 42s
  retried 2x honoring Retry-After; giving up to avoid a long wait
exit 5   {"error":{"code":"rate_limited","retryable":true,"retry_after_s":42}}
```

## Open questions
- Exact exit code table beyond `gh`'s 0/1/2/4 [S4]; ours (3 not-found, 5 rate-limit) are proposals, not standards.
- Is compact text or NDJSON the better *non-TTY default*? Needs benchmark data (tokens + success rate) - fits the benchmark suite in the brief.
- Does Linear's API offer any idempotency mechanism for `issueCreate`? Not verified.
- Claude Code <-> AGENTS.md interoperability and whether Skills auto-trigger reliably for CLI use (Zechner doubts it [S7]) - test.
- Simon Willison's writing on CLIs/LLMs, Codex AGENTS.md specifics (size limit, global path), and the agent-cli-spec / better-cli repos were not read in full this pass.
- Not independently verified: all token figures from Linearis and other vendor/blog posts.

## Sources
- [S1] clig.dev, Command Line Interface Guidelines: https://clig.dev
- [S2] Anthropic, Writing effective tools for agents: https://www.anthropic.com/engineering/writing-tools-for-agents
- [S3] GitHub CLI, formatting (`--json`, `--jq`, `--template`): https://cli.github.com/manual/gh_help_formatting
- [S4] GitHub CLI, exit codes: https://cli.github.com/manual/gh_help_exit-codes
- [S5] Claude Code best practices: https://code.claude.com/docs/en/best-practices
- [S6] Claude Code Skills (SKILL.md, Agent Skills open standard): https://code.claude.com/docs/en/skills ; spec: https://agentskills.io
- [S7] Mario Zechner, "What if you don't need MCP at all?": https://mariozechner.at/posts/2025-11-02-what-if-you-dont-need-mcp/ ; earlier post https://mariozechner.at/posts/2025-08-15-mcp-vs-cli/ (snippet only)
- [S8] kubectl quick reference: https://kubernetes.io/docs/reference/kubectl/quick-reference/
- [S9] Linearis README (usage command, ID resolution, JSON errors; token claims self-reported): https://github.com/czottmann/linearis
- [S10] Practitioner posts/specs on agent CLIs (search snippets only, not read in full): https://dev.to/uenyioha/writing-cli-tools-that-ai-agents-actually-want-to-use-39no ; https://dev.to/tumf/agentic-cli-design-7-principles-for-designing-cli-as-a-protocol-for-ai-agents-2c10 ; https://www.infoq.com/articles/ai-agent-cli ; https://archit15singh.github.io/posts/2026-02-28-designing-cli-tools-for-ai-agents
- [S11] Linear API rate limiting: https://linear.app/developers/rate-limiting
- [S12] "Agent-first CLIs are about reducing turns, not JSON" (snippet only): https://dev.to/keyboards_down/agent-first-clis-are-about-reducing-turns-not-json-3ahi
- [S13] AGENTS.md: https://agents.md
- [S14] llms.txt: https://llmstxt.org
