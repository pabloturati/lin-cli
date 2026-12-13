# 03 — Linear's Agent platform and "Agent SDK"

Research date: 2026-12-12. Sources are listed at the end and cited inline as [S#]. Claims marked **(unverified)** are inferences we have not confirmed in docs, schema, or by running code.

---

## TL;DR

- **There is no separate "Agents SDK" npm package from Linear.** Linear calls the platform the **"Agent Interaction SDK"** in its Aug 2025 engineering blog post [S1]. But in code, it is just a set of GraphQL types and mutations exposed through the normal **`@linear/sdk`** (v104.2.0, published 2026-12-09) [S2][S3]. The agent pieces are `createAgentActivity`, `agentSessionCreateOnIssue/OnComment`, `agentSessionUpdate`, the `AgentSession`/`AgentActivity` models, plus `LinearWebhookClient` in `@linear/sdk/webhooks` for verifying `AgentSessionEvent` webhooks [S4][S5]. The only `@linear/*` packages on npm are `@linear/sdk` (and the `import` / codegen packages in the monorepo) [S3][S6]. Linear's own repo `linear/claude-managed-agents-demo` describes itself as "connecting Linear Agents SDK with Claude Managed Agents", yet its only Linear dependency is `@linear/sdk` [S7]. That is probably where the user saw the name.
- **The Agent platform** works like this [S8][S9][S10][S11]:
  - An OAuth app installed with `actor=app` becomes a workspace "app user", the agent's own identity. Installs are admin-only, the agent is not a billable seat, and `actor=app` cannot be combined with the `admin` scope.
  - The scopes `app:assignable` (issues can be *delegated* to it) and `app:mentionable` (it can be @mentioned) put it in the delegate menu and the mention picker.
  - An **AgentSession** is created when a user delegates an issue to the agent or mentions it. The agent gets an `AgentSessionEvent` webhook (`created` / `prompted`). It replies by publishing **AgentActivities** of type `thought`, `action`, `elicitation`, `response` or `error`. The type `prompt` is user-only.
  - Session status is derived from those activities: `pending`, `active`, `awaitingInput`, `complete`, `error`, `stale`, and `stopping` in the schema.
  - Other features: plans, external URLs, signals (`stop`, `continue`, `auth`, `select`), guidance, `promptContext`, and repository suggestions.
- **Linear's own agents** [S12][S13][S14][S15]:
  - **Linear Agent** is the built-in chat/comment agent with skills, automations ("Loops") and MCP connectors.
  - **Linear Code** is a cloud coding agent: sandboxes, environments, BYOK, AI credits.
  - **Workbench** is an opt-in beta "cloud IDE for all your agents". It can run Codex or Claude Code locally on a computer connected via the Linear desktop app, using the user's own subscription.
  - OpenCode is not named in Linear's docs. Cyrus, a community bridge, supports it [S16].
  - The Workbench, local-agent, and Linear Code session controls have **no public API** in the current SDL [S4].
- **The MCP server** is `https://mcp.linear.app/mcp`: Streamable HTTP, OAuth 2.1 with dynamic client registration, *or* a bearer API key / OAuth token, including app-actor tokens. It also has a `/mcp/readonly` endpoint and team scoping [S17]. Linear's docs do not publish the tool list; third-party catalogs report 25–31 tools **(unverified)** [S18].
- **What this means for our CLI.** Everything an agent identity needs is in the public API today:
  - It can be an agent identity with a `client_credentials` app token. There is no browser flow and no refresh token, and the token is valid for 30 days [S19].
  - It can **proactively create a session** on an issue (`agentSessionCreateOnIssue`) [S4].
  - It can **stream activities and a plan** to that session [S4][S10].
  - So **"make my Claude Code run visible in Linear as an agent session" is feasible without a server.** Receiving *new* work by delegation or mention, and user follow-ups, needs webhooks (a public HTTPS endpoint) or polling, which Linear discourages.
  - Personal API keys **cannot** publish activities: the schema says so explicitly [S4].

---

## 1. What exists: SDK and packages

### 1.1 Official

| Package / repo | Version / date | What it is |
|---|---|---|
| `@linear/sdk` | 104.2.0 (npm, 2026-12-09) [S3] | Generated TypeScript client for the full GraphQL API, agent mutations and queries included. Sub-exports: `@linear/sdk/webhooks` (`LinearWebhookClient`, signature + timestamp verification, typed `AgentSessionEvent` handler) [S5][S7], and `oauth` helpers for **DPoP** proofs (`createDPoPProof`, `createDPoPSigner`, RFC 9449) [S5]. The agent docs reference SDK ≥53.0.0 for typed activity content [S11]. |
| `linear/linear` monorepo | active (last commit 2026-12-10) | `packages/sdk`, `packages/import`, codegen packages. There is no agent-specific package [S6]. |
| `linear/weather-bot` | updated 2026-11 | Sample agent on Cloudflare Workers + OpenAI. Handles `AgentSession` webhooks and emits `AgentActivity` [S20]. |
| `linear/linear-agent-demo` | updated 2026-08 | An older demo built on "App notifications" webhooks, from before agent sessions [S20]. |
| `linear/claude-managed-agents-demo` | updated 2026-12-11 | Bun server: `actor=app` OAuth (`scope=read,write,app:assignable,app:mentionable`), `LinearWebhookClient`, relays a Claude Managed Agent stream as `thought`/`action` (ephemeral)/`response`/`error` activities. Dependencies: only `@linear/sdk ^81` and `@anthropic-ai/sdk` [S7]. |
| Plugins: `cursor-plugin`, `gemini-plugin`, `antigravity-plugin` | 2026-11/12 | Wrap the Linear MCP server for those tools [S6]. |

There is also the "Agent Interaction SDK" name: the blog uses it for the platform design (app actor, scopes, sessions, delegation, activities) [S1]. It is not a separately installable library. **(Conclusion; nothing contradicts it in npm, GitHub or the docs.)**

### 1.2 Community (npm, Dec 2026)

| Package | Ver | Notes |
|---|---|---|
| `cyrus-ai` (ceedaragents/cyrus, about 930 stars) | 0.2.86 | The best-known bridge. Monitors issues delegated to it, creates a git worktree per issue, runs Claude Code / Codex / Cursor / Gemini / OpenCode, and streams activities back, including selects and approvals. Self-hosted or SaaS [S16]. |
| `@chat-adapter/linear` (Vercel Chat SDK) | 4.48.0 | Treats mentions and agent sessions as a chat channel [S21]. |
| `@trigger.dev/linear` | 4.9.7 | "Linear agent sessions as a chat frontend (channel)" for trigger.dev agents [S21]. |
| `@dahrk/linear` | 0.9.0 | Agent Session API client + webhook verification; plan checklist, elicitation gates, stop signal [S21]. |
| `lokio-linear-agent-runner` | 1.1.6 | "Local runner that bridges a Linear workspace to an AI coding agent." This is the closest analog to a CLI bridge [S21]. |
| `@calltelemetry/openclaw-linear`, `@donmai/plugin-linear`, `@romancircus/jinyang` | various | Agent-framework plugins [S21]. |
| `@solcreek/linear-cli` | 0.15.0 | "Agent-first CLI for Linear: --json on every command, --dry-run/--yes" — a **direct competitor positioning** (not agent-platform specific) [S21]. |

---

## 2. The Agent platform in detail

### 2.1 Identity and installation
- You create an OAuth app and enable the webhook category **Agent session events**. Optional categories are **Inbox notifications** and **Permission changes** [S8].
- Installation uses OAuth2 with `actor=app` and must be done by a workspace admin. It creates a dedicated app user with its own token, its scopes, and the team access the admin picks [S1][S8].
  - `actor=app` supersedes `actor=application`.
  - App-actor installs cannot request `admin` [S8].
- `viewer { id }` returns the per-workspace app-user ID [S8].
- Scopes [S19]:
  - `app:assignable` lets users *delegate* issues to the app. It does not enable ordinary assignment.
  - `app:mentionable`.
  - App-only data scopes: `customer:read/write`, `initiative:read/write`, `customView:read`.
  - Agents cannot be project members or leads [S8].
- **Delegation model.** An issue keeps its human `assignee` and gains a `delegate`, the agent. "Issues can only be assigned to humans, and only delegated to agents" [S1].
  - `IssueCreateInput/IssueUpdateInput.delegateId`: "Delegation can start an agent session on the issue and requires permission to invoke that agent" [S4].
  - Issues can be filtered by `delegate` [S4].
- Agents cannot sign in, use admin functions, or manage users. They are not billable seats [S9].
- **Token types** [S19]:
  - Authorization code (user or app): access token 24 h, refresh token 30 days. All apps were migrated to refresh tokens on 2026-04-01.
  - **Client credentials** (app actor only): a 30-day access token with no refresh token. It must be toggled on per OAuth app.
    - It covers all public teams by default, and team access can be adjusted later.
    - It replaces an existing authorization-code installation of the same app.
    - Rotating the client secret revokes it.
  - PKCE is supported. A localhost redirect is shown in the examples.
- **Workload identity.** `agentActivityCreate` says "Use the agent app's OAuth or **workload identity** token; personal API keys cannot publish agent activities" [S4]. We found no public docs on Linear workload-identity tokens **(open question)**. DPoP token binding exists via `requireTokenBinding` on OAuth apps and the SDK helpers [S4][S5].

### 2.2 Sessions
- **Created** automatically on delegation or mention, or **proactively** by the app:
  - `agentSessionCreateOnIssue(issueId)` takes a UUID *or identifier* and creates a comment thread.
  - `agentSessionCreateOnComment(commentId)` takes a root comment that has no existing session.
  - Both require an authenticated agent app [S4][S10].
- **Fields** [S4]: `status`, `issue`, `comment`, `appUser`, `creator`, `plan` (JSON), `externalLinks`, `summary`, `startedAt` / `endedAt`, `dismissedAt` (dismissal stops work and removes the delegate), and `url` / `slugId`.
- **Status** is derived from the last activity; agents do not set it [S10]. Statuses: `pending`, `active`, `awaitingInput`, `complete`, `error`, `stale`, plus `stopping` in the schema [S4].
- **Timing** [S10][S11]:
  - The webhook must be acknowledged within 5 s.
  - The first activity, or an `externalUrls` update, must arrive within **10 s** of `created`, otherwise the session shows as unresponsive.
  - After **30 min** without activity the session becomes `stale`. This is recoverable by publishing another activity.
- **Updates.** `agentSessionUpdate` sets `plan` (the full array is replaced each time), `summary`, and `externalUrls` (or `addedExternalUrls` / `removedExternalUrls`). Only the owning app user may call it [S4][S10].
  - A plan step is `{content, status: pending|inProgress|completed|canceled}`. Plans are a technology preview [S10].
  - Linking a PR URL in `externalUrls` is the recommended way to show PRs [S10].
- **Reading.** `agentSession(id)` (UUID or slug), `agentSessions` (pagination only, no filter), and `agentActivities(filter: {agentSessionId, type, createdAt…})` [S4]. Best practice is to rebuild conversation history from activities rather than comments, because comments are editable [S11].

### 2.3 Activities
- Created with `agentActivityCreate` / SDK `createAgentActivity({agentSessionId, content, ephemeral?, signal?, signalMetadata?, id?})` [S4][S10].
- **Content shapes** [S4][S10]:
  - `thought`, `elicitation`, `response`, `error`: `{type, body}`. `error` can also carry `reasonCode`.
  - `action`: `{type, action, parameter, result?}`.
  - `body` and `result` accept Markdown, up to 250,000 characters.
  - `prompt` is user-generated only.
- **Effect on the turn** [S4]:
  - A `response` completes the turn unless it carries `signal: continue`.
  - An `elicitation` moves the session to awaiting input.
  - An `error` moves it to the error state.
  - Only `thought` and `action` can be `ephemeral`; an ephemeral activity is replaced by the next one.
- **Signals** [S22]:
  - From a human: `stop`. The agent must halt, then emit a final `response` or `error`.
  - From the agent: `auth`, which renders an account-linking URL, and `select`, which offers 1–100 options. Any selection comes back as a `prompt`.
- **Mentions.** Plain Linear profile or issue URLs in Markdown are rendered as mentions [S10].
- **Comments.** Linear auto-creates a comment in the thread for `response`, `elicitation` and `error` [S11].

### 2.4 Webhooks
- **`AgentSessionEvent`** (actions `created` and `prompted`). The payload has `agentSession`, `agentActivity` (for `prompted`), `promptContext`, `previousComments`, `guidance[]`, `appUserId`, `oauthClientId`, `organizationId`, and `webhookTimestamp` [S4][S10].
  - `promptContext` is an XML-like block: `<issue>`, threads, `<guidance>`.
  - Events are sent only to the agent concerned [S10].
  - Enabling the category makes the session UI visible to customers immediately [S10].
- **`AppUserNotification`** (Inbox): `issueMention`, `issueAssignedToYou`, `issueUnassignedFromYou`, `issueNewComment`, `issueStatusChanged`, reactions [S11].
- **`PermissionChange` / `teamAccessChanged`**, and **`OAuthApp` / `revoked`** [S11].
- Verification uses the `linear-signature` header (HMAC) and a freshness check on `webhookTimestamp` from the signed body. `LinearWebhookClient` implements both [S5].

### 2.5 Guidance, best practices, AIG
- **Guidance** is set at workspace, parent-team or team level; team guidance wins. It is passed to agents in the payload and in `promptContext` [S9][S10].
- **Best practices** [S11]:
  - Acknowledge with a `thought` right away.
  - When starting work, move the issue to the first `started` state, ordered by lowest `position`.
  - Set yourself as delegate if none is set. If an automation delegated the issue, leave it in triage.
  - Finish with a `response`, `elicitation` or `error`.
- **The Agent Interaction Guidelines (AIG)** [S23]:
  - Disclose that you are an agent.
  - Inhabit the platform natively.
  - Give instant feedback.
  - Be transparent about state.
  - Respect disengage requests.
  - Remember that a human stays accountable.
- **`issueRepositorySuggestions(issueId, agentSessionId, candidateRepositories)`** returns LLM-ranked repositories with confidence scores [S4][S10].

### 2.6 Rate limits and permissions for apps and agents [S24]

| Auth | Requests / hr | Complexity points / hr |
|---|---|---|
| API key | 2,500 per user | 3,000,000 |
| **OAuth app (incl. app user)** | **5,000 per user or app user** | **2,000,000** |
| Unauthenticated | 600 per IP | 100,000 |

- Plan multipliers: Business ×2, Enterprise ×5.
- Workspace-level `actor=app` apps get further dynamic increases based on the number of paid users.
- Single-query cap: 10,000 points. Some endpoints have their own limits, reported in `X-RateLimit-Endpoint-*` headers.
- On a limit: HTTP 429 with `RATELIMITED` and `Retry-After`.
- Polling is explicitly discouraged in favor of webhooks.
- OAuth token requests are now rate limited too (changelog) [S25].
- We found no agent-activity-specific limit documented **(unverified whether one exists)**.

---

## 3. Linear's own agents

- **Linear Agent** [S12]:
  - Built-in and on by default. Open it with ⌘J, `@Linear` in comments, or from Slack / Teams.
  - Has skills, personal and team, which are manageable through the API with `agentSkillCreate/Update/Delete` and `agentSkills` [S4].
  - Has automations (formerly "Loops"), MCP connectors to external tools, and guidance.
  - Acts within the invoking user's permissions.
- **Linear Code (cloud coding agent)** [S13][S26]:
  - Runs in sandboxes with per-repository "environments": runtimes, prepare script, secrets, development server, live preview, browser self-testing.
  - Supports Claude Code / Codex / open-weight models with adaptive routing.
  - Reads `AGENTS.md` and `SKILL.md` under `.agents/skills` or `.claude/skills`.
  - Paid with AI credits. BYOK bills model usage to your provider, but the sandbox still uses credits.
  - Triggered by delegating an issue to Linear, by the *Build* button, or by automations from Triage.
- **Workbench (opt-in beta)** [S14][S15]:
  - Chat or Code conversations, private by default, which can be snoozed and organized by project.
  - Code runs either on **Cloud** (Linear Code, plus third-party cloud agents: "Bring Codex, Cursor, Devin, or an agent you built") or on **Local**.
  - Local means a device connected through the Linear desktop app running **Codex or Claude Code** on the user's subscription. It pauses when the computer sleeps, can be started from mobile, and the user can "take over in the terminal."
  - The settings UI shows "sign-in buttons for other local agents". **OpenCode is not named** in Linear's docs (unverified whether it is supported).
  - We found **no public API** for Workbench chats, local devices, or Linear Code environments and sessions in the SDL [S4].
  - The only related public field is `oauthApplicationCodingSessionTrustedSource`, which reports whether an OAuth app is a "trusted external source" for Coding Sessions [S4]. **Its purpose is undocumented (open question).**
- **MCP server** [S17]:
  - `https://mcp.linear.app/mcp` over Streamable HTTP. `/sse` is deprecated.
  - Read-only options: `/mcp/readonly`, or a token with only the `read` scope.
  - Supports team scoping, Okta enterprise-managed auth, and Claude auto-connect.
  - `Authorization: Bearer <API key | OAuth token>` is supported, "to interact with the MCP server as an `app` user".
  - The server now ships default usage instructions to clients [S25].
  - Docs do not list tools. Third-party catalogs show snake_case tools such as `list_issues`, `get_issue`, `create_issue` and `list_comments`, 25–31 in total **(unverified; enumerate via `tools/list` for the benchmark doc)** [S18].

---

## 4. Implications and opportunities for our CLI

| Capability | Feasible today? | How / caveats |
|---|---|---|
| **(a) Terminal agent acts as a Linear agent identity** | **Yes** | The user (an admin) creates a private OAuth app in their workspace, enables client credentials, and the CLI exchanges the client id and secret for a 30-day app token [S19]. Alternatively, an authorization-code + PKCE flow with `actor=app` via a localhost redirect (admin only; refresh tokens) [S19]. Writes are then attributed to the app user, e.g. "Claude Code (via lin)". An `[ALPHA]` `oauthApplicationCreate` mutation could even *create* the private app programmatically, but it needs an OAuth caller with workspace API-management permission [S4]. **Caveat:** whether a client-credentials token can carry `app:assignable` / `app:mentionable` and appear in the delegate menu is **unverified**. |
| **(b) Create and observe agent sessions** | **Create: yes, with an app token.** **Observe: yes, read-only** | `agentSessionCreateOnIssue({issueId: "ENG-123"})` accepts an identifier [S4]. Observing works with `agentSession(id)` and `agentActivities(filter:{agentSessionId})`, which lets a user watch *other* agents' sessions too (Linear Code, Cursor, Codex, Cyrus…). That makes `lin agent watch ENG-123` / `lin agent log <session>` possible. Whether a *personal API key* can read other apps' sessions ("accessible agent sessions") is **unverified**; likely yes for issues the user can see. |
| **(c) Emit activities so Claude Code work shows up in Linear** | **Yes, app token only** | `lin agent thought|action|response|error|ask` map onto `agentActivityCreate`, and `lin agent plan` maps onto `agentSessionUpdate(plan)`, with PR / branch URLs added to `externalUrls`. Personal API keys are rejected [S4]. This could be driven by **Claude Code hooks** (PostToolUse → ephemeral `action`, Stop → `response`), giving native Linear session UI for local runs. The **30-min stale** rule only affects the badge and is recoverable [S11]. The **10 s rule** only matters for sessions Linear created; proactively created sessions start `active` (unverified). |
| **(d) Bridge: Linear → local agent** (delegate or mention triggers a local Claude Code run) | **Partially** | This needs `AgentSessionEvent` webhooks delivered to a public HTTPS URL [S10]. A CLI would need a tunnel (ngrok / cloudflared) or a small relay, or it could poll `agentActivities`, which Linear discourages [S24]. Cyrus already does exactly this [S16], and Linear's Workbench local agents now do it first-party for Claude Code and Codex [S14]. A "daemon mode" would compete with both, so it is **not recommended as core scope**. |
| **Delegate to an existing agent** (user identity) | **Yes, personal key** | `issueUpdate(id, {delegateId})` "can start an agent session" [S4]. A CLI command like `lin issue delegate ENG-123 --to linear` / `--to codex` / `--to cursor` would trigger Linear Code or third-party agents and then `lin agent watch` the result. This needs the app user's ID (query users / app users) **(lookup method unverified)**. |
| **User follow-up prompts / stop into a session** | **Not via a dedicated API** | No public mutation creates `prompt` activities or `stop` signals. Linear creates them from UI actions [S4][S22]. Replying in the session's comment thread *may* create a prompt **(unverified)**. |
| Workbench / local agents / Linear Code control | **No** | No public API [S4]. |

### Recommended framing for the proposal
1. **Core (user identity, personal key or OAuth):** normal issue workflow, plus `delegate` and `agent watch/log`, so the CLI can observe any agent session. This is cheap, novel among community CLIs, and token-efficient compared with MCP.
2. **Differentiator, "agent mode" (app identity):** `lin auth app` (client credentials), `lin agent session start ENG-123`, `lin agent emit …`, `lin agent plan …`, plus a ready-made **Claude Code hooks snippet**. Claude Code / Codex / OpenCode runs then appear in Linear as first-class agent sessions that follow the AIG (instant `thought`, transparent state, `response` at the end). Implementing Linear's own *push model* from the terminal side would likely impress the Linear team.
3. **Out of scope / later:** a webhook-receiving daemon (Cyrus and Workbench cover it), and Workbench control (no API).
4. **Build on `@linear/sdk`** (or raw GraphQL with selected documents to keep startup lean). Agent mutations and DPoP helpers are in it [S5]. Use `@linear/sdk/webhooks` only if a bridge is ever added.

---

## 5. Open questions
1. Can a **client-credentials** app token request `app:assignable` / `app:mentionable`, so the CLI's app can also be delegated to? (Docs list them as app-actor scopes but do not address the grant type.)
2. Does `agentSessionCreateOnIssue` require the OAuth app to have the **Agent session events** webhook category or a webhook URL configured? If yes, a webhook-less CLI must set a dummy URL.
3. What is the initial status of a proactively created session, and does the 10 s unresponsive rule apply to it?
4. What is a Linear **"workload identity token"** (referenced in the `agentActivityCreate` docs)? Is it relevant to CI usage of the CLI?
5. Can a **personal API key** read `agentSessions` / `agentActivities` of other apps' sessions on issues the user can see?
6. How should the CLI look up the app-user IDs needed for `delegateId` (e.g. Linear Agent, Codex, Cursor)? Query `users(filter:{app:…})`? (Not yet checked in SDL.)
7. What does `oauthApplicationCodingSessionTrustedSource` imply? Can trusted third-party apps start or attach to Linear Code coding sessions?
8. Does Workbench "local agents" support OpenCode, and is a public API planned?
9. What is the exact MCP tool list and its schemas (needed for benchmark parity)? Enumerate via an authenticated `tools/list`.
10. Is there an activity-publishing rate limit beyond the 5,000 req/hr app-user quota?

---

## Sources
- [S1] Linear blog, "Our approach to building the Agent Interaction SDK" (2025-08-01): https://linear.app/now/our-approach-to-building-the-agent-interaction-sdk
- [S2] SDK docs: https://linear.app/developers/sdk
- [S3] npm registry `@linear/sdk` (`npm view` / `npm search`, 2026-12-12): https://www.npmjs.com/package/@linear/sdk
- [S4] GraphQL SDL (`agentActivityCreate`, `agentSessionCreateOnIssue/OnComment`, `agentSessionUpdate`, `AgentSession*`, `AgentActivity*`, `IssueUpdateInput.delegateId`, `oauthApplicationCreate`, `oauthApplicationCodingSessionTrustedSource`): https://raw.githubusercontent.com/linear/linear/master/packages/sdk/src/schema.graphql
- [S5] `@linear/sdk` source (`webhooks/client.ts`, `oauth/dpop.ts`): https://github.com/linear/linear/tree/master/packages/sdk/src
- [S6] GitHub org listing (`gh repo list linear`): https://github.com/linear
- [S7] https://github.com/linear/claude-managed-agents-demo (README, `package.json`, `src/*.ts`)
- [S8] Developers — Agents, getting started: https://linear.app/developers/agents
- [S9] Docs — Agents in Linear: https://linear.app/docs/agents-in-linear
- [S10] Developers — Developing the Agent Interaction: https://linear.app/developers/agent-interaction
- [S11] Developers — Interaction Best Practices: https://linear.app/developers/agent-best-practices
- [S12] Docs — Linear Agent: https://linear.app/docs/linear-agent
- [S13] Docs — Linear cloud coding agent: https://linear.app/docs/linear-cloud-coding-agent
- [S14] Docs — Workbench: https://linear.app/docs/workbench
- [S15] Marketing — Workbench: https://linear.app/workbench ; Linear Code: https://linear.app/code
- [S16] Cyrus: https://github.com/ceedaragents/cyrus (npm `cyrus-ai`)
- [S17] Docs — MCP server: https://linear.app/docs/mcp
- [S18] Third-party MCP catalogs (tool counts and names, unverified): https://www.speakeasy.com/product/mcp-platform/catalog/linear , https://stacklok.com/registry/linear/
- [S19] Developers — OAuth 2.0 authentication (actor, scopes, PKCE, refresh, client credentials): https://linear.app/developers/oauth-2-0-authentication
- [S20] https://github.com/linear/weather-bot ; https://github.com/linear/linear-agent-demo
- [S21] npm registry search (`linear agent`, `linear agent session`, 2026-12-12): https://www.npmjs.com/search?q=linear%20agent
- [S22] Developers — Signals: https://linear.app/developers/agent-signals
- [S23] Agent Interaction Guidelines: https://linear.app/developers/aig
- [S24] Developers — Rate limiting: https://linear.app/developers/rate-limiting
- [S25] Changelog: https://linear.app/changelog ; Linear for Agents launch (2025-05-20): https://linear.app/changelog/2025-05-20-linear-for-agents
- [S26] Docs index (llms.txt): https://linear.app/llms.txt
