# 11. Schema notes for the v1 commands

Source: `schema/linear.graphql` (introspection, fetched 2026-12-14 with `npm run schema`; 43,024 lines). Everything marked **[live]** was checked with a read-only query against a small test workspace (1 team, ~18 issues, no cycles). No mutations were run, so mutation behaviour is **[schema]** (from the SDL descriptions) only.

## 1. Cross-cutting facts

- Pagination on every connection: `first`/`after`/`last`/`before`, size 1..250, default 50, `includeArchived`, `orderBy: createdAt|updatedAt` (default `createdAt`, newest first). `issues` and `projects` also take `sort: [IssueSortInput!]` (priority, estimate, dueDate, updatedAt, ...), which cannot be combined with `orderBy`.
- **UUID vs identifier.** Reads and filters accept `ENG-123`; most mutations accept it in the field that names an issue. The exceptions matter (table in 3.1): `issueBatchUpdate.ids` is `[UUID!]!`, `commentUpdate.id` and `issueRelationUpdate.id` are UUIDs, and all `*Id` fields for labels, states, cycles, milestones, users, delegates and teams are UUIDs.
- `team(id:)` accepts the team **key** [live]: `team(id:"MYP")` worked, though the SDL only says "identifier". `teams(filter:{key:{eqIgnoreCase:$k}})` is the documented way.
- Quota headers [live]: `X-Complexity`, `X-RateLimit-Complexity-Remaining`, `X-RateLimit-Requests-Remaining` are present on authenticated responses. `X-RateLimit-Endpoint-*` headers were **absent** on `searchIssues` (2 calls).
- `rateLimitStatus` [live]: `kind: "API key"`, requests 2,500/h, complexity 3,000,000/h, period 3,600,000 ms. It costs 3 points and one request.

## 2. IssueFilter (all verified live unless noted)

Comparators: `StringComparator` (`eq, neq, in, nin, eqIgnoreCase, startsWith..., contains, containsIgnoreCase, containsIgnoreCaseAndAccent`), `NumberComparator`/`NullableNumberComparator` (`eq, neq, in, nin, lt, lte, gt, gte, null`), `DateComparator` and `NullableDateComparator` (`DateTimeOrDuration`: ISO timestamp, `YYYY-MM-DD`, or relative duration like `-P7D`, plus `today`, `timezone`), `NullableTimelessDateComparator` (dueDate; `TimelessDateOrDuration`), `BooleanComparator` (`eq`, `neq` only). Booleans are **comparators**: `{ eq: true }`, never a bare `true`. The one bare `Boolean` is `null:` on `Nullable*Filter`.

| Need | Filter | Notes |
|---|---|---|
| State type | `state: { type: { in: ["started","unstarted"] } }` | `type` is a plain `StringComparator`, not an enum, so typos return no rows silently. Values: `triage backlog unstarted started completed canceled duplicate`. "open" = the first four. |
| State name | `state: { name: { eqIgnoreCase: "In Progress" } }` | names differ per team |
| Assignee is me | `assignee: { isMe: { eq: true } }` | no lookup needed |
| Unassigned | `assignee: { null: true }` | |
| Assignee other | `assignee: { id: { eq: uuid } }` or `{ displayName / email: ... }` | |
| Label (any of) | `labels: { some: { name: { eqIgnoreCase: "bug" } } }` | use `some.id.in` for several ids. "All of" needs `and: [{labels:{some:..}},{labels:{some:..}}]` (separate `some` clauses in `and`). |
| No labels | `labels: { length: { eq: 0 } }` | |
| Label group | `labels: { some: { parent: { id: { eq: group } } } }` | |
| Project | `project: { name: { eq: "X" } }` or `{ id: { eq: uuid } }`; none: `project: { null: true }` | `NullableProjectFilter.id` is `EntityIdentifierIDComparator` (accepts slug-style identifiers per SDL, unverified) |
| Milestone | `projectMilestone: { id: { eq } }` or `{ name: { eq } }` | |
| Cycle current | `cycle: { isActive: { eq: true } }` | per team; add `team: {key:{eq:"ENG"}}` inside, otherwise it matches every team's active cycle |
| Cycle next | `cycle: { isNext: { eq: true } }` | also `isPrevious`, `isFuture`, `isPast`, `isInCooldown`, `number: {eq: n}` (combine with `team`) |
| No cycle | `cycle: { null: true }` | |
| Priority | `priority: { in: [1,2] }` | 0 none, 1 urgent, 2 high, 3 medium, 4 low. Note the sort quirk: urgent is 1, so "highest" is the smallest nonzero number |
| Updated recently | `updatedAt: { gte: "-P7D" }` | works for `-PT1H`, `-P2W` too. Relative durations are ISO-8601, so `7d` must be translated by the CLI |
| Due | `dueDate: { lt: "2027-01-01" }`, `{ null: true }`, or `{ lte: "P0D" }`-style durations (relative form per SDL, unverified) | |
| Top-level only | `parent: { null: true }` | |
| Children of X | `parent: { id: { eq: "ENG-123" } }` | accepts identifier or UUID |
| Identifier(s) | `id: { eq: "ENG-123" }`, `id: { in: [...] }` | both work with identifiers [live]; `number: {eq: 14}` needs `team` too |
| Team | `team: { key: { eq: "ENG" } }` | |
| Delegate | `delegate: NullableUserFilter` | |
| Combine | top-level fields are ANDed; `and: []`, `or: []` | |

Gotchas:
- `archivedAt` filtering needs `includeArchived: true` on the query too.
- `cycle: {null:true}` also matches issues whose team has cycles disabled.
- The test workspace had no cycles, labels in use or priorities, so `isNext`, `isActive`, `priority`, and label filters validated (no schema error) but were not proven to match.

## 3. Mutations [schema]

### 3.1 Where identifiers are accepted

| Argument / field | UUID only? |
|---|---|
| `issueUpdate(id:)` | UUID or `ENG-123` |
| `issueCreate.parentId`, `issueUpdate.parentId` | UUID or `ENG-123` |
| `issueCreate.projectId`, `issueUpdate.projectId` | UUID or project identifier (`P-LIN-123`) |
| `commentCreate.issueId` | UUID or `ENG-123` |
| `commentCreate.projectId` / `initiativeId` | UUID or identifier |
| `issueRelationCreate.issueId` / `relatedIssueId` | UUID or `ENG-123` |
| `issueBatchUpdate.ids` | **`[UUID!]!`, UUIDs only** (1 to 50) |
| `commentUpdate(id:)`, `commentCreate.parentId`, `issueRelationUpdate/Delete(id:)` | UUID |
| `teamId`, `stateId`, `assigneeId`, `delegateId`, `cycleId`, `projectMilestoneId`, `labelIds`, `addedLabelIds`, `removedLabelIds`, `subscriberIds` | UUID |

So the CLI must resolve names to UUIDs for state, label, cycle, milestone, user and team (a team key can be resolved via `team(id:KEY)`), and must resolve identifiers to UUIDs before `issueBatchUpdate` (one extra request, as the proposal's table already says).

### 3.2 IssueCreateInput (`teamId: String!` is the only required field)

`title` (required unless `templateId`), `description` (Markdown), `assigneeId`, `delegateId`, `parentId`, `priority: Int`, `estimate: Int`, `subscriberIds`, `labelIds: [String!]`, `teamId`, `cycleId`, `projectId`, `projectMilestoneId` (needs `projectId`), `stateId`, `dueDate: TimelessDate` (`YYYY-MM-DD`), `id` (client-chosen UUID v4, which makes create idempotent and lets one request alias relations in), `templateId`, `useDefaultTemplate`, `sourceCommentId`, `referenceCommentId`, `createdAt` (import only), SLA fields, `releaseIds`, `createAsUser`/`displayIconUrl` (OAuth `actor=app` only).
- **No `addedLabelIds` on create.** Only `labelIds`.
- `estimate`: integer 0..64, mapped to the nearest value in the team's scale; 0 only if `Team.issueEstimationAllowZero`; teams with `issueEstimationType: "notUsed"` (our test team) have no scale. For T-shirt teams use numbers.
- `cycleId` set without `stateId` puts the issue in the default **unstarted** state.
- A sub-issue inherits the parent's project when it includes the team.
- Team triage rules and cycle auto-assignment can override unset fields (see changelog note in doc 01 about triage vs default state).

### 3.3 IssueUpdateInput (all optional; omitted = unchanged)

- `labelIds` replaces the whole list (empty list removes all). `addedLabelIds` / `removedLabelIds` add or remove. **`labelIds` cannot be combined with the added/removed pair.**
- Null clears: `assigneeId`, `delegateId`, `parentId`, `estimate`, `cycleId`, `projectId` (also clears the milestone), `projectMilestoneId`, `dueDate`. `title` and `description` do not accept null (`description: ""` clears it).
- `teamId` moves the issue: new identifier, state and labels are remapped, UUID is preserved.
- `stateId` to the Duplicate state requires an existing duplicate relation (use `issueRelationCreate type: duplicate`).
- `delegateId` may start an agent session on the issue.
- The same input type is used by `issueBatchUpdate`, so the same rules apply.

### 3.4 issueBatchUpdate / issueBatchCreate

```
issueBatchUpdate(input: IssueUpdateInput!, ids: [UUID!]!): IssueBatchPayload!
issueBatchCreate(input: IssueBatchCreateInput!): IssueBatchPayload!   # input.issues: [IssueCreateInput!]!
IssueBatchPayload { lastSyncId: Float!  issues: [Issue!]!  success: Boolean! }
```
- 1 to 50 issues, **one transaction, all-or-nothing** ("a failed update rolls back the other updates").
- **The same `input` is applied to every id.** It is not a per-issue patch. A multi-team batch has to be split per team (state, label and cycle UUIDs are team-scoped), which matches proposal 3.4.
- `issueBatchCreate`: parents must come before children and children must reference the parent **UUID** (so give the parent a client `id`).

### 3.5 issueRelationCreate

```
issueRelationCreate(input: IssueRelationCreateInput!, overrideCreatedAt: DateTime): IssueRelationPayload!
IssueRelationCreateInput { id: String, type: IssueRelationType!, issueId: String!, relatedIssueId: String! }
enum IssueRelationType { blocks duplicate related similar }   # similar is deprecated
```
- Direction: `issueId` **blocks** `relatedIssueId`. For `duplicate`, `issueId` is the duplicate and `relatedIssueId` the original, and the call closes `issueId` as a duplicate.
- There is no `blockedBy` type. "A blocked-by B" = `type: blocks, issueId: B, relatedIssueId: A`.
- It replaces a conflicting relation between the same pair and reuses an identical one.
- Reading: `Issue.relations` are those where this issue is the source; `Issue.inverseRelations` are those pointing at it. Both are needed to show blocks and blocked-by [live: fields exist, both returned empty].
- `issueRelationUpdate(id: UUID, input)` and `issueRelationDelete(id: UUID)` exist.

### 3.6 Comments

```
commentCreate(input: CommentCreateInput!): CommentPayload!
commentUpdate(id: String!, input: CommentUpdateInput!, skipEditedAt: Boolean): CommentPayload!
CommentCreateInput { id: String  body: String  issueId: String  parentId: String  doNotSubscribeToIssue: Boolean  ... }
CommentUpdateInput { body: String  quotedText: String }
```
- `id` is a client-supplied UUID v4, so creation can be made idempotent (the agent run-comment relies on this).
- `body` is required for API creation. `issueId` takes `ENG-123`.
- `parentId` must be the **root** comment of the thread, even when replying to a reply. It must be paired with the same parent resource (`issueId`). Not combinable with `createOnSyncedSlackThread`.
- Authors are auto-subscribed unless `doNotSubscribeToIssue: true`. Agents should set it.
- `commentUpdate`: `body` replaces the Markdown; `""` clears it; null is rejected. The id is a UUID. Slack- and Intercom-originated comments cannot be edited. `quotedText` is accepted and ignored.

## 4. Queries

### searchIssues [live]
```
searchIssues(term: String!, first, after, last, before, filter: IssueFilter, includeArchived, includeComments: Boolean, orderBy: PaginationOrderBy, teamId: String): IssueSearchPayload!
```
- `term` 1 to 1024 chars; hybrid text plus semantic. Ordered by relevance unless `orderBy` is set.
- `IssueSearchPayload { nodes: [IssueSearchResult!]!, edges, pageInfo, totalCount: Float!, archivePayload }`. Nodes expose `identifier`, `title` directly [live].
- `filter` narrows the candidate set after retrieval, so `totalCount` is not the filtered count. A filter with `assignee.isMe` worked [live].
- **30 requests per minute** [schema]. In 2 live calls no `X-RateLimit-Endpoint-*` headers appeared, so the CLI cannot rely on them to track this; count locally or react to 429.
- `teamId` is a UUID (not a key). `issueSearch` is deprecated.
- Cost: 3 points for `first:3` [live].

### issueVcsBranchSearch [live]
`issueVcsBranchSearch(branchName: String!): Issue` (nullable). Matched `"pablo/myp-14-example-issue"` to MYP-14, i.e. it matches the identifier inside the branch name. Null when nothing matches. Cost 2.

### issue / issues
- `issue(id: String!)`: UUID or identifier, fails (error, not null) when missing or inaccessible. `issue(id:"MYP-14")` [live].
- `Issue.branchName` is generated (`pabloturati/myp-14-example-issue` [live]) and follows the workspace/user branch format.
- `Issue.relations`, `inverseRelations`, `children`, `labels`, `delegate`, `projectMilestone`, `cycle`, `estimate`, `dueDate` all exist [live].

### viewer / organization [live]
- `viewer: User!` fields used: `id name displayName email admin guest isMe active`. With an `actor=app` OAuth token it is the app user. Cost 2.
- `organization: Organization!`: `id name urlKey userCount gitBranchFormat`, plus `teams(...)`, `labels(...)`, `projectStatuses`. `urlKey` is what builds issue URLs and what the CLI should compare against a URL's workspace. Cost 2. `Organization.teams` only returns teams visible to the caller.

### Team
- `team(id: String!)`, `teams(filter: TeamFilter, first, ...)`.
- `Team.key`, `cyclesEnabled`, `issueEstimationType` (`notUsed|exponential|fibonacci|linear|tShirt`), `issueEstimationAllowZero`, `upcomingCycleCount`.
- `Team.activeCycle: Cycle` (nullable, no args).
- **There is no `nextCycle` field.** Use `Team.cycles(first:1, filter:{ isNext:{eq:true} })`. `Team.cycles(filter: CycleFilter, ...)` also supports `isActive`, `isPrevious`, `isFuture`, `number`.
- `Team.states(filter: WorkflowStateFilter, first...)` includes inherited states. State `type` is a string. `position` orders within a type.
- `Team.members(filter: UserFilter, includeDisabled, first, ...)`; `isMe` is a field on `User`.
- `Team.projects(includeSubTeams, filter, first, sort...)`. Project milestones: `Project.projectMilestones(first)` [live].
- `Team.labels(filter: IssueLabelFilter, first, ...)`. `IssueLabel` has `isGroup: Boolean!`, `parent: IssueLabel` (the group), `children(first)` (only populated when `isGroup`), `team` (null = workspace label). **Team.labels includes group labels and child labels in one flat list**; a group itself is `isGroup: true` and is not assignable ("an assignable child or standalone label"). A single-select group allows at most one child per issue. Workspace-level labels (team null) apply to every team; fetch both with `Team.labels` plus `Organization.labels(filter:{team:{null:true}})` if `Team.labels` does not include them (not verified, since the test workspace has only team labels).

## 5. Complexity: what the live numbers say

Measured `X-Complexity` [live]:

| Query | Points |
|---|---|
| `viewer { id name displayName email admin guest isMe }` | 2 |
| `organization { id name urlKey userCount gitBranchFormat }` | 2 |
| `teams(first:1){nodes{5 scalars}}` | 2 |
| `teams(first:10){...}` | 15 |
| `teams(first:50)` and `teams` (default) | 75 |
| `teams(first:250)` | 375 (with only one team in the workspace) |
| `rateLimitStatus` | 3 |
| `issue("MYP-14")` with branchName, relations(5), inverseRelations(5), 6 sub-objects | 27 |
| `searchIssues(term, first:3)` | 3 |
| `issueVcsBranchSearch` | 2 |
| 13 aliased `issues(first:3, filter...)` in one request | 29 |
| `team(id:"MYP")` with states, labels, members, cycles, projects, all at default size | **317** |
| same with `states(first:50) labels(first:100) members(first:50) cycles(first:3) projects(first:25)` | 327 |
| `team(id) { issues(first:250){ nodes{ id identifier title state{name} labels(first:10){nodes{name}} } } }` | **1,126** |
| **root** `issues(first:250){nodes{id}}`, also `first:1` and `first:50` | **2 to 3, regardless of `first`** |
| root `issues(first:250)` with state, assignee, team, project, cycle, parent and `labels(first:10)` | 12 |
| root `issues(first:250){ nodes{ id children(first:50){nodes{id}} } }` and with default `children` | 4 |

What this means:
1. **Cost scales with `first` on the connection, not with how many rows came back.** `teams(first:250)` cost 375 with one team returned. So the cost of a query is predictable from the document alone and does not depend on workspace size.
2. Nesting multiplies: a connection inside a connection costs (outer first) x (inner first) x per-node. The rejected 14,815-point query was a `teams` list at the default 50 with five nested default-50 connections (`states`, `labels`, `members`, `cycles`, `projects`): roughly 50 x 5 x 50 x 1.2. The fix in 017cb81 (`teams(first:1, filter:{key})`) is right; `team(id:KEY)` is simpler and cost 317 at defaults [live].
3. **The root `issues` connection behaves differently**: cost did not move with `first` (3 at 1, 50 and 250) and nested objects added little (12 for 250 rows with seven nested objects). I could not explain it from the docs; do not build on it as a guarantee, but it means a plain `issue list` is nearly free in practice. `team.issues(first:250)` is **not** free (1,126). Prefer the root `issues(filter:{team:...})` form for lists.
4. Hard cap per query is 10,000. Quota is 3,000,000 per hour, so even 1,000-point queries allow ~3,000 per hour; the 2,500 requests/h limit is hit first.

Recommended page sizes for v1:

| Connection | `first` |
|---|---|
| `issues` list (default `--limit`) | 25, max 250 |
| `team(id)` metadata: `states` | 50 (teams rarely exceed 20) |
| `labels` | 100 (groups and children are flat) |
| `members` | 50 (filter `isMe` / name to avoid fetching all) |
| `cycles` | 1 or 2 with `isActive` / `isNext` filter |
| `projects` | 25 |
| `projectMilestones` (per project) | 25, and only for active projects |
| `relations` / `inverseRelations` / `children` on a single issue | 25 |
| `labels` on issues in a list | 10 |
| `comments` on a view | `--comments-limit`, default 10 |
| `teams` | 1 with key filter, otherwise 25 |

Never nest more than two levels of connections without explicit `first`, and never ask for `teams` without `first`.

## 6. Differences from `docs/research/01-graphql-api.md`

1. **Complexity of `issues` is not multiplied by `first`** at the root [live], contradicting 2.5 ("A connection multiplies its children's cost by `first`") and its worked estimates (185, 735, 2,935 for a 50-issue list; real cost 3 to 12). The multiplication does hold for `teams` and for `team.issues`.
2. Header claims: doc 01 2.6 says the headers are unverified on authenticated responses. They are confirmed (`X-Complexity`, `X-RateLimit-Complexity-Remaining`, `X-RateLimit-Requests-Remaining`). The endpoint headers for `searchIssues` were not returned.
3. "Most issue mutations accept identifiers" is true but incomplete: `issueBatchUpdate.ids` takes UUIDs only, as does `commentUpdate.id`.
4. Doc 01 says batch handles "up to 50 issues each, in one transaction": confirmed, with the note that one input is applied to all issues, so it is not a bulk patch.
5. The schema is smaller than the 2026-12-09 snapshot in doc 01 (43,024 lines against 47,539, and 1.54 MB against 1.63 MB). This is probably the printer (descriptions and ordering) rather than the schema; not investigated.
