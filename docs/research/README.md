# Research index and synthesis

Phase 1 research for `linear-agent-cli` (see `../BRIEF.md`). All reports are dated 2026-12-12. Tags like [04] refer to the report number.

## Reports

| File | Topic | One-line takeaway |
|---|---|---|
| [01-graphql-api.md](01-graphql-api.md) | GraphQL API | One endpoint, huge schema, strict complexity budget: write small hand-made queries, set `first` everywhere. |
| [02-typescript-sdk.md](02-typescript-sdk.md) | `@linear/sdk` | Idiomatic SDK use is N+1 (152 requests vs 1); go hybrid, raw-first, take only types/webhooks/DPoP. |
| [03-agent-platform-and-sdk.md](03-agent-platform-and-sdk.md) | Agent platform | No separate "Agents SDK"; a terminal agent can appear as a Linear agent session using an app token. |
| [04-authentication.md](04-authentication.md) | Auth | Linear supports public PKCE clients, so browser OAuth needs no secret; keep API keys as a first-class second path. |
| [05-official-mcp-server.md](05-official-mcp-server.md) | Official MCP | The baseline is a moving target (23 to 78 tools) and clients now defer schemas; benchmark must test that. |
| [06-landscape-community-clis.md](06-landscape-community-clis.md) | Competitors | schpet/linear-cli is strong; nobody has a reproducible benchmark or a small, contract-rigorous scope. |
| [07-runtime-and-distribution.md](07-runtime-and-distribution.md) | Runtime | TypeScript compiled with Bun (`--bytecode`) starts in ~6.5 ms; Stricli for commands; Developer ID signing needed. |
| [08-benchmark-methodology.md](08-benchmark-methodology.md) | Benchmark | Pre-registered, state-graded ~30-task suite, 10+ runs per arm, MCP with tool search on and off. |
| [09-agent-friendly-cli-design.md](09-agent-friendly-cli-design.md) | CLI design | Cheap piped default, `--json` fields, stable exit codes, zero prompts, a tiny `usage` primer plus a skill. |

## Key findings

- **Rate limits (hourly, leaky bucket):** API key 2,500 requests and 3M complexity points; OAuth app 5,000 requests and 2M points; hard cap 10,000 points per query; search endpoints 30/min; Business x2, Enterprise x5. 429 returns `RATELIMITED` and `Retry-After`. [01][02][03][04][09]
- **Complexity trap:** connections default to `first: 50`. An unbounded nested `labels` raises one list query from ~185 to ~2,935 points; `labels(first: 10)` gives ~735. [01][02]
- **Schema size:** ~1.6 MB SDL, 166 queries, 351 mutations, 75 subscriptions; introspection works unauthenticated. Curate the surface, and add a CI check for drift. [01]
- **SDK vs raw:** the same "50 issues with state, assignee, labels" task takes 152 requests, ~362 KB and ~15.9 s (at 100 ms RTT) via the SDK, versus 1 request, ~16 KB and ~0.11 s hand-written. [02]
- **Public OAuth works:** PKCE S256, no client secret, `none` auth method advertised; 24 h access tokens, 30-day rotating refresh tokens; no device flow; loopback port matching is probably exact. [04]
- **Auth design:** PKCE login plus API-key stdin login, OS keychain by default, cross-process refresh lock, never enable client credentials on the shipped app. [04]
- **Agent platform:** personal keys cannot publish agent activities. A 30-day `client_credentials` app token can create sessions (`agentSessionCreateOnIssue`) and stream activities. [03][01]
- **MCP baseline:** 78 tools by Oct 2026 (reconstructed schemas ~18K tokens, a lower bound). Claude Code defers MCP tools by default, so an upfront-only comparison is a strawman. `list_issues` already has a `fields` parameter. [05]
- **Public evidence is weak:** most CLI-vs-MCP numbers are 1 task and n of 1-3. Scale Labs found frontier models about equal, with CLI taking 2-3x more turns and running 20-40% slower. [05][08]
- **Competitor claims:** schpet/linear-cli has 1,082 stars and ~160k npm downloads a month. Every other tool's token claims are unverified; only magi-linear-axi published a benchmark (38.9% fewer tokens, 14.2% slower). [06]
- **Runtime:** startup for a minimal fetch is 5.0 ms (Bun compiled), 40-50 ms (Node), 2-3.5 ms (Rust/Go). Real API calls take 130-260 ms regardless. `npx` adds ~135 ms per call. [07][02]
- **Signing:** every ad-hoc-signed binary (Bun, Deno, Node SEA, Go, Rust) with the quarantine flag was rejected by Gatekeeper; Developer ID plus notarization is needed for browser downloads. Bun binaries are ~89 MB. [07]
- **Prior art:** `incur` (wevm) is an agent-oriented TS CLI framework overlapping our pitch; study it, do not build on it. [07]
- **Design defaults:** default `--limit` ~25, `ENG-123` identifiers, NDJSON lists, errors on stderr, `--dry-run`/`--yes`, and a `usage` primer under 300 tokens. [09][06]
- **Benchmark design:** grade by checking Linear state, pre-register H1-H3, fingerprint MCP `tools/list`, report cost per success. ~1,500 runs would need ~22k API requests, so spread it over many hours. [08]

## Contradictions and inconsistencies across reports

1. **Exit codes conflict.** [01] proposes 3 = auth, 4 = not found, 5 = invalid input, 6 = rate-limited, 7 = network. [04] uses 4 = auth. [09] uses 2 = usage, 3 = not found, 4 = auth, 5 = rate-limited, 6 = validation. [06] says schpet and nesszer use 3/4 differently (nesszer: 2 not-found, 3 auth, 4 rate-limited). [09] also floats "75-ish" for rate limits. A single table is needed.
2. **Binary name is not settled.** [01][09] use `linear`; [03][08] use `lin`; [04] uses `linear-agent`. [06] warns that `linear` is already taken (schpet, cmpadden) and that `juanbermudez/linear-agent-cli` is a near-identical name.
3. **MCP tool count and token cost differ.** [05] says 23 (Nov 2025), 42, 47 (May 2026), 78 (Oct 2026), and 31 per Speakeasy. [03] says 25-31. [08] still says only "23 to 42" tools, which is stale. [06] says Composio's Linear toolkit has 47 tools, while [05] uses a Composio mirror with 78; these may be different products. Connect-cost figures also vary: ~13K [06][09] (Linearis claim), 17.3K for 23 tools versus 12.8K for 42 tools [05][08] (different methods), and 18-30K [05].
4. **Competitor repo identities are stale in places.** The brief names Linearis and Finesssee/linear-cli. [06] shows Linearis moved to `linearis-oss/linearis` and Finesssee became `nesszer/linear-cli`. [09] still cites `czottmann/linearis`. [07] calls linctl Go "unverified" while [06] confirms it. [03] lists `@solcreek/linear-cli` as an agent-first competitor, which [06] does not mention.
5. **Headless login recommendation conflicts with the platform.** [06] suggests a "headless/device-code flow", but [04] verified that Linear has no device authorization grant.
6. **SDK recommendation differs in emphasis.** [02] and [01] say raw-first with types only; [03] says "build on `@linear/sdk`" for agent mutations. [07] leaves it as an open decision.
7. **Client credentials tension.** [03] proposes a client-credentials "agent mode"; [04] says never enable client credentials on the shipped public app. Both can hold only if agent mode uses a user-registered private app, which neither report states outright.
8. **Different refresh windows.** [04] gives 30 days for Linear OAuth; [05] gives 25 days for the MCP server. These are different servers, but the reports do not say so.
9. **Docs versus changelog on default issue state.** [01] notes the getting-started page says Triage, while the 2026-03-12 changelog says the team default.
10. **No conflict on rate limits** across [01][02][03][04][05][08][09].

## Open questions (deduplicated)

**API and platform**
1. Subscription auth handshake, limits and complexity cost; whether API keys work. [01]
2. Real `X-Complexity` and `X-RateLimit-*` headers on authenticated responses; other endpoint-specific limits; gzip support; burst throttling. [01][02]
3. Does `team(id:)` accept a team key? Is there an `isMe` filter? Exact error codes for not-found, forbidden and invalid input? [01]
4. Default issue state on create: Triage or team default? [01]
5. Can a client-credentials token carry `app:assignable`/`app:mentionable`? Does session creation need a webhook configured? Initial status of proactive sessions? [03]
6. What is a "workload identity" token? Can personal keys read other apps' sessions? How to look up app-user IDs for `delegateId`? [03]
7. Any idempotency mechanism for `issueCreate`; any agent-activity rate limit. [03][09]

**Auth**
8. Exact vs any-port loopback redirect matching; `127.0.0.1` vs `[::1]`. Test with a dev app on day one. [04]
9. Concurrent refresh semantics, revocation scope, and whether third-party approval gates apply to our PKCE app; public-app review process. [04]
10. DPoP availability and whether it is worth using in v1. [02][04]
11. Ship `auth token` at all? Key profiles by org id or `urlKey`? Can an API key's permissions be introspected? [04]

**Runtime and distribution**
12. Does `Bun.secrets` behave in compiled binaries across macOS upgrades (ad-hoc signing prompts), Linux and Windows, or should we use `/usr/bin/security` and `secret-tool`? [04][07]
13. Can a Bun binary be notarized with JIT entitlements from CI; is a Developer ID available? Is 89 MB acceptable? Is Windows out of scope? [07]
14. gql.tada vs GraphQL Code Generator on the 1.6 MB schema; official SDK vs lean client. [02][07]
15. Completions for zsh/fish given Stricli is bash-only. [07]

**MCP and benchmark**
16. Today's `tools/list` (count, schemas, annotations, server instructions size), `list_issues` envelope and size, and `Mcp-Session-Id` behaviour; needs one API-key run. [03][05][08]
17. Does MCP traffic count against the caller's API quota, and how many GraphQL calls does one tool call make? Does the MCP server use SDK model getters? [02][05][08]
18. Is Codex tool-search-by-default confirmed? Does Workbench local support OpenCode? [03][05]
19. Benchmark workspace: free plan (250-issue cap), paid Basic, or a Linear-sponsored sandbox? Primary model, Codex replication, and which community CLIs to include? [08]
20. Does Claude Code expose temperature; what are Bash output truncation defaults? [08]
21. Is compact text or NDJSON the better non-TTY default, and do Skills trigger reliably for CLI use? Needs benchmark data. [09]
22. Measure the "~13K tokens to connect" claim ourselves. [05][06][09]
