# 13. Implementation notes (OAuth, GraphQL typing, `lin open`, `lin api`, retries, Linux keychain)

*Research date: 2026-12-14. Builds on docs 04 and 07; only gaps and verifications are repeated here. **[verified]** = we checked it ourselves (local file, local benchmark or live request). **[doc]** = stated in Linear's current docs. **[UNVERIFIED]** = inference or untested.*

## 1. Linear OAuth for a public CLI

**Endpoints [doc, re-read 2026-12-14; metadata also in doc 04]**

| Step | Request |
|---|---|
| Authorize | `GET https://linear.app/oauth/authorize?client_id&redirect_uri&response_type=code&scope=read,write&state&code_challenge&code_challenge_method=S256&prompt=consent&actor=user` |
| Token | `POST https://api.linear.app/oauth/token`, `application/x-www-form-urlencoded`: `grant_type=authorization_code`, `code`, `redirect_uri` (identical to the authorize one), `client_id`, `code_verifier` |
| Refresh | same URL: `grant_type=refresh_token`, `refresh_token`, `client_id` |
| Revoke | `POST https://api.linear.app/oauth/revoke`, form field `token` (+ optional `token_type_hint`). 200 revoked, 400 could not revoke (e.g. already revoked), 401 could not authenticate with that token |

- **PKCE without a secret: yes.** Docs: with PKCE `code_verifier` is required and `client_secret` becomes optional, for both exchange and refresh [doc]. AS metadata lists `token_endpoint_auth_methods_supported` including `none` and `code_challenge_methods_supported: ["S256"]` (doc 04 probe). Send `S256` always (the docs page still lists `plain`).
- **Probe [verified 2026-12-14]:** `POST /oauth/token` with a bogus `refresh_token` and only `client_id` returns HTTP 400 `{"error":"invalid_grant","error_description":"Invalid refresh token"}`. So the endpoint accepts a secret-less refresh request shape and fails on the token, not on missing client auth (the bogus `client_id` was not rejected first; it proves nothing about a real app).
- **Loopback redirect rules: the docs say nothing.** They only say to "configure the redirect callback URLs" and that the `/token` `redirect_uri` must equal the authorize one. Whether any port is accepted on `127.0.0.1` is **[UNVERIFIED]** (needs a registered app; blocked on step 1.1 below). Plan for exact match (schpet/linear-cli does, per doc 04): register several fixed `http://127.0.0.1:<port>/callback` URIs (limit 32) and try them in order when binding, e.g. 47653-47657. If a registered app later accepts arbitrary ports, drop the fixed list. Test: authorize with an unregistered port and see whether the consent page loads or shows an error.
- **Scopes [doc]:** `read` (always on), `write`, `issues:create`, `comments:create`, `timeSchedule:write`, `admin` (user only), `oauth:create`; app-only: `customer:read|write`, `initiative:read|write`, `customView:read`, `app:mentionable`, `app:assignable`. Comma-separated in the authorize URL. Default for `lin`: `read,write`; never `admin`.
- **Token life [doc]:** access token 24 h (`expires_in` 86399). Refresh token 30 days from issuance; each refresh returns a new access + refresh pair, each with a fresh 30 days; API calls extend nothing. A lost refresh response may be retried with the same refresh token within 30 minutes. Expired or revoked refresh token means a new login. Client-credentials tokens last 30 days with no refresh token. Implication: store `{access, refresh, expires_at}` as one keychain item and refresh under a cross-process lock (doc 04).
- **`actor` [doc]:** `user` (default) or `app`. "The actor is not a permission; request permissions using scope." `actor=app` still uses the authorization-code flow and refresh tokens, and makes the token act as the app user (needed for agent sessions, `app:*` scopes). `lin` v1 should send `actor=user` only.
- **Registering the app (what Pablo does once) [doc + UNVERIFIED on form labels]:**
  1. Be a workspace admin (Settings > API is admin-gated, doc 04). Use a dedicated workspace if possible, because every admin of the workspace that owns the app gains access to it.
  2. Open `https://linear.app/settings/api/applications/new`.
  3. Fill name, developer, icon, description (shown on the consent screen).
  4. Redirect callback URLs: add the fixed loopback list, one per line, e.g. `http://127.0.0.1:47653/callback` ... (max 32).
  5. Turn **Public** on if other workspaces' users must be able to authorize it (third-party guides describe this toggle; the Linear docs page does not) **[UNVERIFIED]**. Leave "client credentials tokens" off.
  6. Save and copy the **client ID**. Do not ship the client secret anywhere. Embed the client ID in the binary; allow `LINEAR_OAUTH_CLIENT_ID` to override.
  7. Check whether the app page offers refresh tokens as an option; since 2026-04-01 all apps issue them (doc 04).

## 2. GraphQL typing for Bun: recommendation, codegen client preset

Benchmark on this repo's `schema/linear.graphql` (1.54 MB SDL), two sample operations (an issue list and `issueUpdate`), graphql 17.1.0, gql.tada 1.11.6, @graphql-codegen/client-preset 7.0.1, TS 5.9.3 and the repo's TS 7.0.2, `bun build --compile --bytecode`, macOS arm64 [verified, single runs, coarse].

| | gql.tada | codegen client preset (`documentMode: 'string'`) |
|---|---|---|
| Generated artifact | `src/graphql-env.d.ts`, **1.03 MB** introspection types, built in 0.3 s | `gql/graphql.ts` 227 KB (all schema types) + `gql.ts` 2 KB, built in 0.6 s (18 s cold first run) |
| `tsc` full check | TS 5.9: 1.2 s total; TS 7.0.2: 0.06 s | TS 5.9: 0.44 s; TS 7.0.2: 0.08 s |
| Runtime in bundle | parses document text at module load (`@0no-co/graphql.web`); minified bundle 8.2 KB | plain strings, no parser; minified bundle 1.5 KB |
| Compiled binary | +33 KB over empty (89.16 MB base) | identical size to empty |
| Startup (compiled) | indistinguishable (~10 ms, noise-level) | indistinguishable |
| Unknown field | **not a `tsc` error** by itself (`nope` was silently accepted; only an invalid use of the result fails). Real validation comes from the GraphQLSP *editor plugin* | **fails at generate time** (documents validated against the schema) |
| Works with TS 7 (`typescript ^7` in this repo) | type inference works, but tsserver plugins (GraphQLSP) have no equivalent in the native compiler **[UNVERIFIED for editor use]** | unaffected, build-time only |

**Recommendation: `@graphql-codegen/client-preset` in string mode.** Reasons: validates every operation against the pinned SDL in CI; nothing to parse at runtime; generated files are committed and diffable; unaffected by the TS 7 plugin gap. Cost: a codegen step (<1 s) and a 227 KB committed file (only the types you use could be kept with `onlyOperationTypes: true`).

Setup:
```sh
npm i -D @graphql-codegen/cli @graphql-codegen/client-preset @graphql-typed-document-node/core
```
```ts
// codegen.ts
import type { CodegenConfig } from '@graphql-codegen/cli';
const config: CodegenConfig = {
  schema: './schema/linear.graphql',
  documents: ['src/**/*.ts'],
  ignoreNoDocuments: true,
  generates: { './src/gql/': { preset: 'client', presetConfig: { fragmentMasking: false },
    config: { documentMode: 'string', useTypeImports: true, enumsAsTypes: true, skipTypename: true, onlyOperationTypes: true,
      scalars: { DateTime: 'string', JSON: 'unknown', JSONObject: 'Record<string, unknown>', TimelessDate: 'string', TimelessDateScalar: 'string', UUID: 'string' } } } },
};
export default config;
```
`package.json`: `"codegen": "graphql-codegen --config codegen.ts"`, run before `build`. Write operations as `graphql(\`query ... \`)` from `./gql/gql.js`; send `doc.toString()` as the `query`; types via `ResultOf`/`VariablesOf` from `@graphql-typed-document-node/core`. Caveat from the preset's own header: the `documents` map in `gql.ts` is not tree-shaken, so keep operations few or use the SWC/Babel plugin (not needed at this size). The scalar list was copied from the schema scalars seen in this SDL; re-check against `scalar` declarations when the schema updates. Note `bun build` has no top-level-await issue here (no async init).

## 3. `lin open`

- **Verified locally:** `/Applications/Linear.app` 1.32.9 (`com.linear`, Electron) has **no `CFBundleURLTypes` in Info.plist**. It registers the scheme **at runtime**: its main bundle calls `app.setAsDefaultProtocolClient("linear", ...)` (and `linear-dev` in development) and handles Electron `open-url` [verified in `app.asar`]. LaunchServices does resolve it now: `NSWorkspace.urlForApplication(toOpen: linear://x)` returned `file:///Applications/Linear.app/` [verified]. Consequence: checking Info.plist is the wrong detection method, and on a fresh install the scheme only exists after the app has launched once.
- **URL format.** Linear's docs: `linear://` followed by the rest of the web URL; example `linear://linear.app/issue/ENG-123` [doc, https://linear.app/docs/get-the-app]. The app's resolver strips `linear://`, an optional `https//`, and an optional `linear.app/`, then resolves the rest against `https://linear.app` [verified in `app.asar`]. So both `linear://linear.app/<workspace>/issue/ENG-123` and `linear://<workspace>/issue/ENG-123` work; use the first, with the workspace url key from the profile (`https://linear.app/<key>/issue/ENG-123`). Whether the workspace-less form routes correctly is **[UNVERIFIED]** (needs a logged-in click); prefer the form with the workspace key.
- **Algorithm.** Build the web URL from the issue's `url` field (the API returns it). On macOS: `open "linear://linear.app/<rest>"` if `NSWorkspace` knows the scheme, which a CLI can approximate by `open -Ra Linear` (exit 0 if the app exists); else `open "https://..."`. If `open` of the `linear://` URL fails (exit non-zero), fall back to the https URL. Linux: `xdg-open`, https only (no official client). Windows: `start`. Flags: `--web` forces the browser, `--print` prints the URL and opens nothing (the right default when stdout is not a TTY or in agent contexts, since opening GUI windows from an agent is a surprise).

## 4. `lin api` safety policy (graphql npm package)

A tested sketch (graphql 17.1.0; tested on 9 cases) lives in the repo notes below. Algorithm:

1. `parse(src, {noLocation:true})`. A syntax error is an input error (exit 2); never forward unparseable text.
2. Collect operation definitions and fragment definitions. Zero operations is an error.
3. Pick the operation: `--operation-name` if given (must exist), else the only one, else reject ("multiple operations: operationName required"). The server runs only the selected operation, so classify only it; this matters because a document may contain a harmless query plus a mutation that never runs, or the reverse.
4. `op.operation` is the type: `query`, `mutation`, `subscription`. Reject `subscription` (no WebSocket in a one-shot CLI).
5. Walk the root selection set only (nested fields are not mutations): `Field` -> record `field.name.value` (the *name*, not the alias; `x: issueDelete` is still `issueDelete`); `InlineFragment` -> recurse; `FragmentSpread` -> look up the definition, recurse, with a visited set against cycles; unknown fragment -> reject. `__typename`/`__schema` are fine.
6. Skip/include directives (`@skip(if: true)`) do not make a field safe; classify as if it runs.
7. Policy by class: `query` runs freely; `mutation` requires `--allow-mutation` (or `--write`); a mutation touching a **destructive** field also requires `--allow-destructive` (and supports `--dry-run` by printing the classification and exiting).
8. **Fail closed for destructive.** Of the 351 root mutations in the current SDL, only 123 end in `Create|Update|Upsert`; the rest include `…Delete` (58), `…Archive` (16), `…Unarchive` (14), and verbs a name regex would miss: `Retire`, `Revoke`, `Rotate`, `Disconnect`, `Unlink`, `Logout*`, `Unshare`, `Unsync`, `Reset`, `Suspend`, `Disable`, `Merge`. So do **not** use a deny-regex. Treat a mutation as non-destructive only if its field name is in an allowlist generated from the schema (names ending `Create|Update|Upsert` and not on a small exception list) and everything else as destructive. Regenerate the list in `scripts/fetch-schema.ts`.
9. Edge cases: `*Update` mutations can still destroy (e.g. setting `trashed`/`archivedAt`-like inputs; `issueBatchUpdate` hits up to 50 issues): policy cannot see inside variables. Inspect `variables` only for known flags if needed; otherwise state that the guard is name-based. Persisted/introspection queries (`__schema`) are allowed. Multiple mutations in one document: all root fields count. A fragment defined but unused does not count. A document with only fragments is invalid.
10. Do not rely on client classification as the security boundary; the API key's own scopes are. Say so in `--help`.

Tested output (the sketch, run with Bun):
```
{ viewer }                                         -> query, ok
mutation { x: issueDelete(id:"a") {success} }      -> mutation, destructive [issueDelete] (alias ignored)
mutation M { ...F } fragment F on Mutation {...}   -> issueArchive found through fragment
query A{..} mutation B{..}  (no name)              -> rejected: operationName required
same, name A / name B                              -> query ok / mutation destructive
subscription { issueCreated{id} }                  -> subscription (reject)
syntax error                                       -> parse error
```

## 5. Retries and rate limits

**Shape [doc: https://linear.app/developers/rate-limiting, re-read 2026-12-14]:** HTTP **429**, body `{"errors":[{"message":"...","extensions":{"code":"RATELIMITED", ...}}]}` (other `extensions` fields exist but the page elides them).
- `Retry-After`: seconds to wait [doc].
- `X-RateLimit-Requests-Limit | -Remaining | -Reset`, `X-RateLimit-Complexity-Limit | -Remaining | -Reset`, `X-Complexity` (query cost). All `Reset` values are **UTC epoch milliseconds**.
- Endpoint-specific limits (e.g. search): `X-RateLimit-Endpoint-Requests-Limit | -Remaining | -Reset` and `X-RateLimit-Endpoint-Name`.
- Limits: API key 2,500 req/h and 3,000,000 complexity/h; OAuth 5,000 req/h and 2,000,000 complexity/h; unauthenticated 600 req/h per IP and 100,000 complexity; max single query 10,000 points; Business 2x, Enterprise 5x [doc].
- **Not verified live:** we have no credential in this session, so we could not provoke a real 429; the unauthenticated 401 carries no rate-limit headers [verified]. Treat header presence on 429 as **[UNVERIFIED]**: older reports of Linear returning RATELIMITED inside a 400 response may be stale, so detect on `extensions.code === "RATELIMITED"` *or* status 429.
- OAuth token requests are rate limited too (changelog 2026-11-12, doc 04); the same handling applies to `/oauth/token`.

**Policy (matches `src/api/client.ts`, which already does this):**
1. Delay = `Retry-After` seconds; if absent, the smallest `X-RateLimit-*-Reset` minus now (ms); if neither, 1 s with jitter.
2. **Cap: wait at most `LIN_MAX_WAIT` (default 5 s) once.** If the needed delay exceeds the cap, do not sleep: exit 5 immediately with `error.retryable: true` and `hint: "retry in Ns"` so the agent decides. A rate-limit window is hourly (leaky bucket), so waits can be minutes, which would stall an agent.
3. Total retry budget for a command: 1 rate-limit wait plus up to 2 transport retries (network error, timeout, 5xx), exponential 250 ms and 750 ms with full jitter, **queries only**. Never auto-retry a mutation after a timeout or 5xx (it may have applied); a mutation may be retried only after an explicit 429 (request was rejected before processing).
4. Request timeout 15 s (30 s for uploads). Hard overall deadline `LIN_DEADLINE` (default 30 s).
5. Proactive: when `X-RateLimit-Requests-Remaining` or complexity remaining is under 10%, add a warning in `--json` stderr/trace so agents can slow down; never sleep proactively.
6. Don't retry 4xx other than 429, and never retry `invalid_grant`. One forced refresh per process on 401.

## 6. Linux keychain via `secret-tool` (libsecret)

Commands (from the libsecret man pages; **not run here, no `secret-tool` on this Mac [verified absent]**):
```sh
# store: secret read from STDIN until EOF (a trailing newline becomes part of the secret)
printf '%s' "$SECRET" | secret-tool store --label='lin (io.github.pabloturati.lin)' service io.github.pabloturati.lin account default
# read: prints the secret, no trailing newline added
secret-tool lookup service io.github.pabloturati.lin account default
# delete
secret-tool clear service io.github.pabloturati.lin account default
```
- Attributes are free key/value pairs after the options; lookup and clear must give the same pairs.
- Run with `spawn` and write the secret to the child's stdin (never argv, never shell). From a TTY the tool prompts for one line instead; non-TTY stdin is read to EOF, so always write without a newline (`Bun.spawn` with `stdin: new TextEncoder().encode(secret)`).
- Reuse the `v1:`-hex encoding from D2 so multi-line/binary values survive and `lookup` output parsing is unambiguous.
- Needs a running Secret Service (GNOME Keyring or KWallet) and a D-Bus session. Headless/CI: `secret-tool` exits non-zero with a D-Bus error; fall back to a `0600` file under `$XDG_CONFIG_HOME/lin/` and say so in `auth status`.
- A reported pitfall: `clear` on a **locked** keyring can exit 0 while keeping the secret (secondhand source: a Ruby gem's comments) **[UNVERIFIED]**. Verify with `lookup` after `clear`.
- Detect availability with `secret-tool --version` or `command -v secret-tool`; do not treat missing as an error, just choose the file store.

## Sources
- https://linear.app/developers/oauth-2-0-authentication
- https://linear.app/developers/rate-limiting
- https://linear.app/docs/get-the-app (`linear://` FAQ)
- https://api.linear.app/.well-known/oauth-authorization-server
- libsecret `secret-tool(1)`: https://manpages.debian.org/bookworm/libsecret-tools/secret-tool.1.en.html
- Local: `/Applications/Linear.app` 1.32.9 (Info.plist, `app.asar`), `schema/linear.graphql`, benchmark in the session scratchpad
