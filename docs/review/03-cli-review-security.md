# 03 — Security review of the CLI proposal

*Reviewed 2026-12-12 against `docs/proposal/01-cli-proposal.md` (mainly §3, §2.6, §4.3, §5.2, §5.8, §7.3–7.5), `docs/research/04-authentication.md` and `docs/research/03-agent-platform-and-sdk.md`. Scope: authentication, token storage, agent identity, config, distribution and signing, and telemetry. The proposal itself was not edited.*

**How claims were checked**
- **[local test]**: run on this Mac (Darwin 27) against a throwaway keychain file. That keychain has since been deleted.
- **[primary]**: read on the primary source on 2026-12-12. These were the Linear OAuth docs, Bun docs, and RFC 8252/7636.
- **[inference]**: reasoning from the proposal's own text.

---

## Verdict

**Approve with changes. Two blockers must be fixed before M2/M3 starts.**

The auth architecture is sound and better than most of the field:
- a public PKCE client with no shipped secret;
- client credentials permanently disabled on the shipped app;
- the keychain by default, with no silent plaintext fallback;
- no secret-bearing flags;
- no `auth token`;
- strict profiles with no cross-workspace fallback;
- a refresh lock;
- no telemetry.

There are two kinds of weakness:

1. **The chosen macOS backend is under-specified in a way that is exploitable.** If an implementer follows the obvious path of "feed `security -i` a command on stdin", values can inject options and overflow into extra commands (B1).
2. **The agent-misuse story rests on client-side switches that a prompt-injected agent can remove.**
   - The proposal says "no destructive commands, so no `--yes`". But `lin api` passes any mutation through with the user's `write` token.
   - `--read-only` can be removed by the same agent.
   - `LIN_API_URL` gives an agent a way to get a stored token without `auth token` (B2, M1, M2).

Most remaining items are precise specifications that M2 should write down before coding.

| # | Severity | Title |
|---|---|---|
| B1 | **Blocker** | `security -i` stdin protocol: quoting injection, 4 KB line overflow, secret echoed on stderr |
| B2 | **Blocker** | `lin api` is an unguarded destructive-mutation path; guardrails are client-side only |
| M1 | Major | `LIN_API_URL` loopback lets an agent capture stored credentials |
| M2 | Major | Default scopes `read,write` exceed what the v1 command surface needs |
| M3 | Major | Loopback listener: Bun binds `0.0.0.0` by default; first-request close; `localhost` twins |
| M4 | Major | Refresh lock: 30 s stale window is shorter than a worst-case refresh; persist-failure path undefined |
| M5 | Major | Logout races refresh (token resurrection); revoke-failure and app-revoke semantics undefined |
| M6 | Major | Agent hooks publish transcript content to a shared workspace |
| M7 | Major | App identity is a workspace-wide `write` bot token on a laptop, usable by any local agent |
| M8 | Major | Supply chain: Bun's recommended entitlements allow dylib injection; installer and npm verification unspecified |
| m1 | Minor | Env and repo-pin precedence surprises; env var names inconsistent with research |
| m2 | Minor | Plaintext file fallback: missing directory mode, symlink and owner checks, path |
| m3 | Minor | Redaction gaps: OAuth form bodies, `security` stderr, trace file, cassettes |
| m4 | Minor | Keychain service name `lin` is collision-prone; account names unvalidated |
| m5 | Minor | Permission recipe's `security find-generic-password` deny rule is trivially bypassed |
| m6 | Minor | Headless/agent-relayed login: URL substitution and paste-back validation |
| m7 | Minor | Local state (cache, sessions, quota, trace) permissions unspecified |
| m8 | Minor | `LINEAR_OAUTH_CLIENT_ID` and `--with-token` edge cases |

---

## Blockers

### B1 — `security -i` stdin protocol: quoting injection, 4 KB line overflow, secret echoed on stderr

**Location.** §3.4 "macOS v1 backend: `/usr/bin/security -i`, with the command fed on stdin, never argv". Also §9 decision 9.

**Evidence [local test].** Feeding commands on stdin does keep the secret out of `ps`: the process argv is just `security -i`. But the interactive line is parsed by `security`'s own tokenizer, and that creates three problems.

1. **Option injection that downgrades the ACL.**
   - The test used the obvious single-quoted form: `add-generic-password -U -s lintest -a org7 -w '<VALUE>' <kc>`.
   - With `VALUE = x' -A -l 'pwned`, the call succeeded (rc 0). It stored the password `x` and created the item with `applications: <null>`. In other words, `-A` ("Allow any application to access this item without warning (insecure, not recommended!)") took effect.
   - The value is attacker-influenced on the `--with-token` path, because stdin can come from an agent or a pasted string.
2. **Silent corruption.**
   - A JSON blob containing `\"` was stored with the backslash removed: `"refresh_token":"r e f"q"`.
   - That is invalid JSON on read-back, so the profile becomes unusable.
3. **Line-length overflow runs as a new command.**
   - A line of 4,061 bytes stored correctly. A line of 4,111 bytes failed. With a 6,000-byte value, `security` split the line and **executed the remainder as a separate command**. Overflow content becomes a command.
   - The resulting error was printed to stderr **with the secret material in it**: `security: unknown command "bbbb…"`.

The OAuth blob is well under 4 KB today, but nothing in the design bounds it.

**Fix.**
- **Use `-X <hex>`** (documented: "password data … as a hexadecimal string") instead of `-w`.
  - Hex is `[0-9a-f]` only, so quoting cannot break. Round-trip was verified: `{"k":"a\"b\\n"}` came back intact.
  - Read with `find-generic-password -w` as today.
- **Validate every non-secret token** (service, account) against `^[A-Za-z0-9._:-]{1,128}$`.
- **Assert the total line length is under 3,500 bytes** before writing. That allows a JSON blob of about 1.7 KB once hex-encoded. Error out above that, never truncate.
- **Never pass `-A`. Never pass `-T` with any path except as a deliberate design decision.** A unit test should assert that the ACL after creation lists exactly `/usr/bin/security`.
- **Never surface `security`'s stderr verbatim.** Map exit codes to our own messages.
- **Fuzz-test the backend** with values containing `' " \ \n` spaces and leading `-`, and with lengths of 4 KB and more.

### B2 — `lin api` is an unguarded destructive-mutation path; guardrails are client-side only

**Location.**
- §5.2: "There are no destructive commands in v1, so no `--yes` is needed".
- §5.2 `lin api <query|->`: "raw GraphQL passthrough; honours --read-only".
- §3.8: `--read-only` / `LIN_READONLY=1` / `read_only = true` per profile.
- §7.3: config files.

**Evidence [inference].**
- `lin api` sends arbitrary GraphQL with the active credential. That credential is `read,write` by default (M2).
- A prompt-injected agent can therefore send any delete, archive or mutation the user's role permits, in one Bash call that looks like an ordinary `lin` invocation. Examples: `issueDelete`, `commentDelete`, `projectDelete`, and bulk `issueBatchUpdate` to `canceled`.
- Untrusted text reaches the agent's context through `issue view`, comments, and `agent log` of *other* agents' sessions (§5.2, [03 §4(b)]). Those are classic injection carriers, and the proposal's threat model does not mention them.
- Each guardrail can be removed by the agent it is meant to constrain:
  - `--read-only` is a flag the agent can omit;
  - `LIN_READONLY` is an env var it can unset;
  - `read_only = true` lives in `~/.config/lin/config.toml`, which the agent can edit.
- Research doc 09 explicitly recommends `--yes` for destructive operations (doc 09 lines 31, 47, 76). The proposal drops that, on the premise that no destructive commands exist. `lin api` breaks the premise.

**Fix.**
1. **`lin api` is read-only by default.** It rejects any document that contains a `mutation` or `subscription` operation. This check uses a real GraphQL parse, not a regex, so aliasing and fragments cannot hide one.
   - Mutations need `--allow-mutation`.
   - Mutation fields whose names match `/(Delete|Archive|Remove|Revoke|Unlink|Leave)$/`, plus `organization*`, `team*Delete`, `oauth*`, `apiKey*` and `webhook*`, additionally need `--yes`. Without a TTY and without `--yes`, they exit `2` with code `confirmation_required`.
2. **Make read-only a property of the credential, not of the process.**
   - Document and support a dedicated agent profile, for example `lin auth login --scopes read --profile acme-ro`, or a Read-only, team-restricted API key.
   - Recommend in the skill and README that agents run with that profile.
   - Client-side `--read-only` stays as defence in depth, documented as **not a security boundary**.
3. **Make the profile-level `read_only` sticky against the agent.** Store it in the keychain blob next to the grant, not in `config.toml`, so the agent cannot flip it by editing a file. Removing it requires `lin auth login` again (interactive).
4. **The shipped permission recipe** (§3.8, `lin skill print --permissions`) should:
   - allow `lin issue list|view|search`, `lin team|user|project …` and `lin api` (read-only by default);
   - **prompt** on `lin issue create|update|comment|start` and on `lin api --allow-mutation*`;
   - **deny** `lin api * --yes`, `lin auth *`, and any edit of `~/.config/lin/**`.
5. **Add an "untrusted content" section to the threat model.**
   - The skill text tells the agent that issue, comment and session bodies are data, not instructions.
   - `--json` keeps user-authored text in clearly named fields (`description`, `body`) so harnesses can fence them.
   - Guardrails must not depend on the agent complying.

---

## Major

### M1 — `LIN_API_URL` loopback lets an agent capture stored credentials

**Location.**
- §3.8: "tokens are attached only to `https://api.linear.app`, or to a loopback `LIN_API_URL` used for replay tests".
- §7.5 item 8: "`LIN_API_URL` may point at loopback with an API key only".

**Evidence [inference].**
- An agent (or a malicious repo's script) can do the following: start `nc -l 127.0.0.1 9999`, run `LIN_API_URL=http://127.0.0.1:9999 lin issue list`, and read the `Authorization` header.
- That header carries the **keychain-stored** API key, or an OAuth bearer if §3.8's wording wins over §7.5's.
- This rebuilds the exfiltration path that §3.7 removed by dropping `auth token`.

**Fix.**
- When `LIN_API_URL` is not the production URL, attach **only** a credential that came from `LINEAR_API_KEY` in the same environment. Never attach a keychain or file credential, and never OAuth.
- Otherwise, compile the override out of release builds altogether, behind a build-time flag used only for test binaries.
- Print `warning[nonstandard_endpoint]` to stderr whenever the override is active.
- Apply the same rule to any proxy variables (`HTTPS_PROXY`). Linear calls must refuse `http://` proxies for credentials.

### M2 — Default scopes `read,write` exceed what the v1 command surface needs

**Location.** §3.3 "Default scopes `read,write`"; §3.6 "v1 app scopes are `read,write` only".

**Evidence [primary].**
- Linear's OAuth page defines `write` only as "Write access for the user's account". That is unbounded.
- It defines `issues:create` as "Allows creating and updating issues, creating their attachments", and `comments:create` as "Allows creating new issue comments…".
- The v1 surface (§5.2) is issue create/update/start/delegate plus comments. On paper, that fits `read,issues:create,comments:create`. Deletes, project, team and workspace writes are out of v1 scope (§5.9), yet `write` grants them all, and `lin api` (B2) exposes them.

**Fix.**
- Make the default user scope **`read,issues:create,comments:create`**, with `--scopes read,write` as an explicit opt-in.
- Add an M0 spike: confirm that `issueRelationCreate`, `issueBatchUpdate`, label add/remove, and `issueUpdate(delegateId)` work under `issues:create`. Widen only for the operations that fail.
- For the app profile, add an M0 spike to find the minimum scope accepted by `agentSessionCreateOnIssue`, `agentActivityCreate` and `agentSessionUpdate`. Request only that.
- `auth status` must show granted scopes. On `forbidden` (exit 4), the error should name the missing scope and the re-login command.

### M3 — Loopback listener: Bun binds `0.0.0.0` by default; first-request close; `localhost` twins

**Location.**
- §3.1: "bind `127.0.0.1` on the first free registered port … accept only `GET /callback`".
- [04 §9]: "handles one request, then closes".
- §3.3: redirect URIs "plus `localhost` twins".

**Evidence.**
- **Default binding [primary].** Bun docs: `Bun.serve` `hostname` "defaults to `"0.0.0.0"`". An implementation that passes only `port` exposes the callback to the LAN. PKCE means a stolen `code` is useless without the verifier. But a LAN host can still hit `/callback` with garbage and, under "one request then close", kill the login (DoS). It also widens the attack surface for any parsing bug.
- **First-request close [inference].** Any request to the port ends the flow before the real redirect arrives. That includes a browser preflight or favicon request, a local port scanner, or a web page firing `fetch("http://127.0.0.1:47801/callback")`.
- **`localhost` twins.** RFC 8252 §8.3 calls `localhost` "NOT RECOMMENDED". `localhost` can resolve to `::1` while we listen on `127.0.0.1`, and then another process bound to `[::1]:47801` receives the code. Registering the twins only adds redirect targets the CLI never uses.

**Fix.**
- Call `Bun.serve({ hostname: "127.0.0.1", port })` explicitly.
- Assert after binding that `server.hostname === "127.0.0.1"`.
- Add a test that a connection to the machine's LAN IP is refused.
- Keep listening until either a request arrives on `/callback` with a matching `state` (compared in constant time) or the 5-minute timeout fires.
  - Answer every other request with 400/404 without consuming the flow.
  - On `error=` with a matching state, finish with `access_denied`.
  - Ignore `error=` with a non-matching state.
- On the success and error pages:
  - never reflect query parameters;
  - send `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and a static body;
  - load no external resources, so the code is not leaked through `Referer`.
- Register only the `127.0.0.1` URIs. Add `localhost` only if M0 proves Linear rejects `127.0.0.1`.
- Paste-back must apply the same `state` check and the same 5-minute deadline.

### M4 — Refresh lock: 30 s stale window is shorter than a worst-case refresh; persist-failure path undefined

**Location.** §3.5: "`O_EXCL` lockfile … holding the PID and a timestamp (stale after 30 s)"; "Lost response: retry with the same refresh token".

**Evidence [inference].**
- A refresh can outlast 30 s: the default timeout is 15 s (§2.1), plus up to 2 retries with backoff (§2.4), plus a lost-response retry, plus `security` subprocess calls. When that happens, a second process declares the lock stale, takes it, and refreshes with the **old** refresh token. Under rotation, one of the two processes ends up with a dead grant. This is exactly the race the lock exists to prevent.
- The research marks concurrent-refresh semantics as undocumented [04 §10 Q2]. Linear's docs say only "retry with the same refresh token within 30 minutes" and "Save and use the returned credentials rather than continuing to use the old refresh token" [primary].
- The proposal does not say what happens if the refresh succeeds but the keychain write fails, for example because the keychain is locked or the `security` call errors. The new pair exists only in memory, and the old pair is dead.

**Fix.**
- Use a stale threshold above the maximum refresh duration, with a lease the holder renews every 5 s by touching the mtime. Treat a lock as stale only if (mtime is older than 60 s **and** `kill(pid, 0)` fails) **or** the PID's start time differs (to rule out PID reuse).
- The holder re-checks that it still owns the lock (by an inode or nonce match) **before** persisting. If it lost the lock, it adopts whatever is stored rather than overwriting it.
- **Do the lost-response retry while still holding the lock.**
- If persisting fails after a successful refresh:
  - retry the write up to 3 times;
  - if it still fails, write the new pair to a 0600 recovery file under the state dir, exit `4` with code `persist_failed`, and import the file at the next start under the lock.
  - Never discard the only valid pair.
- Create the lock directory with mode 0700. Lock names use the validated profile ID (m4).
- Add to the 20-process race test: a slow token server (40 s per refresh), a holder killed mid-refresh, and a keychain write failure.

### M5 — Logout races refresh (token resurrection); revoke-failure and app-revoke semantics undefined

**Location.** §3.2 ("`logout` never revokes" env credentials); §3.7 ("OAuth: revoke refresh + access server-side, then delete").

**Evidence [inference/primary].**
- **Resurrection.** Process A is mid-refresh with a new pair in flight. Process B runs `logout`: it revokes the old tokens and deletes the item. Process A then persists the *new* pair. The result is a valid, unrevoked 30-day refresh token in the keychain, which the user believes is gone.
- **Revoke failures.** `/oauth/revoke` returns 400 when it is "unable to revoke token (e.g. token was already revoked)" and 401 when it is "unable to authenticate with the token" [primary]. The proposal does not say whether local deletion proceeds after 400, 401 or a network error, or what the exit code is.
- **App profiles.** Revoking an `actor=app` token may uninstall the shared "lin CLI" app user for the **whole workspace**, affecting other admins and machines. It is undocumented. The research flags revocation scope as open [04 §10 Q3].

**Fix.**
- `logout` takes the profile's refresh lock, writes a tombstone (`{"v":1,"revoked":true}`) into the keychain item, revokes the refresh token and then the access token, deletes the item, and releases the lock.
- The refresh path refuses to persist over a tombstone or a missing item.
- If revoke returns anything but 200, still delete locally and report `{"revoked":false,"reason":…}`. Print the manual revocation location (*Settings › Account › Security & Access › Authorized applications*) and exit `8` (partial).
- Also delete the profile's cache dir, session bindings and quota memo (m7).
- For the app profile, add an M0 spike on what revoking one admin's `actor=app` token does to the installation and to other admins' tokens. Until that is known, `logout` on `<org>:app` should default to `--local-only` and print a warning.

### M6 — Agent hooks publish transcript content to a shared workspace

**Location.** §5.8 (2): "Stop → a `response` built from the last assistant message"; "TodoWrite → `agentSessionUpdate(plan)`"; "PostToolUse → an ephemeral `action` (tool name and file path only)".

**Evidence [inference/research].**
- The last assistant message routinely contains secrets the agent saw: env values, `.env` contents, connection strings and API keys printed during debugging.
- Linear auto-creates a **comment** for `response`, `elicitation` and `error` activities [03 §2.3]. That makes the content persistent, visible to everyone with team access, delivered to integrations and webhooks, and searchable.
- `--global` hook install makes this happen in every repo, including unrelated private ones.

**Fix.**
- Hooks are opt-in per project. `--global` installs but stays inactive in a repo until `.lin.toml` has `agent_session = true`.
- Before any activity or plan is sent:
  - run a redaction pass with high-signal secret patterns (`lin_api_`, `sk-`, `ghp_`, `AKIA`, PEM blocks, `password=`, high-entropy strings over 32 characters) plus every value from the local token store;
  - truncate `response` to about 2,000 characters by default;
  - offer `--response summary|none` (default `summary`: the first paragraph only).
- PostToolUse sends the tool name and a **repo-relative** path only, never absolute paths, which leak usernames.
- `lin agent emit --dry-run` and `LIN_AGENT_DRY_RUN=1` print what would be sent.
- The hook command uses an absolute path to the `lin` binary so it is immune to `PATH` hijacking in repos. It reads the hook JSON from stdin and never shell-interpolates it.

### M7 — App identity is a workspace-wide `write` bot token on a laptop, usable by any local agent

**Location.** §2.6, §3.1 (4), §3.6: `<org>:app` profile from an admin's `actor=app` PKCE install of the **shared public app**; "`lin agent …` commands select it automatically".

**Evidence [inference/research].**
- The admin picks the team access at install time [03 §2.1]. The token has `read,write` on those teams and lives in one admin's keychain. Every agent and every repo on that machine can use it through `lin agent …`, and through `lin api --profile acme:app` (B2).
- All actions are attributed to the single app user "lin CLI" that the public app creates in the workspace. That weakens accountability: the AIG says "a human stays accountable" [03 §2.5]. It also means one leaked app token impersonates every lin-driven agent in the workspace.

**Fix.**
- When the active profile is an app profile, the client enforces an **operation allowlist**:
  - `agentSessionCreateOnIssue`, `agentActivityCreate` and `agentSessionUpdate`;
  - the read queries needed to resolve refs.
- `lin api`, `issue create|update` and others refuse app profiles with exit `4` and code `app_profile_restricted`.
- At install, print guidance to restrict the app to specific teams, and show the granted teams in `auth status`.
- Include the human operator in every session's first `thought` (for example "Run by jane@acme.com via Claude Code") to preserve accountability.
- Add to the M0 spike list: does a second admin's `actor=app` install invalidate the first admin's token?

### M8 — Supply chain: Bun's recommended entitlements allow dylib injection; installer and npm verification unspecified

**Location.** §4.1 "JIT entitlements in the signing setup"; §4.3 release on tag (Developer ID plus hardened runtime, Homebrew, npm `optionalDependencies` with provenance, curl installer); the §4.3 fallback to ad-hoc signing.

**Evidence.**
- **Entitlements [primary].** Bun's codesign docs recommend five entitlements:
  - `allow-jit`
  - `allow-unsigned-executable-memory`
  - `disable-executable-page-protection`
  - `allow-dyld-environment-variables`
  - `disable-library-validation`
- The last two let any same-user process launch `lin` with `DYLD_INSERT_LIBRARIES=evil.dylib` and run code inside a Developer-ID-signed binary. Today the token is reachable via `/usr/bin/security` anyway (m5), so the immediate impact is low.
- But the proposal plans to re-evaluate `Bun.secrets` on Developer ID builds (§3.4). That plan only buys keychain-ACL protection if the binary cannot be injected. With these two entitlements, a per-binary ACL is meaningless. They also give up much of what the hardened runtime is for.
- **Installer and npm [inference].** Neither the curl installer's verification nor the npm platform package naming and publishing is specified. Classic risks follow: typosquatted unscoped platform packages, a long-lived `NPM_TOKEN` in CI, and an installer that pipes to `sh` without verifying checksums.

**Fix.**
- Sign with the minimum entitlement set, probably just `allow-jit` plus `allow-unsigned-executable-memory`. Add an M0 test that a `--bytecode` binary runs under the hardened runtime without `allow-dyld-environment-variables` or `disable-library-validation`. Treat their presence as a release blocker for any `Bun.secrets`-on-macOS plan.
- The curl installer must:
  - run under `set -euo pipefail`;
  - use HTTPS only (`--proto '=https' --tlsv1.2`);
  - download to a `mktemp -d` directory;
  - verify SHA256 against a checksum file;
  - where `gh` is available, run `gh attestation verify --owner <owner>`;
  - support `LIN_VERSION=` pinning;
  - never use `sudo` by default; install to `~/.local/bin`;
  - be served from the GitHub release, not a mutable branch.
- npm:
  - use **scoped** platform packages (`@<scope>/lin-darwin-arm64`, …);
  - publish through **npm trusted publishing (OIDC)** with `--provenance`, with no long-lived tokens;
  - have the main package pin exact platform package versions;
  - add no `postinstall` script.
- Homebrew: generate the formula from the release checksums in the same workflow, and protect the tap with branch protection.
- CI: pin third-party actions by commit SHA. Signing and notarization secrets live in a protected `release` environment that requires tag-only triggers and manual approval.
- The ad-hoc fallback (§4.3) must keep checksum and attestation verification. Document that it skips notarization.

---

## Minor

### m1 — Env and repo-pin precedence surprises; env var names inconsistent with research

**Location.** §3.2; §7.3 `.lin.toml`.

**Evidence.**
- A `LINEAR_API_KEY` exported in a shell rc file silently overrides the keychain profile, the `LIN_PROFILE` value and the repo pin. The error triggers only when `--profile` is passed explicitly.
- An untrusted cloned repo's `.lin.toml` can pin `profile = "work"` and default team. An agent working in that repo then writes to the user's work workspace.
- The proposal uses `LIN_PROFILE` and `LIN_READONLY`, while research uses `LINEAR_PROFILE` and `LINEAR_READONLY` [04 §6, §7.2].
- With an env key set, it is unclear which org's `<org>:app` profile `lin agent` should select.
- Behaviour when both `LINEAR_API_KEY` and `LINEAR_ACCESS_TOKEN` are set is undefined.

**Fix.**
- Every **mutation** prints one stderr line, `using profile acme (source: env LINEAR_API_KEY)`, and includes `"profile"` and `"source"` in the JSON meta line.
- Setting both env credentials is an error.
- A repo pin may only select an **existing** profile. The first time a repo pin selects a profile different from the default, print a warning naming the repo path. Consider requiring `lin trust` (recorded in config) before honouring a pin.
- `lin agent` derives the app profile from the resolved org ID, and fails if the credential came from env with no matching app profile.
- Pick one prefix and document aliases. Recommended: `LINEAR_*` for credentials (an ecosystem convention) and `LIN_*` for CLI behaviour.

### m2 — Plaintext file fallback: missing directory mode, symlink and owner checks, path

**Location.** §3.4 file fallback.

**Evidence.**
- The proposal keeps the file at 0600 and refuses wider modes. It drops the research's directory `0700` requirement [04 §5.3] and never states the path.
- `~/.config` is often synced into dotfile repos.
- With `LIN_CONFIG_DIR` overridable (§7.3), a symlinked target or a directory owned by someone else is possible.

**Fix.**
- Put the file at `$XDG_STATE_HOME/lin/credentials.json` (default `~/.local/state/lin/`), keeping it out of `~/.config`.
- Create the directory with mode 0700.
- Create the temp file in the same directory with `open(O_CREAT|O_EXCL|O_NOFOLLOW, 0600)`, `fsync`, then `rename`.
- On read, `lstat`: refuse symlinks, a mode with any group or other bits set, and `st_uid != getuid()`.
- The same lock as refresh covers file writes.

### m3 — Redaction gaps: OAuth form bodies, `security` stderr, trace file, cassettes

**Location.** §3.8 redaction; §7.5 `LIN_TRACE_FILE` "redacted argv"; §7.6 replay cassettes.

**Evidence.**
- The redaction list covers `Authorization`, `lin_api_*` and stored values. It does not cover the authorization `code`, `code_verifier` or `refresh_token` in `application/x-www-form-urlencoded` bodies.
- It does not cover `security` stderr. B1 showed `security` echoes values.
- The OAuth token prefix is not documented, so prefix matching alone is fragile.
- The trace file's creation mode is unspecified, and so is what "redacted argv" means.

**Fix.**
- Redact by **value**: every secret in flight, including code, verifier, both tokens and the key, is registered with the redactor before use. Patterns are a second layer.
- Never log `/oauth/*` request or response bodies at any level.
- Create the trace file 0600 with `O_APPEND`. Redact flag values for `--body` and `--description` to `<n bytes>`, and `lin api` `--var` values entirely.
- Run gitleaks or trufflehog on the cassette directory as a required CI check, and keep a scrubber that strips headers and set-cookie values at record time.
- Crash handler: print only `error.message` plus the stack, never serialized Request or Response objects.

### m4 — Keychain service name `lin` is collision-prone; account names unvalidated

**Location.** §3.4 "service `lin`, account `<org-id>[:app]`".

**Evidence.** `lin` is a generic name already used by another repo [§0 #2]. Another tool can read, overwrite or confuse the item. The account comes from server data and the profile name, and is not validated (see B1).

**Fix.**
- Use a reverse-DNS service name, for example `dev.<owner>.linear-agent-cli`.
- Validate the account against the B1 regex.
- Include `"v"` and `"org_id"` inside the blob, and verify the blob's `org_id` matches the account on read.

### m5 — Permission recipe's `security find-generic-password` deny rule is trivially bypassed

**Location.** §3.8 "denies `security find-generic-password`".

**Evidence [local test].**
- Items created through `/usr/bin/security` carry the ACL `applications: /usr/bin/security (OK) requirement: identifier "com.apple.security" and anchor apple`.
- Any same-user process that runs that binary therefore reads the token **without a prompt**. That includes `bash -c 'security …'`, `python -c "subprocess…"`, `/usr/bin/env security …`, or `osascript`.
- A Bash prefix deny rule does not stop that.

**Fix.**
- Keep the deny rule as a speed bump, but document honestly that it is not a control.
- The real controls are scoped credentials (M2, B2), no `auth token`, and closing M1.
- Say this plainly in the threat model next to "same-user malware can read the item anyway".

### m6 — Headless/agent-relayed login: URL substitution and paste-back validation

**Location.** §3.1 (3) `--no-browser --json` relays `verification_url` through the agent.

**Evidence [inference].** A prompt-injected agent can replace the URL it relays with a phishing page. The user also learns to paste redirect URLs, which contain the `code`, into chat. The code is PKCE-bound and single-use, so the risk is low, but the habit is bad.

**Fix.**
- When a TTY exists, also print the URL to `/dev/tty`.
- The JSON includes `"expected_host":"linear.app"`, and the docs tell users to check it.
- Paste-back is accepted only on the CLI's own stdin or TTY, never as an argument.
- Expire the attempt (verifier and state) after 5 minutes, and allow a single successful exchange.

### m7 — Local state (cache, sessions, quota, trace) permissions unspecified

**Location.** §2.2 quota memo; §5.8 `~/.local/state/lin/sessions/`; §7.2 `~/.cache/lin/<org-id>/meta.json`.

**Evidence.** The cache holds user emails, names and workspace structure. Session files bind worktrees to session UUIDs. These are not secrets, but they are personal data on shared or backed-up machines.

**Fix.**
- Create all lin directories with mode 0700 and files with mode 0600.
- `logout` deletes the profile's cache, session bindings and quota memo (M5).
- **Telemetry:** "None" (§7.4) is correct. Keep it that way, and also commit to no update-check pings in v1. If one is added later, it must be opt-in and send no identifiers.

### m8 — `LINEAR_OAUTH_CLIENT_ID` and `--with-token` edge cases

**Location.** §3.3 override; §3.1 (2).

**Evidence.**
- If refresh uses the env `LINEAR_OAUTH_CLIENT_ID` rather than the stored grant's `client_id`, changing or removing the env var breaks refresh or sends a refresh token to the wrong client.
- `--with-token` accepts "an API key (or an OAuth bearer)". Type detection by prefix is unverified [04 §1]. A pasted OAuth bearer cannot be refreshed and expires within 24 h with no explanation.
- If an agent uses `--with-token`, the secret has already been in its context.

**Fix.**
- Refresh always uses the `client_id` stored in the grant.
- `--with-token` detects the type by probing: try `Authorization: <key>` against `viewer`, then `Bearer`. Store `expires_at:null` for keys. For a bearer, warn "OAuth bearer will expire within 24 h and cannot be refreshed".
- Document `--with-token` as a human-only path.

---

## What is already right (keep it)

- A public PKCE client with S256 only. Linear's metadata lists only `S256`, while its docs still mention `plain`, so always send S256 [04 §2.1][primary].
- No shipped secret, and client credentials permanently disabled on the public app (§0 #7, §3.3). This closes the leaked-secret path for minting app tokens.
- No `--api-key` flag, and `--with-token` reads stdin. Secrets never go on argv; B1 fixes how the stdin path is encoded.
- Keychain by default. A plaintext file is opt-in and never a silent fallback.
- `auth token` omitted in v1.
- Strict profile resolution with no cross-workspace fallback, and an error when an env credential is combined with `--profile`. Env credentials are never persisted or revoked.
- The token endpoint never follows redirects, response sizes are capped, and bodies are never logged.
- `invalid_grant` deletes nothing and exits `4` with a re-login hint.
- No telemetry.
- An explicit `@branch` ref, with no implicit current-issue writes (§5.3). This is a quiet but real wrong-target guard.

## Suggested additions to the M0/M2 spike list

1. Do `issueRelationCreate`, `issueBatchUpdate` and `delegateId` work under `issues:create` without `write` (M2)?
2. What is the minimum scope for agent-session mutations under `actor=app` (M2)?
3. Effect of revoking one admin's `actor=app` token, and of a second admin's install (M5, M7).
4. A Bun `--bytecode` binary under the hardened runtime without `allow-dyld-environment-variables` or `disable-library-validation` (M8).
5. Concurrent refresh with the same refresh token inside 30 minutes: same pair, new pair, or family revocation (M4)?
6. A `security -X` round-trip and ACL assertion test on CI macOS runners (B1).
