# 01 — CLI proposal: `lin`, a Linear CLI built for coding agents

*Status: proposal, 2026-12-12. Lead architect. Citations such as [04 §2.5] point to `docs/research/NN-*.md` and its section. Items marked **[spike]** depend on an unverified fact that milestone M0 must confirm before we build on it. The benchmark itself is specified in `02-benchmark-proposal.md`; this document defines only the interface points the benchmark needs (§7.5).*

---

## 0. Decision log: research contradictions resolved

The research index lists nine inconsistencies across the reports (research README, "Contradictions"). Each is settled here, and the rest of the document follows these decisions.

| # | Conflict | Decision |
|---|---|---|
| 1 | **Exit codes** differ between [01 §7], [04 §7.1], [09 Checklist] and competitors [06]. | One table (§5.6): `0` ok, `1` internal, `2` usage/input, `3` not found, `4` auth/permission, `5` rate-limited, `6` rejected by API, `7` network/5xx, `8` partial success, `130` interrupted. This matches gh's `4 = auth` [09 Errors] and schpet's `2/3/4` [06 schpet], so agents that learned either tool are not misled. We reject [01]'s `3 = auth` and [09]'s "75-ish" for rate limits, which no reference tool uses. |
| 2 | **Binary name**: `linear` [01][09], `lin` [03][08], `linear-agent` [04]. `linear` is taken (schpet, cmpadden), and `juanbermudez/linear-agent-cli` is a near-duplicate name [06 Risks]. | Binary **`lin`**. Package and repo **`linear-agent-cli`** (working name; final name is open question Q1). `lin` collides only with a 7-star Rust repo [06 long tail], is short for agents to type, and is already the name the benchmark docs use [08 §7.1]. We never install a `linear` binary or alias. |
| 3 | **MCP tool count and connect cost**: 23→42→47→78 tools [05 §4.1]; 25–31 [03]; "23 to 42" [08] (stale); Composio's 47-tool *toolkit* [06] versus Composio's 78-tool *mirror of Linear's server* [05 §4.2]. Connect cost quoted as 13K, 12.8K, 17.3K or 18–30K. | These are different products and dates. The **78-tool Oct 2026 snapshot [05 §4.2] is the current best estimate**; the 47-tool figure is Composio's own toolkit, not Linear's server. **No figure is quoted publicly until we run `tools/list` + `count_tokens` ourselves** [05 §4.4]. The proposal's claims therefore rest on response shaping and round trips, not on schema size (§1.2). |
| 4 | **Stale competitor identities.** | We cite `linearis-oss/linearis` and `nesszer/linear-cli` (formerly Finesssee) [06]. linctl is Go [06]. `@solcreek/linear-cli` [03 §1.2] is added to the watch list: it is positioned as agent-first, but it is unreviewed. |
| 5 | **Headless login**: [06 idea 6] suggests a device-code flow, but [04 §2.1] verified Linear has none. | **No device flow.** Headless options are `--no-browser` with SSH port-forwarding, paste-back of the redirect URL, `LINEAR_API_KEY`, and a JSON-mode login that an agent can relay to its user (§3.1). We revisit this if Linear adds RFC 8628. |
| 6 | **SDK emphasis**: raw-first [01 §8][02 §5], "build on `@linear/sdk`" [03 §4], open question [07]. | **Raw GraphQL with codegen-typed documents and no runtime dependency on `@linear/sdk`** (§2.1). The agent mutations [03] are ordinary GraphQL operations and need nothing from the SDK. The SDK is used only as a benchmark baseline row and as a reference. |
| 7 | **Client credentials**: [03 §4] proposes a client-credentials agent mode; [04 §2.4] says never enable it on the shipped public app. | Both hold. **The shipped public app never has client credentials enabled.** v1 agent mode uses an **admin-approved `actor=app` PKCE install of our public app**. No secret is involved, and the install gets refresh tokens [03 §2.1]. Client credentials are a v2 feature and only for a *user-registered private app* whose secret stays in that user's CI (§3.6). |
| 8 | **Refresh window**: 30 days [04 §2.3] versus 25 days [05 §2]. | These are different authorization servers: `api.linear.app` (30-day rotating refresh, which applies to us) and `mcp.linear.app` (25 days, which applies only to the MCP baseline). We never use MCP-issued tokens [04 §2.8]. |
| 9 | **Default issue state on create**: Triage [docs] versus team default [changelog] [01 §1.4]. | The CLI never relies on the server default when the user passes `--state`. When `--state` is omitted, `issue create` prints the state the server actually assigned (`ENG-413 Todo https://…`), so the agent sees the outcome. M0 records the real behaviour in a contract test. |

---

## 1. Executive summary and positioning

### 1.1 Pitch

> **`lin` — the Linear CLI agents use well: one request per command, output you can treat as a contract, and published numbers behind every claim.**

### 1.2 Why this stands out

The space is crowded and the leader is strong. schpet/linear-cli has 1,082 stars and about 160k npm downloads a month. It is written in Rust and already ships OAuth PKCE, a keyring, an agent skill with SessionStart hooks, pre-write hooks, exit codes and a raw `api` command [06 schpet]. OAuth, a skill and "token-efficient" marketing are therefore **table stakes, not differentiators** [04 §3][06 TL;DR]. We compete on four things nobody combines:

| | schpet/linear-cli | Linearis | magi-linear-axi | Official MCP | **lin** |
|---|---|---|---|---|---|
| Auth | OAuth PKCE + keyring | API key, custom file | API key env | OAuth 2.1 / bearer | OAuth PKCE + API key, keychain, refresh lock (parity with schpet) |
| Field selection | not found [06] | JSON only | `--fields` | `fields` on `list_issues` [05 §4.3] | `--fields` on every read, **resolved server-side** in the query |
| Output contract | exit codes | input JSON Schemas | exit codes | text-wrapped JSON | **published JSON Schemas for output and errors, tested in CI** |
| Cost discipline | not published | not published | not published | 1 tool call may be many requests [05 §2] | **1 request per command, complexity budget enforced in CI, `--stats` receipts** |
| Evidence | none | self-reported | 8 tasks × 3, no artifacts [08 §1.1] | n/a | **pre-registered, state-graded benchmark with raw artifacts** (02-proposal) |
| Agent platform | skill + hooks | no | setup for 4 agents | consumer only | **Claude Code runs appear as native Linear agent sessions** (plan, thoughts, response, PR link) |
| Scope | 100+ commands, ~34 KB README | 114 operations | read-heavy | 78 tools | **~20 commands** |

**Honest framing.** Claude Code now defers MCP tool schemas by default [05 §7], and `list_issues` already accepts `fields` [05 §4.3]. The "13K tokens to connect" argument is mostly obsolete. Prior careful studies found frontier models perform about equally on either interface, with the CLI taking 2–3× more turns and running 20–40% slower [05 §8][08 §1.1]. Our design therefore attacks **turns and response size**, not schema size:
- name resolution happens inside the CLI, so the agent makes no lookup calls;
- composite commands (`issue start`, `issue update` with relations) replace several MCP calls;
- bulk updates go through `issueBatchUpdate`;
- the default output is compact text when piped.

We expect MCP to win some tasks, and the benchmark will show it.

### 1.3 Why Linear engineers would be impressed

1. **It respects their API.** Every query sets `first` on every connection. Each operation has a complexity budget checked in CI, and `--stats` shows the server's `X-Complexity` value [01 §2]. Our measured example is 1 request and ~733 points, against 152 requests and ~21.8k points for idiomatic SDK use [02 §3].
2. **It uses their toolchain.** GraphQL Code Generator runs against their published `schema.graphql`, the same pipeline that builds `@linear/sdk` [02 §2.1].
3. **It implements their agent model from the terminal side.** It follows the Agent Interaction Guidelines: an instant `thought`, a visible plan, a final `response` and a linked PR [03 §2.5].
4. **The craft shows.** Startup is about 6 ms [07 Table 2]. Binaries are signed and notarized. Tokens live in the keychain with a cross-process refresh lock. The binary never prompts.
5. **The benchmark is honest.** It includes MCP with tool search on, and it publishes the tasks MCP wins [08 §6].

---

## 2. Foundation

### 2.1 Decision: raw GraphQL, typed by codegen, over a ~100-line transport

- **Documents.** Each command has one hand-written `.graphql` document in `graphql/operations/`. It is compiled with GraphQL Code Generator (`typescript`, `typescript-operations`, `typed-document-node`, `documentMode: string`) against a **vendored, pinned** `schema.graphql` [02 §4, §5]. gql.tada is rejected because its performance on a 1.6 MB schema is unproven [02 §6 Q4].
- **No runtime `@linear/sdk`.** The model layer is N+1 and over-fetches: 152 requests and ~362 KB versus 1 request and ~16 KB for the same data [02 TL;DR]. Its error classes also misreport transport failures as `Unknown` [02 §2.6]. We generate input types ourselves, so we avoid the SDK's 5.5 MB `.d.mts` files.
- **Transport** (`core/http.ts`):
  - plain `fetch` to `https://api.linear.app/graphql`;
  - a bare `Authorization: <key>` header for API keys, `Bearer` for OAuth [01 §1.2];
  - `User-Agent: lin/<ver>`;
  - `AbortSignal.timeout` (default 15 s, `--timeout`);
  - parsing of `X-Complexity`, `X-RateLimit-*` and `x-request-id` on every response [01 §1.1, §2.6];
  - our own error classifier, which inspects `errors[]` even on HTTP 200 [01 §7].
- **Round trips.** Operation batching is disabled server-side [01 §6], so we combine work with **aliases inside one document**. For example, `issue update` plus `issueRelationCreate` go in a single mutation request.
- **Field selection without dynamic GraphQL.** Each read document is the command's *maximum* shape, with optional groups guarded by `@include(if: $withLabels)` and similar. `--fields` sets those variables. Documents stay static, typed and CI-validated, and the server resolves only what was asked for. **[spike]**: does Linear's complexity counter skip excluded fields? If not, the fallback is to precompile a few shape variants per command.

### 2.2 Rate limits: request and complexity budgets

The quotas are 2,500 requests/h and 3M points/h for API keys, 5,000 requests/h and 2M points/h for OAuth, and 10k points per query [01 §2]. The OAuth break-even is **400 points per request**: above that, the complexity quota runs out before the request quota. That gives us two CI rules:

- **Default-shape budget:** every command's default query must be ≤ 400 estimated points.
- **Hard ceiling:** no shape the CLI can generate may exceed 2,500 points (25% of the per-query cap). This includes `--limit 250` with all fields.

The estimator implements the documented formula and reproduces Linear's worked examples of 2, 66 and 14 points [02 §3.2]. It runs over every document at build time. CI also compares estimates with real `X-Complexity` values from the smoke suite.

Behaviour on limits:
- **429 / `RATELIMITED`:** honour `Retry-After` with jitter if the total wait is ≤ 10 s (`LIN_MAX_WAIT`). Otherwise exit `5` with `retry_after_s`. The CLI never sleeps silently for minutes [09 Safety].
- **Search** (`searchIssues`, 30 requests/min [01 §2.4]) has its own error code, `search_rate_limited`, and a 60-second local memo of identical queries.
- The last-seen quota state is persisted in the cache dir, so `lin auth status` can show it without spending quota. The `rateLimitStatus` query itself consumes quota [01 §2.8].

### 2.3 Pagination and complexity-aware page sizes

- `--limit` defaults to **25** and is capped at 250 per page [01 §3.1][09 Output].
- Nested connections are always bounded: `labels(first: 10)`, `children(first: 25)`, `comments(first: N)` [01 §2.5].
- For `--limit > page`, or `--all` (capped at 1,000 rows), the page size is `min(limit, 250, floor(2500 / est_cost_per_node))`, computed from the static estimate. `orderBy: updatedAt` keeps cursors stable [01 §2.9].
- Truncated output always says how to continue: `(25 of 143; narrow with --state/--team or continue with --after <cursor>)` [09 Output].

### 2.4 Retries and idempotency

- **Queries:** up to 2 retries on network errors, 5xx and `lock timeout`, with exponential backoff (200 ms × 2ⁿ plus jitter).
- **Updates** use set semantics, so retries are safe.
- **Creates** (issue, comment) send a **client-generated UUID `id`**, which makes a retry idempotent: an "already exists" error resolves to fetching that entity. **[spike]**: confirm `IssueCreateInput.id` and `CommentCreateInput.id` in the SDL. `agentActivityCreate` already accepts `id` [03 §2.3]. If the field is absent, creates are retried only when the connection failed before the request was sent.
- Relation creates are never retried blindly.

### 2.5 Real-time (`watch`)

**Not in v1.** Subscriptions over `graphql-transport-ws` are live [01 §5.2], but the auth handshake, connection limits and complexity cost are undocumented. v2 adds `--follow` on `agent log` and `issue list` via subscriptions, with a fallback to polling `updatedAt` every ≥ 30 s [01 §5.2]. Webhooks and daemons are out entirely: they need public HTTPS, and Cyrus and Workbench already cover that ground [03 §4].

### 2.6 Agent platform usage

- **User identity** (personal key or OAuth) can read sessions with `agentSession` and `agentActivities`, and can delegate via `issueUpdate(delegateId)` [03 §4].
- **App identity** is required to create sessions and publish activities; personal API keys are rejected [01 §1.2][03 §2.1]. v1 gets this token from an `actor=app` PKCE install of our public app, done by an admin (§3.6). Activities then come from the app user and use the app user's **separate 5,000 requests/h bucket** [03 §2.6], so emitting activities does not spend the human's quota.
- **[spike]**, the gate for the whole agent milestone (§8): does `agentSessionCreateOnIssue` work without a configured webhook URL, and what status does a proactively created session start in [03 §5 Q2–3]?

---

## 3. Authentication design

### 3.1 Flows

1. **`lin auth login` (default):** browser OAuth, Authorization Code + PKCE S256, public client, no secret [04 §2.1, §4]. Steps:
   - bind `127.0.0.1` on the first free registered port;
   - generate the verifier and a ≥128-bit `state`;
   - open the browser with `prompt=consent` so the workspace chooser appears [04 §2.6];
   - accept only `GET /callback` and compare `state` in constant time;
   - time out after 5 minutes;
   - exchange the code, then query `viewer` and `organization` to name the profile.
2. **`lin auth login --with-token`:** reads an API key (or an OAuth bearer) from **stdin** and validates it with `viewer`. There is no `--api-key <value>` flag, because flags leak into shell history and `ps` [04 §6].
3. **Headless:**
   - `--no-browser` prints the URL to stderr and waits on the port (works with `ssh -L`);
   - if no callback arrives, the user can paste back the redirect URL [04 §4];
   - with `--json`, the CLI emits `{"verification_url":…,"waiting_on":"127.0.0.1:47801"}` so an agent can relay the URL to its human [04 §7.2];
   - without a TTY or a browser, it fails fast with exit `4` and a hint to use `LINEAR_API_KEY`.
4. **App identity (agent mode):** `lin auth login --actor app` (admin only) creates a separate profile named `<org>:app` (§3.6).

### 3.2 Credential precedence

Highest first [04 §6]:
1. `LINEAR_API_KEY`
2. `LINEAR_ACCESS_TOKEN`
3. `--profile`
4. `LIN_PROFILE`
5. a repo pin in `.lin.toml` (`profile = "acme"`; secrets are rejected in this file)
6. the default profile

Rules:
- **Strict:** if the selected profile is missing or expired, the command fails. It never falls back to another workspace's credentials.
- Setting an env credential *and* passing `--profile` is an error, not silent shadowing [04 §8, flyctl lessons].
- Env credentials are never persisted, and `logout` never revokes them.

### 3.3 Registered OAuth app

| Field | Value |
|---|---|
| Name / distribution | "lin CLI", `public` [04 §10 Q10] |
| Client credentials | **Disabled, permanently.** The client secret is never used or shipped [04 §2.4] |
| Redirect URIs | `http://127.0.0.1:47801/callback`, `:47802`, `:47803`, plus `localhost` twins: 6 of the 32 allowed [04 §2.5]. These ports avoid schpet's 47653. Exact port matching is assumed until M0 proves otherwise [04 §2.5] |
| Default scopes | `read,write`. `--scopes read` or `read,issues:create,comments:create` narrows them. **Never `admin`** [04 §2.2] |
| Actor | `user` by default. `--actor app` for agent profiles, which cannot request `admin` [04 §2.4] |
| Override | `LINEAR_OAUTH_CLIENT_ID` for orgs that prefer their own app [04 §3, option D] |

### 3.4 Token storage

- **Interface.** A `SecretStore` interface with one keychain item per profile: service `lin`, account `<org-id>[:app]`. The value is a single JSON blob holding the access token, refresh token and expiry, so they stay consistent [04 §5.3].
- **macOS v1 backend: `/usr/bin/security -i`, with the command fed on stdin, never argv** [04 §5.2]. We chose this over `Bun.secrets` deliberately.
  - Items bound to an ad-hoc-signed binary can trigger an "allow access" dialog after every upgrade [04 §5.1].
  - A modal dialog inside an agent's Bash call is a hang, which breaks the no-prompt guarantee.
  - The `security` path is proven by schpet and go-keyring.
  - The weaker per-binary ACL is acceptable under the threat model: same-user malware can read the item anyway [04 §9].
  - `Bun.secrets` on Developer ID-signed builds is re-evaluated after the M0 upgrade test.
- **Linux:** `Bun.secrets` (libsecret), falling back to `secret-tool`. Linux compiled-binary behaviour is a **[spike]**. With no Secret Service running, the CLI errors and recommends `LINEAR_API_KEY` or `--insecure-storage`.
- **File fallback is opt-in only** (`--insecure-storage`):
  - mode `0600`, set at `open()`;
  - atomic rename on write;
  - refuse to read the file if its permissions are wider than 0600.
- There is **no silent plaintext fallback**, unlike gh [04 §8].

### 3.5 Refresh and cross-process locking

Access tokens last 24 h. Refresh tokens rotate and last 30 days, and parallel agents will race [04 §2.3]. The algorithm [04 §4]:

- **Fast path:** if the token has more than 5 minutes left, use it with no lock.
- **Slow path:**
  1. Take an `O_EXCL` lockfile `~/.config/lin/locks/<profile>.lock` holding the PID and a timestamp (stale after 30 s).
  2. Re-read the keychain item. If another process already rotated the token, adopt the new pair.
  3. Otherwise refresh, **persist the new pair before using it**, then unlock.
- **Lost response:** retry with the same refresh token (allowed within 30 minutes [04 §2.3]).
- **`invalid_grant`:** mark the profile as needing re-login and exit `4` with the hint `lin auth login --profile acme`.
- **401 on a fresh token:** at most one forced refresh per process.

Test: 20 parallel processes against a mock token server that rotates on every refresh.

### 3.6 Profiles, multiple workspaces and agent identity

- Profiles are **keyed by org `id` and displayed by `urlKey`** [04 §10 Q12]. `auth switch` changes only the default.
- An app profile `<org>:app` sits beside the user profile. `lin agent …` commands select it automatically and fail with exit `4` and a clear hint if it is absent.
- **v1 app scopes are `read,write` only, without `app:assignable` or `app:mentionable`.** Otherwise humans could delegate issues to "lin", and nobody would answer those sessions, because a local CLI has no webhook receiver [03 §4(d)].
- **v2:** a client-credentials bot for CI via `LINEAR_CLIENT_ID`/`LINEAR_CLIENT_SECRET` on a *user-registered private app*. The token is cached per job, because of the 1,000-token cap per app per workspace [04 §7.3].

### 3.7 `auth` command UX

```
lin auth login [--profile <name>] [--scopes <list>] [--actor user|app] [--no-browser] [--with-token] [--insecure-storage] [--json]
lin auth status [--profile <name>|--all] [--offline] [--json]   # source, workspace, user, type, scopes, expiry, storage, last-seen quota
lin auth switch <profile>
lin auth logout [--profile <name>|--all] [--local-only]          # OAuth: revoke refresh + access server-side, then delete
```

**`auth token` is deliberately omitted from v1.** It is the easiest way for an agent to exfiltrate a token, and `lin api` covers scripting [04 §7.2, §10 Q11].

### 3.8 Security checklist

Adopted from [04 §9], with these additions:
- tokens are attached only to `https://api.linear.app`, or to a loopback `LIN_API_URL` used for replay tests;
- the token endpoint never follows redirects, response sizes are capped, and bodies are never logged;
- redaction covers `Authorization` headers, `lin_api_*` strings and stored values in `--debug` and crash output;
- a shipped Claude Code permission recipe (`lin skill print --permissions`) allows reads, prompts on mutations, and denies `security find-generic-password` [04 §7.2];
- `--read-only` / `LIN_READONLY=1`, or `read_only = true` per profile, refuses mutations on the client side, including `mutation` operations sent through `lin api`;
- admin gates are diagnosed with specific messages, e.g. code `approval_required` for third-party app approval [04 §2.7].

### 3.9 Open auth risks

- **Exact-match redirect ports.** If all three ports are busy, login fails with a clear message and suggests `--no-browser` with paste-back.
- **Keychain prompts after upgrade.** Neutralised on macOS by the `security` backend; still a risk on Linux and with future `Bun.secrets` builds.
- **30-day idle expiry** is documented.
- **Concurrent-refresh semantics** are undocumented [04 §10 Q2]. The lock assumes the worst case.
- **Third-party app approval** may block members [04 §2.7]. The API-key path is the escape hatch.

---

## 4. Runtime, language, framework, distribution

### 4.1 Decision

**TypeScript, compiled with `bun build --compile --minify --bytecode`, and written to stay portable to Node.** The framework is **`@stricli/core`**.

Measured on an Apple M4 [07]:

| Option | Startup, fetch + JSON print | With SDK-sized import | Binary |
|---|---|---|---|
| Bun compile `--bytecode` | 5.0–5.6 ms | **6.5 ms** | 89 MB |
| Node (bundle) | 39.6–49.8 ms | 40.3 ms | needs Node |
| Go / Rust | 3.5 / 2.0 ms | n/a | 6.4 / 1.8 MB |

- A real API call takes 130–260 ms on every runtime [07 Table 3], so the runtime is a craft and latency-benchmark issue, not a throughput one.
- TypeScript keeps Linear's language and codegen toolchain, and Linear engineers can read it [07 Fit]. Rust would also make us look like schpet.
- Stricli has zero dependencies, typed function commands, lazy per-command loaders and plain help when piped, at 10.9 ms compiled without bytecode [07 Frameworks].
- `incur` is studied and cited but not depended on [07 Frameworks].
- Avoid top-level await in the entry point, because `--bytecode` failed on it [07 Recommendation].

**Accepted costs:**
- 89 MB binary (compressed tarball expected around 30–35 MB, unmeasured);
- a one-time ~0.75 s scan on the first run of each new version;
- JIT entitlements in the signing setup.

### 4.2 Repo layout

```
src/
  main.ts                 # stricli app, lazy command loaders
  commands/{issue,team,user,project,auth,agent,api,usage,skill,schema}/…
  core/                   # http, errors+exit codes, ratelimit, retry, paginate, complexity
  auth/                   # oauth-pkce, secret-store/{macos-security,bun-secrets,file}, lock, resolve
  resolve/                # issue refs, names→ids, git branch
  cache/                  # per-profile metadata cache
  output/                 # text renderer, json/ndjson, field registry, json-schema emitter
  agent/                  # session store, hook adapters
graphql/
  schema/linear.graphql   # vendored + SHA recorded
  operations/*.graphql
  generated/              # codegen output (committed)
skill/                    # SKILL.md + usage templates (rendered into binary)
schemas/                  # published JSON Schemas (output, error, stats)
test/{unit,contract,replay,golden,smoke,e2e}
scripts/                  # complexity-report, schema-drift, size/startup gates
bench/                    # owned by 02-benchmark-proposal
```

### 4.3 Build and release pipeline

- **PR CI:** typecheck, lint, unit tests, contract tests, replay tests, golden tests, an e2e test on the compiled binary, and a performance gate (`lin --version` p50 < 15 ms and `--help` < 20 ms on macOS arm64).
- **Weekly drift job:** validate our documents against upstream `schema.graphql` and open a PR with a codegen diff [01 §1.4]. Linearis broke on exactly this [06 Linearis #313].
- **Release on tag:**
  - cross-compile darwin-arm64/x64 and linux-x64/arm64 (glibc and musl) [07 Distribution];
  - on a macOS runner, sign with Developer ID (hardened runtime plus JIT entitlements) and notarize with `notarytool` [07 Signing];
  - publish tarballs, SHA256 files and GitHub build-provenance attestations;
  - update the Homebrew tap formula;
  - publish npm per-platform `optionalDependencies` packages with provenance;
  - publish a curl installer.
- **Windows is out of v1.**
- Docs tell agents to install the binary, **never to run it through `npx`**, which adds ~135 ms per call [07 Per-call overhead].
- **[spike]** Notarizing a Bun binary from CI [07 Q1]. Fallback: ship only via brew, curl and npm, none of which set the quarantine flag, with ad-hoc signing [07 Signing].

---

## 5. Command surface (v1)

### 5.1 Principles

- Zero prompts, ever. Missing input is a usage error (exit `2`) that names the missing flag [09 Input].
- Flags beat positionals, except for the one primary argument.
- `-` reads stdin (`--description -`, `--body -`).
- Mutations print only what the agent needs next.
- Every command's `--help` fits in 40 lines and leads with examples. A CI test enforces this [09 Discoverability].

### 5.2 v1 commands (20)

Stable command IDs, used by the benchmark and the trace output, are in brackets.

```
lin issue list   [--assignee me|<user>] [--state <name|type|open|closed>] [--team <key>] [--label <name>]…
                 [--project <name>] [--cycle current|next|<n>] [--priority urgent|high|medium|low|none]
                 [--parent <ref>] [--updated-since -P7D|<date>] [--limit 25] [--after <cursor>] [--all]   [issue.list]
lin issue view   <ref> [--comments [N]] [--no-description]                                            [issue.view]
lin issue search <term> [--team <key>] [--state …] [--include-comments] [--limit 10]                  [issue.search]
lin issue create --team <key> --title <t> [--description <md>|-] [--assignee] [--state] [--priority]
                 [--label <name>]… [--project] [--cycle] [--parent <ref>] [--estimate] [--due <date>]
                 [--blocks <ref>]… [--blocked-by <ref>]… [--related-to <ref>]…                       [issue.create]
lin issue update <ref>… [same field flags] [--add-label] [--remove-label] [--delegate <agent>]
                 [--blocks|--blocked-by|--related-to|--duplicate-of <ref>]                           [issue.update]
lin issue comment <ref> --body <md>|- [--reply-to <comment-id>]                                       [issue.comment]
lin issue start  <ref> [--checkout]      # assign me + first "started" state (lowest position) + print branch [issue.start]
lin team list | lin team view <key>      # view: states, labels (team + workspace), current/next cycle  [team.list|team.view]
lin user list [--query <text>]                                                                       [user.list]
lin project list [--team <key>] [--state started|planned|…]                                          [project.list]
lin api <query|-> [--var k=v]…           # raw GraphQL passthrough; honours --read-only               [api]
lin auth login|status|switch|logout      (§3.7)                                                      [auth.*]
lin agent start <ref> [--plan "step; step"]   # app identity: create session, bind to this worktree  [agent.start]
lin agent emit thought|action|response|error|ask <text|-> [--ephemeral] [--param <p>] [--result <r>] [agent.emit]
lin agent plan <step>… [--done <i>]… | lin agent link <url>                                           [agent.plan|agent.link]
lin agent log <ref|session> [--limit 20]  # user identity OK: read any agent's session on an issue     [agent.log]
lin agent hooks install --claude-code [--project|--global]                                           [agent.hooks]
lin usage [issue|agent|auth]             # primer ≤300 tokens; topic ≤500                             [usage]
lin skill install [--claude|--codex|--opencode] [--project|--global] | lin skill print [--agents-md|--permissions] [skill.*]
lin schema [<command-id>]                # JSON Schema for outputs, errors, stats                     [schema]
```

**Global flags:**

| Flag | Meaning |
|---|---|
| `--json` | Machine output |
| `--fields <a,b>` | Select fields (text and JSON) |
| `--profile` | Choose a profile |
| `--stats` | Print request/complexity counters to stderr (§7.5) |
| `--fresh` | Bypass the metadata cache |
| `--dry-run` | Mutations: print the resolved operation and variables without sending them |
| `--read-only` | Refuse mutations |
| `--timeout` | Per-request timeout |
| `--no-color` | Disable color (`NO_COLOR` is also honoured) |
| `--debug` | Redacted request log on stderr, including `x-request-id` |

How the command set saves turns:
- Multiple refs in `issue update` go through **`issueBatchUpdate`** (≤50 issues, one transaction, UUIDs resolved first) [01 §4, §6].
- Relation flags are aliased into the same mutation request.
- `issue start` replaces three MCP calls: assign, transition, and fetch the branch name.
- There are no destructive commands in v1, so no `--yes` is needed. Cancelling is `--state canceled`.

### 5.3 ID and name resolution

- **Issue refs:**
  - `ENG-123`, case-insensitive;
  - UUIDs;
  - URLs `https://linear.app/<ws>/issue/ENG-123/<slug>`. If `<ws>` differs from the profile's `urlKey`, the CLI errors instead of guessing;
  - **`@branch`**, which resolves the current git branch: a local regex against cached team keys first, then `issueVcsBranchSearch` [01 §3.5].

  An omitted ref never defaults to the branch. Implicit targets risk writing to the wrong issue.
- **Names:**
  - teams by key or name;
  - states by name, by `type` (`started`, `backlog`, …), or by the meta values `open`/`closed` [01 §3.2];
  - labels within team plus workspace scope; group labels are rejected [01 §4];
  - users by `me`, email, display name or name;
  - projects by name, slug or URL;
  - cycles by `current`, `next` or number.
- **Matching:** case-insensitive and exact-then-prefix. Ambiguity is exit `2` with code `ambiguous`, and the candidates are listed, e.g. the two "Alex"es [08 §4.3]. Unknown names get a "did you mean" suggestion, which is never auto-applied [09 Errors].
- **Storage:** identifiers change when issues move teams, so anything stored (session bindings, cache) uses UUIDs [01 §3.5].

### 5.4 Output: defaults, TTY versus non-TTY

The non-TTY case *is* the agent case [09 Output]. Both modes print the same compact lines. TTY mode adds color, relative dates and title truncation to the terminal width. Non-TTY mode has no escape codes, uses absolute dates, prints full titles, and never uses a pager or spinner.

```
$ lin issue list --assignee me --state open          # piped (agent)
ENG-412  In Progress  Urgent  Fix login redirect loop        2026-12-10
ENG-398  Todo         High    Rate-limit retry in sync job   2026-12-09
ENG-377  In Review    -       Upgrade @linear/sdk            2026-12-07
(3 of 3)

$ lin issue list --assignee me --state open          # TTY: same columns, state colored, "2d ago", width-truncated

$ lin issue view ENG-412
ENG-412  Fix login redirect loop
state: In Progress (started)  priority: Urgent  assignee: Jane Doe  team: ENG
project: Auth v2  cycle: 42  labels: bug, auth  parent: ENG-400
branch: jane/eng-412-fix-login-redirect-loop
url: https://linear.app/acme/issue/ENG-412   updated: 2026-12-10   comments: 3 (--comments)

<description markdown>

$ lin issue create --team ENG --title "Retry 429s" --label bug
ENG-413  Todo  https://linear.app/acme/issue/ENG-413
```

Rules for every line:
- the identifier comes first, so `cut` and `awk` work;
- empty fields render as `-` or are dropped;
- no UUIDs, unless asked for with `--fields uuid` [09 Checklist].

### 5.5 `--json`, field selection, NDJSON

- `--json` emits the command's **default field set**. Lists are NDJSON (one object per line, safe with `head`); single entities are one object.
- `--fields key,title,state` selects fields, and the selection maps to `@include` variables in the query (§2.1). An unknown field is exit `2`, and the error lists the valid fields. This is a deliberate departure from gh, where `--json` without a field list prints the field list: that costs agents a turn [09 Output].
- `lin schema issue.list` prints every field with its type.
- **stdout carries only data.** In JSON mode, truncation and paging information goes to stderr as one line: `{"meta":{"returned":25,"total":143,"next":"--after c2Vh…"}}`.
- **Field vocabulary:** flat, Linear-native names. `key` (ENG-123), `uuid`, `title`, `state`, `stateType`, `priority` (0–4) with `priorityLabel`, `assignee`, `team` (key), `labels` (array of names), `project`, `cycle`, `estimate`, `dueDate`, `parent`, `url`, `branchName`, `description`, `createdAt`, `updatedAt`. Timestamps are ISO-8601 UTC to the second.

```
$ lin issue list --assignee me --json --fields key,state,priority
{"key":"ENG-412","state":"In Progress","priority":1}
{"key":"ENG-398","state":"Todo","priority":2}
```

### 5.6 Exit codes and error format

| Exit | Meaning | Example `code` values | Retryable |
|---|---|---|---|
| 0 | Success | — | — |
| 1 | Internal or unexpected | `internal` | no |
| 2 | Usage or input (client-side) | `usage`, `unknown_field`, `unknown_state`, `unknown_label`, `unknown_user`, `ambiguous`, `invalid_ref` | no |
| 3 | Entity not found | `not_found` | no |
| 4 | Auth or permission | `auth_required`, `auth_expired`, `forbidden`, `approval_required`, `read_only_mode` | no |
| 5 | Rate-limited | `rate_limited`, `search_rate_limited` (+`retry_after_s`) | yes |
| 6 | Rejected by API (validation or conflict) | `invalid_input`, `conflict` | no |
| 7 | Network, timeout or 5xx | `network`, `timeout`, `server_error` | yes |
| 8 | Partial success (batch or composite) | `partial_failure` (+per-item results) | inspect |
| 130 | Interrupted | — | — |

Errors always go to stderr. The text form leads with a stable first line:

```
error[unknown_state]: unknown state "Doing" for team ENG
  valid: Backlog, Todo, In Progress, In Review, Done, Canceled
  did you mean: In Progress
  try: lin issue update ENG-412 --state "In Progress"
```

With `--json`, errors use the same envelope as the published schema:
`{"error":{"code":"unknown_state","exit":2,"message":"…","hint":"lin issue update ENG-412 --state \"In Progress\"","candidates":["In Progress"],"retryable":false,"requestId":null}}`.

The message prefers Linear's `userPresentableMessage` when one is present [01 §7].

### 5.7 Agent primer and skill

- **`lin usage`** is ≤300 tokens; each topic is ≤500 [09 Discoverability][06 Linearis]. It covers the ten most common commands, ref forms, `--json`/`--fields`, exit codes, and "never use npx". It is rendered from the same source as the skill, so the two cannot drift.
- **`lin skill install`:**
  - Claude Code: writes `SKILL.md` to `.claude/skills/lin/` (project) or `~/.claude/skills/lin/` (global);
  - Codex and OpenCode: writes an `AGENTS.md` snippet [09 Distribution];
  - both are version-stamped [06 schpet `skill show`].
- **One small skill, not 38** [06 idea 8].
- Skill auto-triggering is unreliable [09 Docs], so the README also tells users to add one line to `CLAUDE.md`/`AGENTS.md`.

### 5.8 Agent session mode (v1, gated by spike)

1. `lin agent start ENG-123` creates the session with `agentSessionCreateOnIssue`, immediately emits a `thought` (Linear marks a session unresponsive if nothing arrives within 10 s [03 §2.2]), and stores the session UUID in `~/.local/state/lin/sessions/<worktree-hash>`. This makes parallel agents in different worktrees work without extra setup [06 idea 4].
2. **`lin agent hooks install --claude-code`** wires Claude Code hooks:
   - SessionStart → `start`, when the branch resolves to an issue;
   - TodoWrite → `agentSessionUpdate(plan)`. Claude Code's todo list *becomes* the Linear plan;
   - PostToolUse → an ephemeral `action` (tool name and file path only; throttled to ≤1 every 5 s);
   - Stop → a `response` built from the last assistant message, plus the PR URL in `externalUrls` [03 §2.2–2.3].

   Hook payload fields are a **[spike]**. Command contents and file bodies are never sent.
3. **AIG compliance** [03 §2.5]: activities disclose that an agent is acting, every turn ends with a `response` or `error`, and a 30-minute idle period leaves the session `stale`, which is recoverable.

If the M0 spike fails, for example because a webhook URL is required, v1 ships only `agent log` and `--delegate`. Session emission moves to v1.1 with a user-registered private app.

### 5.9 Explicitly OUT of v1

- Project, document, initiative, cycle and milestone **writes**; project updates
- Attachments and file upload; `issue link <url>`
- Inbox and notifications
- Customers, releases, diffs and templates
- Issue delete and archive
- `watch` / `--follow` and subscriptions
- Webhook daemon or Linear→local bridge
- TUI and any interactive prompt
- PR creation and jj
- Windows; shell completions
- `auth token`
- Client-credentials bot
- DPoP
- Offline issue snapshot / `sync`
- Natural-language filters (`issueFilterSuggestion`)
- MCP server mode, plugins, telemetry
- Codex/OpenCode **hooks** (their skills are in v1)

### 5.10 v2 roadmap (ordered)

1. `--follow` via subscriptions, with a polling fallback.
2. `lin inbox` (`inboxNotifications`) [01 §4].
3. `issue link <url>`, which is idempotent per URL [01 §4], plus PR body helper.
4. Codex and OpenCode session hooks.
5. Client-credentials CI bot identity.
6. zsh/fish/bash completions.
7. Project and document `view`/`list`.
8. Inspectable offline metadata snapshot with `fetchedAt` provenance [06 idea 5].
9. Windows.
10. DPoP-bound tokens, if Linear documents them [04 §9].

---

## 6. Output contract and versioning guarantees

- **The contract covers:**
  - command IDs and flag names;
  - JSON field names, types and nullability;
  - NDJSON framing, and the meta line on stderr;
  - error `code` values and the error envelope;
  - exit codes;
  - the `--stats` and trace schemas.

  All of these are published as JSON Schema under `schemas/v1/` and printed by `lin schema`.
- **Semver.**
  - Minor releases may *add* commands, flags, fields and error codes.
  - Removing or renaming anything is a major release, preceded by at least one minor release that prints a stderr deprecation warning (`warning[deprecated]: …`).
  - `lin --version --json` reports `{version, outputSchema: 1, graphqlSchemaSha, buildSha}`.
- **Text output is "stable shape, not contract".** The first column is always the identifier and the line order is stable. Columns may gain fields. Scripts should use `--json` [09 Discoverability].
- **Upstream drift.** If Linear removes a field we depend on, the weekly drift job catches it [01 §1.4]. At runtime, a `GRAPHQL_VALIDATION_FAILED` becomes exit `6`, code `schema_drift`, with an upgrade hint, never a crash.

---

## 7. Architecture

### 7.1 Modules and data flow

```
argv → stricli (lazy loader) → command fn
  → resolve (refs, names) ──cache hit──┐
         └─miss→ core/http (metadata query) → cache write
  → build variables (+ @include flags from --fields)
  → core/http: auth header ← auth/resolve ← secret-store (+ refresh lock)
               retry/ratelimit → fetch api.linear.app → classify errors
  → output: project fields → text | json | ndjson → stdout
  → stats/trace → stderr | LIN_TRACE_FILE
```

Commands are pure functions over a context that holds `http`, `cache`, `out`, `clock` and `env`. This keeps them unit-testable with a fake transport [07 Stricli].

### 7.2 Caching

- **Location:** `~/.cache/lin/<org-id>/meta.json`, one per profile.
- **Contents:** `viewer`, organization, teams (key, name, id), per-team workflow states and labels (plus workspace labels), users seen, active projects, and current/next cycles.
- **TTL:** 24 h for teams, states and labels; 1 h for cycles and projects.
- **Fetching:** lazy and per team, so we never load a giant workspace bootstrap.
- **Misses:** a name miss triggers **one** refetch, then an error. A server rejection that suggests stale metadata, such as a state that is not in the team, invalidates the entry [01 §6.7].
- `--fresh` and `LIN_NO_CACHE=1` bypass the cache. Issues themselves are never cached in v1.
- This is how a typical `issue create --state … --label … --assignee …` costs **one request when the cache is warm**.

### 7.3 Config files

- `~/.config/lin/config.toml`: `default_profile` and `[profiles.<name>]` with org id, urlKey, email, auth type, scopes, storage backend and `read_only`.
- `.lin.toml` in a repo: a profile pin and a default team. Secrets in this file are rejected.
- `LIN_CONFIG_DIR` and `XDG_*` are honoured, so harnesses can run with a clean HOME [08 §7.1].

### 7.4 Telemetry

**None.** Nothing leaves the machine except calls to Linear. `--stats` and `LIN_TRACE_FILE` are local and opt-in.

### 7.5 Benchmark interface points

These are what `02-benchmark-proposal.md` can rely on.

1. **Frozen command set.** The command IDs in §5.2 are frozen at the end of M3 ("benchmark contract v0"). This lets the task suite be written, and its held-out half frozen, *before* final tuning [08 §4.3].
2. **`LIN_TRACE_FILE=<path>`** appends one NDJSON record per invocation **without touching stdout or stderr**, so the agent's context is unchanged. Each record contains:
   - `cmd` ID, redacted argv, exit code and error code;
   - `requests`;
   - `complexity` (server `X-Complexity` sum, plus our estimate);
   - bytes sent, received and written to stdout;
   - startup, network and total milliseconds;
   - cache hits and misses, retries, 429s, `requestIds`;
   - last-seen quota;
   - binary SHA, CLI version and GraphQL schema SHA.
3. **`--stats` / `LIN_STATS=1`** prints the same record to stderr, for humans and micro-benchmarks.
4. **Determinism.** Non-TTY output uses no relative times, no terminal-width wrapping and no color, so output size depends only on the data.
5. **Controllable cache.** `LIN_NO_CACHE=1`, or a pre-warmed cache dir, lets cold and warm cache be treated as an explicit factor.
6. **Credential isolation.** `LINEAR_API_KEY` takes precedence and needs no keychain. `LIN_CONFIG_DIR` points at an empty directory per arm [08 §2.2].
7. **Measurable discovery.** `lin usage` and `lin skill print` output is fixed for each version. `--help` stays within its line budget for the help-only arm (A2) [08 §2.2].
8. **Replay.** `LIN_API_URL` may point at loopback with an API key only, for the LLM-free micro-benchmarks [08 §8].
9. **The error taxonomy maps to benchmark failure classes:** not found, ambiguity, validation, permission (with `--read-only` and read-only keys) [08 §4.3].
10. **`--dry-run`** prints the exact operation and variables, so graders can unit-test intent.

### 7.6 Testing strategy

| Layer | What it checks |
|---|---|
| Unit | ref parsing (keys, URLs, `@branch`), name matching and ambiguity, complexity estimator (golden: 2/66/14 [02 §3.2]), error classifier (fixtures of real `errors[]` shapes [01 §7]), field projection |
| Contract | every `.graphql` document validates against the vendored SDL; complexity ≤ budget at default and maximum shape; no `@deprecated` fields; every `--json` output validates against `schemas/v1`; help ≤40 lines; `usage` ≤300 tokens (counted with a tokenizer in CI) |
| Replay | an HTTP record/replay layer; cassettes recorded against the sandbox workspace with redaction, then replayed offline in CI |
| Golden | text output for TTY and non-TTY per command |
| Auth | mock OAuth server: PKCE, state mismatch, denied consent, port fallback, `invalid_grant`, a 20-process refresh race; keychain backends on macOS and Linux runners |
| e2e | the compiled binary: startup gates, exit codes, NDJSON framing, `--read-only` enforcement |
| Live smoke | nightly and pre-release in a **dedicated sandbox workspace** (shared with the benchmark): create → update → relate → comment → batch → session emit → cleanup; asserts real `X-Complexity` values against estimates; records the default-state behaviour (§0 #9) |

---

## 8. Milestones

Effort is in focused engineer-days.

| M | Scope | Effort | Exit criterion |
|---|---|---|---|
| **M0 Spikes** | Register the OAuth app: test exact ports, `127.0.0.1` vs `localhost`, the approval gate. Authenticated probes: rate-limit and `X-Complexity` headers, `@include` complexity accounting, `IssueCreateInput.id`, not-found/forbidden error codes, `team(id:)` with a key. **Agent:** `actor=app` install, session creation without a webhook, initial status. Keychain behaviour across upgrades (macOS, Linux). Bun notarization from CI. | 4 | A written spike report; each **[spike]** marker resolved, or its fallback chosen |
| **M1 Foundation** | Transport, codegen, error classifier and exit codes, output layer (text/json/ndjson/fields), config, API-key auth, `issue list/view`, `api`, `--stats`/trace, contract tests, complexity CI | 6 | `issue list` costs 1 request and ≤400 points, verified live |
| **M2 Auth** | PKCE login, headless modes, secret stores, refresh lock, profiles, `status/switch/logout` | 5 | 20-process refresh race passes; no keychain prompt after an upgrade |
| **M3 Issue workflow** | Resolution and cache, `create/update/comment/search/start`, batch, relations, `team/user/project`, `--dry-run`, `--read-only` | 7 | **Benchmark contract v0 frozen** |
| **M4 Agent surface** | `usage`, `skill`, `schema`, `agent start/emit/plan/link/log`, Claude Code hooks | 5 | A Claude Code run shows a live Linear session with plan and response |
| **M5 Release** | Signing and notarization, brew/curl/npm, docs, permission recipe, performance gates, smoke suite | 4 | `brew install` → `lin auth login` → first agent task in under 2 minutes |

Total: **about 31 days (6–7 weeks)**, plus the parallel benchmark work.

**Demo to Linear (8 minutes):**
1. Install and browser login, then `lin issue list` piped into Claude Code.
2. **Live session:** Claude Code picks up `ENG-123` via `@branch`. The Linear UI shows an agent session with the TodoWrite-derived plan, thoughts, a final response and the PR link.
3. **Receipts:** `--stats` on the same query, 1 request and ~185 points, against the idiomatic SDK at 152 requests and ~21.8k points [02 §3].
4. **Benchmark chart** with confidence intervals, including where MCP wins.
5. `lin schema` and the error envelope, then a quick read of a `.graphql` operation and its codegen types.

---

## 9. Risks and open questions requiring the user's decision

**Risks**

| Risk | Mitigation |
|---|---|
| schpet adds field selection or a benchmark, closing our gap [06 Risks] | Our moat is evidence plus agent sessions plus contract rigor together. Re-check before publishing the article |
| Linear ships an official CLI | The article and benchmark stay valuable as independent evidence. Position the project as prior art, not as a rival |
| MCP improves (deferral, `fields`), eroding token wins [05 §7] | Compete on turns, composites and bulk work. Publish where MCP wins |
| Agent-session spike fails | Fallback in §5.8. v1 still ships everything else |
| Unverified API facts (`@include` cost, create `id`, error codes) | Gated in M0, each with a fallback |
| Bun specifics: 89 MB binary, notarization, `Bun.secrets` maturity | `security` backend on macOS; non-quarantine install channels; code stays portable to Node |
| Weekly schema churn [02 §1] | Vendored schema, drift job, `schema_drift` error |
| Rate limits under parallel agents | ≤400-point defaults, local quota memo, honest exit `5` |

**Decisions needed** (each with our recommendation)

1. **Name.** Binary `lin`, repo and package `linear-agent-cli`, OAuth app "lin CLI"? *Recommend yes.* Rename the repo before going public if a more distinctive name is wanted; avoid anything containing `linear` alone.
2. **Apple Developer ID** (about $99/yr) for signing and notarization. *Recommend yes.* Without it, browser downloads are blocked by Gatekeeper [07 Signing].
3. **Agent-session mode in v1**, gated by the M0 spike. *Recommend yes.* It is the most Linear-native differentiator.
4. **OAuth app home workspace and owner.** *Recommend a personal workspace*, separate from the benchmark sandbox, with the user as owner.
5. **Ask Linear for a sponsored sandbox workspace** (shared with the benchmark) [08 §11]. *Recommend asking early.* It also opens a dialogue about the methodology.
6. **Omit `auth token` in v1.** *Recommend omit.*
7. **Windows out of v1.** *Recommend out.*
8. **Non-TTY default: compact text or NDJSON.** *Recommend compact text*, A/B tested by the benchmark [09 Open questions].
9. **macOS keychain backend: `/usr/bin/security` in v1.** *Recommend yes*; revisit `Bun.secrets` on signed builds.
10. **License.** *Recommend MIT*, the same as `@linear/sdk` [02 §1].
11. **Explicit `@branch` instead of implicit current-issue inference.** *Recommend explicit.*
12. **Field naming: flat Linear-native names (`key`, `state`) rather than raw GraphQL paths.** *Recommend flat*, documented in `lin schema`.
