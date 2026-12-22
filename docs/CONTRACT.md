# lin JSON contract 2

This is the machine interface of `lin` from version 0.3.0. Programs that run `lin` and read its output
should rely on what this page promises and on nothing else. Text output (without `--json`) is for people
and may change in any release.

Moving from contract 1 (lin 0.2.x)? See [MIGRATING-TO-CONTRACT-2.md](MIGRATING-TO-CONTRACT-2.md).

## 1. Discovery

| Call | Output |
|---|---|
| `lin --version --json` | `{"version": "0.3.0", "contract": 2, "gitSha": "…", "buildTime": "…" \| null}` |
| `lin contract --json` | `{"contract": 2, "version", "schemas": {name: $id}, "globalFlags": [...], "commands": [...]}` |
| `lin contract --schema NAME` | The JSON Schema document `NAME`, as JSON. Names: `contract`, `error`, `issue`, `issue-list`, `team`, `team-list`, `trace`, `version`, `warning`. An unknown name is exit 2, `unknown_schema`, with `candidates` |

A caller should check `contract` once at start-up and refuse to run on any value it does not support.
`contract` changes only when a change breaks callers. Additions (new commands, flags, fields, error codes,
warning codes) keep the contract number.

The schemas also live in the repository under `schemas/v2/`. Their `$id`s are
`https://lin.invalid/schemas/v2/<name>.schema.json`.

## 2. Output envelope

With `--json` (or `--fields`, which implies it), **every command prints exactly one JSON document on
stdout**, followed by a newline. On failure stdout is empty, with these exceptions:

- **Exit 8** (partly applied, §4.1): stdout holds the command's normal document with only what landed, then
  the error goes to stderr.
- `auth status` when nobody is logged in: it prints `{"loggedIn": false, "endpoint": "…", "reason": "…"}`,
  exits 4, and writes **no** `error` line to stderr.

Text-only: `lin skill` (the primer and `--topic`), `--help` and bare `lin` print text whatever the flags.

| Kind | Commands | Shape |
|---|---|---|
| List | `issue list`, `issue update` (any number of refs), `team` (no key), `skill install`, `skill uninstall` | `{"items": [...], "pageInfo": {"hasNextPage": bool, "endCursor": string \| null}}` |
| Object | `issue view`, `issue create`, `issue start`, `issue comment`, `team KEY`, `open`, `auth …`, `agent …`, `contract`, `--version` | one object |
| Dry run | any write with `--dry-run` | `{"dryRun": true, "operation": "...", ...}`. The other keys depend on the command: `variables` for issue writes; `issue` and `body` for `agent`; `kind`, `fields`, … for `lin api`. `skill install` and `uninstall` print their normal envelope, with `"dryRun": true` on each item |
| Raw | `lin api` | Linear's `data` object as returned (it is raw GraphQL, not part of this contract's shapes) |

- Every list has both `items` and `pageInfo`, even when the list cannot have more pages (then
  `{"hasNextPage": false, "endCursor": null}`). A command may add documented keys next to them
  (`issue update` adds `relationsCreated` when it ran relation flags). A relations-only `issue update`
  (for example `--blocks ENG-7` and no field flag) changes no issue field: `items` is `[]` and
  `relationsCreated` lists every relation that was applied, with its id and both issues' ids and
  identifiers (§8). lin does not read the issue back after a write; to see its relations, run
  `lin issue view ENG-1 --json` (relations are in its default set).
- `issue list --ndjson` is the streaming form: one issue object per line, no envelope. If more issues
  match, a `has_next_page` warning on stderr carries the `endCursor`. Use `--json` when you page.
  `--ndjson` and `--json` together are exit 2 (`usage`). `--fields` works with either.
- `issue start --checkout` adds `checkout: {branch, created}` to the issue object.

**Outputs with no schema yet.** The schemas cover issues (and their lists), teams, errors, warnings, the version and
the trace. These outputs have no schema in contract 2, so only their keys as written in this page are promised:
`open`, `auth …` (`status`, `login`, `logout`, …), `agent …`, `issue comment` (`{id, url}`, §8), the items of
`skill install` and `skill uninstall`, and `contract` itself beyond its own schema. `lin api` is raw GraphQL by
design. Schemas for these may be added in a minor release.

## 3. stderr

With `--json`, `--fields` or `--ndjson`, stderr carries **only JSON lines**:

- `{"warning": {"code": "...", "message": "...", ...}}`: zero or more, for things a program may want to
  know but that did not stop the command.
- `{"error": {...}}`: at most one, the last line, when the command fails (§4).

The only exception is `--debug`, which writes human-readable lines to stderr. Do not parse stderr with
`--debug` on.

Warning codes (new codes may be added in a minor release; ignore codes you do not know):

| Code | When | Extra keys |
|---|---|---|
| `name_unresolved` | A list filter name was more than lin loads, so it was sent as an exact name | `names` |
| `already_exists` | A create retried with `--id` found the earlier attempt's result; nothing was sent | `id` |
| `has_next_page` | `--ndjson` only: more items match than were printed | `endCursor` |
| `incomplete_collection` | An item's collection could not be read in full (§5) | `identifier`, `collections` |
| `incomplete_list` | `team` (no key) stopped before the end of the list: the page limit, or a page with more to come but no cursor (§5) | `count` |
| `browser_unavailable` | `open` or `auth login` could not start a browser | `url` |
| `login_url` | `auth login` (JSON mode) opened the browser itself; the URL is here too, so a caller can always show it | `url` |

## 4. Errors

On failure, lin exits non-zero and writes one line to stderr:

```json
{"error": {"code": "not_found", "exit": 3, "message": "issue not found: ENG-9", "hint": "…", "retryable": false}}
```

- `code` is one of the values listed in `schemas/v2/error.schema.json` (an enum, kept in step with the
  source by a test). `hint` is optional. Further keys may appear: `candidates`, `requestId`,
  `retry_after_s`, `results`, `missing`, `field`, `team`, `id`; on `confirmation_required` from `lin api`:
  `destructive`, `destructiveArgs`, `sensitive`; on `revoke_failed`: `revoked` (always `false`).
- `retryable` says whether running the same command again may succeed. A write that failed in flight is
  `retryable: false`: it may have landed. Creates then give an `id` to retry with (`--id`).

| Exit | Meaning |
|---|---|
| 0 | ok |
| 1 | internal error |
| 2 | usage: bad flag, unknown name, field or schema (`candidates` lists valid values); `skill install` or `uninstall` refused files (`install_refused`, `results` lists them) |
| 3 | not found |
| 4 | auth: missing, expired or not allowed; or `lin api` needs a confirmation (`confirmation_required`) |
| 5 | rate limited (`retry_after_s`) |
| 6 | rejected by Linear |
| 7 | transient: network, timeout, Linear 5xx, a local lock |
| 8 | partly applied: `results` lists what landed (`auth logout`: `revoke_failed`, `revoked: false`, no `results`) |

The `auth status` case in §2 is the one failure with no `error` line.

### 4.1 Partial success (exit 8)

Exit 8 means at least one change landed and at least one did not, or its outcome is unknown. It is the
same on every path that can half-land:

| Command | Steps |
|---|---|
| `issue update` with one ref and relation flags | `issue_update` (if a field flag was given), then one `relation_create` per relation |
| `issue update` with several refs | one `batch_update` per team and batch of 50 |
| `issue create` with relation flags | `issue_create`, then one `relation_create` per relation |
| `issue start --checkout` | `start` (the write to Linear), then `checkout` (local git) |
| `auth logout` | the token was deleted locally, but revoking it failed (`revoke_failed`, `revoked: false` on stdout) |

- **stdout** holds the command's normal document (§2) with only what landed: the issues that were updated,
  the issue that was created or started, and in `relationsCreated` only the relations that were created.
  `issue start` leaves out `checkout` when the checkout failed. Text mode prints the same lines it prints on
  success, for what landed.
- **stderr** ends with `{"error": {"code": "partial_failure", "exit": 8, "retryable": false, "results": [...]}}`
  (`auth logout` is the exception: `code` is `revoke_failed`, the error has `revoked: false` and no `results`).
  `results` has one entry per step, in request order: `{"step": "...", "status": "...", ...}`.
  - `status` is `ok` (landed), `failed` (did not land; `error` and, when known, `error_code` say why),
    `not_applied` (Linear applied none of the request) or `unknown` (Linear's answer did not say; read the
    issue before you retry it).
  - Other keys name what the step touched: `issue` (`issue_update`, `issue_create`, `start`; `issue_create`
    gives the client-chosen id), `team` and `issues` (`batch_update`), `type`, `issue` and `relatedIssue`
    as sent (`relation_create`; `--blocked-by X` is sent as "X blocks this issue"), `branch` (`checkout`).
- **Nothing is undone.** lin never rolls back a step that landed, and never says it did: an issue that was
  started stays started when the checkout fails. Retry only the steps that did not land.
- When nothing landed, the exit is the failing step's own (for example 6) and stdout is empty. When nothing is
  known to have landed but some step is `unknown` (or Linear's answer says nothing about any step), it is exit 7
  (`network`) with `retryable: false` and `results`, like a write that failed in flight: read the issue first.
- A step whose payload says `success: true` is `ok` even if Linear also reported an error inside it (a nested
  read): the write landed.
- `issue create` prints its object only when the issue itself was created.

## 5. Pagination and completeness

**Lists.** `issue list` returns one page (`--limit`, 1-250, default 25). If `pageInfo.hasNextPage` is
true, run the same command with `--after <endCursor>`. Order is most recently updated first (with
`--search`, Linear's own order for the search).

**Collections inside an issue are complete.** `labels`, `labelIds`, `relations` and `blocked` are never
cut short silently:

- `labelIds` comes from Linear's own complete list of the issue's label ids.
- For `labels` and `relations`, lin reads a first page in the main request. If Linear reports more, lin
  reads the rest of that issue's collection with follow-up requests until it is complete.
- Up to 2,000 entries for each of `labels`, outgoing relations and incoming relations, per issue (the cap
  is checked between pages of 250, so a collection can end slightly above it). Past that, the item gets
  `"incomplete": ["relations"]` (the names of the collections not read in full) and an
  `incomplete_collection` warning. `blocked` is then `null`.
- `incomplete` is printed whenever it is non-empty, even with `--fields`. **A program that schedules work
  from these fields should not act on an item that has `incomplete`, or whose `blocked` is `null`.**
- Whenever an issue object prints `relations` or `blocked` it also prints `relationsIncludeArchived`
  (`true` or `false`, even with `--fields`): whether lin asked Linear for archived relations in that read, in
  the main request and in the follow-up pages. Treat `blocked: false` as "not blocked" only when `incomplete`
  is absent. With `relationsIncludeArchived: false`, a blocker that is archived may be missing from the list
  (see §7).

**Bounded on purpose:** `comments` on `issue view` are the newest N (`--comments-limit`, default 20).
`team KEY` lists at most 50 states, labels and members; `"incomplete": ["labels"]` (and so on, using the
names `states`, `labels`, `members`) says when a list was cut. `team` without a key pages through every team
(100 per page, at most 100 pages). If it stops early, because of that limit or because Linear said there was more
but gave no cursor, the output has `pageInfo.hasNextPage: true` (with the last `endCursor` seen, or `null`) and an
`incomplete_list` warning; `lin team` has no `--after`, so such a list cannot be continued. Never treat it as
complete.

## 6. Issue objects

Field names follow Linear's API. Which keys appear depends on the command's default set and on
`--fields a,b,c`, which selects keys and also makes Linear resolve only those (it is cheaper).

**Default sets** (unchanged from contract 1, apart from `relations`, `blocked`, `relationsIncludeArchived` and `delegate` on view):

- `issue list`: `identifier id title state stateType priority priorityLabel assignee team labels estimate dueDate url branchName createdAt updatedAt`
- `issue view`: the list set plus `project milestone cycle parent relations blocked relationsIncludeArchived delegate description`
- `issue create`, `update`, `start`: the list set plus `project milestone cycle parent`

`issue view` also prints `comments` with `--comments` (or `--comments-limit N`), and `--fields` takes `comments` there too (the newest N, §5). `relationsIncludeArchived` is never named in
`--fields`: it is printed for you (§5).

**Opt-in fields** (only with `--fields`):

| Group | Fields |
|---|---|
| Stable ids (`--fields ids` selects all of them, plus `id`) | `teamId stateId assigneeId delegateId projectId milestoneId cycleId parentId labelIds creatorId` |
| Delegation | `delegate` (display name or null), `delegateId` |
| Identity and lifecycle | `number previousIdentifiers creator startedAt completedAt canceledAt archivedAt triagedAt` |
| Scheduling | `blocked`, `relations` (each also prints `relationsIncludeArchived`, §5) |

Ids are Linear's UUIDs. They stay the same when an issue moves team or a name changes; identifiers such as
`ENG-12` and names do not. Readable values (`state`, `team`, `assignee`, …) stay alongside them.

**`relations`** (contract 2 shape): five lists, each entry the other issue with its current state type.

```json
"relations": {
  "blocks":       [{"relationId": "…", "issueId": "…", "identifier": "ENG-7", "stateType": "started"}],
  "blockedBy":    [{"relationId": "…", "issueId": "…", "identifier": "ENG-3", "stateType": "completed"}],
  "related":      [],
  "duplicateOf":  [],
  "duplicatedBy": []
}
```

`blockedBy` lists the issues that block this one. Linear stores "A blocked by B" as "B blocks A".

`related` is symmetric in use: an entry appears once even if Linear holds the relation in both directions.

**`similar`.** Linear marks the `similar` relation type as deprecated. So `relations` has no `similar` key by
default, and text output does not print it. With `--include-similar` (on `issue view` and `issue list`) the
object gains `relations.similar`, with the same entry shape and the same once-only rule as `related`. Only
entries of type `similar` are ever left out; a `blocks` relation is never dropped. `similar` never affects
`blocked`, whether it is shown or not.

**`blocked`**: `true` if at least one `blockedBy` issue is still open (its `stateType` is not `completed`,
`canceled` or `duplicate`), `false` if none is, `null` if the relations could not be read in full. It describes the
blockers only; it does not look at the issue's own state.

Unknown or incomplete evidence is never "not blocked": a blocker whose state is missing (`stateType: "unknown"`) or
has a state type lin does not know counts as open, and relations that were not read in full give `blocked: null`.

**Provisional:** `duplicate` counts as closed here, and in `--state closed` (§7). Linear's semantics for
`duplicate`-type states are not verified. If they differ, lin will be corrected in a later release.

## 7. Filters for scheduling (`issue list`)

| Flag | Linear filter |
|---|---|
| `--blocked` / `--not-blocked` | `hasBlockedByRelations: {eq: true \| false}`. Linear counts a blocker only while both issues are open |
| `--blocking` | `hasBlockingRelations: {eq: true}` |
| `--delegate me\|none\|<agent>\|<uuid>` | `delegate` (the agent the issue is delegated to). `me` is the authenticated user (Linear's `isMe`) |
| `--state closed` | State types `completed`, `canceled` and `duplicate`. **Provisional** for `duplicate`, as for `blocked` (§6): Linear's semantics for `duplicate`-type states are not verified, and lin will be corrected in a later release if they differ |
| `--include-archived` | `includeArchived: true` on the list, and on the `relations` and `inverseRelations` of each issue, in the main request and in the follow-up pages (archived issues are left out otherwise) |
| `--include-similar` | Adds `relations.similar` to each item that prints `relations` (§6) |

The server-side filter and the `blocked` field can disagree for a short time, and on edge cases Linear
does not document (an archived blocker, for example). A scheduler should use `--not-blocked` to narrow the
list and then check `blocked == false` on the item it picks.

**Archived issues and relations.** Without `includeArchived` on the relation connections, Linear may hide the relations of an archived issue, and `blocked` would read `false` for it. So `--include-archived` is passed to them too, on `issue list` and on `issue view` (`lin issue view REF --include-archived`: the main request and the follow-up pages, as on the list). Linear does not document exactly what `includeArchived` does on `relations` and `inverseRelations`: the schema says only "Includes archived resources alongside active ones". This is not verified.

Evidence: `relationsIncludeArchived` (§5) says whether lin asked for archived relations in that read. It is `true` only with `--include-archived` (on `issue view` or `issue list`) and `false` on `issue create`, `update` and `start`. It does not change `blocked` itself. **Rule for a scheduler:** treat `blocked: false` as "not blocked" only when `incomplete` is absent; and with `relationsIncludeArchived: false`, an archived blocker may be missing from the list. Read the issue again with `--include-archived` when that matters.

`--blocked` and `--not-blocked` together are exit 2 (`usage`).

`issue create` and `issue update` take `--delegate <agent>|<uuid>` (sets `delegateId`); `none` clears it, on
`update` only. `me` is refused on writes (usage error).

**Delegates are agents.** Linear's schema says `delegateId` is the UUID of an agent user (an app user,
`User.app`). So `<agent>` is a UUID, or a name (display name, name or email; exact, then unique prefix, any case)
matched against the workspace's app users only: `users(filter: {app: {eq: true}})`, the first 250, one request,
cached for an hour. A UUID is sent as given, with no lookup. Whether app users also appear in team member lists is
not documented, so lin does not use team members for delegates (and `team KEY` members may or may not include them).

A name fails closed. lin never picks an agent it cannot prove is the only match:

- If Linear says there are more agents than the first 250 (`hasNextPage`), every name is refused: exit 2, code
  `ambiguous`, hint to pass the agent's UUID. This holds even when the name matches exactly, or by prefix, in the
  page lin loaded, because another agent beyond it might match too. (A cached list that was cut is read once more
  before lin refuses.) `candidates`, when there are any, lists the loaded agents the name matched; none is chosen.
- A name with two or more exact matches, or with no exact match and two or more prefix matches, is exit 2,
  `ambiguous`, and `candidates` lists only the matching agents (a display name that two agents share is written
  `name (uuid)`). Pass the UUID.
- A human's name is exit 2, `unknown_user`, with the agents as `candidates`.

This is the same on `issue list --delegate`, `issue create --delegate` and `issue update --delegate`, for one ref or
several. Nothing is written when a name is refused.

## 8. Other ids in output

- `team KEY --json`: `id`, `key`, `name`; `states[{id, name, type, position}]`, in board order;
  `labels[{id, name}]` (assignable labels, not label groups); `members[{id, name, displayName}]`; and
  `incomplete` when a list was cut.
- `team --json`: items `{id, key, name}`.
- `relationsCreated` (create and update): `[{id, type, issue: {id, identifier}, relatedIssue: {id, identifier}}]`;
  an entry is `null` if Linear returned no relation for it.
- `issue comment --json`: `{id, url}`.
- `open --json`: `{url, opened}`; `opened` is `"app"`, `"browser"` or `null` (`null` with `--print`, or when stdout is not a terminal: nothing was opened).

## 9. Stability rules

- Within contract 2: new commands, flags, fields, warning and error codes may be added. Existing keys keep
  their names, types and meaning.
- A breaking change raises the contract number, is listed in a migration note, and ships in a new minor
  release before 1.0.0 (a major release after).

## 10. Text input

Three flags take free text: `issue comment --body`, `issue create --description` and `issue update --description`.
Each has three forms:

| Form | Where the text comes from |
|---|---|
| `--body TEXT` | the argument (it shows in the process list) |
| `--body -` | stdin |
| `--body-file PATH` | the file `PATH`; `--body-file -` is stdin |

The same for `--description` and `--description-file`. A program should prefer `--body-file -` (with a pipe or a
heredoc) for long or private text: the text then never appears in the process list.

Rules, the same for every form that reads stdin or a file:

- **One source.** `--body` with `--body-file`, or `--description` with `--description-file`, is exit 2 (`usage`),
  checked before anything is read. `issue comment` needs exactly one of `--body` and `--body-file`.
  `issue update` with several refs refuses `--description` and `--description-file` (one issue at a time).
- One trailing newline is dropped (`\n` or `\r\n`). Other whitespace stays.
- Empty or blank text is exit 2. An empty pipe can never erase a description.
- `-` with a terminal on stdin is exit 2, not a wait.
- A path that is missing, unreadable or a directory is exit 2 (`usage`). The message names the path and never
  prints the file's content.
- For `--body-file` and `--description-file` the content must be valid UTF-8 (from a file or from stdin); anything
  else is exit 2.
- With `--dry-run` the text is in `variables` (`input.body` or `input.description`) and nothing is sent.
