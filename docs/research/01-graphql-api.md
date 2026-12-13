# 01 — Linear's GraphQL API as the foundation for an agent-first CLI

*Research date: 2026-12-12. Schema snapshot: `packages/sdk/src/schema.graphql` on `linear/linear@master`, last schema commit 2026-12-09 ("chore(release): update schema and version packages (#1354)"); `@linear/sdk` at version 104.2.0 [S12][S13].*

Citation keys `[Sn]` refer to the Sources list at the end. **[schema]** means the claim comes from reading the published SDL file directly [S12]. **[probe]** means we checked it ourselves on 2026-12-12 with unauthenticated `curl` or WebSocket requests to the production endpoint. These probes used no credentials, so anything that needs a token could not be checked this way. **[UNVERIFIED]** marks an inference or a claim that rests on a single weak source.

---

## TL;DR

- **One endpoint, two auth header styles.** Everything goes through `POST https://api.linear.app/graphql`. A personal API key is sent bare (`Authorization: <API_KEY>`). An OAuth token is sent as `Authorization: Bearer <TOKEN>` [S1]. Introspection is on, and it works even without authentication [probe].
- **The schema is large.** It is about 1.6 MB and 47.5k lines of SDL, with about 550 object types, 358 input types, 91 enums, 166 root queries, 351 mutations and 75 subscriptions [schema]. Shipping or loading the whole schema into an agent's context would be a token disaster. A curated CLI surface is the main way we can add value.
- **The API is unversioned.** Deprecations are marked with `@deprecated` (75 occurrences today) and announced in the changelog. Linear promises outreach and "non-functioning stubs" instead of hard breaks, but gives no fixed notice period [S5][schema].
- **There are two rate limits, both a leaky bucket per hour:**
  - API key: **2,500 requests/h** and **3,000,000 complexity points/h**, per user.
  - OAuth app: **5,000 requests/h** and **2,000,000 points/h**, per user or app user.
  - Unauthenticated: 600 requests/h and 100,000 points/h, per IP.
  - **No single query may exceed 10,000 points.**
  - Plan multipliers apply: Business ×2, Enterprise ×5.
  - When limited, the API returns HTTP 429 with `extensions.code = RATELIMITED` and a `Retry-After` header. `X-RateLimit-*` and `X-Complexity` headers are returned on responses [S2].
  - The search endpoints have a separate, much lower limit of **30 requests/min** [schema].
- **How complexity is counted:** 0.1 point per scalar field, 1 point per object, and each connection multiplies its children by `first`, which **defaults to 50** [S2]. Nested connections without an explicit `first` are the main cost trap.
- **Pagination is Relay-style:** `first`/`after`, `last`/`before`, a page size of **1–250 (default 50)**, `nodes` shorthand, and `orderBy: createdAt|updatedAt`. Archived records are hidden unless `includeArchived: true` is passed [S3][schema].
- **Filtering and lookup are rich and fit a CLI well:**
  - Typed comparators, `and`/`or`, nested relation filters (`some`/`every`/`length`), and relative ISO-8601 durations such as `-P2W` [S4][schema].
  - `issue(id:)` accepts `"ENG-123"` directly. Most issue mutations do too (`issueUpdate`, `commentCreate.issueId`, `attachmentLinkURL.issueId`, `parentId`) [S1][schema].
  - `issueVcsBranchSearch(branchName:)` maps a git branch to an issue [schema], which is a natural fit for a CLI.
- **Search:** `searchIssues(term:)` does hybrid text plus semantic search, can include comments, and takes `IssueFilter`. It is limited to 30 requests/min and its `totalCount` is approximate. `issueSearch` is deprecated [schema].
- **Real-time options:**
  - Webhooks need a public HTTPS URL, so they are a poor fit for a local CLI [S6].
  - Since 2026-03-24, **GraphQL subscriptions are usable through the public API** [S9]. Our probe shows `wss://api.linear.app/graphql` accepting the `graphql-transport-ws` subprotocol and closing with code 4002 "You need to authenticate…" when no credentials are sent [probe]. This is a strong candidate for a `watch` command. The exact authentication handshake is not documented [UNVERIFIED].
- **Payload control:**
  - Write our own minimal documents rather than using the SDK's lazy model graph [S2][S11].
  - Operation batching is **disabled** ("Operation batching disabled.") [probe]. GraphQL aliases inside a single document still let us combine round trips (standard GraphQL).
  - The APQ protocol is recognised (`PERSISTED_QUERY_NOT_FOUND`), but registration did not persist in our unauthenticated test. Do not rely on it [probe].
  - Bulk mutations exist: `issueBatchUpdate` and `issueBatchCreate` handle up to 50 issues each, in one transaction [schema].
- **Errors** use the standard GraphQL `errors[]` shape. `extensions` carries `code` (e.g. `AUTHENTICATION_ERROR`, `GRAPHQL_VALIDATION_FAILED`, `RATELIMITED`), a human `type` string (e.g. `"authentication error"`), `userError`, `userPresentableMessage` and `http.status` [probe][S2]. Partial success with HTTP 200 is possible [S1].

---

## 1. Endpoint, authentication, introspection, schema, versioning

### 1.1 Endpoint and request format
- `POST https://api.linear.app/graphql` with `Content-Type: application/json` [S1].
- GET requests without a CSRF-safe header are rejected. The Apollo CSRF guard asks for `content-type` JSON or an `apollo-require-preflight` / `x-apollo-operation-name` header [probe]. This means the server is Apollo Server, an inference from the error text. In practice: always POST JSON.
- Every response carries an `x-request-id` header [probe]. We should log it in `--debug` output and in error output so users can file support tickets.

### 1.2 Authentication

| Method | Header | Notes |
|---|---|---|
| Personal API key | `Authorization: <API_KEY>` (**no** `Bearer` prefix) [S1] | Created at Settings → Account → Security & Access. Members can create keys only if an admin enabled "Member API keys". A key can have full access or a restricted set ("Read", "Write", "Admin", "Create and update issues", "Create comments") and can be limited to specific teams. Admins can list and revoke keys [S8]. |
| OAuth 2.0 access token | `Authorization: Bearer <ACCESS_TOKEN>` [S1] | Authorization-code flow with PKCE (`plain`/`S256`). Since 2026-10-08 an explicit S256 method is required [S10]. Access tokens last 24 h and refresh tokens 30 days, rotated on each refresh. Client-credentials tokens last 30 days with no refresh token. Scopes include `read`, `write`, `issues:create`, `comments:create`, `admin`, and app-only scopes such as `app:assignable` and `app:mentionable`. `actor=user|app` [S7]. |

- Personal API keys cannot publish agent activities. `agentActivityCreate` requires the agent app's OAuth or workload-identity token [schema].
- `fileUpload` works with the `issues:create` / `comments:create` scopes and does not need `write` (changelog, November 2026) [S8][S10].
- OAuth token requests are themselves rate limited and return 429 with `Retry-After` (changelog, November 2026) [S10].
- *(The auth flow is covered in more depth in a separate research doc. Only the API-facing facts are listed here.)*

### 1.3 Introspection and schema
- Introspection is supported [S1]. **It works without authentication**: `{ __schema { queryType { name } } }` returned data with no `Authorization` header, while `{ __typename }` returned 401 [probe].
- The canonical SDL is published in the SDK repo at `packages/sdk/src/schema.graphql` and regenerated with each SDK release [S12]. It is also browsable in Apollo Studio (public `Linear-API` graph, "current" variant) [S1][S14].
- Size of the 2026-12-09 snapshot [schema]:

| Metric | Count |
|---|---|
| File size / lines | ~1.63 MB / 47,539 lines |
| `type` / `input` / `enum` / `interface` / `union` / `scalar` | 550 / 358 / 91 / 5 / 7 / 16 |
| Root `Query` fields | 166 |
| Root `Mutation` fields | 351 |
| Root `Subscription` fields | 75 |
| `Issue` type fields | 153 |
| `@deprecated` occurrences | 75 |

- The SDL descriptions are now unusually rich and agent-oriented. For example, `issue(id:)` says it "Finds an issue by UUID or a human-readable identifier such as ENG-123. Archived issues can also be returned. The query fails if the issue does not exist or you cannot access it." [schema]. We can reuse or adapt these descriptions in our help text.

### 1.4 Versioning and deprecation
- The API has no versioned releases: "GraphQL evolves constantly" [S5].
- Linear says it takes breaking changes seriously and will "proactively reach out to developers that use that part of the API". When functionality is removed, it leaves a "non-functioning stub" so that queries do not break. **No fixed notice period is given** [S5].
- Deprecations are marked with `@deprecated` in the schema and announced in the changelog [S5]. The deprecations page says API items use an `[API]` prefix. However, recent changelog pages list API changes inline without that prefix [S10].
- Example of how a deprecation looks: `issueSearch` is marked "[DEPRECATED] … will be removed in the future – use `searchIssues` instead" [schema].
- Behaviour can change silently. For example, the changelog entry of 2026-03-12 changed the default state for API-created issues: without a `stateId`, an issue now gets the team default state "even when triage is enabled, if the user is a member of the team" [S10]. The GraphQL getting-started page still says the issue goes to Triage when triage is enabled [S1]. **The docs and the changelog disagree here, so treat the changelog as newer.**

**Implication:** pin the schema snapshot we build against in our repo. Run a CI job that diffs our operations against the latest published SDL (or against live introspection) and fails on use of `@deprecated` fields.

---

## 2. Rate limiting (critical)

All numbers below are from the official rate-limiting page [S2] unless marked otherwise.

### 2.1 Algorithm
- A leaky bucket. Tokens refill continuously at `LIMIT_AMOUNT / LIMIT_PERIOD`, so the quota is not a fixed window that resets all at once [S2].
- The `rateLimitStatus` query confirms this: "quota refills gradually, and reset is not a single instant" [schema].

### 2.2 Request limits (per hour)

| Auth | Limit | Bucket key |
|---|---|---|
| API key | **2,500** | user (shared across all of that user's keys) |
| OAuth app | **5,000** | user or app user |
| Unauthenticated | 600 | IP |

### 2.3 Complexity limits (per hour)

| Auth | Limit | Bucket key |
|---|---|---|
| API key | **3,000,000 points** | user |
| OAuth app | **2,000,000 points** | user or app user |
| Unauthenticated | 100,000 points | IP |

- **Hard per-query cap: 10,000 points.** Any query above it is always rejected [S2].
- **Plan multipliers** for both API keys and OAuth apps: Free and Basic get the standard limits, Business ×2, Enterprise ×5. Workspace-level OAuth apps that use actor authorization also get dynamic increases based on the number of paid users [S2].
- **Trade-off:** API keys get more complexity points but fewer requests than OAuth. A CLI that makes many small calls hits the API-key request ceiling first (2,500/h ≈ 41/min). A CLI that makes a few heavy calls benefits from the API key's 3M points.

### 2.4 Endpoint-specific limits
- Some queries and mutations have their own, lower limits. These are reported via `X-RateLimit-Endpoint-Requests-{Limit,Remaining,Reset}` and `X-RateLimit-Endpoint-Name`. The window length varies and is stated in the response body [S2].
- Known endpoint limits from the schema: **`searchIssues`, `searchDocuments`, `searchProjects` and `semanticSearch` are each "Limited to 30 requests per minute"** [schema].
- Other endpoint limits are not documented publicly [UNVERIFIED which ones exist].

### 2.5 How complexity is calculated [S2]
- Each property (scalar field) costs **0.1**.
- Each object costs **1**.
- A connection multiplies its children's cost by `first`, or by **50** if no page size is given.
- The total is rounded up.
- Official examples:
  - `user { name }` = 2 points.
  - `createdIssues` with the default 50 nodes selecting `id`, `title`, `createdAt` = 66 points.
  - The same with `first: 10` = 14 points.

Our own worked estimates using those rules [UNVERIFIED: derived, not measured]:

| Query shape | Estimate |
|---|---|
| `issues(first: 50) { nodes { id identifier title priority updatedAt state { name } assignee { name } } }` | per node: 1 + 5×0.1 + (1+0.1) + (1+0.1) = 3.7 → ×50 ≈ **185** |
| Same, plus `labels { nodes { name } }` with **no** `first` | adds 50×1.1 = 55 per issue → +2,750 → **≈2,935** |
| Same, plus `labels(first: 10)` | adds 11 per issue → **≈735** |
| `issues(first: 250) { nodes { id children(first: 50) { nodes { id } } } }` | 250 × (1 + 0.1 + 50×1.1) ≈ **14,025** → **rejected** (>10,000) |

### 2.6 Response headers [S2]
- Requests: `X-RateLimit-Requests-Limit`, `X-RateLimit-Requests-Remaining`, `X-RateLimit-Requests-Reset` (UTC epoch **milliseconds**).
- Complexity: `X-Complexity` (cost of this request), `X-RateLimit-Complexity-Limit`, `X-RateLimit-Complexity-Remaining`, `X-RateLimit-Complexity-Reset`.
- Endpoint: `X-RateLimit-Endpoint-Requests-Limit/-Remaining/-Reset`, `X-RateLimit-Endpoint-Name`.
- Our unauthenticated probe (which got a 401) returned none of these headers [probe]. We have not yet seen them on an authenticated response [UNVERIFIED in practice].

### 2.7 When limited [S2]
- HTTP **429**. The `errors[]` array includes code **`RATELIMITED`**, and the **`Retry-After`** header gives the seconds to wait.
- The SDK maps HTTP 429, or `extensions.type` `"ratelimited"`, to `RatelimitedLinearError` [S13].

### 2.8 Programmatic introspection of quota
- `rateLimitStatus: RateLimitPayload!` returns `identifier`, `kind` ("OAuth app, API key, Access key, JWT, Custom, or Default") and `limits[]`. Each entry has `type` (requests or complexity), `allowedAmount`, `remainingAmount`, `requestedAmount`, `period` (ms) and `reset` (ms) [schema].
- The query "also consumes quota" [schema].
- This is useful for a `linear doctor` / `linear auth status` command.

### 2.9 Official best practices [S2]
- Avoid polling and use webhooks instead.
- Avoid fetching data you don't need. Filter, and **always set `first` explicitly** because nested children multiply cost.
- When fetching everything, order by `updatedAt`.
- Write custom, specific queries, "especially when using the SDK".
- Contact support for temporary higher limits.
- Limit changes are announced in the Linear Slack community's API channel.

**Implications for the CLI:**
1. Set `first` on **every** connection, including nested ones such as labels, children and comments. Pick small defaults (for example 25 for lists and 10 for nested) and cap user-supplied values at 250.
2. Read `X-Complexity` and the remaining-quota headers on every response. Surface them in `--debug` / `--json` meta, and include them in benchmark logs to show cost discipline.
3. On a 429, honour `Retry-After` with jitter, capped to a sensible maximum. Then exit with a dedicated rate-limit exit code so agents can tell it apart from other failures.
4. Pre-compute cost for our fixed documents in tests, and fail CI if any operation exceeds a budget well below 10,000.
5. Guard `search` against the 30 requests/min cap. Fall back to `issues(filter: { title: { containsIgnoreCase } })` or `searchableContent` for simple cases, or cache results briefly.

---

## 3. Pagination, filtering, sorting, search, identifiers, URLs

### 3.1 Pagination
- Relay cursor connections: `first`/`after` page forward and `last`/`before` page backward. Responses expose `edges { node cursor }` and `pageInfo { hasNextPage endCursor … }`, plus a `nodes` shorthand [S3].
- **Page size is 1–250 and defaults to 50.** `first` cannot be combined with `last`/`before`. Filters and ordering must stay the same between pages [schema; the phrase "Between 1 and 250" appears on 376 arguments].
- `orderBy: PaginationOrderBy` takes `createdAt` (the default) or `updatedAt`. Results are newest first with `first` and oldest first with `last` [S3][schema].
- `includeArchived: Boolean` defaults to false. It does not include deleted (trashed) resources [schema].
- The SDK exposes `fetchNext()` / `fetchPrevious()` but no fetch-all helper [S11].

### 3.2 Filtering
- Collections take a `filter` argument. Fields at the same level are ANDed. `or: [...]` and `and: [...]` take lists of conditions [S4][schema].
- **Comparators** [S4][schema]:
  - `eq`, `neq`, `in`, `nin`.
  - `lt`, `lte`, `gt`, `gte` for numbers and dates.
  - String: `eqIgnoreCase`, `neqIgnoreCase`, `contains`, `notContains`, `containsIgnoreCase`, `notContainsIgnoreCase`, `containsIgnoreCaseAndAccent`, `startsWith`, `startsWithIgnoreCase`, `notStartsWith`, `endsWith`, `notEndsWith`.
  - `null: true|false` for optional fields. Note that `{ eq: null }` is *not* a substitute.
  - Date comparators also take `timezone` and `today: Boolean`.
- **Relative dates:** ISO-8601 durations such as `P2W` (two weeks from now) or `-P2W` (the past two weeks) [S4]. For example, `createdAt: { gte: "-P7D" }` [schema].
- **Relation filters:** filters nest through relations, e.g. `assignee: { email: { eq: … } }`. Collection relations take `some`, `every` and `length` (e.g. `labels: { length: { eq: 0 } }` for unlabeled issues) [schema]. The filtering doc describes the default "at least one" behaviour and `every` [S4].
- Notable `IssueFilter` fields for a CLI [schema]:
  - `id` (an `IssueIDComparator` that matches a UUID **or** an identifier such as `ENG-123`) and `number` (combine with `team`).
  - `state` (`WorkflowStateFilter`). Filtering by `state.type` matches workflow categories across teams with different status names and IDs.
  - `assignee` (`null: true` for unassigned), `delegate` (agents), `creator`, `team`, `project`, `cycle`, `parent` (`null: true` for top-level issues), `labels`, `priority` (0 = none, 1 = Urgent … 4 = Low).
  - `dueDate`, `createdAt`, `updatedAt`, `completedAt`, `title`, `description`, `searchableContent` (`ContentComparator`), `subscribers`.
  - Relation-existence flags: `hasBlockedByRelations`, `hasBlockingRelations`, `hasActiveAgentSessions`, and others.
- `issueFilterSuggestion(prompt:, projectId?)` returns an AI-generated filter from a natural-language prompt [schema]. We could use it for a `--nl "my open bugs this cycle"` flag, but we should not depend on it.

```graphql
# Illustrative: my open, high-priority issues updated in the last week
query {
  issues(
    first: 25
    orderBy: updatedAt
    filter: {
      assignee: { isMe: { eq: true } }      # isMe: see note below
      state: { type: { nin: ["completed", "canceled"] } }
      priority: { in: [1, 2] }
      updatedAt: { gte: "-P7D" }
    }
  ) { nodes { identifier title priority state { name } } pageInfo { hasNextPage endCursor } }
}
```
*Note: the `isMe` comparator on user filters is [UNVERIFIED]; the safe alternative is `assignee: { id: { eq: $viewerId } }` after one `viewer { id }` call, which we can cache.*

### 3.3 Sorting
- Besides `orderBy`, `issues` takes `sort: [IssueSortInput!]` with keys including `assignee`, `completedAt`, `createdAt`, `cycle`, `dueDate`, `estimate`, `label`, `manual`, `milestone`, `priority`, `project`, `team`, `title`, `updatedAt` and `workflowState` [schema].
- Each key carries `order` and `nulls`. `priority` also has `noPriorityFirst` [schema].
- `sort` cannot be combined with `orderBy` on fields that support custom sort [schema].

### 3.4 Full-text and semantic search [schema]

| Field | Notes |
|---|---|
| `searchIssues(term!, filter: IssueFilter, teamId, includeComments, includeArchived, first/after…, orderBy)` | "text matching and meaning". Ordered by relevance unless `orderBy` is given. `term` is 1–1024 characters. **The filter narrows retrieved candidates, so `totalCount` is not the final filtered count.** **30 requests/min.** Returns an `IssueSearchPayload` whose nodes are `IssueSearchResult`. |
| `searchDocuments`, `searchProjects` | Same shape and the same 30 requests/min limit. |
| `semanticSearch(query!, types, filters, maxResults ≤ 50)` | Spans issues, projects, initiatives and documents. **Not paginated.** 30 requests/min. |
| `issueSearch` | **Deprecated.** Use `searchIssues`. |

### 3.5 Identifiers and lookups
- `issue(id: String!)` accepts a UUID or `ENG-123`, can return archived issues, and **errors** (rather than returning null) when the issue is missing or inaccessible [schema][S1].
- `Issue.identifier` **changes when an issue moves teams**. Use `id` (UUID) for stored references. Old identifiers are preserved for lookup ("Its UUID and previous identifiers are preserved") [schema].
- Mutations that accept identifiers [schema]:
  - `issueUpdate(id:)`, `issueDelete(id:)`, `issueArchive(id:)`.
  - `commentCreate.issueId`, `attachmentLinkURL.issueId`.
  - `IssueCreateInput.parentId`.
  - `projectId`, which takes "UUID or identifier of the project, such as P-LIN-123".
- `issueBatchUpdate(ids: [UUID!]!)` requires **UUIDs**, not identifiers [schema].
- Other lookups [schema]:
  - `project(id:)` takes a UUID, URL slug or human-readable identifier.
  - `document(id:)` takes a UUID or URL slug.
  - `cycle(id:)` takes a UUID or a team-and-number identifier "such as ENG°12". The `°` separator comes from the schema text.
  - `comment(id | hash)`.
  - `initiative(id:)` takes a UUID, slug or identifier.
  - `team(id:)` is documented only as "the identifier of the team". Whether it accepts the team **key** (e.g. `ENG`) is [UNVERIFIED].
- `issueVcsBranchSearch(branchName:)` finds the issue referenced by a git branch name, or returns null [schema]. `Issue.branchName` gives the suggested branch name [schema]. Together these make `linear issue current` (infer the issue from `git branch --show-current`) and `linear issue branch ENG-123` straightforward.
- **URLs.** `Issue.url` is the canonical web URL [schema]. Issue URLs look like `https://linear.app/<workspace>/issue/LIN-123/<slug>`, and pasting such a URL into Markdown turns it into a mention [S1]. To handle URLs, the CLI can regex out `/issue/([A-Z0-9]+-\d+)` and pass the result to `issue(id:)`. For projects and documents, extract the slug and pass it to `project(id:)` / `document(id:)`, which accept slugs [schema]. The exact slug format for projects and documents is [UNVERIFIED].

---

## 4. Key entities and operations for an issue CLI

All from [schema] unless cited otherwise.

| Area | Read | Write | Gotchas |
|---|---|---|---|
| Viewer / org | `viewer: User!`, `organization { urlKey … }` | — | Cache `viewer.id` and `organization.urlKey` per profile. Agents should store `viewer.id` per workspace [S15]. |
| Teams | `teams`, `team(id)` | `teamCreate/Update` | The team **key** (e.g. `ENG`) is the identifier prefix. Statuses, estimates and cycles are team-scoped. |
| Issues | `issue(id)`, `issues(filter, sort)`, `searchIssues` | `issueCreate`, `issueUpdate`, `issueBatchCreate` / `issueBatchUpdate` (1–50, one transaction, all or nothing), `issueArchive` / `issueUnarchive`, `issueDelete` (trash with a 30-day grace period; `permanentlyDelete` needs admin-like permission), `issueAddLabel` / `issueRemoveLabel`, `issueSubscribe` | `teamId` is required on create. `title` is required unless `templateId` is given. `estimate` takes 0–64 and is mapped to the team scale. `priority` uses 0–4. `description` is Markdown and **replaces** the whole value on update. `labelIds` replaces the list, while `addedLabelIds` / `removedLabelIds` change it incrementally (they cannot be combined with `labelIds`). Edits within 3 minutes of creation count as part of creation and are not logged as activity [S1]. |
| Status / workflow | `workflowStates(filter)`, `Issue.state` | `workflowStateCreate/Update/Archive` | **`stateId` must belong to the issue's team.** State `type` is one of `triage`, `backlog`, `unstarted`, `started`, `completed`, `canceled`, `duplicate`. Resolve a status name to an ID per team. Moving to `duplicate` requires an existing duplicate relation. The default state on create changed in March 2026 (see §1.4). |
| Labels | `issueLabels(filter)`, `Issue.labels` | `issueLabelCreate/Update`, `issueLabelRetire/Restore` | `IssueLabel.team` is **null for workspace labels** and set for team labels. Labels can be inherited from parent teams (`inheritedFrom`). **Group labels (`isGroup`) cannot be applied.** A single-select group allows at most one child label per issue. Labels must be available to the issue's team. Label names are not unique across teams, so resolve by name within the team plus the workspace. |
| Comments | `Issue.comments`, `comments(filter)`, `comment(id\|hash)` | `commentCreate(input: { issueId, body, parentId })`, `commentUpdate`, `commentDelete`, `commentResolve` | `body` is Markdown. Replies must use the **root** comment as `parentId`, even when replying to a reply. `Issue.comments` includes inline description comments; use `parent`/`children` to rebuild threads. |
| Projects / milestones | `projects`, `project(id)`, `projectMilestones` | `projectCreate/Update`, `projectUpdateCreate` (status posts) | The project must include the issue's team. `projectMilestoneId` requires the project. |
| Cycles | `cycles(filter)`, `cycle(id)` | `cycleCreate/Update/Archive` | `cycleId` must be in the issue's team. A `cycle: { null: true }` filter also matches teams that have cycles disabled. |
| Users | `users`, `user(id)` | — | Use `viewer` for "me". Agents are users too (`Issue.delegate`). |
| Relations | `Issue.relations`, `inverseRelations` | `issueRelationCreate/Update/Delete` | Read **both** directions to get every link. |
| Attachments | `Issue.attachments`, `attachmentsForURL(url)` | `attachmentLinkURL(issueId, url, title)`, `attachmentCreate`, `attachmentLink{GitHubPR,…}` | **Idempotent by URL per issue**: re-creating with the same URL updates the existing attachment [S16]. Integrations enrich recognised URLs. |
| File uploads | — | `fileUpload(contentType, filename, size)` → PUT bytes to `uploadUrl` within 1 minute → reference `assetUrl` in Markdown | The upload does not attach itself to anything. Assets require auth to view [S1][schema]. |
| Documents | `documents`, `document(id)`, `searchDocuments` | `documentCreate/Update/Delete` | `Issue.documentContent` is marked [ALPHA]. |
| Notifications / inbox | `inboxNotifications(first, after, unreadOnly)` (grouped, excludes archived and snoozed), `notifications(filter)` (individual) | `notificationUpdate` (mark read and similar), `notificationArchive`, `notificationMarkReadAll`, `notificationSnoozeAll` … | `Notification` is an interface with concrete types such as `IssueNotification` and `AgentSessionNotification`, so use inline fragments. `notificationUpdate` on an archived notification now returns entity-not-found (November 2026) [S10]. |
| Agent sessions | `agentSessions`, `agentSession(id)`, `agentActivities` | `agentSessionCreateOnIssue/OnComment`, `agentSessionUpdate`, `agentActivityCreate` | Session status: `pending`, `active`, `awaitingInput`, `complete`, `error`, `stale`, `stopping`. Activity types: `thought`, `action`, `elicitation`, `response`, `error`, `prompt`. **Personal API keys cannot publish activities** [schema]. Agents must acknowledge with a `thought` within 10 seconds of a `created` webhook [S15]. Delegation sets `delegate`, not `assignee` [S15]. |
| Misc. lookups | `issueVcsBranchSearch`, `issuePriorityValues`, `rateLimitStatus`, `templates` | — | Useful for `current`, `doctor` and help output. |

**Archived entities:** archived records are hidden from lists unless `includeArchived: true` is set. **A filter on `archivedAt` alone does not include them** [schema][S1]. Single-entity getters (`issue`, `project`, `document`, `cycle`) return archived records [schema]. Trashed issues are archived with `trashed: true` [schema].

---

## 5. Webhooks and real-time

### 5.1 Webhooks [S6]
- Resource types: Issues, Issue attachments, Issue comments, Issue labels, Comment reactions, Projects, Project updates, Documents, Initiatives, Initiative updates, Cycles, Customers, Customer requests, Users. Also Issue SLA, OAuthApp revoked, and agent session / permission-change / inbox events for apps [S15].
- Payload: `action` (create, update or remove), `type`, `actor`, `createdAt`, `data`, `url`, `updatedFrom`, `webhookTimestamp`.
- Headers: `Linear-Delivery`, `Linear-Event`, `Linear-Signature` (an HMAC-SHA256 of the raw body using the signing secret), `Linear-Timestamp`.
- Reject deliveries whose timestamp is more than 60 seconds from local time.
- Delivery has a 5-second timeout and is retried 3 times (after 1 minute, 1 hour and 6 hours). Linear may disable a webhook that keeps failing.
- **The endpoint must be public HTTPS and cannot be localhost.**
- Admin-only, or an OAuth app with the `admin` scope. Created via `webhookCreate(input: { url, teamId | allPublicTeams, resourceTypes })`.
- Quota: 30 webhooks per team and 50 per workspace (2026-10-08) [S10].
- **For a CLI, webhooks only make sense via a relay or tunnel.** That is too heavy for an MVP.

### 5.2 GraphQL subscriptions (relevant for `watch`)
- The schema has 75 subscription fields, for example `issueCreated(filter: IssueSubscriptionFilter)`, `issueUpdated(filter:)`, `commentCreated`, `notificationCreated`, `agentSessionUpdated` and `agentActivityCreated`. `IssueSubscriptionFilter` takes `teamId`, `assigneeId`, `projectId`, `stateId` and `parentId` (all `IDComparator`) [schema].
- Changelog 2026-03-24: "GraphQL subscriptions can now be used with the API" and "Added filtering to issue created/updated GraphQL subscriptions" [S9].
- Our probe shows that `wss://api.linear.app/graphql` negotiates subprotocol `graphql-transport-ws` (the `graphql-ws` library protocol). After `connection_init` with an empty payload, the server closed with **4002 "You need to authenticate to access this operation."** Other paths returned 400 [probe].
- Not yet verified: how to authenticate (most likely `connection_init.payload = { Authorization: "<key or Bearer token>" }`, the usual convention) [UNVERIFIED]; per-connection or per-subscription limits [UNVERIFIED]; whether subscriptions count toward complexity [UNVERIFIED]. There is no official docs page for subscriptions yet; the only external write-up is a third-party blog and is unreliable [S17].
- Fallback for `watch`: poll `issues(orderBy: updatedAt, filter: { updatedAt: { gt: <lastSeen> } }, first: 50)`, which is the officially recommended polling pattern [S1][S2]. At a 30-second interval that uses about 120 requests/h, well within 2,500/h.

---

## 6. Minimising payload and round trips

1. **Write custom documents; don't walk the SDK model graph.** In SDK examples each relation hop is a separate awaited call, e.g. `issue.comments()` and then `comment.user` [S11]. The rate-limit guide explicitly recommends custom queries "especially when using the SDK" [S2]. The SDK's `client.rawRequest(query, variables)` allows custom documents while keeping typed errors [S18]. Plain `fetch` works just as well. (The SDK-vs-raw decision is covered in another research doc.)
2. **Select fields deliberately.** `Issue` has 153 fields. A compact default for `list` might be `identifier title state{name} priority assignee{displayName} updatedAt`. Offer `--fields` that maps to GraphQL selections, so payload size is decided on the server rather than by filtering locally. Avoid `description`, `comments` and `history` in list views.
3. **Use aliases to combine round trips in one document.** For example, fetch `viewer`, the team's `workflowStates` and `issueLabels` in one request to resolve names to IDs before a create. This is standard GraphQL; the server's support for aliases is assumed, not separately probed.
4. **Do not use array batching.** The server responds "Operation batching disabled." (`BAD_REQUEST`) [probe].
5. **Persisted queries.** The server recognises the Apollo APQ extension (`PERSISTED_QUERY_NOT_FOUND`), but a hash registered with the full query was not found on the next request in our unauthenticated test [probe]. This saves little for a CLI anyway, because request bodies are small compared with responses. **Do not rely on it.**
6. **Use the bulk mutations:** `issueBatchUpdate` (≤50 UUIDs, same input applied to all) and `issueBatchCreate` (≤50, can create parents and sub-issues together) [schema].
7. **Cache slow-changing metadata** locally with a TTL (teams, workflow states, labels, users, viewer). This turns name-to-ID resolution into zero extra requests. Invalidate on a "not found" or validation error.
8. **Keep mutation return selections minimal**, e.g. `{ success issue { identifier url } }`.
9. **Compression:** whether the API serves gzip/br is [UNVERIFIED]. Check `content-encoding` when we start measuring.

---

## 7. Errors

**Format** [probe][S1]: a standard GraphQL `errors[]`, each with `message`, optional `locations` and `path`, and `extensions`. Examples from our probes:

```json
{"errors":[{"message":"Authentication required, not authenticated",
  "extensions":{"type":"authentication error","code":"AUTHENTICATION_ERROR","statusCode":401,
  "userError":true,"userPresentableMessage":"You need to authenticate to access this operation.",
  "meta":{},"http":{"status":401}}}]}
```
```json
{"errors":[{"message":"Cannot query field \"nope\" on type \"User\". Did you mean \"name\"?",
  "locations":[{"line":1,"column":12}],
  "extensions":{"http":{"status":400,"headers":{}},"code":"GRAPHQL_VALIDATION_FAILED","type":"graphql error","userError":true}}]}
```

- **HTTP status varies by error class.** We observed 401 for auth errors and 400 for validation errors, batching and CSRF blocks [probe]. Rate limiting returns 429 [S2]. Business-logic failures may come back as **HTTP 200 with `errors` and partial `data`**, so always inspect `errors` [S1].
- **Observed `extensions.code` values** [probe][S2]: `AUTHENTICATION_ERROR`, `GRAPHQL_VALIDATION_FAILED`, `BAD_REQUEST`, `PERSISTED_QUERY_NOT_FOUND`, `RATELIMITED`.
- **`extensions.type` values known to the SDK** [S13]: `feature not accessible`, `invalid input`, `ratelimited`, `network error`, `authentication error`, `forbidden`, `bootstrap error`, `unknown`, `internal error`, `other`, `user error`, `graphql error`, `lock timeout`, `usage limit exceeded`.
- **SDK fallback mapping by HTTP status** when no GraphQL error is present [S13]: 403 → Forbidden, 429 → Ratelimited, other 4xx → AuthenticationError, 500 → InternalError, other 5xx → NetworkError.
- The exact codes for "entity not found" (e.g. `issue(id:"XYZ-999")`) and for invalid-input mutation failures could not be captured without a token [UNVERIFIED]. The schema says the issue query "fails" in that case [schema].
- `userPresentableMessage` is a ready-made short message to show users. Our CLI should prefer it and fall back to `message`.

**Implication: a stable exit-code map.** For example: 0 ok, 2 usage, 3 auth (`AUTHENTICATION_ERROR` / `forbidden`), 4 not found, 5 invalid input / validation, 6 rate-limited (with `retryAfter` in the JSON error), 7 network/5xx. In `--json` mode, emit a structured error object such as `{code, type, message, requestId, retryAfter}`.

---

## 8. Implications for our CLI (summary)

1. **Build on raw GraphQL with a curated set of hand-written operations**, checked at build time against a pinned SDL with codegen for types. Never expose the full 1.6 MB schema to agents. An optional `linear api '<graphql>'` passthrough (similar to `gh api`) is a cheap escape hatch for power users and agents.
2. **Accept identifiers everywhere.** Accept `ENG-123`, UUIDs and full Linear URLs for issues, plus slugs or URLs for projects and documents. Infer the "current issue" from the git branch via `issueVcsBranchSearch`.
3. **Resolve names to IDs client-side with a cache.** This covers team-scoped `stateId`, labels across team and workspace scope, users and cycles. This is the biggest usability win over raw API use and over an MCP server that forces extra lookup turns.
4. **Be cost-aware by default.** Set explicit `first` everywhere, use small default field sets, enforce a per-operation complexity budget in CI, and log `X-Complexity` / remaining quota into benchmark output.
5. **Handle 429s predictably:** use `Retry-After`, a distinct exit code, and treat search's 30 requests/min as a first-class constraint.
6. **Watch:** a prototype on `graphql-transport-ws` subscriptions looks promising. Keep a polling fallback ordered by `updatedAt`.
7. **Inbox:** `inboxNotifications(unreadOnly: true)` with fragments on `IssueNotification` maps cleanly to `linear inbox`.
8. **Agent sessions:** only OAuth app-actor tokens can publish activities. If we expose agent-session commands, they need an OAuth app path rather than personal API keys.

---

## 9. Open questions

1. **Subscription auth:** what is the exact `connection_init` payload shape? Do subscriptions count against request or complexity limits? Are there connection limits or idle timeouts? Do API keys work, or only OAuth? (Needs an authenticated probe.)
2. **Rate-limit headers:** confirm the `X-Complexity` / `X-RateLimit-*` headers on authenticated responses and how accurate they are. Compare them with our computed estimates.
3. Which other endpoints have endpoint-specific limits besides the search family?
4. Does `team(id:)` accept a team key? Does `IssueFilter` support an `isMe` user comparator?
5. What are the exact error `code`/`type` values for not-found, forbidden (team-restricted key) and invalid-input cases?
6. Does the API return compressed responses (gzip/br)? This matters for latency benchmarks.
7. Are APQ hashes effective for authenticated requests? (Low priority.)
8. Will Linear publish a notice period for breaking changes? Today it is "plenty of time" [S5].
9. Default state on create: the docs say Triage and the changelog says the team default. Which is current behaviour? (Changelog 2026-03-12 vs the getting-started page.)

---

## Sources

- [S1] Linear Developers — GraphQL API, getting started: https://linear.app/developers/graphql (also https://linear.app/developers/graphql.md)
- [S2] Linear Developers — Rate limiting: https://linear.app/developers/rate-limiting
- [S3] Linear Developers — Pagination: https://linear.app/developers/pagination
- [S4] Linear Developers — Filtering: https://linear.app/developers/filtering
- [S5] Linear Developers — Deprecations: https://linear.app/developers/deprecations.md
- [S6] Linear Developers — Webhooks: https://linear.app/developers/webhooks
- [S7] Linear Developers — OAuth 2.0 authentication: https://linear.app/developers/oauth-2-0-authentication.md
- [S8] Linear Docs — API and Webhooks: https://linear.app/docs/api-and-webhooks
- [S9] Linear Changelog 2026-03-24 (subscriptions usable via API): https://linear.app/changelog/2026-03-24-introducing-linear-agent
- [S10] Linear Changelog (index; API items Aug–Dec 2026): https://linear.app/changelog.md and https://linear.app/changelog
- [S11] Linear Developers — SDK: Fetching & modifying data: https://linear.app/developers/sdk-fetching-and-modifying-data.md
- [S12] Linear GraphQL schema (SDL): https://github.com/linear/linear/blob/master/packages/sdk/src/schema.graphql (raw: https://raw.githubusercontent.com/linear/linear/master/packages/sdk/src/schema.graphql); commit history via https://api.github.com/repos/linear/linear/commits?path=packages/sdk/src/schema.graphql
- [S13] `@linear/sdk` error mapping source: https://github.com/linear/linear/blob/master/packages/sdk/src/error.ts ; SDK errors doc: https://linear.app/developers/sdk-errors.md ; package.json: https://github.com/linear/linear/blob/master/packages/sdk/package.json
- [S14] Apollo Studio — Linear-API public schema: https://studio.apollographql.com/public/Linear-API/schema/reference?variant=current
- [S15] Linear Developers — Agents, getting started: https://linear.app/developers/agents.md
- [S16] Linear Developers — Attachments: https://linear.app/developers/attachments.md
- [S17] Third-party (unreliable) mention of WebSocket subscriptions: https://www.resumelens.org/blog/linear/linear-graphql-api-deep-dive
- [S18] Linear Developers — SDK advanced usage (rawRequest, custom client): https://linear.app/developers/advanced-usage.md
- [S19] Linear Developers index / table of contents: https://linear.app/developers
- Note: the legacy https://developers.linear.app/docs/graphql still shows up in search results. We believe it has been replaced by the linear.app/developers pages above, but we did not check whether it redirects [UNVERIFIED].
