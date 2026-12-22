# Decisions log

| # | Date | Decision | Notes |
|---|---|---|---|
| D1 | 2026-12-12 | **Lead the pitch and demo with the agent session feature**: a local coding-agent run (Claude Code, Codex, …) shows up in Linear as an agent session with live plan/activities. | Recommended by the product review (docs/review/02). Technical review (docs/review/01) flags a blocker: as designed it works for one admin on one machine (re-install replaces app credentials; agent apps expect webhooks). Investigation in docs/research/10-agent-session-feasibility.md. |

## D2 (2026-12-14): build a small proof of concept first

- **Scope:** a few commands to prove the idea (issue list/view/create/update/comment, team, agent start/plan/end, skill, auth with an API key). Not the full v1.
- **No hosting:** agent runs use comment mode (one comment edited in place). Native agent sessions wait until we know whether they need a webhook endpoint.
- **Benchmark spend on hold.** The trace file is built in, so we can measure later.
- **Testing:** a fake Linear server for automated tests; a test issue in Pablo's workspace for the live check.
- **Deviations from the proposal, on purpose, for speed:** `node:util` parseArgs instead of Stricli; hand-written GraphQL types instead of codegen; Bun installed as a dev dependency (Homebrew was blocked by an Xcode update).
- **Keychain encoding:** values are stored as `v1:` + hex, because `security -w` prints non-ASCII secrets as hex and would make reads ambiguous.

## D3 (2026-12-14): browser login, refresh and logout (M4)

- **Loopback ports 47823, 47824, 47825** (`/callback`), tried in order. Not schpet/linear-cli's 47653, so both CLIs can log in at once; not the proposal's 47801/47802, to have a third. Linear is believed to match redirect URIs exactly, port included [UNVERIFIED until the app exists].
- **`--start` has no background listener.** It saves the verifier and state (0600, 10 minutes, single use) and prints `{url, session}`. The redirect goes to port 47823 where nothing listens; the human pastes the failed page's address into `--complete -` (stdin, preferred) or as an argument (shown to same-user `ps` for a moment; the trace keeps only its size). A bare `code` works with `--session`; with a bare code there is no state to check, and PKCE alone binds it.
- **A callback with the wrong state does not end the browser flow** (proposal §5.1); `--complete` with the wrong state is exit 4 `oauth_state_mismatch` and leaves the pending login in place.
- **Env precedence, not an error:** `LINEAR_API_KEY` beats `LINEAR_ACCESS_TOKEN`, which beats the stored login. The proposal called "both set" an error; the M4 brief asked for an order. `LINEAR_ACCESS_TOKEN` is never refreshed.
- **Header form by source:** OAuth logins and `LINEAR_ACCESS_TOKEN` send `Bearer`, keys go bare. The old `lin_oauth_` prefix sniffing is gone.
- **Blob for keys too.** Every keychain item is a v1 JSON blob (`api_key`, `oauth` or `tombstone`); bare keys stored by 0.1 still read. The keychain account stays the profile name. The workspace check on read compares the blob's `org_id` with the one recorded at login in `$LIN_STATE_DIR/profiles.json` (non-secret, 0600); with no record, the blob is accepted.
- **Lock details:** `mkdir` lock per profile in `$LIN_STATE_DIR/locks/`, owner file with PID, process start time, nonce and host. PID reuse is detected by comparing start times (`ps -o etime=`), and a lock from another host is never stolen. After a refresh the holder checks its nonce; if the lock was stolen meanwhile it prefers a newer stored pair. A refresh never writes over a tombstone.
- **Logout writes a tombstone that keeps the tokens**, so an interrupted logout can be rerun and still revoke them. Revoke sends `token`, `token_type_hint` and `client_id` as a form; whether Linear wants the access token as a Bearer header instead is [UNVERIFIED]. Revoke failure: exit 8 `revoke_failed`, the login is deleted anyway.
- **No plaintext fallback on Linux** (overrides research 13 §6, which suggested a 0600 file): no `secret-tool` or no Secret Service is exit 4 `keychain_unavailable`. The only file with tokens is the transient 0600 recovery file after a failed persist, imported and deleted on the next run.
- **Test builds:** `bun --define LIN_TEST_BUILD:true`. Only they honour `LIN_OAUTH_URL`, the file store `LIN_TEST_STORE_DIR` and the `LIN_TEST_*` knobs (ports, waits, failing writes), and only with a loopback `LIN_API_URL`. A release build with `LIN_OAUTH_URL` set exits 2. Something that can inject a preload into the binary could fake the flag, but it could also read the keychain directly, so this is not a new hole.
- **Client id:** `LIN_OAUTH_CLIENT_ID` at run time, else the same name as a build-time define (`scripts/build.ts`, optional). `npm run build` does not pass it; use `scripts/build.ts`.
- **Default scopes `read,issues:create,comments:create`** (proposal §5.1, not research 13's `read,write`); `admin` is always refused.
- **Not done:** logging in again over an OAuth login does not revoke the old grant; status estimates the refresh token's end as `issued_at + 30 days`; named profiles beyond `LIN_PROFILE`; the `/dev/tty` copy of the `--start` URL.
## D4 (2026-12-14): typed GraphQL via codegen; Linear's aliased mutations are all or nothing

- **Codegen replaces the hand-written types** (D2 deviation undone), as research 13 §2 recommends: `@graphql-codegen/client-preset` in string mode, output committed in `src/gql/`, `npm run codegen` after editing a document. `client.request` still takes plain strings.
- **`--fields`** switches `@include` variables in static documents, so Linear resolves only what was asked. Scalars are always selected (no cost) and filtered client-side.
- **Live finding (MYP-13):** when one aliased mutation in a request fails validation (bad id, self-relation), Linear answers `data: null` with the error's `path` and applies **none** of the request, including aliases that ran before it. So multi-team batches and relations are effectively atomic per request; exit 8 `partial_failure` covers the remaining case (a payload with `success: false` next to a successful one).

## D5 (2026-12-14): the installed skill is named `linear-cli`

Not `linear`: that name is taken by our MCP skill and by OpenAI's curated Codex skill, and Codex 0.176+ lists skills by name only, so the name has to say what it does (research 12 §2.2, §4.1). Same directory name in every harness.

## D6 (2026-12-14): hooks post the run comment on the first file edit

Not at session start. Until the first edit (or an explicit `lin agent start|plan|end`), the run is local only, so opening a session on a feature branch to ask a question posts nothing. `LIN_AGENT_AUTOSTART=off` stops hooks from starting runs at all.

## D7 (2026-12-14): session end pauses a run; only `lin agent end` finishes it

When the harness session ends, the comment shows "⏸ Paused, session ended" (sent by a detached process, because the SessionEnd budget is 1–3 s). The next session in that worktree reattaches. A run that was never posted is simply dropped.

## D8 (2026-12-14): hooks are installed per user and enabled per repo

`lin skill install <harness> --global` installs the skill and the hooks (`--no-hooks` skips them). Hooks do nothing until a human runs `lin agent hook enable` inside a repo (`disable`, `status`). The list is keyed by the main repo, so its worktrees count too. A cloned repo can't enable itself, nothing is committed, and no hook is registered twice.

## D9 (2026-12-14): the MCP skill stays, and defers to `lin` for everyday issue work

`skills/linear/SKILL.md` (Linear's MCP) gets a short section: when `lin` and the `linear-cli` skill are installed, use them for issue list/view/create/update/comment and for runs; use the MCP for everything else. The installed copy in `~/.claude/skills/linear/` was updated to match.

## D10 (2026-12-14): implementation choices in M5

- **Throttle:** hooks edit the comment at most once per 60 s (`LIN_HOOK_THROTTLE_MS`), and only when the rendered comment would change. Exceptions: posting it (first edit) and the session-end flush. A throttled Stop schedules one detached flush for when the window opens, so "waiting on the developer" still shows.
- **Explicit commands are not throttled:** `lin agent start|plan|end` always send, because the agent asked for it and, without hooks, nothing else would.
- **Plan priority:** any `lin agent plan` makes the plan `explicit`; hooks then never replace it. Task tools (TodoWrite, TaskCreated/TaskUpdate/TaskCompleted, Codex `update_plan`) replace the phase plan.
- **State lock:** one O_EXCL lock file in the state dir, with stale-lock recovery (dead pid or older than 30 s). Network calls happen outside the lock.
- **Branch → issue** uses M2's `@branch` rules (src/branch.ts): cached team keys first, no request; otherwise the first edit asks Linear once (`issueVcsBranchSearch`) and a miss is remembered per branch. Session start stays offline, so with a cold cache it names no issue.
- **Permission recipes** ship as `references/permissions.md` next to the skill (and `lin skill --topic permissions`), not in SKILL.md, to keep the skill short. `--permissions` merges the Claude Code recipe into settings; Codex always gets `~/.codex/rules/lin.rules`.

## D11 (2026-12-14): security review v1 fixes, and the risks we accept

Fixes are listed per finding in [docs/review/v1/security-review.md](review/v1/security-review.md#resolution). The choices behind them:

- **Release builds load nothing from the cwd.** `scripts/build.ts` passes all four `--no-compile-autoload-*` flags; `scripts/release.ts` and `test/release-binary.test.ts` run a built binary next to a preload `bunfig.toml` and `.env*` files and fail if anything takes effect.
- **Transport for credentialed calls:** proxy variables are always ignored and certificate checks are always on, whatever the credential. A changed trust store (`NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `SSL_CERT_DIR`) or `NODE_TLS_REJECT_UNAUTHORIZED=0` makes a **stored** login refuse (exit 4 `untrusted_transport`); a key passed in `LINEAR_API_KEY` or `LINEAR_ACCESS_TOKEN` may use a custom CA (same rule as the endpoint policy). Consequence: no stored login behind a TLS-inspecting proxy; use an env key there.
- **`lin api` allowlist:** 11 hand-reviewed mutations (13 since 2026-12-20, which added `projectUpdateCreate` and `initiativeUpdateCreate`; docs/AUTH.md "Safety"), each argument classified in `scripts/gen-policy.ts`. Argument checks go by presence (`trashed: false` also asks) and cover literals, sent variables and declared defaults; an unknown argument counts as destructive. `issueBatchUpdate` is off the list: agents use `lin issue update A B C`. Queries that select `secret`, `webhookSecret`, `clientSecret` or `token` need the same terminal confirmation.
- **Confirmation needs stdin and stdout terminals and reads `/dev/tty`.** **Accepted:** a pseudo-terminal (`script`, `expect`, `unbuffer`, a Python `pty`) still passes it. The Claude Code recipe denies the first three around `lin`; nothing can tell a pty from a person. The credential's scopes stay the real limit.
- **Recipes:** `lin api` is never auto-allowed (Claude Code: only `--dry-run`; Codex prompts, since its strictest matching rule wins); `--allow-mutation` anywhere asks; `lin agent start` asks. `lin agent plan|end` stay allowed: they only update the comment whose id lin stored for this worktree's run, or post it for a run the hooks started on the branch's issue (D6), with plan steps ≤ 200, `--summary` ≤ 4000, `--error` ≤ 1000 characters and an https `--pr`. **Accepted:** Claude Code matches rule text, so shell quoting (`--allow-mu''tation`) slips past the ask rule; that only matters if someone adds `Bash(lin api *)` to allow themselves. An agent with unrestricted Bash can rewrite `runs.json` (the recipe's `Edit` deny doesn't cover Bash); then `plan|end` edit another comment of the same user.
- **Terminal output:** text loses C0 (except tab, newline), DEL and C1 characters, so escape sequences become inert visible text; JSON keeps values and escapes DEL and C1 as `\u00XX`. Issue bodies are indented in `issue view` so they can't fake a comment delimiter.
- **Installer:** repo installs refuse any path through a symbolic link (never reading its target); global installs write a linked file at its target and keep the link. Temp files are exclusive and randomly named; backups are 0600.
- **Keychain:** writes go through `security -i` on stdin as `-w v1:<hex>` (only `[v1:0-9a-f]`, byte-identical to the old `-X` items, same ACL, checked on a throwaway keychain). A command line over 3,500 bytes is exit 4 `persist_failed`, never truncated. That leaves room for a blob of about 1.7 KB; a realistic OAuth blob is about 480 bytes (a 1 KB line).
- **`--complete`** requires the login's `state` and lin's callback address in a pasted URL; a bare code needs `--session`. **Accepted:** no "is this your workspace?" prompt after the exchange; the workspace is printed after login.
- **Accepted risks (not fixed):**
  - **M6, agent identity:** `lin api` does not yet refuse agent-app tokens. No agent identity exists in this proof of concept; this is a release gate for native agent sessions.
  - **L3:** a refresh that stalls past the 60 s lease can still persist after its lock was stolen. Needs a > 60 s stall mid-refresh; at worst one rotated pair dies and the user logs in again.
  - **L8:** `--start` sends the browser to port 47823, where nothing listens, so any local process can bind it and burn the code (PKCE stops it from being used). Documented; a short listener is future work.
  - **L11:** free text of `--plan`, `--error` and `agent plan` steps in the trace is fixed with the code review's trace finding (M6 there), on its own branch.
  - **`BUN_OPTIONS` (found while fixing B1):** the compiled binary honours `BUN_OPTIONS=--preload …` from its environment, and no build flag turns that off. Whoever sets lin's environment can run code in it. Claude Code's allow rules only match past variables on its own safe list, and Codex's prefix rules don't match a `VAR=… lin` command at all (checked with `codex execpolicy check`), so an agent that prefixes one gets a prompt; a malicious `.env` no longer loads (B2).
  - **Hooks and plan text (D6):** in an enabled repo the agent picks the branch, and so the issue the hooks post to, and its task list becomes plan text. Credential-shaped strings are scrubbed from the comment; other text is not.

## D12 (2026-12-14): code review v1 fixes that change the contract

- **Exit 7 means transient,** not only "network": timeouts, connection errors, any 5xx (even with a GraphQL error body), Linear's `lock timeout`, and lin's own state lock (`state_locked`). `usage limit exceeded` is exit 5. Queries retry once after a timeout and twice after other network errors.
- **Writes that may have landed are not `retryable`.** Creates, comments and relations always send a client-chosen `id`. When one fails in flight the error is exit 7 with `retryable: false`, "the write may have been applied", and a hint (and `extra.id`) with `--id <uuid>`. `issue create --id` and `issue comment --id` read that id first and send nothing if it exists. Plain updates set fields, so they stay retryable; an update that also adds relations is treated like a create. Error envelopes carry `requestId` when Linear sent one.
- **The cache is scoped per credential:** `env-<hash of the key>` or `profile-<hash of the profile>-<hash of the workspace id>`, never the raw secret, and file names carry a hash so different keys can't collide. An id from the cache that Linear rejects (`stale_reference`) drops the cached team, reloads once and retries; a second rejection is exit 6. `--fresh` skips cache reads and rewrites what it loads.
- **The trace keeps no user text:** only the command path, flag names, values of enum-like flags (`--state`, `--priority`, `--limit`, `--team`, ...), `me`/`none` and issue refs. Every other value (titles, search text, names, plan steps, URLs, `@branch:<name>`) is `<n bytes>`.
- **One list of credential patterns** in `src/redact.ts` (`SECRET_PATTERNS`), used by `redact()` (stderr, debug, trace, hook.log) and `scrubSecrets()` (the run comment); `sanitize.ts` re-exports it.
- Also visible: list filters resolve names by the write rules (`--cycle <n>` needs `--team`); `--fields` exists only on the issue commands; `-` refuses a terminal and empty input; unknown subcommands are a JSON error under `--json`; `lin agent start|plan|end --dry-run`.

## D13 (2026-12-15): `--assignee <user>`

- **Matching:** a UUID, then an exact display name, name or email, then a unique prefix of any of the three, case-insensitive (the state and label rules). `me` and `none` are keywords. Unknown is exit 2 `unknown_user`, more than one person exit 2 `ambiguous`; both list display names as candidates.
- **Source:** writes resolve from the issue's team members, so a user must be a member of that team. Members ride in TeamFields (`members(first: 50)`, active users only), cached with the team for an hour; that costs 125 of ~670 complexity points per team [live, MYP]. A member past the first 50 gets the same one-off prefix lookup as labels and projects. `issue list` uses the team's members with `--team`, else the workspace's `users(first: 250)` (cached like the other list names) and filters by id; a name a cut list can't hold goes to Linear as an exact display name, name or email.
- **Multi-ref updates** resolve the name per team and refuse (exit 2 `ambiguous`) when it means different people in different teams; a user missing from one team is `unknown_user` for that team. Nothing is written in either case.

## D14 (2026-12-15): name and license

- The repository is `github.com/pabloturati/lin-cli`; the binary stays `lin`. The description says "Unofficial", since Linear does not publish or endorse it.
- License: MIT. Public since 2026-12-15.

## D15 (2026-12-15): history rewritten before going public

- Two `git filter-repo` passes. The first removed the workspace slug, issue titles and AI co-author trailers. The second anonymised the PoC and v1 bench result JSONs, which still held issue descriptions and full names.
- Then a force-push, and v0.2.0 was re-released from the rewritten history. All commits are authored by Pablo only.
- Consequence: commit hashes in older docs no longer exist. They were remapped by commit subject; the two review snapshot hashes (`8da6b62`, `1e5aac8`) cannot be mapped and carry a note.
- Rule going forward: run `npx bun bench/leak-check.ts <files>` before pushing any bench data.

## D16 (2026-12-15): keychain service renamed

- The service name changed from `dev.trackside.lin` to `io.github.pabloturati.lin`, a name Pablo owns. No migration: no one but the author had a stored login.

## D17 (2026-12-15): Homebrew tap updated by hand

- The tap `github.com/pabloturati/homebrew-tap` holds `Formula/lin.rb`. After each release, copy `lin.rb` from the GitHub Release into the tap and push ([RELEASING.md](RELEASING.md)).
- Decision: no automation, so no token that can write to another repository sits in CI. The cost is one manual step per release.
- The formula passes `brew audit --strict`; `brew install` and `brew test` work.

## D18 (2026-12-15): a public OAuth app, client id baked into releases

- "lin (unofficial)" is a public Linear OAuth app registered by Pablo. Its client id is public and lives in the repository variable `LIN_OAUTH_CLIENT_ID`; the release workflow bakes it in (v0.2.1 is the first release with it). The client secret is never used: login is PKCE.
- Tested live on 2026-12-15: the loopback login works against real Linear, scopes `read,write`, the token goes to the keychain. Not tested live yet: refresh (the token lasts about 24 h; mock only) and logout/revoke (not run, to keep the login).

## D19 (2026-12-15): no browser without a TTY

- `lin auth login` opens a browser only when stdin or stderr is a terminal. When neither is (an agent), it prints the URL instead, so an agent never pops a browser on someone's desktop.

## D20 (2026-12-15): CI runner capacity

- The macOS job failed twice because GitHub could not acquire a runner within 15 minutes; reruns passed. That is capacity, not a test failure.
- So the macOS (real keychain) job no longer runs on plain pushes to main: it runs on tags, pull requests, a weekly schedule and by hand (`workflow_dispatch`). The Linux job still runs on every push.
- Actions are pinned by commit SHA (proposal §4), with the version in a comment.


## D21 (2026-12-22): JSON contract 2

- **Why a breaking change.** Programs that call `lin` need a fixed shape they can validate and page: a list that is one JSON document with `pageInfo`, not a stream that ends in a cursor on stderr; a version number they can check; ids that survive renames and moves; and a way to tell "empty" from "not read in full". Contract 1 could not give these without changing what it already printed, so the contract number went from 1 to 2 and lin from 0.2.3 to 0.3.0.
- **No v1 shims.** There are no known callers outside this repository's own benchmarks and tests, so lin keeps no flag that prints the old shape. The one exception is `issue list --ndjson`, because a stream is a real way to read a long list. [MIGRATING-TO-CONTRACT-2.md](MIGRATING-TO-CONTRACT-2.md) lists every change.
- **One document per command.** With `--json`, stdout is exactly one JSON document on success and empty on failure (two documented exceptions in CONTRACT §2). Lists are `{items, pageInfo}`, also when they cannot have a next page, so the caller never branches on shape. stderr carries only JSON lines in JSON mode: `{"warning": …}` lines and at most one final `{"error": …}`.
- **The completeness rule.** A collection inside an issue (labels, relations) is never cut short silently. lin reads the first page in the main request and follows up when Linear says there is more, up to 2,000 entries. If it still cannot read all of it, the issue says so (`incomplete`), `blocked` is `null` and a warning is written. A program that schedules work must not act on such an issue. Bounded lists (a team's first 50 states, labels and members) say they are cut the same way. Comments are bounded on purpose (the newest N) and carry no `incomplete`.
- **Ids are opt-in.** Every id is in the JSON that lin builds, but the default sets stay as small as in contract 1: a caller asks with `--fields ids` or names the ids it wants. That keeps the default output, which agents read in context, short.
- **Discovery.** `lin contract` prints the contract number, the schemas (`schemas/v2/`, kept in step with the code by tests) and the commands and flags from the registry; `--version --json` carries the number. A caller checks it once at start-up.
- **Not in scope:** text output stays free to change; `lin api` stays raw GraphQL, outside the contract's shapes.
