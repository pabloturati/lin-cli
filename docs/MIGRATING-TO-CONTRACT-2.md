# Moving from JSON contract 1 (lin 0.2.x) to contract 2 (lin 0.3.0)

Release note: **`--json` lists now return `{items,pageInfo}`; use `--ndjson` for the old stream.**

Contract 2 changes what `--json` prints so a program can parse one document per command, page a list, and know
when an issue was not read in full. Text output (without `--json`) is for people and is not part of either
contract. The full promise is [CONTRACT.md](CONTRACT.md).

First step for every caller: check the number once at start-up.

```console
$ lin --version --json
{"version":"0.3.0","contract":2,"gitSha":"…","buildTime":"…"}
```

Contract 1 had no `contract` key (a missing key means 1). Refuse to run on a number you do not know.

## Breaking changes

### 1. `issue list --json` is one document, not one object per line

Before (one issue per line):

```
{"identifier":"ENG-2","title":"Crash on save",…}
{"identifier":"ENG-1","title":"Fix login loop",…}
```

After (one document, with the page state inside it):

```json
{"items":[{"identifier":"ENG-2","title":"Crash on save"},{"identifier":"ENG-1","title":"Fix login loop"}],"pageInfo":{"hasNextPage":false,"endCursor":null}}
```

Change: parse stdout once and read `items`, instead of splitting it into lines. `--ndjson` prints the old stream
(`lin issue list --ndjson`). `--ndjson` and `--json` together are exit 2. The same applies to every list in
contract 2: `issue update` (see 4), `team` (see 5), `skill install` and `skill uninstall` (see 8).

### 2. No `{"next": …}` line on stderr: the cursor is in `pageInfo`

Before: when more issues matched, stderr got `{"next":"<cursor>"}`.

After: `pageInfo.hasNextPage` and `pageInfo.endCursor` are in the document. Run the same command with
`--after <endCursor>` while `hasNextPage` is true. With `--ndjson` (no envelope) a `has_next_page` warning on
stderr carries `endCursor`.

```console
$ lin issue list --team ENG --limit 50 --json --after "<endCursor from the last page>"
```

Change: stop reading the cursor from stderr.

### 3. stderr is JSON lines only in JSON mode

Before: with `--json`, notes such as "matched by exact name on Linear" or "the comment already exists" were
plain text lines on stderr, next to the one JSON `{"error": …}` line.

After: with `--json`, `--fields` or `--ndjson`, every line on stderr is JSON: zero or more
`{"warning": {"code", "message", …}}` lines, then (on failure) one `{"error": …}` line.

```
{"warning":{"code":"already_exists","message":"ENG-9 already exists (an earlier attempt created it); nothing sent","id":"…"}}
```

Change: parse stderr line by line as JSON; use `warning.code` (ignore codes you do not know). Codes:
`name_unresolved`, `already_exists`, `has_next_page`, `incomplete_collection`, `incomplete_list`, `browser_unavailable`, `login_url`. `--debug`
still writes human-readable lines; do not parse stderr with it on. Without a JSON flag stderr is text as before.

### 4. `issue update --json` is always a list envelope

Before: one ref printed one object; several refs printed one object per line; a relations-only update printed
`{"relationsCreated": […]}`.

After: always `{"items": [...], "pageInfo": …}`, for one ref or many. A relations-only update has `"items": []`.
On exit 8 (partly applied) the envelope of what landed is still printed on stdout before the error, for one
ref or many; see the exit 8 section below.

```console
$ lin issue update ENG-1 --state "In Progress" --json
{"items":[{"identifier":"ENG-1","state":"In Progress",…}],"pageInfo":{"hasNextPage":false,"endCursor":null}}
```

Change: read `items[0]` where you read the object (`issue create`, `issue start` and `issue view` still print one
object).

### 5. `team --json`: a list envelope, and objects with ids

Before: `lin team --json` printed one `{id, key, name}` per line. `lin team KEY --json` printed labels and members
as strings, states without ids, and `truncated` when a list was cut.

After:

```json
{"items":[{"id":"…","key":"ENG","name":"Engineering"}],"pageInfo":{"hasNextPage":false,"endCursor":null}}
```

```json
{"id":"…","key":"ENG","name":"Engineering",
 "states":[{"id":"…","name":"Todo","type":"unstarted","position":1}],
 "labels":[{"id":"…","name":"Bug"}],
 "members":[{"id":"…","name":"jane","displayName":"Jane"}],
 "incomplete":["members"]}
```

Change: `labels` and `members` are objects, not strings (`labels.map(l => l.name)`). `truncated` is now
`incomplete`, and it can also name `states`. `lin team` (no key) pages through every team.

### 6. Relations: arrays of objects; `duplicateOf` is an array

Before: `relations` held identifiers; `duplicateOf` was one identifier or `null`.

```json
"relations": {"blocks": ["ENG-7"], "blockedBy": ["ENG-3"], "related": [], "duplicateOf": null, "duplicatedBy": []}
```

After: every entry is an object with the relation id, the other issue's id and identifier, and its current state
type. All five are arrays. Linear's deprecated `similar` relations are left out, as in contract 1; `--include-similar`
(`issue view`, `issue list`) adds a sixth array, `similar`. It never changes `blocked`. An issue object that prints
`relations` or `blocked` also prints `relationsIncludeArchived` (whether archived related issues were asked for).

```json
"relations": {
  "blocks": [{"relationId":"…","issueId":"…","identifier":"ENG-7","stateType":"started"}],
  "blockedBy": [{"relationId":"…","issueId":"…","identifier":"ENG-3","stateType":"completed"}],
  "related": [], "duplicateOf": [], "duplicatedBy": []
}
```

Change: read `.identifier` from each entry; treat `duplicateOf` as a list (`duplicateOf[0]?.identifier`).

### 7. `relationsCreated` has ids and is always printed

Before: `[{"type":"blocks","issue":"ENG-1","relatedIssue":"ENG-7"}]`, and it was left out when `--fields` was given.

After: it is printed with or without `--fields`, with ids, on `issue create` (next to the issue's keys) and on
`issue update` (next to `items`).

```json
"relationsCreated": [{"id":"…","type":"blocks","issue":{"id":"…","identifier":"ENG-1"},"relatedIssue":{"id":"…","identifier":"ENG-7"}}]
```

Change: `issue` and `relatedIssue` are objects, not strings. An entry is `null` if Linear returned no relation.

### 8. `skill install` and `skill uninstall`: one envelope; refusals only in the error

Before: `--json` printed one `{path, action, reason?}` object per file per line. When files were refused, the
lines were printed and then the command failed with `install_refused`.

After: one `{"items": [{path, action, reason?, dryRun?}], "pageInfo": …}` document, printed only when the command
succeeds. If any file is refused, nothing is written, **stdout is empty**, and the refused files are in the error
line's `results` (exit 2, `install_refused`).

Change: read the envelope on success; on exit 2 read `error.results` on stderr.

### 9. `--version --json` has `contract`

Before: `{"version","gitSha","buildTime"}`.

After: `{"version","contract","gitSha","buildTime"}` (see the top of this page). `lin contract --json` prints the
same number with every schema name, command and flag.

### 10. `schemas/v1` is now `schemas/v2`

The JSON Schemas moved from `schemas/v1/` to `schemas/v2/`, and their `$id`s from `…/schemas/v1/…` to
`…/schemas/v2/…`. New: `issue-list`, `team`, `team-list`, `warning`, `contract`. `lin contract --schema NAME` prints
any of them, so a program need not carry copies.

### 11. New command: `lin contract`

`lin contract` (text), `lin contract --json` (`{contract, version, schemas, globalFlags, commands}`), and
`lin contract --schema NAME` (one schema). Not a break, but a caller should use it instead of hard-coding.

### 12. Exit 8 has one shape on every path

Before: `results` differed by command (per team for a several-ref update, internal step names for a write with
relations, `{step, status}` for `issue start --checkout`), and only a several-ref update printed what landed.

After: for `issue update` (one ref or many), `issue create` with relations and `issue start --checkout`, stdout holds
the normal output with only what landed, and `error.results` has one `{step, status, ...}` per step: `status` is
`ok`, `failed`, `not_applied` or `unknown`. Nothing is undone; a started issue stays started when the checkout fails.
When nothing landed, stdout is empty and the exit is the failing step's own. [CONTRACT.md](CONTRACT.md) §4.1.

Change: on exit 8, read stdout for what landed, and redo only the `failed` steps; read the issue first for an
`unknown` one.

### 13. `--delegate NAME` fails closed

A name matches app users (agents) only. Two exact matches, or several prefix matches, are exit 2 `ambiguous` with
`candidates`; a person's name is `unknown_user`. If lin could not load the whole agent list, any name is refused as
ambiguous. A UUID is sent as given. Change: pass the agent's UUID when you have it.

## Additions (no change needed)

These keep the contract number. Existing keys keep their names, types and meaning, except as listed above.

- **Stable ids**, opt-in: `--fields ids` adds `id teamId stateId assigneeId delegateId projectId milestoneId cycleId
  parentId labelIds creatorId`; each can also be named alone. Default output is as small as before.
- **More fields**, opt-in: `number previousIdentifiers creator startedAt completedAt canceledAt archivedAt triagedAt`.
- **Delegate:** `delegate` and `delegateId` on issues (`delegate` is in the `issue view` default set);
  `--delegate me|none|<agent>|<uuid>` filters `issue list`; `issue create` and `issue update` take
  `--delegate <agent>|<uuid>` (`none` clears it, on update). An agent is an app user, matched by name among the
  workspace's app users only.
- **`blocked`:** `true` if an open issue still blocks this one (a blocker that is completed, canceled or a duplicate does not), `false` if not, `null` if the relations could not be
  read in full. In the `issue view` default set; opt-in elsewhere (`--fields blocked`).
- **Filters:** `issue list --blocked`, `--not-blocked` (together: exit 2), `--blocking`, `--include-archived`.
- **Archived:** `issue view --include-archived` asks for archived issues in its relations too; `relationsIncludeArchived`
  says which kind of read it was. A blocker with no state, or a state type lin does not know, counts as open.
- **Duplicates are closed (provisional):** `--state closed` and `blocked` treat `duplicate`-type states like completed
  and canceled. This is not yet checked against Linear and may be corrected in a minor release.
- **Text from stdin or a file:** `issue comment --body-file PATH`, `issue create|update --description-file PATH`
  (`-` is stdin). Use them so the text is not in the process list. With `--body` (or `--description`): exit 2.
- **Completeness:** labels and relations are no longer cut at the first page. lin reads the rest (up to 2,000 per
  collection). If it cannot, the item has `"incomplete": ["relations"]`, `blocked` is `null`, and an
  `incomplete_collection` warning is written. **A program that schedules work should not act on an item with
  `incomplete`, or with `blocked: null`.**
- **Relation state:** each relation entry carries the other issue's `stateType`, so open and finished blockers can be
  told apart without another call.
- **Discovery and schemas:** `lin contract`, `contract` in `--version --json`, and the schemas for warnings, lists,
  teams and the contract document.

## A checklist for a caller

1. Check `contract == 2` at start-up (and `version` if you need to log it).
2. Lists: `JSON.parse(stdout).items`; page with `pageInfo.endCursor` and `--after`. Use `--ndjson` only if you want a stream.
3. `issue update`: read `items`, not one object.
4. stderr: parse each line as JSON; `warning` lines are advice, an `error` line (last) is the failure.
5. `relations`, `relationsCreated`, `team KEY` labels and members: read the new object shapes.
6. Never act on an item with `incomplete` or `blocked: null`.
7. Exit 8: what landed is on stdout; redo only `failed` steps from `error.results`.
8. `skill install --json`: success is an envelope; a refusal is exit 2 with `error.results` and empty stdout.
