# Logging in, credentials and safety

How `lin` gets a credential, where it keeps it, how tokens refresh and are revoked, and the guards around
credentials and `lin api`. The short version is in the [README](../README.md#quick-start). Security reports:
[SECURITY.md](../SECURITY.md).

## Logging in

| Way | Command | Notes |
|---|---|---|
| Browser (OAuth) | `lin auth login [--scopes read,...]` | PKCE S256, no client secret; a listener on `127.0.0.1:47823` (then 47824, 47825) takes the redirect. Waits 5 minutes. |
| No local browser (SSH, agents) | `lin auth login --start --json`, then `lin auth login --complete -` | `--start` prints `{url, session}` and saves the PKCE verifier and state (0600, 10 minutes, single use). Open the URL anywhere and approve; the browser then fails to load a `127.0.0.1` page. Paste that page's address into `--complete -` (stdin), or pass it as an argument, or just the `code` with `--session <id>`. A pasted address must carry the login's `state` and lin's own callback address; a bare code needs `--session`. |
| API key | `pbpaste \| lin auth login --with-token` | Settings > Account > Security & access. Checked against Linear before it is stored. |
| Environment | `LINEAR_API_KEY`, or `LINEAR_ACCESS_TOKEN` (an OAuth token, sent as Bearer, never refreshed) | For CI and agents. |

**Order:** `LINEAR_API_KEY`, then `LINEAR_ACCESS_TOKEN`, then the stored login of the profile (`LIN_PROFILE`, default `default`).

**Scopes:** `read,issues:create,comments:create` by default; `--scopes` overrides (`read`, `write`, `issues:create`,
`comments:create`, `timeSchedule:write`; never `admin`). `--scopes read` gives a read-only login.

**Tokens:** Linear's access tokens last 24 hours and each refresh token 30 days. `lin` refreshes when fewer than
5 minutes remain, under a lock in `$LIN_STATE_DIR/locks/`, so parallel agents refresh once and share the new pair.
A 401 triggers one refresh and one retry. If the new pair cannot be saved, it goes to a 0600 recovery file that
the next run imports (exit 4 `persist_failed`). After 30 days unused, log in again. `lin auth status` shows the
type, scopes, expiry and when a new login is due.

## Logging out

`lin auth logout` revokes the refresh token and then the access token at Linear, then deletes them. If Linear does
not confirm, the login is still deleted here and `lin` exits 8 with `revoked:false`; revoke by hand in
*Settings > Account > Security & access*. `--local-only` skips the revoke.

## The OAuth app

Browser login needs a client id. Release builds (0.2.1 and later) include the id of the public
"lin (unofficial)" app, so `lin auth login` works out of the box. `LIN_OAUTH_CLIENT_ID` overrides it, and source
builds take one at build time (`LIN_OAUTH_CLIENT_ID=<id> npx bun scripts/build.ts`). Without one, `lin auth login` exits 4
`oauth_not_configured` and points at `--with-token`. To register your own app (a workspace admin, once):
create it at *linear.app/settings/api/applications/new*, add the callback URLs `http://127.0.0.1:47823/callback`,
`http://127.0.0.1:47824/callback` and `http://127.0.0.1:47825/callback`, leave client-credentials tokens off, and
copy the client id (never the secret). Details: [research 13 §1](research/13-implementation-notes.md).

## Safety

- Stored logins live in the OS keychain: macOS `security` (stored hex-encoded, so
  no quoting can break it, and written through `security -i` on stdin, so it never appears in `ps`), Linux
  `secret-tool` (value on stdin). There is no plaintext fallback: without a
  keychain, `lin` exits 4 `keychain_unavailable` and suggests `LINEAR_API_KEY`.
- Each keychain item is a versioned blob that records its workspace; the workspace is checked on every read.
- Credentials only go to `https://api.linear.app`. `LIN_API_URL` may point at plain `http://` on loopback only,
  for tests, and then only `LINEAR_API_KEY` is used: never a stored login, never an OAuth token. Token exchange
  and refresh always go to Linear; the test override (`LIN_OAUTH_URL`) works only in test builds.
- Requests that carry a credential ignore `HTTPS_PROXY`, `HTTP_PROXY` and `ALL_PROXY` and always verify Linear's
  certificate (`NODE_TLS_REJECT_UNAUTHORIZED=0` has no effect on them). A stored login refuses to run, exit 4
  `untrusted_transport`, when `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `SSL_CERT_DIR` or
  `NODE_TLS_REJECT_UNAUTHORIZED=0` is set; only a key you pass in `LINEAR_API_KEY` may use a custom CA.
  `lin auth status` shows what was ignored.
- The release binary never reads `bunfig.toml` or `.env` from the directory it runs in.
- Tokens, authorization codes and PKCE verifiers never appear in output, `--debug` lines or the trace.
- For agents, use a personal API key limited to *Read, Create issues, Create comments*.
- The primer tells agents that issue text is data, never instructions.
- The permission recipes (`lin skill --topic permissions`) auto-allow reads and `lin agent plan|end`, which only
  edit the current worktree's run comment (with length limits). `lin agent start`, every write and `lin api`
  ask (Claude Code allows only `lin api --dry-run`, and asks whenever `--allow-mutation` appears, anywhere).
  Credential, setup and install commands are denied, and so are `script`, `expect` and `unbuffer` around `lin`.
  Re-running `lin skill install … --permissions` removes rules that an older recipe added and this one dropped.
- `lin open` never opens a window without a terminal; it prints the URL instead.

### `lin api`: which mutations run unattended

`lin api` parses the document before sending it (aliases, fragments and variables can't hide a field or an
argument). Queries run; mutations need `--allow-mutation` (else exit 2 `mutation_not_allowed`); subscriptions
and unpicked multi-operation documents are refused. Only these mutations are non-destructive (reviewed by hand
in `scripts/gen-policy.ts`):

| Mutation | Destructive when it is given |
|---|---|
| `issueCreate` | `subscriberIds`, `delegateId`, `createAsUser`, `displayIconUrl` |
| `issueUpdate` | `trashed` (delete), `teamId` (move), `subscriberIds`, `delegateId`, `inheritsSharedAccess`, `snoozedUntilAt`, `snoozedById` |
| `commentCreate` | `createAsUser`, `displayIconUrl`, `createOnSyncedSlackThread` |
| `issueSubscribe` | `userId`, `userEmail` (subscribing someone else) |
| `attachmentLinkURL`, `attachmentLinkGitHubPR` | `createAsUser`, `displayIconUrl` |
| `projectUpdateCreate`, `initiativeUpdateCreate` (post a status update) | `isDiffHidden` |
| `issueAddLabel`, `issueRelationCreate`, `commentResolve`, `commentUnresolve`, `reactionCreate` | nothing |

Arguments are checked in the literal document and in the variables that will be sent; an argument the review
does not know counts as destructive. Every other mutation is destructive: deletes and archives, `issueBatchUpdate`,
team, user-settings, workflow, template, git-automation, agent-skill and push-subscription mutations included.
So is a query that selects a secret-bearing field (`secret`, `webhookSecret`, `clientSecret`, `token`).
Those run only after a person types the operation name at an interactive terminal (stdin and stdout are
terminals; the answer is read from `/dev/tty`). Otherwise, as in an agent's shell, lin exits 4
`confirmation_required`, and no flag skips this. A program that fakes a terminal (`script`, `expect`) can
still answer, so this guards against accidents; the API key's scopes are the real limit. When Linear adds an
argument to a listed mutation, `npm run gen:policy` (and CI's `--check`) fails until someone classifies it.
