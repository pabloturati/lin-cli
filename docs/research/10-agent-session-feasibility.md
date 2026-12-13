# 10 — Agent-session feasibility: many users, many workspaces, no server

*Research date: 2026-12-12. Follows D1 ([DECISIONS.md](../DECISIONS.md)): lead with "a local coding-agent run shows up in Linear as a native agent session". This answers blocker finding 1 of [review 01](../review/01-cli-review-technical.md) and finding 7 of [review 02](../review/02-cli-review-product.md). Citation keys `[S#]` refer to the Sources list at the end.*

*Markers:*
- **[docs]**: stated in Linear's developer docs.
- **[SDL]**: stated in the published GraphQL schema's descriptions (`schema.graphql`, 1,633,303 bytes, fetched 2026-12-12) [S1].
- **[code]**: read in a public repository.
- **[UNVERIFIED]**: our inference. It needs the day-one spike (§5).

---

## TL;DR

1. **The blocker is real for the design as proposed, but it comes from the grant type, not from the platform.** The proposal uses an `actor=app` **authorization-code** install of **our shared public app**. That gives one rotating refresh-token chain per workspace. Only an admin can create it [docs S2]. "Updating an authorization-code app installation replaces its current access and refresh credentials" [docs S3]. So it cannot be shared across machines or people.
2. **Client credentials on a workspace-owned private app removes that blocker.** Per Linear's docs:
   - "Multiple client-credentials tokens can coexist when they request the same scopes" [docs S3].
   - Each token is an `app`-actor token valid for 30 days, with no refresh token to rotate or race [docs S3, S4].
   - Linear's own docs point CI and automation to client credentials [docs S3].

   So every machine (laptop, CI runner, teammate) mints **its own** token from the same `client_id`/`client_secret`. Revoking or re-minting one token does not touch the others, as long as all of them request the **same scope set** [docs S3, S4].
3. **The cost is one admin action per workspace.** An admin creates the private app, which needs the API settings page and admin rights [docs S5]. The admin then shares its secret with teammates (or with CI).
   - `lin agent setup` can cut this to one click with Linear's **pre-filled app-creation URL (manifest)** [docs S6].
   - It might even do it fully programmatically through the `[ALPHA] oauthApplicationCreate` mutation [SDL] **[UNVERIFIED that third-party apps may call it]**.
   - Non-admins then run `lin agent join` with the secret. No install flow is needed.
4. **The open question is the webhook, not the credentials.** Linear's docs say "Once you subscribe to `AgentSessionEvent` webhooks, customers will begin seeing Agent Session UI in Linear" [docs S7]. That implies the session UI may be **gated on the webhook category**, and a webhook URL must be public HTTPS and not loopback [docs S6, S8].
   - **We need nothing from the webhook.** The CLI creates the session itself (`agentSessionCreateOnIssue` "Starts an active session" [SDL]), and it can poll for `stop` and prompts.
   - The only worst case: if the category is required, we host a **stateless "always 200" sink** (one Cloudflare Worker, about $0). Teams can also point the webhook at their own sink.
   - **Spike S2/S3 decides this on day one.**
5. **A user token cannot create sessions or activities.**
   - The mutations act "for your authenticated agent app" [SDL].
   - The session "must be … owned by the authenticated app user" [SDL].
   - "Personal API keys cannot publish agent activities" [SDL].

   So the fallback for users without app credentials is a **comment mirror**: one root comment, edited in place with the plan as a checklist, plus a reply at the end. It works for everyone with zero admin involvement, but it is not the native session UI.
6. **Recommendation:** **Option A (workspace-owned private agent app, client credentials, guided setup)** as the primary path. It falls back automatically to **Option D (comment mirror)**. Add **C1 (stateless sink)** only if the spike shows the webhook category is required.
   - Reject B (shared public app with local tokens) for v1: non-admins can't use it, and credentials can't be shared.
   - Defer C2 (hosted token broker) until the tool is listed publicly.
7. **Workbench is adjacent, not overlapping.** Linear's Workbench local agents run Claude Code or Codex on your machine **driven from the Linear desktop app**. They are an opt-in beta, and chats are private by default [docs S9]. There is no public API for them [SDL]. Our angle covers what Workbench doesn't:
   - runs **started in the terminal** (SSH, CI, headless) instead of from Linear;
   - **any harness**: OpenCode, Gemini CLI, Aider, scripts;
   - **team-visible sessions on the issue**, built on the public Agent API, open source.

---

## 1. What the primary sources settle

### 1.1 Sessions and activities

| Question | Answer | Status |
|---|---|---|
| Can an app create a session proactively? | Yes, with `agentSessionCreateOnIssue(input:{issueId})`, which takes a UUID **or** an identifier such as `ENG-123`. It "Starts an active session … and creates its comment thread". `agentSessionCreateOnComment(input:{commentId})` does the same for an unarchived root comment with no session. | [SDL] [docs S7] |
| Does the 10 s "unresponsive" rule apply to proactive sessions? | Docs tie it to receiving a `created` event [docs S7, S10]. Proactive sessions start `active` [SDL]. We emit a `thought` immediately anyway. | Probably not; [UNVERIFIED] |
| Who can publish activities and plans? | Only the app user that owns the session: "an app cannot publish activities to another agent's session" [SDL `AgentActivityCreateInput`]. Only the owning app can change `plan` and `externalUrls`. The `summary` (title) can also be set by the session's creator [SDL]. | [SDL] |
| Can a user token (API key, or OAuth with `actor=user`) do it? | **No** for API keys (stated). For a `actor=user` OAuth token: the mutations say "for your authenticated agent app" and require ownership by "the authenticated app user", so almost certainly no. | [SDL]; `actor=user` OAuth [UNVERIFIED], see spike S7 |
| Plan semantics | `agentSessionUpdate(id, input:{plan})` replaces the whole list. It accepts 1–100 entries, each with `content` (≤10,000 characters) and a `status`. Plans are ignored while the session is in error. **"Entering error or stale status clears the plan."** | [SDL] [docs S7] |
| Stale | 30 min without an activity makes the session `stale`, which is recoverable [docs S10]. Stale also wipes the plan [SDL], so long runs need a heartbeat. | [docs] [SDL] |
| `creator` on app-created sessions | It is null: "Null when … a session started by an agent user" [SDL]. The human is **not** recorded, which affects AIG accountability (§3, Security). | [SDL] |
| Reading `stop` and prompts without webhooks | `agentActivities(filter:{agentSessionId, type, createdAt})` exists, and `AgentActivity.signal` exposes `stop` [SDL]. Subscriptions `agentActivityCreated` and `agentSessionUpdated` exist, but their auth is undocumented [SDL] [01 §5.2]. | Polling works per [SDL]; subscriptions [UNVERIFIED] |
| `stop` semantics | The agent "must not perform any further actions" and must then emit a `response` or `error` [docs S11]. | [docs] |

### 1.2 Apps, installs and tokens

| Question | Answer | Status |
|---|---|---|
| Who can install with `actor=app`? | Workspace admins: "admin permissions are required" [docs S2]. Creating any OAuth app also requires admin access to *Settings > Administration > API* [docs S5], or the configurable `apiSettingsRole` [SDL]. | [docs] |
| Are webhooks mandatory for an agent app? | The setup guide says to enable webhooks with **Agent session events** [docs S2]. Session UI appears "as soon as the event category is enabled" [docs S7]. Neither doc says session creation *fails* without it. | Requirement for the **UI**: likely. Requirement for the **API**: [UNVERIFIED]. Spikes S2/S3 |
| Webhook URL constraints | Public HTTPS. "Must not be a loopback host, private-network host, or `linear.app`" [docs S6]. 5 s timeout, 3 retries, and a persistently failing webhook "might be disabled" [docs S8]. | [docs] |
| Token lifetime, `actor=app` with authorization code | Access token 24 h; refresh token 30 days; rotating [docs S3, S4]. | [docs] |
| Token lifetime, client credentials | Access token 30 days, `app` actor, no refresh token. Re-request before expiry or on a 401 [docs S3, S4]. | [docs] |
| Multiple installs or tokens per app per workspace | **Authorization code:** one installation per workspace. "Updating an authorization-code app installation replaces its current access and refresh credentials." Re-authorizing with `update_scopes_on_existing_token=true` replaces the pair. "Repeating the ordinary installation flow without `update_scopes_on_existing_token=true` does not update an existing installation" [docs S3, S4]. **Client credentials:** "Multiple client-credentials tokens can coexist when they request the same scopes." Requesting different scopes "revokes existing app-actor tokens for that app in the workspace". A cleanup keeps about 1,000 tokens, preferring the most recently used [docs S3, S4]. | [docs]. What a *second ordinary* auth-code install returns (a new coexisting pair? the old pair? an error?) is [UNVERIFIED]: spike S5 |
| Mixing grants | "A client-credentials request replaces an existing authorization-code app installation" [docs S3]. | [docs] |
| Secret rotation | Revokes all client-credentials tokens, but not authorization-code pairs [docs S3]. | [docs] |
| Client-credentials team access | "All public teams in the workspace" by default. Admins can adjust this on the app details page [docs S3]. | [docs] |
| Programmatic app creation | `[ALPHA] oauthApplicationCreate` "Creates an OAuth application private to the current workspace and managed by the calling OAuth application. The caller needs workspace API management permission". Inputs include `grantTypes:[authorization_code, client_credentials]`, `redirectUris`, `webhookUrl`, `webhookResourceTypes:[AgentSessionEvent]`, and `idempotencyKey`. It returns `clientSecret` once. The name must not contain "Linear" [SDL]. The `oauth:create` scope exists [docs S3]. | Exists [SDL]. Usable by our public app [UNVERIFIED]: spike S11 |
| Pre-filled app creation | `https://linear.app/settings/api/applications/new?distribution=private&oauth.client_name=…&oauth.grant_types=authorization_code&oauth.grant_types=client_credentials&webhook.enabled=…` [docs S6]. | [docs] |
| "Workload identity token" | Mentioned only in the `agentActivityCreate` description [SDL]. We found no docs, and a search turned up nothing. The AS metadata lists a `jwt-bearer` grant [04 §2.1]. | Open (Q3) |
| Per-actor display name | `createAsUser` and `displayIconUrl` on `commentCreate` and `issueCreate` render "User (via Application)" for app-actor tokens [docs S4] [SDL]. They do **not** apply to activities. | [docs] |

### 1.3 How others do it

**Linear's `claude-managed-agents-demo`** [code S12]
- One server. The admin visits `/oauth/authorize` (`actor=app`, `scope=read,write,app:assignable,app:mentionable`).
- The token pair is stored **per organization id** in a server-side file, and the server refreshes it centrally.
- The webhook goes to the same server.
- **This is the canonical model: one installation per workspace, whose credential lives in exactly one place.**

**Cyrus (`ceedaragents/cyrus`)** [code S13]
- **Self-hosted:** "Linear workspace with admin access (required to create OAuth apps)" plus "A public URL for receiving Linear webhooks". The setup guide says to enable **Client credentials** and **Agent session events**, the latter marked "(REQUIRED - makes Cyrus appear as agent)". It then runs an `actor=app` authorization-code install via `cyrus self-auth-linear`.
- **Hosted:** the `app.atcyrus.com` control plane owns the Linear app. It forwards webhooks to member devices over Cloudflare tunnels, and devices pair with one-time codes. Each member can connect one personal machine.
- Cyrus also calls `agentSessionCreateOnIssue` proactively (`LinearActivitySink.createAgentSession`).
- So Cyrus solves multi-user with **a hosted server**.

**Vercel Connect's Linear guide** [S14]
- A hosted broker owns the OAuth app.
- An admin installs it as an app actor, and the bot fetches "a fresh, short-lived token per request".
- Webhooks go to Connect's intake, which verifies them and forwards them.
- This is Option C2 run as a product.

**`lokio-linear-agent-runner`** [S15]
- A local runner using a **personal API key** that reports by comment.
- That is the Option D pattern, already shipped.

**`eve` (Linear channel docs)** [S16]
- Starts "proactive sessions" via the same mutations.
- Not a hook-driven local CLI.

**Workbench local agents** [docs S9, S17]
- Set up from the Linear desktop app ("connect that computer to Linear, then sign in to your coding agent").
- Runs only Codex or Claude Code, on the user's own subscription.
- Pauses when the computer sleeps.
- Chats are "private by default"; it is an opt-in beta.
- The marketing page mentions "take over in the terminal" [S17].
- **There is no public API** for devices or local sessions [SDL] [03 §3].
- Whether a Workbench local run appears as an `AgentSession` on the issue for teammates is [UNVERIFIED]. The docs describe private chats plus the linked PR's title and status being visible on the issue [S9].

We found **no existing tool** that turns a terminal-started Claude Code or Codex run into a native Linear agent session through hooks. That is our gap [S16 search, 03 §1.2, 06].

---

## 2. Options compared

Columns:
- **Feasibility:** "V" means verified from docs or SDL; "U" means unverified.
- **Multi-user/machine:** behaviour with N developers × M machines × K workspaces.

| Option | Feasibility | Setup friction | Multi-user / multi-machine | Security | Cost / ops | Demo quality |
|---|---|---|---|---|---|---|
| **A. Workspace-owned private agent app, client credentials** (`lin agent setup` for the admin, `lin agent join` for everyone else) | **V:** client credentials; coexisting tokens; app-actor 30-day token; proactive create; activities. **U:** whether the session UI shows without the webhook category (S2); minimum scopes (S8); programmatic creation (S11). | **Admin:** one-time. One click via manifest URL, or zero clicks via `oauthApplicationCreate` if S11 passes. Then shares the secret through a password manager or CI secret. **Member:** `lin agent join` (secret on stdin, about 10 s). **Solo dev or own workspace:** about 1 minute. | **Good.** Each machine mints its own token; tokens coexist. No refresh rotation means no cross-process or cross-machine races. K workspaces means K apps and K keychain entries. **Constraint:** all machines must request the identical scope set, or they revoke each other. We pin it in code. | The shared secret can mint app tokens with the app's team access. Mitigations: restrict team access, rotate the secret when someone leaves (one command; everyone re-joins), and keep it in the keychain, never printed. All runs post as one app user ("Claude Code"). The human is named in the first `thought`. | None for us. Free in Linear: agents are not billable seats [docs S2]. Shared quota: 5,000 req/h per app user [03 §2.6]. | **Native session UI**, if S2/S3 pass. The agent's name and icon are whatever the admin picks, for example "Claude Code" and "Codex" as two apps. |
| **A2.** Same as A, but **one app per developer or per harness** | Same as A | Higher: N apps for the admin, unless S11 automates it. | Best attribution ("Claude Code · Pablo"), and per-user quota buckets. | No shared secret between people. More apps for the admin to audit. Clutter in agent lists. | None | Best: per-person agent names. |
| **B. One shared public app** ("lin"), `actor=app` PKCE install per workspace, tokens stored locally | **V:** PKCE public client; one authorization-code installation per workspace; updates replace credentials. **U:** what a second ordinary install does (S5). | Every machine needs an **admin** to run the install. Non-admins can't. | **Broken beyond one machine.** A rotating refresh chain can't be shared. A second install probably replaces or no-ops [docs S4]. Copying the pair to another machine leads to rotation races [04 §2.3]. | Every workspace's sessions are signed "lin", which is weak attribution [review 03]. No secret is shipped. | A webhook URL **we own** is still needed for the category, so B is really "C1 plus B". | Native UI, but the agent is named "lin", not "Claude Code" [review 02 #7]. |
| **C1. Stateless webhook sink** (a public HTTPS endpoint that returns 200 and drops the body). Complements A or B. | **V:** URL rules [docs S6, S8]. **U:** whether it's needed at all (S2/S3). | Zero for users: the default URL comes pre-filled. `--webhook-url` lets teams use their own. | Unaffected: no state, no tokens. | Payloads (issue context, prompts) transit an endpoint we run. We can't verify signatures without each app's secret; harmless, because the sink does nothing. Must be open source and must not log. | One Cloudflare Worker; well inside the free tier for this volume (Cloudflare pricing; [UNVERIFIED] for our load). Uptime matters: failing webhooks "might be disabled" [docs S8]. | Enables the UI if it is gated. |
| **C2. Hosted token broker or activity relay** (holds the authorization-code installation per workspace; issues short-lived tokens or relays mutations for authenticated users) | **V:** the pattern is used by Vercel Connect [S14], Cyrus Hosted [S13] and Linear's demo [S12]. | Lowest for members: they log in with their user OAuth, and the admin installs once from a web page. | **Best.** Central refresh; per-user authorization (check the user can see the issue before relaying); per-user attribution in text. | We hold refresh tokens for every customer workspace: a high-value target, plus SOC2-style expectations. | Real ops: DB/KV, uptime, abuse handling, an integration-directory review. | Native UI; one brand name. |
| **D. User-actor comment mirror** | **V:** `commentCreate` (with client `id`) and `commentUpdate` with user tokens; `createAsUser` is app-only [docs S4]. | **None.** Uses the existing `lin auth login` or API key. | Works for everyone, everywhere. | Posts as the human. Must disclose "🤖 Claude Code (via lin)" per AIG [docs S18]. | None | No session panel, no status pill, no Workbench presence. A tidy single updating comment with a Markdown checklist and a PR link. "Good", not "wow". |
| **E1. GraphQL subscriptions instead of webhooks** (for `stop` and prompts) | **U:** subscription auth undocumented [01 §5.2]. | None | Fine | No inbound endpoint | None | Real-time `stop` handling (nice to show) |
| **E2. Use Workbench local agents** | **V:** exists, but beta and no API [S9] | — | — | — | — | Not our product. It is our positioning reference (§4). |

---

## 3. Recommendation

### Primary: Option A, "your workspace's own agent app". C1 only if the spike requires it. D as the automatic fallback.

**Admin, once per workspace**

`lin agent setup [--name "Claude Code"] [--harness claude|codex|opencode|...]`

1. **If S11 passes:**
   - PKCE login to our public app with `actor=user`, `scope=read,oauth:create`.
   - `oauthApplicationCreate` with:
     - `name`: "Claude Code"; `developer`: "lin (community CLI)"; `developerUrl`: the repo;
     - `grantTypes:[authorization_code, client_credentials]`;
     - `redirectUris:["http://127.0.0.1:47801/callback"]`;
     - `webhookUrl` and `webhookResourceTypes:[AgentSessionEvent]` only if S3 requires them;
     - `idempotencyKey:"lin-agent-<harness>"`.
   - Store `clientSecret` in the keychain.
2. **Otherwise:**
   - Open the manifest-prefilled creation URL [S6]. The private distribution, client-credentials grant, name, description, redirect and (if needed) webhook URL and category are all pre-filled.
   - The admin clicks Create, then pastes the client id and secret into `lin agent setup --with-secret` (stdin).
3. Mint a token: `grant_type=client_credentials` with the pinned scope set.
4. Run `viewer { id name }` and store the app user id per organization.
5. Optionally print a share bundle (`lin agent share`), which the admin pastes into the team's password manager.

**Member, or CI**
- `lin agent join` reads `client_id` and `client_secret` from stdin, or from `LIN_AGENT_CLIENT_ID` / `LIN_AGENT_CLIENT_SECRET`.
- Each machine mints and caches its own 30-day token. It re-mints at T-3 days or on a 401.
- **No refresh lock is needed**: tokens don't rotate and they coexist.

**Run**
- The hooks call `lin agent start` (create the session, then an immediate `thought`), followed by `plan`, `emit` and `end`, as in proposal §5.8 with the review-01 #5 fixes:
  - TaskCreate/TaskUpdate drive the plan;
  - hooks run `async`;
  - throttle to one activity every 30–60 s [review 02 #8].
- **Heartbeat:** an ephemeral `thought` at least every 20 min, so the session never goes `stale` and loses its plan [SDL].
- **Accountability**, because `creator` is null [SDL]: the first `thought` is
  `Started by https://linear.app/<org>/profiles/<user> from a local terminal (Claude Code on <host>).`
  Profile URLs render as mentions [docs S7]. This needs the human's identity from the user profile, if one exists, or from `git config`.
- **Stop:** a throttled `PreToolUse` hook polls for `stop` prompts (spike S9). On `stop` it blocks the tool call and posts a final `response`. That restores the AIG "respect disengage" claim [review 01 #14].

**Fallback chain** (automatic; `lin agent doctor` explains which mode is active)
1. App credentials present and spike-proven → native session (A).
2. No app credentials → **comment mirror (D)** using the user's existing token:
   - one root comment, created with a client `id` so creation is idempotent;
   - `commentUpdate` it with the plan checklist and status line, throttled;
   - one reply at the end with the summary and PR link;
   - disclosure prefix.
3. Neither → local-only log; exit 0 with a warning, so the coding run is never blocked.

**Why this one**
- It is the only option that is multi-user and multi-machine **and** serverless. That rests on documented token coexistence [S3].
- It matches what Linear tells automation to use (client credentials) [S3].
- It also matches how serious self-hosters already set up (Cyrus enables client credentials) [S13].
- Friction lands on one admin, once, and can be reduced to a click.
- D keeps the feature usable for every user on day one.

**What we must say plainly in the README**
- "Native sessions need one admin to create your workspace's agent app (one minute). Everyone else uses comment mode until then."
- "All teammates' runs appear under the app's name; the human is named in each session."

### Fallback if spike S2/S3 shows the session UI needs the webhook category

- **Add C1:** a ~20-line open-source Worker (`POST /h` → 200, no logs, no storage), deployed at a stable URL and pre-filled in the manifest.
- Offer `--webhook-url` and a "Deploy to Cloudflare" button for teams that don't want our endpoint.
- This is not "running a backend": it has no tokens, no state and no per-user data. It still has to stay up [S8], so it gets monitoring.

### If spike S2 shows sessions fail entirely without a working webhook *and* C1 is unacceptable

- Ship D as the headline: "your agent's plan and progress, live on the issue".
- Keep A behind a flag.
- Re-pitch the native panel as "works if your workspace has an agent app".

### Not now

- **B:** fails for non-admins and for more than one machine.
- **C2:** the right shape if we later list in Linear's integration directory, but it makes us a custodian of customers' tokens. Revisit after launch.

---

## 4. Positioning against Linear's native local agents (Workbench)

| | Workbench local agents [S9, S17] | `lin agent` |
|---|---|---|
| Where a run starts | The Linear desktop or mobile app; Linear drives the agent | The terminal, an editor, CI or a script; the agent drives Linear |
| Harnesses | Codex, Claude Code ("sign-in buttons for other local agents") | Any harness that can run a shell command or has hooks: Claude Code, Codex, OpenCode, Gemini CLI, Aider, custom |
| Headless, SSH, CI | Needs the desktop app on the device, and pauses when the computer sleeps | Yes: client-credentials token from env, no TTY |
| Visibility | Chats are private by default. The issue shows the linked PR's title and status | A team-visible session (or comment) **on the issue**: plan, progress, PR |
| API | None public | Built on the public Agent API, so anything else can read the sessions (`lin agent log`) |
| Availability | Opt-in beta | Open source, any plan |

**Honest framing:** "If you start work from Linear, use Workbench. If you start in your terminal, or in CI, or with a harness Linear doesn't drive, `lin` makes that run a first-class Linear agent session." That complements Linear's direction rather than competing with it [review 02 #2].

---

## 5. Day-one spike plan (real workspace, about half a day)

**Setup**
- Create a fresh test workspace with Pablo as admin, plus a second **non-admin** member account.
- Create a private app "Claude Code (spike)" with:
  - client credentials **on**;
  - redirect `http://127.0.0.1:47801/callback`;
  - **webhooks off** at first.
- Create issue `SPK-1` in a public team and `SPK-2` in a private team.

**Helpers**
```sh
# mint a client-credentials token (repeat per "machine")
curl -s https://api.linear.app/oauth/token -u "$CID:$CSECRET" \
  -d grant_type=client_credentials -d scope=read,write
# GraphQL call
gql() { curl -s https://api.linear.app/graphql -H "Authorization: Bearer $TOK" \
  -H 'content-type: application/json' --data "$(jq -n --arg q "$1" --argjson v "${2:-{}}" '{query:$q,variables:$v}')"; }
```

| # | Question | Procedure / operations | Pass criterion → decision |
|---|---|---|---|
| **S1** | Does client credentials work on a private app without any install? | Mint a token, then run `{ viewer { id name app } organization { id urlKey } }` | Returns an app user (`app: true`) → Option A is viable |
| **S2** | **Does a proactive session work and render with no webhook category?** | Run the sequence in the block below | The mutations succeed **and** the issue shows the native session panel, plan and status → no C1. The mutations fail, or they succeed with no UI → go to S3 |
| **S3** | Does enabling the webhook category fix the UI, and what is sent? | Enable webhooks + **Agent session events**, pointing at a throwaway HTTPS sink that logs (test only). Repeat S2 on a new issue. Record whether a `created` event fires for a proactive session, and what fires on a human reply (`prompted`) and on **Send stop request**. Then point the URL at a 404 endpoint and repeat (does the UI break? does Linear disable the webhook?) | Decides whether C1 is needed, and whether it must return 200 |
| **S4** | Do tokens coexist, and does a scope change revoke others? | Mint token T1 then T2 with the same scopes; both pass `viewer`. Mint T3 with `scope=read`; re-test T1 and T2. `POST /oauth/revoke token=T2`, then re-test T1 | T1 and T2 coexist, T3 revokes both (per docs), and revoking T2 leaves T1 → confirms the per-machine model and `lin agent logout` semantics |
| **S5** | Behaviour of an authorization-code `actor=app` install (closes Option B and review 03's questions) | On a second app with no client credentials, run a PKCE install twice: (a) the same admin with `prompt=consent`, (b) a second admin. After each, test the earlier access token with `viewer`, and refresh the earlier refresh token | Documents B's failure mode precisely (for the article and the README) |
| **S6** | Switching grants | Using the S5 app, enable client credentials and mint a token; test the authorization-code token | Confirm "replaces" [S3] → never mix grants on one app |
| **S7** | Are user tokens refused? | With (a) a personal API key and (b) an `actor=user` OAuth token, run `agentSessionCreateOnIssue` and `agentActivityCreate` on the S2 session | Both error → capture `extensions.code` and the message, so `lin` can detect them and switch to mirror mode (D) |
| **S8** | Minimum scopes | Mint tokens with `read,comments:create`, `read,issues:create` and `read,write`; repeat S2 with each | Pin the smallest scope set that works (all machines must use the same one) |
| **S9** | Detect `stop` and prompts without webhooks | Reply in the session thread and click **Send stop request**, then run `query($s:String!,$t:DateTimeOrDuration!){ agentActivities(first:10, filter:{agentSessionId:{eq:$s}, type:{eq:"prompt"}, createdAt:{gt:$t}}){ nodes{ id signal createdAt content{ ... on AgentActivityPromptContent{ body } } } } }`. Also try `wss://api.linear.app/graphql` (`graphql-transport-ws`) with `connection_init` payload `{"Authorization":"Bearer <app token>"}` and `subscription{ agentActivityCreated{ id signal agentSession{ id } } }` | Polling sees `signal: stop` → PreToolUse stop hook. Subscription works → E1 for real-time |
| **S10** | Team access and private teams | Repeat S2 on `SPK-2` (private team) | Expect a failure until the admin grants the team → produce a clear error and hint |
| **S11** | Programmatic app creation (zero-click setup) | Log in to a public test app with `actor=user`, `scope=read,write,oauth:create` as admin, then run `mutation{ oauthApplicationCreate(input:{ name:"Codex (spike)", developer:"lin (community CLI)", developerUrl:"https://github.com/<repo>", redirectUris:["http://127.0.0.1:47801/callback"], grantTypes:[authorization_code, client_credentials], idempotencyKey:"lin-spike-codex" }){ success clientSecret application{ id clientId } } }`. Repeat as the **non-admin** | Admin success → `lin agent setup` needs zero manual steps, and A2 per-harness apps become cheap. Failure → use the manifest URL |
| **S12** | Stale and heartbeat | Leave an S2 session idle for 31 min, check `status` and `plan`, then send a `thought` and `agentSessionUpdate(plan)` | Confirms the plan wipe [SDL] and recovery → set the heartbeat interval |
| **S13** | Comment-mirror fallback (D) | With a user token: `commentCreate(input:{ id:"<uuid>", issueId:"SPK-1", body:"🤖 **Claude Code** (via lin) is working…\n- [ ] step" })`, then `commentUpdate(id:"<uuid>", input:{ body:"…- [x] step" })` ×3 | Check notification noise for issue subscribers (edits vs. new comments) → throttle policy |

**S2 sequence (app token)**
```graphql
mutation { agentSessionCreateOnIssue(input:{ issueId:"SPK-1",
  externalUrls:[{label:"Terminal run", url:"https://github.com/<repo>"}] }) {
  success agentSession { id slugId status url appUser { name } creator { id } } } }

mutation($s:String!) { agentActivityCreate(input:{ agentSessionId:$s,
  content:{ type:"thought", body:"Started by https://linear.app/<org>/profiles/<user> from a local terminal" } }) {
  success agentActivity { id } } }

mutation($s:String!) { agentSessionUpdate(id:$s, input:{ summary:"Fix flaky test",
  plan:[{content:"Reproduce",status:"inProgress"},{content:"Fix",status:"pending"}] }) { success } }

mutation($s:String!) { agentActivityCreate(input:{ agentSessionId:$s, ephemeral:true,
  content:{ type:"action", action:"Editing", parameter:"src/foo.ts" } }) { success } }

mutation($s:String!) { agentActivityCreate(input:{ agentSessionId:$s,
  content:{ type:"response", body:"Done. PR: https://github.com/<repo>/pull/1" } }) { success } }

query($s:String!) { agentSession(id:$s) { status plan externalLinks { url label }
  activities(first:20) { nodes { id ephemeral content { __typename } } } } }
```
**Record for each step:** HTTP status, `errors[].extensions`, the `X-Complexity` header (this also closes review 01 #4), and a screenshot of the issue.

**Exit rule for day one**
- S1 + S2 (or S1 + S3 with a 200 sink) pass → M4 stays in v1 and leads the demo.
- Otherwise ship D as the headline (§3).

---

## 6. Open questions

1. **Is the session UI gated on the `AgentSessionEvent` webhook category**, and does a *disabled* webhook hide it again? (S2/S3.) Linear's docs imply the UI is gated [S7], and Cyrus's setup guide calls the category "REQUIRED - makes Cyrus appear as agent" [S13].
2. What does a **second ordinary `actor=app` authorization** return: a coexisting pair, the existing installation's tokens, or an error? The docs say only that it "does not update an existing installation" [S4]. (S5.)
3. What is a Linear **"workload identity token"** [SDL]? If it means OIDC federation (for example from GitHub Actions), CI could skip the shared secret entirely. Ask Linear (developer Slack).
4. Does `oauthApplicationCreate` (ALPHA) accept calls from a third-party public app, and does creating an app with `client_credentials` need *owner* rather than admin rights? (`oauthApplicationUpdate` needs an owner in some cases [SDL].) (S11.)
5. Is there an activity-specific rate limit beyond 5,000 req/h per app user? With many teammates sharing one app user, budget about 60 activities per run-hour. 20 parallel runs then use about 1,200 req/h. [UNVERIFIED]
6. Can subscriptions authenticate with an app token (E1)? (S9.)
7. Does a Workbench local run create an `AgentSession` visible on the issue? This shapes the exact positioning sentence. Check in the desktop app if beta access is granted.
8. Brand and directory: should the agent app later be listed in Linear's integration directory (which implies C2)? Defer until after launch [review 02 #4].

---

## Sources

- [S1] Linear GraphQL SDL (`agentSessionCreateOnIssue/OnComment`, `agentActivityCreate`, `AgentActivityCreateInput`, `AgentSessionUpdateInput`, `AgentSession.creator/plan/status`, `AgentActivityFilter`, `Subscription.agentActivityCreated`, `oauthApplicationCreate/Update`, `OAuthApplicationCreateInput`, `WebhookResourceType`, `OrganizationSecuritySettingsInput.apiSettingsRole`, `CommentCreateInput.createAsUser`), fetched 2026-12-12: https://raw.githubusercontent.com/linear/linear/master/packages/sdk/src/schema.graphql
- [S2] Linear Developers, Agents: Getting Started: https://linear.app/developers/agents
- [S3] Linear Developers, OAuth 2.0 authentication (token lifetimes; "When credentials become invalid"; client credentials tokens; secret rotation): https://linear.app/developers/oauth-2-0-authentication
- [S4] Linear Developers, OAuth actor authorization (token renewal; changing an installation's scopes; `createAsUser`): https://linear.app/developers/oauth-actor-authorization
- [S5] Linear Docs, API and Webhooks ("Create and manage webhooks and OAuth applications in Settings > Administration > API. Admin permissions … are necessary"): https://linear.app/docs/api-and-webhooks
- [S6] Linear Developers, OAuth application manifests (pre-filled creation URL; webhook URL rules): https://linear.app/developers/oauth-app-manifests
- [S7] Linear Developers, Developing the Agent Interaction (session webhooks; "customers will begin seeing Agent Session UI"; proactive sessions; plans; mentions): https://linear.app/developers/agent-interaction
- [S8] Linear Developers, Webhooks (public HTTPS, non-localhost; retries; "might be disabled"): https://linear.app/developers/webhooks
- [S9] Linear Docs, Workbench (local coding agents; private chats; beta): https://linear.app/docs/workbench
- [S10] Linear Developers, Interaction Best Practices (10 s first response; 30 min stale): https://linear.app/developers/agent-best-practices
- [S11] Linear Developers, Signals (`stop`, `auth`, `select`): https://linear.app/developers/agent-signals
- [S12] `linear/claude-managed-agents-demo` (README, `src/oauth.ts`: `actor=app`, per-org token store): https://github.com/linear/claude-managed-agents-demo
- [S13] Cyrus: `docs/SELF_HOSTING.md`, `docs/member-devices.md`, `apps/cli/src/commands/SelfAuthCommand.ts`, `packages/edge-worker/src/sinks/LinearActivitySink.ts`: https://github.com/ceedaragents/cyrus
- [S14] Vercel KB, Build a Linear agent with Vercel Connect: https://vercel.com/kb/guide/linear-agent-vercel-connect
- [S15] npm `lokio-linear-agent-runner` README (API key; reports via comments): https://www.npmjs.com/package/lokio-linear-agent-runner
- [S16] `eve` Linear channel docs (proactive sessions), found via web search 2026-12-12: https://app.unpkg.com/eve@0.65.0/files/docs/channels/linear.mdx
- [S17] Linear Workbench marketing page ("Local agents", "take over in the terminal"): https://linear.app/workbench
- [S18] Linear Agent Interaction Guidelines: https://linear.app/developers/aig
- Internal: [03-agent-platform-and-sdk.md](03-agent-platform-and-sdk.md), [04-authentication.md](04-authentication.md), [01-graphql-api.md](01-graphql-api.md), [proposal 01 §2.6, §3.3, §3.6, §5.8](../proposal/01-cli-proposal.md), [review 01 #1, #5, #14](../review/01-cli-review-technical.md), [review 02 #2, #7, #8](../review/02-cli-review-product.md), [review 03](../review/03-cli-review-security.md)
