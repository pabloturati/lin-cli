# 04 — Authentication for an agent-first Linear CLI

*Research date: 2026-12-12. Citation keys `[Sn]` refer to the Sources list at the end. Two markers are used throughout:*
- ***[probe]*** *means we checked it ourselves on 2026-12-12, either with unauthenticated `curl` or with local experiments on macOS (Darwin 27, Apple Silicon, Bun 1.4.5).*
- ***[UNVERIFIED]*** *means the claim is an inference, rests on one secondary source, or needs a Linear account or registered OAuth app to confirm.*

---

## TL;DR

**Linear supports public OAuth clients.** A distributed CLI can do a browser login with **Authorization Code + PKCE (S256), no client secret** [S1][S7]. This is the main finding, and it rules out the classic "the CLI can't keep a secret" problem.
- Linear's docs say `client_secret` is optional for PKCE code exchanges and PKCE refreshes [S1].
- The authorization-server metadata at `api.linear.app` lists `token_endpoint_auth_methods_supported: [..., "none"]` and `code_challenge_methods_supported: ["S256"]` [S7][probe].
- The market leader, schpet/linear-cli, already ships exactly this: a built-in public client id, PKCE, and a loopback redirect at `http://127.0.0.1:47653/oauth/callback`. The source says "no client secret exists anywhere" [S27].
- We do not need a proxy, an embedded secret, or users registering their own app.

**Token lifetimes**
- User OAuth access tokens last **24 h**. Each one comes with a **rotating refresh token** that lasts **30 days** from issuance. Refreshing returns a new pair, and making API calls does *not* extend either lifetime [S1].
- The rollout was announced 2025-09-18:
  - New apps have issued refresh tokens since **2025-10-01**.
  - **All** apps were migrated by **2026-04-01** [S5][S1].
- If a refresh response is lost, you can retry with the same refresh token for up to **30 minutes** [S1].
- **Consequence:** a token store that agents hit from many parallel processes needs a **cross-process refresh lock**. Otherwise one process's rotation kills the other's token [S27][S30].

**Flows Linear does not support**
- **No device authorization grant (RFC 8628).** The metadata has no `device_authorization_endpoint`, and the docs don't mention one [S7][S1][probe].
- For SSH or headless machines, the options are:
  - the "paste the redirect URL back" fallback;
  - SSH port-forwarding;
  - a personal API key via environment variable.

**Redirect URIs probably need exact port matches [UNVERIFIED]**
- schpet's code says "Linear matches it exactly, port included" [S27]. That deviates from RFC 8252 §7.3, which requires servers to accept any port on loopback redirects [S14].
- An app can register up to **32 redirect URIs** [S9]. So we register a few fixed `127.0.0.1` ports and fall back between them.
- Verify this on day one with our own app.

**Personal API keys remain essential, for CI, agents and sandboxes**
- Keys are created at *Settings > Account > Security & Access*.
- Access is either full, or restricted to **Read / Write / Admin / Create and update issues / Create comments**. Keys can also be **limited to specific teams**.
- Admins can stop Members from creating keys [S2].
- Keys are sent as `Authorization: <KEY>`, with **no** `Bearer` prefix. OAuth tokens use `Bearer` [S3].
- Linear documents no expiry for keys. A secondary source says they don't expire [UNVERIFIED].

**Recommended design**
- **Both credential types are first-class.**
  1. `auth login` does a browser OAuth PKCE login against our own public Linear OAuth app. The app has client credentials **disabled**, and its secret is never shipped.
  2. `auth login --with-token` reads an API key from stdin.
- Secrets go in the **OS keychain**. With Bun, the built-in `Bun.secrets` works inside a `bun build --compile` binary on macOS [probe]; there is a code-signing caveat, see §5.3.
- A plaintext 0600 file is **opt-in only**.
- `LINEAR_API_KEY` in the environment overrides everything, for CI and agents.
- Named **profiles** support multiple workspaces.
- The CLI **never prints a token** unless explicitly asked.

---

## 1. Personal API keys

| Aspect | Finding | Source |
|---|---|---|
| Creation | "Admins and permitted Members can create personal API keys from *Settings > Account > Security & Access*." | [S2] |
| Permissions | Either full access to everything the user can access, or restricted to **Read, Write, Admin, Create and update issues, Create comments**. `fileUpload` needs *Create and update issues* or *Create comments*, not Write. | [S2] |
| Team restriction | "You can also limit an API key's access to specific teams in your workspace." | [S2] |
| Admin control | *Settings > Administration > API > Member API keys* lets admins stop Members from creating keys. Admins can always create keys. | [S2] |
| Revocation | Existing keys can be viewed and revoked in the same settings page. | [S2] |
| Header | `Authorization: <API_KEY>`. No `Bearer`. | [S3] |
| Expiry | Not documented by Linear. A third-party guide says keys do not expire until revoked. **[UNVERIFIED]** | [S2], search result |
| Rate limit | 2,500 requests/h and 3,000,000 complexity points/h. The quota is per user and shared by all of that user's keys. | [S4] |
| Data residency | User-created API keys are always stored in the US, whatever the workspace's region. | [S11] |
| Format | Keys commonly start with `lin_api_`. Linear's docs don't state this. **[UNVERIFIED]** It is useful for redaction and type detection, but must not be relied on. | observed in community tools |

**What this means for us.** A key restricted to *Read*, or to *Read + Create comments*, plus a team restriction, is the most tightly scoped credential Linear offers a user today. It is the right default to recommend for agents and CI (§7). A key's permissions cannot be read back through any documented API. So `auth status` can only report what we can observe, such as `viewer`, organization and team access, and not the key's permission checkboxes [UNVERIFIED: we did not find a documented "key scopes" query].

---

## 2. OAuth 2.0 in Linear

### 2.1 Endpoints and parameters [S1][S7]

| Item | Value |
|---|---|
| Authorize | `GET https://linear.app/oauth/authorize` |
| Token | `POST https://api.linear.app/oauth/token` (form-encoded) |
| Revoke | `POST https://api.linear.app/oauth/revoke` (form field `token`, optional `token_type_hint=access_token\|refresh_token`) |
| AS metadata | `https://api.linear.app/.well-known/oauth-authorization-server` [probe] |
| Authorize params | `client_id`, `redirect_uri`, `response_type=code`, `scope` (**comma-separated**), `state`, `prompt=consent`, `actor=user\|app`, `code_challenge`, `code_challenge_method` |
| Client auth | HTTP Basic or form params. With PKCE, `client_id` alone is enough. |

The metadata as fetched on 2026-12-12 [probe]:

```json
{"issuer":"https://api.linear.app",
 "authorization_endpoint":"https://linear.app/oauth/authorize",
 "token_endpoint":"https://api.linear.app/oauth/token",
 "revocation_endpoint":"https://api.linear.app/oauth/revoke",
 "response_types_supported":["code"],
 "grant_types_supported":["authorization_code","refresh_token","client_credentials","urn:ietf:params:oauth:grant-type:jwt-bearer"],
 "token_endpoint_auth_methods_supported":["client_secret_post","client_secret_basic","none"],
 "code_challenge_methods_supported":["S256"],
 "dpop_signing_alg_values_supported":["ES256","RS256","ML-DSA-87"]}
```

Notable points:
- **`none` is a supported client authentication method.** Public clients are first-class.
- **Only S256 is listed.** The docs still mention `plain`. The changelog for 2026-10-08 says Linear "Required an explicit S256 method for PKCE authorization requests" [S6]. Always send `code_challenge_method=S256`.
- **No `device_authorization_endpoint` and no `registration_endpoint`** on `api.linear.app`. Dynamic client registration exists only on `mcp.linear.app` (§2.8).
- **DPoP (RFC 9449) is advertised.** `@linear/sdk/oauth` ships DPoP helpers (see doc 02). Linear's public OAuth docs don't describe it [UNVERIFIED].
- **`jwt-bearer` is a supported grant.** It is probably behind "Enterprise-managed authorization for MCP" through Okta (changelog 2026-08-13) [S6]. Out of scope for us.

### 2.2 Scopes [S1]

| Scope | Meaning | Actor |
|---|---|---|
| `read` | Read access. Always present, and the default. | both |
| `write` | Write access to the user's account | both |
| `issues:create` | Create and update issues, attachments, subscriptions, uploads | both |
| `comments:create` | Create comments and upload files. Cannot edit comments. | both |
| `timeSchedule:write` | Time schedules | both |
| `admin` | Admin-level endpoints. Request only when needed. | **user only** |
| `oauth:create` | Create OAuth applications | — |
| `customer:read` / `customer:write`, `initiative:read` / `initiative:write`, `customView:read` | Extra data scopes | **app only** |
| `app:mentionable`, `app:assignable` | Agent features: mentioning the app, and delegating issues to it | **app only** |

For a human-operated CLI, the default should be `read,write`. Users can opt into narrower sets: `read` alone, or `read,issues:create,comments:create`. We should never request `admin`.

### 2.3 Tokens, lifetimes, refresh, revocation

**Authorization-code tokens** [S1]
- The access token lasts 24 h; the docs' example shows `expires_in: 86399`.
- The refresh token **expires 30 days after issuance**. Each refresh returns a **new access + refresh pair**, and the new refresh token gets a fresh 30 days. API requests do not extend either lifetime.
- **What this means:** a user who doesn't run the CLI for 30 days must log in again. schpet's docs say the same: "A login unused for 30 days expires" [S27].

**Rotation**
- Using a refresh token invalidates the previous pair. Nango says so explicitly [S30], and schpet's source relies on it: "Linear rotates the refresh token on every refresh, so two processes refreshing the same grant at once would leave one of them with a dead token" [S27].
- Linear's docs give only the lost-response rule: "retry with the same refresh token within 30 minutes of the original successful refresh" [S1].
- What a *concurrent* second refresh returns is not documented [UNVERIFIED].

**Errors and limits**
- An expired, revoked or unknown refresh token returns `invalid_grant`. The fix was logged in the changelog on 2026-10-22 [S6].
- "OAuth token requests are now rate limited" (2026-11-12) [S6]. This is another reason to refresh single-flight and never in a loop.

**Timeline** [S5][S1]
- **2025-09-18:** short-lived tokens announced.
- **2025-10-01:** new apps issue refresh tokens by default.
- **2026-04-01:** all apps migrated.
- Apideck says pre-2026 apps needed an "Allow refresh tokens" toggle [S38, secondary].

**Revocation**
- `POST /oauth/revoke` with `token=`. It returns 200 if the token was revoked, 400 if it could not be revoked, and 401 if the token could not be used to authenticate [S1].
- Explicit revocations appear in the audit log (2026-09-24) [S6].
- **Open:** does revoking the refresh token also kill the current access token? To be safe, revoke both.
- Deleting the OAuth app revokes all of its tokens [S1].

**Rate limits for OAuth apps**
- 5,000 requests/h and 2,000,000 complexity points/h, per user or app user [S4].
- So OAuth gets **double the request budget of an API key but fewer complexity points**. That is worth noting in the benchmark.

### 2.4 `actor=user` vs `actor=app`, and `client_credentials`

**`actor=user` (the default)**
- Actions are attributed to the authorizing human.
- This is what a personal CLI wants [S1].

**`actor=app`**
- Actions are attributed to an app user. This mode is meant for agents and service accounts.
- Installing requires a **workspace admin**, who picks the teams the app can access.
- It cannot be combined with `admin` scope [S1][S12].
- It unlocks `app:assignable` and `app:mentionable`, and with them the Agent platform features covered in doc 03.

**`client_credentials`** [S1][S5]
- Added 2025-09-18. It must be **enabled per app**.
- It returns a 30-day app-actor token with **no refresh token**. The token can access all public teams, and that can be adjusted.
- Rotating the client secret invalidates client-credentials tokens.
- There is a limit of 1,000 tokens per app per workspace.
- It **requires the client secret**. So it is only suitable when the secret sits in a server or a CI secret store. It is **never** suitable for a distributed binary.

**Security implication for our public app**
- **Never enable client credentials on the app whose id we ship.**
- If the (unused) client secret ever leaked, client credentials would let anyone mint app-actor tokens for workspaces where the app is installed.
- Keeping the grant off makes the secret worthless.

### 2.5 Redirect URI rules

**What Linear documents** [S9]
- Redirect URIs must be "absolute HTTP or HTTPS URL"s.
- 1 to 32 of them, all unique.
- The loopback and private-network bans in the manifest docs apply to **webhook URLs only**, not to redirect URIs.
- Docs examples use `http://localhost:3000/oauth/callback` [S1].

**Loopback works in practice**
- schpet registers `http://127.0.0.1:47653/oauth/callback` [S27].
- nesszer's tests use `http://localhost:8484/callback` [S28].
- joa23 defaults to port 37412 (doc 06).

**Port matching is exact [UNVERIFIED]**
- schpet's code comment says: "Linear matches it exactly, port included" [S27].
- Every Linear CLI we found uses a **fixed** port. That is consistent with exact matching.
- **No wildcard ports are documented.** RFC 8252 §7.3 says servers "MUST allow any port to be specified at the time of the request for loopback IP redirect URIs" [S14]. Linear appears not to follow it.
- We could not test this without a registered app. Validation happens client-side after login: the authorize page returned an identical 42 KB SPA shell for a valid redirect, a different port, and a foreign host [probe].

**Recommendations**
- Use `127.0.0.1`, not `localhost`. RFC 8252 §8.3 says `localhost` is "NOT RECOMMENDED" [S14].
- Bind the listener to the loopback interface only.

### 2.6 Workspace selection

- `prompt=consent` forces the consent screen. The docs call it "useful for connecting multiple workspaces" [S1].
- schpet always sends it so that the workspace chooser appears [S27].
- After the exchange, query `viewer { id name email } organization { id name urlKey }` to name and key the profile.

### 2.7 Admin gates that can block an OAuth login

- **Third-party application approvals**, available on any paid plan [S10].
  - When enabled, a member authorizing our app sees a "request approval" screen until an admin approves the app.
  - The docs don't say whether this covers PKCE public apps specifically. Assume it does [UNVERIFIED].
- **Member API keys** can be disabled by admins [S2].
- A user in a locked-down workspace might therefore be able to use only one of the two methods. This is a strong argument for supporting **both**.
- Error messages should name the specific gate. For example: "Your workspace requires admin approval for third-party apps; ask an admin, or use an API key."

### 2.8 The MCP server's authorization server (and why we should not piggy-back on it)

- `mcp.linear.app` runs its own OAuth server with **dynamic client registration** (`/register`), CIMD (`client_id_metadata_document_supported: true`), PKCE S256 and `none` client auth. Its `resource` is `https://mcp.linear.app/mcp` [S8][probe].
- The community CLI **dkarter/lnr** registers a DCR client at `mcp.linear.app/register` on every login, using a random loopback port (`127.0.0.1:0`). It sends `resource=https://mcp.linear.app/mcp` and then uses the resulting token against `api.linear.app/graphql` [S29].

**This is not recommended for us:**
- The tokens are minted for the MCP resource. Whether `api.linear.app` keeps accepting them is undocumented and could change at any time [UNVERIFIED that it works today].
- The consent screen shows a self-asserted, dynamically registered client name.
- It is not how Linear intends third-party tools to integrate. That matters for a portfolio piece aimed at Linear.

It is worth knowing about, and it explains why lnr can use random ports.

---

## 3. The core problem: a distributed CLI cannot keep a secret

RFC 8252 §8.5 says secrets "statically included as part of an app distributed to multiple users" should not be treated as confidential [S14]. RFC 7636 (PKCE) was designed for exactly this case [S15]. RFC 9700 (OAuth Security BCP) requires that refresh tokens for public clients be sender-constrained or rotated [S17]. Linear rotates them [S1].

### Options compared

| Option | How it works | Pros | Cons | Verdict |
|---|---|---|---|---|
| **A. PKCE public client (our own app, embedded `client_id`)** | Authorize with S256 to a loopback redirect, then exchange the code with `client_id` + `code_verifier` and no secret | Standard (RFC 8252/7636). Supported by Linear [S1][S7]. No infra. Proven by schpet [S27]. Refresh works without a secret [S1]. | The client id is public, so anyone can show "linear-agent-cli" on a consent screen. Mitigated: tokens only go to the loopback redirect on the user's own machine, and PKCE binds the code to the initiator. Exact-port matching [UNVERIFIED] means pre-registering ports. | **Recommended** |
| B. Embed the client secret | Ship the secret in the binary and use the confidential-client flow | Works with any OAuth server | The secret is extractable (`strings`), so it's not a secret (RFC 8252 §8.5). If client credentials were ever enabled, a leaked secret mints app tokens. Rotating it breaks every installed copy. Signals poor security craft to Linear. | **Reject** |
| C. Hosted token-exchange proxy | The CLI gets the code, a small server holding the secret exchanges it and returns tokens | Keeps the secret server-side. Could add telemetry and kill-switches. | Unnecessary: Linear already supports public clients. Adds infrastructure, uptime, cost and a privacy and trust liability, since tokens transit our server. The proxy can't authenticate *which* CLI is calling, so it adds no real identity assurance. Every refresh would also need the proxy. | **Reject**, unless Linear ever removes public-client support |
| D. Users register their own OAuth app | Users paste their own client id (and secret) | No shared app. Users control the scopes. | Heavy friction: needs workspace **admin** to reach *Settings > Administration > API* [S2]. joa23 does this, and doc 06 calls it "heavy OAuth-app setup friction". | **Offer as an override only** (`LINEAR_OAUTH_CLIENT_ID`, as schpet does [S27]). It is also the path to `client_credentials` in CI (§7.3). |
| E. API key only | User pastes a personal API key | Simplest. Works headless. Fine-grained permissions plus team restriction. No expiry, so no refresh logic. | Manual copy and paste. Long-lived bearer secret. Members may be blocked by admins [S2]. No "polished" feel. Lower request budget (2,500/h vs 5,000/h) [S4]. | **Keep as a first-class second path**, not the only one |
| F. Device flow | User enters a code at a verification URL | Ideal for SSH and headless | **Not supported by Linear** [S7][S1][probe] | Not possible. Revisit if Linear adds it. |
| G. MCP DCR piggy-back | See §2.8 | No app registration. Random ports. | Undocumented token audience, fragile, off-label | **Reject** |

**Recommendation: A + E, with D as an escape hatch.** This matches the strongest competitor, schpet. So OAuth alone is *table stakes, not a differentiator*. We can still match it and beat it on agent ergonomics (§7–8).

---

## 4. Recommended login flow (OAuth)

1. **Resolve the client id.** Use `LINEAR_OAUTH_CLIENT_ID` if set, otherwise the built-in public id.
2. **Bind a listener.** Use `127.0.0.1` on the first free port of a small registered set, for example `47801, 47802, 47803`. Choose ports away from schpet's 47653 to avoid collisions when both are installed. Register all of them on the app; the limit is 32 [S9].
3. **Generate PKCE and state.** A 32-byte random verifier, the S256 challenge, and a ≥128-bit random `state`.
4. **Open the browser.** Use `open` on macOS or `xdg-open` on Linux, with:
   `https://linear.app/oauth/authorize?client_id=…&redirect_uri=http://127.0.0.1:PORT/callback&response_type=code&scope=read,write&actor=user&prompt=consent&state=…&code_challenge=…&code_challenge_method=S256`
   Also print the URL to **stderr** in case the browser doesn't open.
5. **Handle the callback.**
   - Accept only `GET /callback` and check `state` (constant-time compare).
   - Serve a small branded success page ("You can close this tab"), then close the listener.
   - Time out after 5 minutes. Handle `error=access_denied` cleanly.
6. **Exchange the code.** POST to `/oauth/token` with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id` and `code_verifier`. Do not follow redirects, cap the response size, and never log the body. schpet's token client does all of these [S27].
7. **Identify the login.** Query `viewer` and `organization` to get the profile key (org `urlKey`), user email and granted scopes.
8. **Persist and confirm.**
   - Store the grant `{type:"oauth", client_id, access_token, refresh_token, expires_at, scopes}` in the keychain.
   - Store the profile metadata (no secrets) in the config file.
   - Print a one-line confirmation: `Logged in to acme as jane@acme.com (read,write) — profile "acme" (default)`.

**Headless and SSH variants:**
- **`--no-browser`.** Print the URL and wait on the loopback port. The user can forward the port with `ssh -L 47801:127.0.0.1:47801 host`.
- **Paste-back.** If no callback arrives, prompt for the full redirect URL from the browser's address bar and parse `code` and `state` from it. schpet does this [S27].
- **Not interactive.** If there is no TTY and no browser, fail fast with exit code 4 (auth) and a hint to use `LINEAR_API_KEY`.

**Refresh algorithm** (adapted from schpet's well-documented session logic [S27] and Nango's guidance [S30]):
- **Fast path.** Before each request, if the access token has more than 5 minutes left and hasn't been rejected, use it. No lock, no I/O beyond the initial keychain read.
- **Slow path:**
  1. Take an exclusive cross-process lock (a lockfile next to the config, with stale-lock detection).
  2. **Re-read** the grant from the keychain, skipping any cache.
  3. If another process has already rotated it, adopt the new grant. Otherwise refresh (`grant_type=refresh_token`, `client_id`, `refresh_token`).
  4. **Save the new pair before using it.**
  5. Release the lock.
- **Lost response.** On a network failure after sending a refresh, retry with the same refresh token (allowed within 30 minutes [S1]).
- **`invalid_grant`.** Delete nothing automatically. Mark the profile as needing re-login and exit with code 4 and the hint `run: linear-agent auth login --profile acme`.
- **401 on a "fresh" token.** Force at most one refresh per process, then give up.
- Node and Bun have no built-in `flock`. Options include an `O_EXCL` lockfile with PID and mtime staleness, `proper-lockfile` (mkdir-based), or a tiny native helper. This needs a design spike.

---

## 5. Token storage

### 5.1 Platform stores

| Platform | Store | Access paths | Gotchas |
|---|---|---|---|
| macOS | Login Keychain (generic password items) | Security.framework (native), or `/usr/bin/security` CLI | Item ACLs are tied to the creating binary's **code signature (designated requirement)**. Unsigned or ad-hoc-signed binaries get a hash-based identity, so each upgraded binary may trigger an "allow access" prompt [S37]. nesszer warns that unsigned macOS builds may re-prompt (doc 06). Items created through `/usr/bin/security` trust that Apple-signed tool, so upgrades don't prompt. schpet chose this route for that reason [S27]. |
| Linux | Secret Service D-Bus API (gnome-keyring, KWallet, KeePassXC) | libsecret, D-Bus directly, or `secret-tool` CLI | Often **absent** on headless servers, containers, WSL and CI. go-keyring expects a `login` collection [S36]. `@napi-rs/keyring` **silently falls back to the kernel keyutils keyring, which "will not persist across reboots"**, unless the store is pinned [S33]. |
| Windows | Credential Manager (DPAPI) | Win32 `Cred*` APIs | Blob size limit of about 2.5 KB. Bun notes `persist: "local"` vs `"enterprise"` (the default, which roams) [S31]. "local" suits per-device refresh tokens. |

### 5.2 Node and Bun library options

| Option | Mechanism | Status | Works in `bun build --compile`? | Notes |
|---|---|---|---|---|
| **`Bun.secrets`** (built in) | Keychain Services / libsecret / Credential Manager | Introduced in Bun 1.2.21 (2025-08-25) [S31]. The docs say "new and experimental". | **Yes, on macOS [probe]**: a compiled Bun 1.4.5 binary ran set/get/delete in 23.9 / 4.2 / 5.6 ms. Linux and Windows not tested [UNVERIFIED]. | No dependency. Async, runs on a thread pool, zeroes password memory [S31]. Linux requires a running Secret Service daemon [S31]. How libsecret is loaded (dlopen?) is undocumented [UNVERIFIED]. The binary is **ad-hoc signed** (`codesign -dv` shows `Signature=adhoc`) [probe], so the upgrade-prompt risk applies. |
| `@napi-rs/keyring` | N-API binding to Rust `keyring-core`. Linux uses D-Bus Secret Service with vendored, statically linked libdbus, falling back to keyutils. macOS uses Security.framework. Windows uses Credential Manager. [S33] | Active (pushed 2026-12-09). This is the community keytar replacement [S33]. | Bun can embed `.node` addons in compiled executables since v1.0.23 [S32]. You must require the **per-target** prebuilt `.node` file directly, which complicates cross-compiling [UNVERIFIED in practice]. | Pin `{ linux: { store: 'secret-service' } }` to avoid non-persistent keyutils [S33]. Has sync and async APIs and machine-readable error codes. Linux binaries are AFL-2.1/GPL-2.0 because of libdbus [S33]. |
| `keytar` | C++ addon | **Archived** (repo archived; last push 2022-12-12) [S34] | n/a | Do not use. Unpatched, and VS Code dropped it (search result). |
| `cross-keychain` | Native Security.framework bindings where available, falling back to CLI backends (`security`, Secret Service) or a file [S35] | Small (20 stars, pushed 2026-11-08) | Unknown [UNVERIFIED] | Interesting fallback chain. Too young to depend on for a security-critical path. |
| Shell out to OS tools | macOS: `/usr/bin/security`. Linux: `secret-tool` (from libsecret-tools). Windows: no good built-in CLI (`cmdkey` cannot read secrets back). | Proven in production: go-keyring uses `/usr/bin/security` on macOS [S36] and gh uses go-keyring; schpet uses `security`, `secret-tool` and Win32 [S27]. | Yes. No native code. | Never pass the secret on argv, where `ps` shows it. schpet feeds `security -i` the command on **stdin** [S27]. Reading is ~10 ms per call on our Mac (10 lookups in 0.099 s) [probe]. `secret-tool` may not be installed. Windows still needs a native path. |

### 5.3 Recommendation for storage

**Use a `SecretStore` interface with three backends, chosen in this order:**
1. **OS keychain.** If we go with Bun (see the runtime doc), start with `Bun.secrets` on all three OSes. There is no dependency, it already works in a compiled binary [probe], and it's fast.
   - Gate this on a **code-signing spike**. Build v1, store a secret, build v2 (a different binary hash), and read it back. Check whether macOS prompts.
   - If it prompts after upgrades, there are two fixes:
     - (a) Sign releases with a stable Developer ID, which keeps the designated requirement stable across versions [S37].
     - (b) Use the `/usr/bin/security` path on macOS for item access, as schpet and go-keyring do.
   - Option (b) is also the fallback if `Bun.secrets` regresses, since it is still experimental.
2. **Environment variables**, always first in *resolution* order (§6), but they are not a *storage* backend.
3. **A plaintext file, opt-in only.**
   - Path: `$XDG_CONFIG_HOME/linear-agent-cli/credentials.json`, or `~/.config/...`, or `%APPDATA%\...`.
   - The directory is `0700` and the file `0600`, created with mode bits at `open()`, not with `chmod` afterwards.
   - Writes are atomic (temp file + rename).
   - It is enabled only with `--insecure-storage`. Follow schpet's explicit `--plaintext`, not gh's silent fallback, which "will fallback to writing the token to a plain text file" [S19][S27].
   - Refuse to read the file if its permissions are wider than 0600, and print a fix hint.

**Keychain layout**
- One item per profile. Service `linear-agent-cli`, account `<profile>`.
- The value is a compact JSON blob, e.g. `{"v":1,"type":"oauth","client_id":"…","access_token":"…","refresh_token":"…","expires_at":"…","scopes":["read","write"]}`, or `{"v":1,"type":"api_key","key":"…"}`.
- A single item keeps the access and refresh tokens atomically consistent.
- This stays well under the platform limits of 2–4 KB [S31].

**Non-secret config**
- `config.toml`: `default_profile`, plus a `[profiles.<name>]` table with `workspace_url_key`, `org_id`, `user_email`, `auth_type`, `scopes`, `storage = "keychain"|"file"`, `created_at`.
- Tokens are never stored in this file.

---

## 6. Resolution order, profiles, multiple workspaces

**Credential precedence, highest first:**
1. **`LINEAR_API_KEY`** in the environment, used as-is (`Authorization: <key>`). This matches the convention of schpet, nesszer and gh-style tools [S27][S28][S21].
2. **`LINEAR_ACCESS_TOKEN`** in the environment, an OAuth bearer from another integration (lnr has a similar `LINEAR_OAUTH_ACCESS_TOKEN` [S29]). Optional; it lets platform-issued tokens be used.
3. **`--profile <name>`** flag.
4. **`LINEAR_PROFILE`** in the environment.
5. **Project pin.** A `profile = "acme"` line in a repo-local config file. Name only, **never a secret**. schpet allows `api_key` in `.linear.toml` and warns it "may be committed" [S27]; we should not allow it at all.
6. **The default profile.**

**Rules**
- **Strict.** If the selected profile is missing or expired, fail. Do not fall back to another workspace's credentials. schpet does the same [S27], and it prevents an agent from writing to the wrong workspace.
- **Env conflicts.** If `LINEAR_API_KEY` is set *and* `--profile` is passed, error. schpet does the same [S27]. Silent shadowing is a well-known flyctl pain point: env tokens overriding or leaking into the saved login [S25].
- **No secret flags.** There is no `--api-key <value>`, because flags leak into shell history and `ps` (clig.dev, via doc 09). Use `--with-token` on stdin or an environment variable instead.
- **Profile names** default to the org `urlKey`. `--profile` at login allows aliases, so two accounts in one workspace are possible but rare.
- **`auth switch`** changes `default_profile` only. gh's model works the same way: with two accounts the switch is automatic, otherwise pick with `--user` or an interactive prompt [S20].

---

## 7. Agents, CI and non-interactive use

### 7.1 Principles

- **No prompts without a TTY.** Every interactive step has a flag equivalent. `--no-input` or `CI=true` forces a hard failure instead of prompting.
- **Stable auth exit code.** Use **4** (matching gh, see doc 09) for "auth required, expired or insufficient". Include machine-readable JSON on stderr with `--json`:
  `{"error":{"code":"auth_expired","message":"OAuth login for profile 'acme' expired (unused >30 days)","hint":"linear-agent auth login --profile acme","retryable":false}}`
- **Never print secrets.**
  - Redact anything that looks like a token in errors, `--verbose` and `--debug` output: `Authorization` headers, `lin_api_…`, and any value from the token store.
  - Never echo the token endpoint's response body. Only show its `error` code; schpet does exactly this [S27].
- **`auth status` shows metadata, not secrets.** It reports source, profile, workspace, user, auth type, scopes, expiry and storage backend. The token is masked as `lin_api_****…a1b2` or omitted.

### 7.2 How Claude Code (or any agent) should use it

**Local developer machine (the common case)**
- The human runs `auth login` once.
- The agent's Bash subprocesses inherit keychain access, so no secret ever enters the agent's context.
- The agent can call `auth status --json` to check readiness.

**Sandboxed or cloud agents (no keychain)**
- Inject `LINEAR_API_KEY` from the platform's secret store.
- Recommend a **dedicated, restricted key**: *Read* (+ *Create comments* / *Create and update issues* as needed), **team-restricted** [S2].
- Linear has no user-level service accounts. For true non-human identity, see §7.3.

**If the agent needs a human login**
- `auth login --no-browser --json` emits `{"verification_url": "...", "waiting_on": "127.0.0.1:47801"}` and blocks.
- The agent relays the URL to the user, and the CLI completes when the browser redirects.
- This is a small but real agent-UX improvement over printing to a TTY.

**Read-only guard**
- `LINEAR_READONLY=1` / `--read-only` refuses mutations client-side, independent of the credential (see doc 09).
- Pair it with a `read`-scoped OAuth login (`auth login --scopes read`) or a Read-only key, for defence in depth.

**Permission recipe for Claude Code.** Ship docs with a settings snippet:
- **Deny:** `Bash(linear-agent auth token*)`, reads of the plaintext credentials file, and `Bash(security find-generic-password*)`.
- **Allow:** read-only commands.
- **Prompt:** mutations.

**`auth token`**
- gh offers `gh auth token` for piping, which is useful for scripts but is the easiest exfiltration path for an agent.
- **Proposal:** provide it, but require `--reveal`, print nothing when stdout is a TTY unless `--reveal` is given, and document it as "for scripts, never for agents".
- **Open question:** omit it entirely in v1?

### 7.3 CI

1. **Simplest:** `LINEAR_API_KEY` as a CI secret, with a restricted, team-scoped key.
2. **Bot identity (v2 idea):** the user's org registers its own OAuth app with client credentials enabled. CI sets `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET`, and the CLI mints a 30-day `app`-actor token via `grant_type=client_credentials` [S1]. Actions show as the app ("Release bot"), not a human.
   - This is exactly what client credentials is for, and the secret stays in CI.
   - Note the 1,000-tokens-per-app-per-workspace cap. Cache the token for the job's lifetime and don't mint one per command [S1].
3. **Precedent:** Vercel's CLI now exchanges CI OIDC tokens for short-lived CLI tokens (search result [S23]). Linear has no equivalent. Its `jwt-bearer` grant is tied to enterprise IdPs [S7][S6].

---

## 8. Proposed UX

```
linear-agent auth login                       # browser OAuth (PKCE); picks workspace; saves profile
    --profile <name>                          # name the profile (default: workspace urlKey)
    --scopes read|read,write|read,issues:create,comments:create
    --no-browser                              # print URL; wait on loopback (SSH: port-forward or paste-back)
    --with-token                              # read API key (or OAuth token) from stdin, validate via `viewer`
    --insecure-storage                        # allow 0600 file when no keychain
    --json                                    # machine-readable progress/result (agents)
linear-agent auth status [--profile x|--all] [--json] [--offline]
                                              # profiles, active marker, source (env/keychain/file),
                                              # user, workspace, scopes, expiry; live `viewer` check unless --offline
linear-agent auth switch [<profile>]          # set default profile (prompt only if TTY and ambiguous)
linear-agent auth logout [--profile x|--all] [--local-only]
                                              # OAuth: revoke refresh + access token, then delete;
                                              # API key: delete locally, print revoke URL (Settings › Security & Access)
linear-agent auth token --reveal [--profile x]   # scripts only; documented as agent-unsafe (open question)
```

**Example `auth status --json`:**

```json
{"active":"acme","profiles":[
  {"name":"acme","default":true,"source":"keychain","type":"oauth","workspace":"acme","user":"jane@acme.com",
   "scopes":["read","write"],"access_expires_at":"2026-12-13T18:02:11Z","refresh_expires_at":"2027-01-11T18:02:11Z","valid":true},
  {"name":"side","default":false,"source":"keychain","type":"api_key","workspace":"side-proj","user":"jane@x.dev","valid":true}],
 "env_override":null}
```

**How polished CLIs compare:**

| CLI | Primary login | Headless | Storage | Env override | Notes |
|---|---|---|---|---|---|
| `gh` | Browser flow with a one-time device code (`--clipboard` copies it) [S19] | Same flow (device code), `--with-token` stdin [S19] | System credential store; **auto-falls back** to plaintext [S19] | `GH_TOKEN` > `GITHUB_TOKEN`, overrides stored credentials [S21] | `gh auth switch` for multiple accounts [S20]. GitHub's device flow must be enabled per app [S22]. |
| Vercel | OAuth 2.0 **device flow** since 2025-09-12. Email and provider logins deprecated, removed 2026-02-26 [S23] | Approve on any device; check location and IP [S23] | not stated | token flag/env | Can exchange CI OIDC tokens for CLI tokens [S23] |
| Stripe | Browser + **pairing code** shown in both places. Mints **restricted keys valid 90 days** [S24] | `stripe login --interactive` takes a pasted key [S24] | `~/.config/stripe/config.toml` (plaintext) [S24] | `--api-key` / env | Moving gradually to OAuth sign-in [S24] |
| flyctl | Browser session [S25] | tokens | `~/.fly/config.yml` [S25] | flag > `FLY_ACCESS_TOKEN` > `FLY_API_TOKEN` > config [S25] | Env token once leaked into the config file; `logout` revoked the env token until v0.4.106 [S25] |
| Railway | Browser [S26] | `--browserless` pairing code [S26] | config file | `RAILWAY_TOKEN` / `RAILWAY_API_TOKEN` [S26] | Users report login loops when an env token conflicts [S26] |
| schpet/linear-cli | Prompt: API key (default) or OAuth PKCE [S27] | Paste-back or forward port 47653 [S27] | Keyring (`security`, `secret-tool`, Win32); `--plaintext` opt-in [S27] | `LINEAR_API_KEY` first [S27] | Lock-protected refresh; `auth migrate`; `--local-only` logout [S27] |

**Lessons we're adopting:**
- **From Stripe:** a confirmation or pairing code is valuable when the browser might be on another device. Linear's flow doesn't support codes, so `state` plus a loopback redirect is the equivalent.
- **From flyctl and Railway:** environment tokens must never be persisted and never be revoked by `logout`. We should report clearly when an env var is shadowing a stored login.
- **From gh:** `--with-token` on stdin, `auth status` as the single source of truth, and `auth switch`.
- **Where we depart from gh:** **no silent plaintext fallback**.

**Where we can beat schpet** (our auth is at parity, so the wins are in ergonomics):
- JSON-mode login for agents (`--no-browser --json`).
- An explicit `--scopes` narrowing at login.
- A `--read-only` guard tied into the auth profile.
- A shipped Claude Code permission recipe.
- Clear diagnostics for admin gates (§2.7).
- A typed auth error envelope with exit code 4.
- Optional client-credentials bot identity for CI (v2).

---

## 9. Security considerations (checklist)

**Flow and transport**
- [ ] PKCE S256 only, with a fresh verifier per attempt and a ≥128-bit `state`, checked with a constant-time compare.
- [ ] The loopback listener binds `127.0.0.1` only. It accepts only the exact callback path, handles one request, then closes. Time out after 5 minutes.
- [ ] Send OAuth tokens only to `https://api.linear.app`. If a custom API endpoint is configured through the environment, refuse to attach OAuth credentials unless it is loopback (for tests). schpet's endpoint policy does this [S27].
- [ ] Don't follow redirects on the token endpoint. Cap response sizes. Never log request or response bodies [S27].
- [ ] Ignore proxy settings for loopback, and make sure proxies never see tokens sent to localhost test endpoints [S27].

**Storage**
- [ ] Never put secrets on argv, including subprocesses like `security`. Never put secrets in the config file.
- [ ] Use a cross-process lock around refresh and keychain mutation. Re-read after taking the lock, and persist before use.
- [ ] Use the keychain by default. A plaintext file requires an explicit flag, mode 0600 at creation, and a permission check on read.

**Exposure**
- [ ] Redact tokens in errors, debug logs and crash reports. Ship no telemetry that could carry headers.
- [ ] Our OAuth app has **client credentials disabled**, and its secret is never used or shipped. Only the client id is public.
- [ ] Default scopes are `read,write`, never `admin`. Users can narrow them.
- [ ] Logout revokes OAuth tokens server-side (`/oauth/revoke`) and then deletes them locally. It never touches env-provided credentials.

**Documentation**
- [ ] Document "unused for 30 days ⇒ log in again" [S1].
- [ ] Document how to revoke in Linear (*Settings > Account > Security & Access*).
- [ ] Document the third-party app approval implications [S10].

**Optional hardening**
- [ ] Consider DPoP-bound tokens later. They are advertised in the metadata [S7], and the SDK has helpers (doc 02). The key could live in the keychain or Secure Enclave, so a stolen token file would be useless. Undocumented by Linear [UNVERIFIED].

**Threat model notes**
- *Malicious local process.* Same-user malware can usually read the keychain item (after a prompt), the file, or `ps`/env. The keychain raises the bar against casual file exfiltration, backups and dotfile commits. It does not stop same-user malware.
- *Malicious "client id reuse".* Anyone can start an authorize request with our client id. But the code is only delivered to the loopback redirect on the victim's own machine, and PKCE binds it to the initiator. Phishing via our consent screen still requires the victim to run the attacker's flow locally. Device-flow-style remote phishing [S16] does not apply.
- *Agent exfiltration.* The main new risk: an agent reading a token and pasting it somewhere. Mitigations are no default token printing, permission deny-rules, and restricted keys for agents.

---

## 10. Open questions

1. **Redirect port matching.** Does Linear require an exact port match on loopback redirect URIs, or does it follow RFC 8252 §7.3 (any port)? Does it accept `http://127.0.0.1` and `http://[::1]` as well as `localhost`? *Action:* register a dev app and test on day one.
2. **Concurrent refresh semantics.** If two refreshes use the same refresh token within the 30-minute window, do both succeed (returning the same pair, or different ones)? Or does the second invalidate everything? This decides how strict the lock must be.
3. **Revocation scope.** Does revoking the refresh token also revoke the paired access token, and the reverse?
4. **Third-party approvals vs public PKCE apps.** Does the approval gate apply to our CLI app, and what error comes back from the authorize or token step?
5. **macOS keychain prompts on upgrade with `Bun.secrets`** in ad-hoc-signed binaries. Do we need a Developer ID (cost, notarization pipeline), or should we use `/usr/bin/security`?
6. **`Bun.secrets` on Linux and Windows in compiled binaries.** Is libsecret dlopen'd (no hard dependency), and how does it behave with no D-Bus session (error code vs hang)?
7. **API key introspection.** Is there any query that returns a key's permission set or team restrictions, so `auth status` can show them?
8. **Bearer prefix on API keys.** Does `Authorization: Bearer lin_api_…` also work? It only matters if we want one header path. Implement as documented [S3].
9. **DPoP.** Is it generally available for third-party OAuth apps? Is it worth it in v1?
10. **Public OAuth app review.** Does a `distribution: public` app need Linear review or verification, and what branding appears on the consent screen? The manifest docs list `private|public` but say nothing about review [S9].
11. **`auth token`.** Ship it at all in v1 (script convenience vs agent-exfiltration risk)?
12. **Profile keying.** Should profiles key on org `urlKey` (readable but changeable) or org `id` (stable)? Proposal: key on `id` and display `urlKey`.

---

## Sources

**Linear (primary)**
- [S1] Linear Developers — OAuth 2.0 authentication: https://linear.app/developers/oauth-2-0-authentication (also `.md` variant)
- [S2] Linear Docs — API and webhooks (personal API keys, permissions, team restriction, Member API keys setting): https://linear.app/docs/api-and-webhooks
- [S3] Linear Developers — GraphQL getting started (header formats): https://linear.app/developers/graphql
- [S4] Linear Developers — Rate limiting: https://linear.app/developers/rate-limiting
- [S5] Linear changelog, 2025-09-18 (short-lived tokens, refresh tokens from 2025-10-01, migration by 2026-04-01, `client_credentials`): https://linear.app/changelog/2025-09-19-auto-apply-triage-suggestions
- [S6] Linear changelog, Aug–Dec 2026 entries (S256 required 2026-10-08; `invalid_grant` fix 2026-10-22; OAuth token request rate limiting 2026-11-12; revocation audit log 2026-09-24; enterprise-managed MCP auth 2026-08-13; team-scoped MCP 2026-12-03): https://linear.app/changelog.md
- [S7] `api.linear.app` OAuth authorization server metadata [probe]: https://api.linear.app/.well-known/oauth-authorization-server
- [S8] `mcp.linear.app` OAuth authorization server metadata [probe]: https://mcp.linear.app/.well-known/oauth-authorization-server and https://mcp.linear.app/.well-known/oauth-protected-resource
- [S9] Linear Developers — OAuth app manifests (distribution, redirect URI rules, max 32): https://linear.app/developers/oauth-app-manifests
- [S10] Linear Docs — Third-party application approvals: https://linear.app/docs/third-party-application-approvals
- [S11] Linear Docs — Security: https://linear.app/docs/security
- [S12] Linear Developers — Agents getting started (`actor=app` admin install, no admin scope): https://linear.app/developers/agents
- [S13] Linear Docs — MCP server: https://linear.app/docs/mcp

**Standards**
- [S14] RFC 8252 — OAuth 2.0 for Native Apps (§7.3, §8.3, §8.4, §8.5): https://datatracker.ietf.org/doc/html/rfc8252
- [S15] RFC 7636 — PKCE: https://datatracker.ietf.org/doc/html/rfc7636
- [S16] RFC 8628 — Device Authorization Grant (§5.4 remote phishing): https://datatracker.ietf.org/doc/html/rfc8628
- [S17] RFC 9700 — OAuth 2.0 Security Best Current Practice (refresh token rotation and sender-constraining for public clients): https://datatracker.ietf.org/doc/html/rfc9700
- [S18] RFC 9449 — DPoP: https://datatracker.ietf.org/doc/html/rfc9449

**Other CLIs**
- [S19] GitHub CLI manual — `gh auth login`: https://cli.github.com/manual/gh_auth_login
- [S20] GitHub CLI manual — `gh auth switch`: https://cli.github.com/manual/gh_auth_switch
- [S21] GitHub CLI manual — environment (`GH_TOKEN` precedence): https://cli.github.com/manual/gh_help_environment
- [S22] GitHub Docs — Authorizing OAuth apps, device flow: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow
- [S23] Vercel changelog — New Vercel CLI login flow (2025-09-12): https://vercel.com/changelog/new-vercel-cli-login-flow ; OIDC token exchange: https://vercel.com/changelog/vercel-cli-supports-oidc-token-exchange (search result only)
- [S24] Stripe Docs — CLI keys (90-day restricted keys): https://docs.stripe.com/stripe-cli/keys ; Sign in to Stripe CLI: https://support.stripe.com/questions/sign-in-to-stripe-cli ; `stripe login`: https://docs.stripe.com/cli/login
- [S25] Fly.io — Authenticating to Fly.io: https://fly.io/auth.md ; logout fix: https://fly.io/changelog/fly-auth-logout-fix/ ; env token persisted to config: https://community.fly.io/t/flyctl-fly-access-token-persisted-to-config-yml/10463
- [S26] Railway — `railway login`: https://docs.railway.com/cli/login ; login loop thread: https://station.railway.com/community/cli-login-loop-issue-railway-login-ra-2f09f81d

**Linear community CLIs**
- [S27] schpet/linear-cli — authentication docs: https://github.com/schpet/linear-cli/blob/main/docs/authentication.md ; source `crates/linear-cli/src/auth/{oauth/mod.rs, oauth/session.rs, oauth/token.rs, keyring/mod.rs, keyring/security.rs, lock.rs}` (read via `gh api` on 2026-12-12): https://github.com/schpet/linear-cli
- [S28] nesszer/linear-cli (crate `linear-cli`, by Finesssee) — docs.rs: https://docs.rs/crate/linear-cli/latest ; `src/oauth.rs`: https://docs.rs/crate/linear-cli/0.3.8/source/src/oauth.rs
- [S29] dkarter/lnr — `main.go` (MCP DCR login, random loopback port): https://github.com/dkarter/lnr

**Secondary on Linear OAuth**
- [S30] Nango — Linear OAuth refresh token `invalid_grant` (secondary): https://nango.dev/blog/linear-oauth-refresh-token-invalid-grant

**Keychain libraries and platforms**
- [S31] Bun Docs — Secrets: https://bun.com/docs/runtime/secrets ; Bun v1.2.21 release post (2025-08-25): https://bun.com/blog/bun-v1.2.21
- [S32] Bun Docs — Single-file executables (embedding `.node` addons since v1.0.23): https://bun.com/docs/compiler/executables.md
- [S33] `@napi-rs/keyring` README and `Cargo.toml`: https://github.com/Brooooooklyn/keyring-node
- [S34] atom/node-keytar (archived): https://github.com/atom/node-keytar
- [S35] magarcia/cross-keychain: https://github.com/magarcia/cross-keychain
- [S36] zalando/go-keyring README (macOS via `/usr/bin/security`, Linux via Secret Service): https://github.com/zalando/go-keyring
- [S37] Apple Developer Forums — keychain access prompt on app upgrade: https://developer.apple.com/forums/thread/98484 ; TN2206 macOS Code Signing In Depth: https://developer.apple.com/library/archive/technotes/tn2206/_index.html

**Secondary on OAuth app setup**
- [S38] Apideck — Linear configuration guide ("Allow refresh tokens" toggle; secondary): https://developers.apideck.com/apis/issue-tracking/linear/configuration
- [S39] Nango — Register your own Linear OAuth app (Public toggle; secondary): https://nango.dev/docs/api-integrations/linear/how-to-register-your-own-linear-api-oauth-app

**Companion research docs:** `02-typescript-sdk.md` (DPoP helpers in `@linear/sdk/oauth`), `06-landscape-community-clis.md` (competitor auth), `09-agent-friendly-cli-design.md` (exit codes, secrets guidance).
