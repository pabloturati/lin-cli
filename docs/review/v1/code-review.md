# Code review v1: correctness, merge seams, agent UX

Reviewer: independent (M7). Branch `main` at `1e5aac8`. This hash predates the history rewrite (2026-12-15) and no longer exists; the review commit is `cafad19`. Scope: `src/`, `test/`, README, `docs/BUILD-PLAN.md`,
`docs/DECISIONS.md`, proposal §3. No source was changed. No live Linear calls were made.

**How the findings were checked.** `npx bun test` passed (200 pass, 2 skip, 23.7 s). `npx bun scripts/build.ts` built
`bin/lin`. I ran the compiled binary as an agent would: no TTY, isolated `HOME`, `LIN_STATE_DIR` and cache, against
`test/mock-linear.ts` started on its own (`startMockLinear()` plus a small endpoint that returns the recorded request
log). I wrote small Bun servers for the 5xx and hang cases. Findings marked **[verified]** were reproduced. The
others come from reading the code or the schema; where a finding depends on Linear's live behaviour, the entry
says so.

**Counts:** Blocker 0 · High 5 · Medium 15 · Low 17.

---

## High

### H1. A write that times out is reported as `retryable: true`, and creates carry no idempotency key, so a retry duplicates it [verified]
- `src/api/client.ts:163-166`: every fetch failure becomes `timeout`/`network` with exit 7.
- `src/errors.ts:25-27`: exit 7 is always `retryable: true`.
- `src/commands/issue.ts:465` (create without relations) and `:700` (comment): the input has no client `id`.
- **Scenario:** the server receives `commentCreate`, then the response is lost:
  `lin issue comment <uuid> --body x --timeout 1 --json` → the server logged `mutation CommentCreate {"issueId":…,"body":"x"}`,
  and the CLI printed `{"error":{"code":"timeout","exit":7,…,"retryable":true}}`. An agent that follows the
  contract retries and posts a second comment. `issue create` without relations behaves the same way.
- **Fix:** always set `input.id = crypto.randomUUID()` on `issueCreate` and `commentCreate`, as `agent start`
  already does (`run.ts:254`). Then retrying with the same id is safe, so print the id in the error (`extra.id`) or
  accept `--id`. Until that is done, mutations that fail with a timeout or network error should report
  `retryable: false` with the hint "may have been applied; check before retrying". `LinError.retryable` cannot know
  whether the request was a mutation, so pass that in.

### H2. A 5xx that carries a GraphQL error body is exit 6 `invalid_input`: not retryable and not retried [verified]
- `src/api/client.ts:186-189`: `errors.length` is checked before `!res.ok`, and `graphqlError()` (`:223-234`)
  never looks at `status >= 500`.
- **Scenario:** the server answers `503 {"errors":[{"message":"Internal server error","extensions":{"code":"INTERNAL_SERVER_ERROR"}}]}`.
  `lin issue list --json` exits 6 with `{"code":"invalid_input","retryable":false}` after 1 request. An HTML 5xx
  instead maps correctly to exit 7 `server_error` and is retried twice. Linear's gateway usually answers 5xx with a
  JSON body, so the wrong branch is the common case.
- **Fix:** in `graphqlError`, return `server_error` (exit 7) when `status >= 500`, or when the code or type is
  `INTERNAL_SERVER_ERROR` or `lock timeout`, before the not-found and invalid checks. Add a mock test.

### H3. The cache is keyed by "env", not by credential, so two API keys (two workspaces) share team IDs, the viewer id and the workspace URL [verified]
- `src/context.ts:113-117`: the scope is `prod-env` for any `LINEAR_API_KEY` or `LINEAR_ACCESS_TOKEN`.
- **Scenario:** after a run with key A, `LINEAR_API_KEY=lin_api_workspaceB lin open ENG-1` sent 0 requests and
  printed workspace A's URL (`test-env_workspace.json`, cached for 24 h). Writes in workspace B reuse A's `ENG`
  state, label and project IDs and A's `viewerId` for `--assignee me`. Linear rejects those IDs, and H4 then turns
  the rejection into a misleading exit 3. `team-keys` also leaks, so `@branch` matches keys from the other
  workspace. Agents that run in several repos with different `.env` keys hit this.
- **Fix:** scope by a short hash of the credential (`sha256(token).slice(0,12)`) or, better, by the organization id.
  The org id is cheap: `TEAM_CONTEXT` can select `viewer { id organization { id } }`. Keep the `test`/`prod` split.

### H4. Stale cached IDs surface as exit 3 `not_found`, the cache is never invalidated, and `--fresh` does not repair it [verified]
- `src/api/client.ts:232`: any message that matches `/not found/` maps to exit 3. Linear's rejection of a bad id is
  "Entity not found in validateAccess: stateId" (as modelled in the mock from the D4 live check).
- `src/team-info.ts:79-89` reloads only when *resolving a name* fails. A name that still resolves to an id Linear
  has since deleted is never reloaded. `src/cache.ts:56-57`: with `--fresh` the cache is disabled for writes too.
- **Scenario:** I edited the cached `In Review` id to an old value. `lin issue update ENG-1 --state "In Review"` then
  gave `error[not_found]: Entity not found in validateAccess: stateId` with exit 3, the same for multi-ref. `--fresh`
  succeeded, but the next plain call failed again, for up to an hour. An agent reads exit 3 as "the issue does not
  exist".
- **Fix:** (a) when a mutation error names an `*Id`/`*Ids` input field, map it to exit 6 `stale_reference` (or
  `invalid_input`) with the hint `retry with --fresh`, and drop the team's cache entry. (b) Make `--fresh` mean
  "don't read, but do write" so it repairs the cache. (c) Optionally retry once by itself after a reload when the
  failing field came from cached metadata.

### H5. List filters match names exactly on the server; the primer promises "exact or unique prefix", so typos and prefixes silently return 0 issues [verified request shape]
- `src/commands/issue.ts:94-103` and `src/resolve.ts:107-113`: `--state <name>`, `--label`, `--project` and
  `--milestone` become `eqIgnoreCase` filters. Writes resolve the same flags with exact, then type, then prefix,
  and report errors with candidates.
- **Scenario:** `lin issue list --state "in prog"` sends `{"state":{"name":{"eqIgnoreCase":"in prog"}}}`. Linear
  returns nothing, so the output is `(0)` with exit 0. `lin issue update ENG-1 --state "in prog"` works. The same
  happens with `--project mobile` and `--label nosuchlabel`. An agent cannot tell "no issues" from "wrong name".
  The mock ignores these filters (`test/mock-linear.ts:384-399`), so no test can catch it.
- **Fix:** when `--team` is given (or the key is cached), resolve list names with the same `Teams` resolvers and
  filter by id, with exit 2 and candidates on a miss. Without a team, keep `eqIgnoreCase`, but print a stderr hint
  when the result is empty, and change the primer and README to "lists match names exactly".

---

## Medium

### M1. `--description -` with empty stdin erases the description; `-` with no stdin pipe hangs [verified]
- `src/context.ts:88-91` reads stdin with no TTY check and no emptiness check. `src/commands/issue.ts:511` and
  `:456` use the result as is (`issue comment` does check: `:698`).
- **Scenario:** `lin issue update ENG-1 --title x --description - </dev/null --dry-run` →
  `"input":{"title":"x","description":""}`. Without `--dry-run`, that wipes the issue body. With a terminal on
  stdin, the command waits forever. A trailing newline from `echo` is also kept (`"desc\n"`).
- **Fix:** one shared `readStdin(flag)`: refuse a TTY with exit 2 and "pipe the text, e.g. `… | lin … --description -`";
  treat empty input as exit 2 unless `--allow-empty`; trim one trailing newline.

### M2. `--state none` on a UUID ref is exit 1 `internal`; `--state ""` is a silent no-op that exits 0 [verified]
- `src/commands/issue.ts:252-263` (`needsTeam` treats `none` as "no team needed") and `:285`, `:291`.
- **Scenarios:** `lin issue update <uuid> --state none` → `error[internal]: team metadata missing`, exit 1.
  `lin issue update ENG-1 --state ""` (for example an unset `$STATE`) sends an empty `issueUpdate` and prints the
  issue, exit 0.
- **Fix:** reject `--state none` with exit 2 ("state can't be cleared"). Reject empty values for every field flag
  in `readFields`.

### M3. Label names resolve in parallel, so each miss reloads the team: N unknown labels cost N requests [verified]
- `src/commands/issue.ts:308`, `:311-312` (`Promise.all`) and `src/team-info.ts:79-89`: `fresh` is set only after
  a load finishes.
- **Scenario:** with a warm cache, `lin issue update ENG-2 --label nope1 --label nope2 --label nope3` sent 3
  `TeamContext` requests. Valid labels that are newer than the cache cost the same.
- **Fix:** resolve labels one after another, or keep the in-flight reload in a `Map<key, Promise>` so concurrent
  misses share one reload.

### M4. `lin open @branch` is rejected, and the hint itself suggests `@branch` [verified]
- `src/commands/open.ts:47` uses `issueRef`, not `resolveRef` (`src/branch.ts:40`). This is a seam between M3 and M2.
- **Scenario:** `lin open @branch` → `error[invalid_ref]: not an issue reference: @branch`,
  `hint: use ENG-123, a UUID, an issue URL, @branch or @branch:<name>`.
- **Fix:** call `resolveRef` first and build the URL from the identifier. It costs 0 requests when the key is cached.

### M5. `lin agent start|plan|end` have no `--dry-run`, contradicting the primer ("--dry-run on writes") and README:78 ("Every write takes `--dry-run`") [verified]
- `src/commands/agent.ts:45`, `:91-95`, `:142`.
- **Scenario:** `lin agent start ENG-2 --dry-run` → exit 2 `Unknown option '--dry-run'…`.
- **Fix:** add `--dry-run` that prints the rendered comment body and the operation, or narrow both docs to "issue
  writes and `lin api`".

### M6. The trace records user text in clear, though README:132 says "User text in flags is recorded as a byte count only" [verified]
- `src/trace.ts:32`: the `REDACT` set misses `--search`, `--error`, `--plan`, `--pr`, and `lin agent plan`'s
  positional steps.
- **Scenario:** `"argv":["issue","list","--search","AcmeCorpLayoffs"]`, `["agent","end","--error","SecretRootCause"]`,
  `["agent","plan","Migrate_payroll_db"]`, `["agent","start","ENG-1","--plan","Fix_Acme_leak"]`.
- **Fix:** invert the rule. Keep only known enum-valued flags (`--state`, `--priority`, `--limit`, …) and identifiers
  verbatim; size everything else, including positionals after `agent plan`. Add these cases to `units.test.ts:104`.

### M7. Claude Code permission recipe: `lin api --allow-mutation '<doc>'` matches the *allow* rule, not *ask*
- `src/install/content.ts:70` allows `Bash(lin api *)`. `:77` asks for `Bash(lin api * --allow-mutation*)`, which
  needs at least one word between `api` and the flag.
- **Scenario (from the pattern; not run inside Claude Code):** with the flag first, `lin api --allow-mutation 'mutation { issueUpdate(…) }'`
  does not match the ask pattern, so the allow rule runs it without asking. `issueUpdate` and the other 115
  `*Create|Update|Upsert` fields are on the non-destructive allowlist, so no TTY gate applies either.
- **Fix:** add `Bash(lin api --allow-mutation*)` to `ask`, or drop `lin api` from `allow` and keep only read-only
  forms. Add a test that matches the recipe against a list of sample commands.

### M8. Team metadata is truncated: `projects(first: 50)`, `labels(first: 100)`; `lin team KEY` lists at most 50 labels and 50 members, with no "more" marker
- `src/api/queries.ts:143-144` and `:260-262`.
- **Scenario:** a team with 60 projects. If the 50 returned are the oldest, `--project "<new project>"` is
  `unknown_project` even after the reload, and the candidate list omits it. A workspace with 120 labels, which
  `Team.labels` includes, has the same problem. `lin team ENG` silently drops members past 50.
- **Fix:** order by `updatedAt` and filter out completed or canceled projects, or resolve a miss with one
  targeted query (`projects(filter:{name:{eqIgnoreCase}})`, `issueLabels(filter:{name:…})`) before failing.
  Print `(+N more)` in `lin team`.

### M9. Request counts: `issue comment` makes an unneeded `IssueId` read (2 requests; the proposal's §3.3 says 1)
- `src/commands/issue.ts:699` and `:709-714`. Research 11 §3.1 (live): `commentCreate.issueId` accepts `ENG-123`.
- **Scenario:** `lin issue comment ENG-2 --body -` → `IssueId` + `CommentCreate`.
- **Fix:** pass the identifier straight through, and update README's row to "1 / 1". `agent start` could also
  drop to 1 request with a cached viewer name. Separately, README's `issue update` row omits that `--milestone`
  without `--project` always costs one extra request (`ISSUE_PROJECT`, uncached; `src/team-info.ts:151-157`).

### M10. The mock hides two classes of bugs: it ignores `@include` directives and name filters
- `test/mock-linear.ts:179-210` returns every field whatever the include variables say, so
  `lin issue list --json` against the mock prints description, relations and comments. Real Linear does not.
  `:384-399` ignores `state.name`, `labels`, `project`, `projectMilestone`, `cycle`, `dueDate` and `updatedAt`.
- **Effect:** the README's default field sets, `--fields` narrowing and H5 cannot be caught. Tests check the
  variables sent (`issue-m2.test.ts:131-150`), not the shape that comes back.
- **Fix:** have the mock run the query through `graphql-js` `execute` against `schema/linear.graphql`, with root
  resolvers. Directives and selection then behave as on Linear. At the least, honour `@include` and the name filters.

### M11. A mistyped subcommand is exit 2 with the overview on stdout, nothing on stderr and no JSON envelope [verified]
- `src/cli.ts:103-109`.
- **Scenario:** `lin issue lst` and `lin issue --json` both exit 2 and print the 6-line overview to stdout. There
  is no `error[usage]: unknown command: issue lst` line, and `--json` gets no `{"error":…}`.
- **Fix:** for `known && !help`, report `usage` ("unknown subcommand: lst", with the valid ones as candidates) to
  stderr. Print the overview only with `--help`.

### M12. `--fields` is global but ignored outside the issue commands, and errors under `--fields` are not JSON [verified]
- `src/context.ts:43` and `src/cli.ts:67` (`json = argv.includes("--json")`).
- **Scenarios:** `lin team --fields key` prints text with exit 0. `lin issue comment ENG-1 --body hi --fields id`
  prints the URL as text, although `--fields` "implies --json". `lin issue view ENG-99 --fields identifier` prints
  a text error.
- **Fix:** declare `fields` only on commands that support it, so other commands give exit 2 for an unknown option.
  Treat `--fields` as `--json` in `main()` when choosing the error format.

### M13. Unexpected positionals are silently ignored by `issue list`, `issue create` and `agent end` [verified]
- `src/commands/issue.ts:88-146` and `:452`; `src/commands/agent.ts:153`.
- **Scenarios:** `lin issue list ENG-1 --limit 1` lists everything. `lin issue create "Title here" --team ENG --title t`
  drops "Title here". `lin agent end "done" --summary x` drops "done".
- **Fix:** reject positionals in commands that take none (exit 2 `unexpected argument`), as `team` and `one()`
  already do.

### M14. Summaries, notes and plan text go to Linear without the secret redaction the proposal requires
- `src/run.ts:22-49` renders `--note`, `--summary`, `--error` and task subjects verbatim. Proposal §2.5 requires
  "A redaction pass removes token-store values and secret patterns (`lin_api_`, `sk-`, `ghp_`, `AKIA`, PEM,
  `password=`, high-entropy strings)". `src/redact.ts:12` knows only `lin_*`. `src/commands/hook.ts:85` has the
  broader regex, but uses it only for `hook.log`.
- **Scenario:** `lin agent end --summary "rotated key AKIAABCDEFGHIJKLMNOP"` posts the key to the issue.
- **Fix:** one secret-pattern module used by `redact()`, `hookLog` and `render()`. Otherwise, say in the README
  that no redaction happens.

### M15. Flaky test patterns: throttle timing and port reuse
- `test/hooks.test.ts:210-233` uses an 800 ms throttle window and `Bun.sleep(850)`, then needs the next two hooks,
  each a cold `bun src/main.ts` spawn, to land *inside* the next window. On a loaded CI runner that assertion
  (`count("CommentUpdate") === 1`) can fail. `test/auth.test.ts:211-215` frees a port with `free.stop()` and
  expects it to still be free.
- **Fix:** use a large throttle (60 s) and inject the clock (`LIN_TEST_NOW`, test builds only) instead of
  sleeping. For ports, pass a port that is held open by a closed listener, or bind port 0 inside lin and report it.

---

## Low

### L1. Duplicated helpers from the parallel branches
- UUID regex three times: `src/refs.ts:4`, `src/resolve.ts:7`, `src/commands/open.ts:9` (lowercase-only).
- Identifier regexes: `src/refs.ts:3`, `:5`, `:25`; `src/commands/hook.ts:147`, `:503`.
- Git: `src/branch.ts:9-24` (`git`, `inGitRepo`, `currentBranch`) and `src/state.ts:141-157` (`gitInfo`) both shell
  out to `symbolic-ref` with different flags.
- Stdin readers: `src/context.ts:88`, `src/commands/auth.ts:96-99` and `:158`, `src/commands/hook.ts:109`. Only
  auth guards against a TTY.
- Secret patterns: `src/redact.ts:12` and `src/commands/hook.ts:85`.
- Two `withLock`s with different semantics: `src/state.ts:59` (O_EXCL file) and `src/auth/lock.ts` (mkdir lease).
- Two "path to lin" resolvers: `src/commands/skill.ts:45` and `src/commands/hook.ts:518`.
- `src/cache.ts:21` uses `os.homedir()` rather than `paths.ts`, whose comment says every outside path goes through it.
- **Fix:** move ref, UUID and identifier patterns to `refs.ts`, git to one module, stdin to one helper, and secret
  patterns to `redact.ts`.

### L2. Dead or hand-typed code
- `saveRun` (`src/state.ts:216`) is unused.
- `src/commands/team.ts:5-12`, `:27`, `:31` use a hand-written `TeamDetail` interface and `request<T>` instead of
  the codegen types, which undoes D4 for this command.
- `issueUuid` is exported but used only inside `issue.ts`.

### L3. Global flags before the command path are rejected [verified]
`lin --json issue list` → `unknown command: --json` (`src/cli.ts:37-41`). The proposal's §3.2 says global flags are
valid "before or after the subcommand". **Fix:** skip known global flags when matching the path.

### L4. The ambiguous-state hint lists every state, not the matches [verified]
`lin issue update ENG-2 --state in` → `hint: valid: Backlog, Todo, In Progress, In Review, …`
(`src/resolve.ts:20-27`). `resolveName` lists only the matches. Also, `resolveState` doesn't trim its input (`:11`).

### L5. `lin team ENG` shows label groups as plain labels [verified]
It prints `labels: Bug, …, Area, Frontend, Backend` (`src/commands/team.ts:48`), but `--label Area` is refused and
the resolver speaks of `Area/Frontend`. **Fix:** print `Area/Frontend` and leave out groups, or mark them.

### L6. Network errors give no cause or hint, and the envelope never carries `requestId`
`src/api/client.ts:165` gives "network error" with no `ECONNREFUSED`, DNS or proxy detail and no hint. `requestId`
(proposal §3.6, `schemas/v1/error.schema.json`) is collected into the trace (`:202-203`) but never added to errors.
Key casing is mixed: `retry_after_s` vs `requestId`.

### L7. Edge cases in exit-code mapping
- Linear `type: "lock timeout"` and `"usage limit exceeded"` fall through to exit 6. They should be 7 and 5.
- `state_locked` (`src/state.ts:87`) is exit 1 and not retryable.
- `busy` (`src/commands/agent.ts:36`) is a local condition reported as exit 7 `network`.

### L8. Query timeouts are retried 3 times at the 30 s default, so up to ~91 s pass before exit 7 [verified with `--timeout 1`: 3 requests, 4.1 s]
`src/api/client.ts:130`. For an agent, one retry after a timeout, or a total deadline, is kinder.

### L9. Date details
- `--due-before`/`--due-after` are exclusive (`lt`/`gt`, `src/commands/issue.ts:110-111`), and the help doesn't
  say so.
- `calendarDate` accepts `2026-02-30` because JSC's `Date.parse` rolls it over (checked: `2026-02-31` → March 3)
  and sends it unchanged (`src/refs.ts:56`). **Fix:** round-trip check
  (`new Date(v).toISOString().slice(0,10) === v`).

### L10. Moved issues [unverified live]
If Linear resolves an old identifier (`ENG-5` after a move to `OPS-9`), `ISSUE_REFS` returns `OPS-9`, and
`found()` (`src/commands/issue.ts:560`) reports "not found: ENG-5". In the single-issue path, `teamKeyOf("ENG-5")`
loads ENG's metadata for an OPS issue. **Fix:** match on the order of the returned nodes, or also select
`previousIdentifiers`.

### L11. Cache key collisions and a lost update
`src/cache.ts:27` turns every non-alphanumeric character into `_`, so `LIN_PROFILE=a:b` and `a_b` collide.
`LIN_PROFILE=env` shares the env-key scope (`src/context.ts:115`). `rememberTeamKey` (`src/team-info.ts:165-170`)
is an unlocked read-modify-write, so parallel processes can drop keys.

### L12. `--cycle <n>` in `issue list` matches cycle n in every team (`src/commands/issue.ts:156`)
Undocumented. Suggest requiring `--team` with a number.

### L13. The `lin api` confirmation is a TTY check, not a human check
Harnesses that give the agent a PTY (for example Codex `exec_command` with `tty: true`) can answer the prompt.
The proposal accepts it as a speed bump. Say so in the primer's `--topic permissions`.

### L14. Output shape differs between single and multi-ref updates
`issue update ENG-1 …` prints the 9-line block (description included); `issue update ENG-1 ENG-2 …` prints compact
lines. For agents, the compact line (or `--fields`) is the cheaper default for writes.

### L15. Startup: everything is imported eagerly. It is still well inside the target
Compiled with `--bytecode`, p50 over 30 runs: `lin --version` 6.8 ms, `lin skill` 6.8 ms,
`lin issue list --help` 6.8 ms. An empty Bun binary built the same way takes 4.5 ms; the proposal's target is
< 15 ms. `src/cli.ts` statically imports every command, so the `graphql` parser (`src/api/policy.ts`), the install
content and the codegen document map (`src/gql/gql.ts`, which holds every document string twice) load even for
`--version`. The 1.5 MB `schema/linear.graphql` is never read at run time; it is used only by codegen and the
tests. The binary is 92 MB. **Fix (optional):** `await import()` the policy and install modules inside
`api.run` and `skill install`; switch codegen to the babel/swc plugin or `documentMode: 'string'` without the map.

### L16. Docs that contradict the code
- README:68 "exact, then unique prefix" is not true for list filters (H5); for states, a state type is also
  accepted.
- README:78 "Every write takes `--dry-run`" (M5). "Every command takes `--json`": `lin skill --json` prints the
  text primer.
- README "Not yet: `--assignee <other user>`": `issue list` already accepts a display name (help, `issue.ts:79`).
- Primer: `lin issue update ENG-123 [ENG-124...] … [--blocks REF]` suggests that the two combine; they exit 2
  ("take one issue at a time").
- BUILD-PLAN M6: "primer-size check waits on M5", but it exists (`test/cli.test.ts:183-187`, < 2,200 bytes).
- DECISIONS: D4 is dated 2026-12-15, after D5–D10 (2026-12-14). BUILD-PLAN says "Started 2026-12-15".
- The primer is 1,743 bytes, roughly 450–500 tokens, so README's "~450 tokens" is accurate.

Every other primer line checked out against the code (`lin skill` output, line by line). The command and flag
names exist. Exit codes and NDJSON lists match. `lin agent plan --done N --note` works. `--help` on every command
starts with Examples and stays at or under 24 lines.

### L17. Test hygiene and gaps
- Temp dirs are never removed (`mkdtempSync` in every suite).
- One mutable mock is shared by all tests in a file, so the results depend on test order.
- Detached `flush` processes from hook tests outlive the test.
- Untested: credential-scoped caching (H3), 5xx with a JSON body (H2), write timeouts (H1), stale-id rejection
  (H4), concurrent label reloads (M3), `open @branch` (M4), `--state none` with a UUID (M2), empty stdin for
  `--description -` (M1), and the network retry policy in general.

---

## What looked good
- The multi-ref batch logic is sound: dedupe by UUID, group by team, every name resolved for every group before
  any write, chunks of 50, per-alias results, and exit 8 only on a real `success: false`. Verified: 2 requests
  warm for `ENG-1 OPS-4`, and a bad label in one team rejects the whole command with `team` in the error.
- Name-resolution errors are actionable: exit 2, `candidates` in JSON, and label groups explained with their
  children.
- The hooks are well fenced: always exit 0, an enable gate per repo, a watchdog, local state under a lock, and
  network calls outside it.
- `lin api` classifies from a real parse that follows aliases and fragments. The allowlist fails closed.
- Startup is about 7 ms compiled. Non-TTY output is compact and deterministic; `--json` lists are NDJSON with
  paging on stderr.

---

## Resolution (2026-12-14)

Fixed on branch `worktree-agent-af32520b0c983044c`. Every fix has a regression test, most of them in
`test/review-v1.test.ts`, which uses a fresh mock and temp dir per test. `npm run check` is green. Findings owned by
the security review's fixes (M7, L13) are left to that branch.

| # | Status | What changed (commit) |
|---|---|---|
| H1 | Fixed | Creates, comments and relations send a client-chosen `id`. A write that fails in flight is exit 7 with `retryable: false`, "the write may have been applied", and a hint with `--id <uuid>`. `issue create --id` / `issue comment --id` read that id first and send nothing if it landed. Plain updates stay retryable (`idempotent`). (95754d4) |
| H2 | Fixed | HTTP ≥ 500, `INTERNAL_SERVER_ERROR` or Linear's `lock timeout` is exit 7 `server_error`, checked before the not-found and invalid-input rules, and retried for queries. (95754d4) |
| H3 | Fixed | Cache files are scoped per credential: `env-<hash of the key>` or `profile-<hash>-<hash of the workspace id>`, never the raw secret. (4524dc8) |
| H4 | Fixed | Linear's `validateAccess` rejection is `stale_reference`. lin drops the team and milestone lists it took from the disk cache, reloads once and retries; a second rejection is exit 6 with a hint. `--fresh` skips reads and rewrites the cache. (4524dc8) |
| H5 | Fixed | List filters resolve state, label, project and milestone names by the write rules (team lists with `--team`, else workspace lists cached per credential, one request cold). A name a truncated list can't hold is sent as typed, with a stderr note. (988c16c) |
| M1 | Fixed | One stdin module (`src/stdin.ts`). `-` refuses a terminal and empty input (exit 2); one trailing newline is dropped. `auth login --complete -` still accepts a paste at a terminal. (eda204f) |
| M2 | Fixed | `--state none` and empty values for any field flag are exit 2. (eda204f) |
| M3 | Fixed | One shared reload per team per invocation, so N unknown labels cost one reload. (4524dc8) |
| M4 | Fixed | `lin open @branch` and `@branch:<name>` resolve like other commands. (8253c5e) |
| M5 | Fixed | `--dry-run` on `agent start|plan|end`: prints `{dryRun, operation, issue, body}`, writes no state and sends nothing. (6c1f756) |
| M6 | Fixed | The trace keeps the command path, flag names, values of enum-like flags, `me`/`none` and issue refs; everything else (search text, errors, plan steps, names, URLs, `@branch:<name>`) is a byte count. Boolean flags come from the command registry. (a785cbd) |
| M7 | Not here | Permission recipes belong to the security-review fixes. |
| M8 | Fixed | TeamFields records `hasNextPage` and orders projects by `updatedAt`; a missing label or project gets one prefix lookup (`TeamNameLookup`) before it is unknown. `lin team` marks cut lists ("more not shown", JSON `truncated`). (6c489fb) |
| M9 | Fixed | `issue comment` passes the ref as `issueId`: 1 request. (95754d4) |
| M10 | Fixed | The mock evaluates IssueFilter (and throws on keys it doesn't know), shapes every response by the selection, fragments and `@include`/`@skip`, and refuses duplicate client ids. (988c16c, 95754d4) |
| M11 | Fixed | An unknown group or subcommand is exit 2 `unknown_command` with candidates, as a JSON envelope under `--json`. (8253c5e) |
| M12 | Fixed | `--fields` is an option of the issue commands only; elsewhere it is exit 2. It implies `--json`, so its errors are JSON. (8253c5e) |
| M13 | Fixed | `issue list`, `issue create`, `agent end`, `auth *` and `skill` refuse stray positionals. (8253c5e) |
| M14 | Fixed | One pattern list in `src/redact.ts` (Linear, `sk-`, GitHub, AWS, Slack, PEM, `password=`-style), used by stderr, the trace, `hook.log` and the run comment. (72a2600) |
| M15 | Fixed | The throttle test runs on a test clock (`LIN_TEST_CLOCK_FILE`, test builds only) with a 60 s window; the OAuth fallback test uses port 0 instead of a freed port. (cc22760) |
| L1 | Fixed | UUID and identifier patterns in `refs.ts`; git calls in `src/git.ts`; stdin in `src/stdin.ts`; secret patterns in `redact.ts`; `cache.ts` uses `paths.ts`. The two locks and the two lin-path resolvers stay separate on purpose (comments say why). (eda204f, 72a2600, 4524dc8, 889baa2) |
| L2 | Fixed | `saveRun` removed; `team.ts` uses codegen types; `issueUuid` removed (M9). (6c489fb, 889baa2) |
| L3 | Fixed | Global flags may come before the command path. (8253c5e) |
| L4 | Fixed | An ambiguous state lists only its matches; input is trimmed. (988c16c) |
| L5 | Fixed | `lin team` prints `Group/Label` and leaves out groups. (6c489fb) |
| L6 | Partly | Network errors give the cause code and timeout; `requestId` is added to error envelopes. Key casing (`retry_after_s` vs `requestId`) is unchanged: renaming is a contract change. (95754d4) |
| L7 | Fixed | `lock timeout` → 7, `usage limit exceeded` → 5, `state_locked` → 7 retryable. `busy` stays exit 7: it is transient. (95754d4, 889baa2) |
| L8 | Fixed | A timeout is retried once, other network errors twice. (95754d4) |
| L9 | Fixed | `calendarDate` round-trips (2026-02-30 is exit 2); help says the due bounds are exclusive. (889baa2) |
| L10 | Partly | Multi-ref updates select `previousIdentifiers`, so an old identifier matches. The single-issue path still loads metadata for the identifier's old team; an id Linear rejects then goes through the H4 reload, which does not fix a team mismatch. Unverified live. (889baa2) |
| L11 | Partly | Cache file names add a hash, so `a:b` and `a_b` no longer collide, and profiles never share the env scope (H3). The `rememberTeamKey` read-modify-write is still unlocked; a lost key costs one extra lookup. (4524dc8) |
| L12 | Fixed | `--cycle <n>` in `issue list` needs `--team`. (988c16c) |
| L13 | Not here | `lin api` confirmation wording belongs to the security-review fixes. |
| L14 | Resolved | `issue update` prints one compact line per issue (the `issue list` line) for one ref or several; `--json` is one object per line with the same keys either way, and relations follow as `relation:` lines. The full block stays in `issue view`. Tested in `test/review-v1.test.ts` (L14). (49caf68) |
| L15 | Resolved | `src/commands/index.ts` holds every command's id, path, summary, flags and help; `run` imports the command's module on dispatch (`import()` with literal paths, no top-level await, so `bun build --compile --bytecode` still works). The primer and the hooks load the same way. Startup now evaluates only the registry, context, errors, redact, trace and sanitize; the GraphQL documents, the `lin api` parser and the install code wait for their command. Compiled, p50 of 40 runs stayed in the noise (`--version` 6.4 → 6.3 ms, `issue list --help` 6.3 → 6.2 ms): module evaluation was never the cost. Not done: codegen still emits its document map (now evaluated only by commands that send a query), and `context.ts` still loads the API client and auth modules for every command. Tested in `test/review-v1.test.ts` (L15) and `test/release-binary.test.ts`. |
| L16 | Fixed | README, primer (1,918 bytes), list help, DECISIONS D4 date, BUILD-PLAN start date and M6 remark. (c52b316) |
| L17 | Partly | New tests use a fresh mock and temp dir each and remove them; H1–H5, M1–M4 and the retry policy are now tested. Older suites still share one mock per file, and detached hook flushers can outlive a test. |
