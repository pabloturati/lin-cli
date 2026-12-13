# 02 — Linear TypeScript SDK (`@linear/sdk`): build on it, or on raw GraphQL?

*Research date: 2026-12-12. SDK version examined: **104.2.0** (published 2026-12-09). The measurements below come from runs in a scratch directory. Method and caveats are given for each.*

## TL;DR

- **What it is.** `@linear/sdk` is Linear's official, MIT-licensed client. It is generated from the production GraphQL schema each week and has one runtime dependency. Since v96 (Sept 2026) it ships **ESM only**, and it requires Node `^20.19 || >=22.12`. It runs unmodified on Node 26, Bun 1.4.5 and Deno 2.9.9; we verified all three. [npm][npm], [PR #1285][pr1285]
- **The idiomatic SDK is the wrong shape for an agent CLI.** Relations are lazy getters, and each one sends its own HTTP request. No batching, no caching, no dataloader. "List my 50 issues with state, assignee and labels" written the way the docs show takes **152 HTTP requests** through the SDK. A hand-written query takes **1**.
  - Responses: **~362 KB vs ~16 KB** (22×).
  - Requests sent: **~110 KB vs 262 B**, because every request carries the full fragment text.
  - At a simulated 100 ms RTT: **15.9 s sequential (0.33 s with `Promise.all`) vs 0.11 s**.
  - Estimated complexity: **~21.8k vs ~0.7k points**.
- **Rate limit.** A personal API key gets 2,500 requests/hour [rate-limits][rl]. That allows only **~16 runs per hour** of the idiomatic SDK version, against ~2,500 runs of the single query.
- **Over-fetching even without relations.** `client.issues({first: 50})` fetches the full default `Issue` fragment of ~75 fields for every issue, including `description`. Mocked, that is **172 KB vs 16 KB**. Its estimated complexity, **~2.2k**, is three times that of our custom query, which *also* returns state, assignee and labels.
- **Startup cost is real but small, and partly avoidable.**
  - Importing the SDK adds **~33 ms on Node** and **~20 ms on Bun**.
  - In a `bun build --compile` binary, startup goes from 6.1 ms to 14.1 ms and the binary grows by **+1.1 MB** on a ~89 MB base.
  - `--bytecode` brings startup back to 6.7 ms, but costs +2.9 MB more.
- **The SDK tree-shakes well when used as a toolkit.** Importing only `LinearGraphQLClient` + `parseLinearError` bundles to **~19 KB**. All generated types (`LinearDocument.IssueFilter` etc.) can be imported with `import type`, at zero runtime cost.
- **Recommendation: hybrid, leaning raw.** Send our own hand-written, narrow GraphQL documents over `fetch`, typed with GraphQL Code Generator (`client-preset`, `documentMode: string`) against Linear's published `schema.graphql`. That is the same toolchain Linear uses to build the SDK. From the SDK, take **types** with `import type`, and optionally `@linear/sdk/webhooks` and `@linear/sdk/oauth` (DPoP). Do **not** use the `LinearClient` model layer on hot paths. We can also skip the SDK's error classes and copy the ~40 lines of error classification, so we control exit codes.

---

## 1. Package facts

| Item | Value | Source |
|---|---|---|
| Latest version | 104.2.0 (2026-12-09) | `npm view @linear/sdk` [npm] |
| First release | 0.0.1, 2019-01-26 | npm `time` field |
| License | MIT | npm, [repo][repo] |
| Runtime deps | `@graphql-typed-document-node/core ^3.2.0` (types only, 12 KB on disk) | npm |
| Module format | **ESM only** (`"type": "module"`, `.mjs`). CJS consumers can still `require()` it on Node ≥20.19/22.12, which support require(esm) | [PR #1285][pr1285] |
| Entry points | `.`, `./oauth` (DPoP helpers), `./webhooks` | package.json `exports` |
| Engines | `node: ^20.19.0 \|\| >=22.12.0` | package.json |
| Unpacked size | 8.87 MB (16 files). `dist/index.mjs` is 3.35 MB, `.d.mts` ~5.5 MB | npm `dist.unpackedSize`, local `ls` |
| Tarball | ~0.93 MB (halved by the ESM-only change) | [PR #1285][pr1285] |
| Provenance | npm SLSA provenance attestation present | npm `dist.attestations` |
| Repo activity | linear/linear: ~1.7k stars, last push 2026-12-10 | `gh api repos/linear/linear` |

**Release cadence.** About weekly, driven by automated schema-sync PRs ("chore(release): update schema and version packages"). Any breaking schema change bumps the **major** version, so major numbers move very fast:

| Year | Releases | Majors spanned |
|---|---|---|
| 2024 | 30 | v14 → v37 |
| 2025 | 52 | v38 → v68 |
| 2026 to date | 50 | v68 → v104 |

Sources: computed from npm `time` metadata, plus [CHANGELOG][changelog], which lists changes like `feat(schema): [dangerous] Input field ... was added`.

*Implication:* pinning the SDK means chasing majors. Most of them do not touch the fields we would use. If we depend only on types plus our own documents, schema drift shows up exactly where it matters: when our codegen fails validation.

**Recent notable changes.**

- **ESM-only** (v96, [PR #1285][pr1285]).
- **DPoP support**: an OAuth `dpopSigner` option, plus `createDPoPProof` and `createDPoPSigner` in `@linear/sdk/oauth`, implementing RFC 9449 sender-constrained tokens. Seen in `dist/oauth` and `dist/dpop-*.mjs`. *We did not find this in the public docs pages we fetched; unverified there.*
- **HTTPS enforced** for `apiUrl` unless it points at localhost (`validateApiUrl` in `client.ts`).
- **User-Agent fix** (2026-12-10, [PR #1355][pr1355]): the SDK now sends `@linear/sdk@<version>` and respects a caller-supplied `User-Agent`. The PR notes that Linear's own MCP server passes a custom User-Agent, which implies the **Linear MCP server is built on this SDK** *(inference from the PR text)*.

### Runtime compatibility (verified)

| Runtime | Result |
|---|---|
| Node 26.7.0 | Works. This is the primary target. |
| Bun 1.4.5 | Works, both `bun run` and `bun build --compile`. One aside: a 150-request `Promise.all` burst against our local Node mock server hit `ECONNRESET` under Bun. That looks like a mock/transport artifact, not an SDK problem *(unverified root cause)*. |
| Deno 2.9.9 | Works through npm compat (`deno run --allow-net --allow-env --allow-read`). The SDK reads `process.env` and imports `node:crypto`; webhooks use `createHmac` and `timingSafeEqual`. |
| Browser | Not relevant to us. Note that the main entry statically imports the webhooks chunk, which imports `crypto` (Node built-in). |

---

## 2. Architecture

Read from `dist/index.mjs` and the package source: [packages/sdk/src][sdksrc].

### 2.1 Generation pipeline

The SDK is generated in three steps:

1. **Schema.** `codegen.schema.yml` introspects `https://api.linear.app/graphql` and the public Apollo "Linear-Webhooks" graph. It writes `src/schema.graphql` (1.6 MB) and `schema.json` (5.5 MB). No auth header is configured, which suggests introspection works unauthenticated *(inference, not tested)*. [codegen.schema.yml][cgschema]
2. **Documents.** `@linear/codegen-doc` generates **one fragment per type that selects every scalar field**, plus `{ id }` for object relations. It produces `_generated_documents.graphql` (1.1 MB). [codegen.doc.yml][cgdoc]
3. **Code.** Stock GraphQL Code Generator plugins (`typescript`, `typescript-operations`, `typed-document-node` with `documentMode: string`, `pureMagicComment: true`) produce typed `TypedDocumentString`s. Then `@linear/codegen-sdk` emits model classes (`_generated_sdk.ts`, 2.3 MB). [codegen.sdk.yml][cgsdk]

Counts in the 104.2.0 bundle:

- 703 operation documents
- 357 `*Query` classes
- 346 `*Mutation` classes
- 1,047 classes extending `Request` in total

### 2.2 Model classes and lazy getters (the N+1 problem)

Every model, such as `Issue`, stores only the `id` of each relation (`_state`, `_assignee`, `_team`, …). Two access patterns trigger requests:

- **Getters fire a request each time they are read.** For example:

  ```js
  get state()    { return new WorkflowStateQuery(this._request).fetch(this._state.id); }
  get assignee() { return this._assignee?.id ? new UserQuery(this._request).fetch(this._assignee?.id) : void 0; }
  ```

  `UserQuery.fetch` is just `this._request(UserDocument.toString(), { id })`. The bundle contains no dataloader and no cache: `grep -ci dataloader` returns 0. Reading `issue.assignee` twice sends two requests.
- **Connection relations are methods.** `issue.labels()`, `issue.comments()`, `issue.children()` and so on each run a separate query.
- **Cheap ID accessors exist.** `issue.assigneeId`, `issue.stateId` and `issue.teamId` return the stored ID without a request.

The official docs show exactly this chained style (`await myFirstIssue.comments()`, `await comment.user`). They do not mention that each step is a network round trip. [sdk-fetching][sdkfetch]

### 2.3 Default fragments: heavy over-fetching

The generated `Issue` fragment selects about 75 fields, including:

- the full `description` (markdown)
- `reactions { ...Reaction }`
- `sharedAccess { ...IssueSharedAccess { sharedWithUsers { ...User (≈37 fields) } } }`
- `syncedWith { ...ExternalEntityInfo }` with GitHub/Jira/Slack metadata
- every SLA timestamp and every sort order

The `IssuesDocument` query text alone is **3,625 bytes** and is sent in full on every call. You cannot choose the fields per call through the model API.

### 2.4 Escape hatches

- **`client.client`** is a `LinearGraphQLClient`, a fork of `graphql-request` with no external dependency. It offers:
  - **`rawRequest(query, vars)`**, which returns `{ data, headers, status }`. Rate-limit headers are therefore available on success too.
  - **`request(document, vars)`**, which accepts a string, a `TypedDocumentString`, or a `DocumentNode`. A `DocumentNode` is printed with a bundled copy of the graphql@15 printer.

  The docs cover `rawRequest` and setting headers. [advanced-usage][adv]
- **Custom transport.** You can extend `LinearSdk` with your own request function and reuse `parseLinearError`. [advanced-usage][adv]
- **Constructor options.** Extra `RequestInit` options (headers, etc.) can be passed to the `LinearClient` constructor. Internally it builds its own `fetch` wrapper that injects `Authorization`.

### 2.5 Pagination helpers

- `Connection.fetchNext()` and `fetchPrevious()` append or prepend nodes in place, following Relay `pageInfo`.
- `Request.paginate(fn, args)` loops `first: 50, after: endCursor` until `hasNextPage` is false, and returns all nodes. Each page re-sends the heavy fragment.
- The default page size is the API's own (50). [sdk-fetching][sdkfetch], source lines `Request.paginate` and `Connection.fetchNext`

### 2.6 Errors

`parseLinearError` maps the first GraphQL error's `extensions.type` to a subclass of `LinearError`. If there is no GraphQL error, it falls back to the HTTP status:

| Status | Error type |
|---|---|
| 403 | Forbidden |
| 429 | Ratelimited |
| other 4xx | AuthenticationError |
| 500 | InternalError |
| other 5xx | NetworkError |
| anything else | Unknown |

The full type list is: `FeatureNotAccessible`, `InvalidInput`, `Ratelimited`, `NetworkError`, `AuthenticationError`, `Forbidden`, `BootstrapError`, `Unknown`, `InternalError`, `Other`, `UserError`, `GraphqlError`, `LockTimeout`, `UsageLimitExceeded`.

What a `LinearError` carries:

- `type`, `errors[]` (each with `message`, `type`, `userError`, `path`), `query`, `variables`, `status`, `data`, `raw`. [sdk-errors][errs]
- **`RatelimitedLinearError`** also parses `retry-after` and the `x-ratelimit-{requests,complexity}-{limit,remaining,reset}` headers into fields. *(Source only; the errors page does not mention rate limits.)*

**Gotcha (observed):** a transport failure such as `ECONNRESET` or DNS failure surfaces as a `LinearError` of type **`Unknown`** with `status: undefined`, not as `NetworkError`. `NetworkError` is only used for 5xx. An agent-first CLI that wants stable exit codes (network vs auth vs rate-limit vs user input) has to do its own classification anyway.

### 2.7 Authentication options

`new LinearClient({ apiKey })` or `new LinearClient({ accessToken })`:

- An API key is sent as the raw `Authorization` value.
- An OAuth token gets a `Bearer ` prefix if it does not already have one.

`{ accessToken, dpopSigner }` enables DPoP. That combination requires an OAuth token and rejects API keys. [sdk docs][sdkdocs], `client.ts`

### 2.8 Webhooks

`LinearWebhookClient`, from `@linear/sdk/webhooks` (`LinearWebhooks` is a deprecated alias):

- **Verification**: HMAC-SHA256 of the raw body, compared with `timingSafeEqual` against the `linear-signature` header.
- **Replay protection**: rejects a `webhookTimestamp` in the *signed body* that is more than 60 s old.
- **Body limit**: maximum 5 MB.
- **`createHandler()`**: supports both Fetch-style `(Request) => Response` and Node `(req, res)` handlers.

Bundled alone, it is **3 KB minified**. This is the most reusable piece of the SDK if we ever add a `listen`/webhook-tail command.

---

## 3. Measurements

**Environment:** Apple M4, 24 GB RAM, macOS (Darwin 27.0), Node 26.7.0, Bun 1.4.5, Deno 2.9.9, `@linear/sdk@104.2.0`.

Everything was installed with `npm i --ignore-scripts` into a scratch directory. The Bun and Deno binaries came from their npm optional-dependency packages. Scripts are kept at `/private/tmp/claude-501/s/487412037483/scratchpad/sdk/bench/` and are not part of the repo.

### 3.1 Requests and payload: "list my issues with state, assignee, labels"

**Method.**

- **Mock server.** A local GraphQL server built from Linear's published `schema.graphql` with `@graphql-tools/mock`. It counts requests and request/response bytes.
- **Mock data.** 50 issues and 3 labels per issue. Every `String` is `"Lorem ipsum dolor sit"`; reactions and shared-users lists are empty, which is generous to the SDK.
- **Custom query.** `viewer.assignedIssues(first: 50) { nodes { identifier title priority state{name type} assignee{name} labels{nodes{name}} } pageInfo{...} }`.

| Scenario | HTTP requests | Request bytes | Response bytes | Wall time, 0 ms RTT | Wall time, 100 ms simulated RTT |
|---|---|---|---|---|---|
| SDK idiomatic, sequential (`viewer` → `assignedIssues` → per issue `await state`, `await assignee`, `labels()`) | **152** | 109,773 | 362,083 | 168 ms | **15,895 ms** |
| SDK, per-issue relations in `Promise.all` | 151 | 109,158 | 360,962 | 112 ms | 329 ms |
| SDK `client.issues({first:50})`, no relations | 1 | 3,915 | 172,416 | 42 ms | 144 ms |
| Custom query via `client.client.rawRequest` | **1** | **262** | **16,219** | 6 ms | 109 ms |
| Custom query via plain `fetch` (no SDK) | 1 | 262 | 16,219 | 1 ms | 105 ms |

Caveats:

- **Response sizes are mock-derived.** Real payloads will be larger in both cases, especially for the SDK: it always pulls `description`, which can be kilobytes per issue. **Ratios are indicative, not exact.**
- **RTT to `api.linear.app` was not measured** (no API key used). 100 ms is an assumption.
- **The parallel variant sends 150 concurrent requests per command.** In practice that risks throttling *(unverified)* and uses rate-limit budget just as fast.

### 3.2 Estimated query complexity

**Method.** We implemented Linear's documented formula: 0.1 per scalar property, 1 per object, and connection nodes multiplied by `first` (default 50), rounded up [rate-limits][rl]. The estimator reproduces the doc's three worked examples exactly (2, 66, 14). It is still an estimate: the server reports the real value in `X-Complexity`.

| Query | Est. complexity |
|---|---|
| SDK `IssuesDocument` (first 50, default fragment) | 2,167 |
| SDK `WorkflowStateDocument` / `UserDocument` (one each) | 5 / 5 |
| SDK `Issue_LabelsDocument` (labels for one issue, default first 50) | 383 |
| **SDK idiomatic total** (1 × issues + 50 × (state + user + labels)) | **~21,800** |
| Custom query, `labels` unbounded (default 50) | 2,933 |
| **Custom query, `labels(first: 10)`** | **733** |

How many runs per hour each approach allows with a personal API key (2,500 requests/hour, 3M complexity/hour; Business 2×, Enterprise 5×) [rate-limits][rl]:

| Approach | Binding limit | Runs per hour |
|---|---|---|
| Idiomatic SDK | request count | **~16** |
| Custom query | request count | **~2,500** |

Lesson for our own queries: **always bound nested connections** (`labels(first: 10)`). An unbounded nested connection quadruples complexity.

### 3.3 Import / startup cost

**Method.** Median of 25 process launches (`subprocess`, `perf_counter`) after 3 warm-ups. Each script either does nothing, or imports the SDK and constructs a `LinearClient`. "In-process" means `performance.now()` around `await import()`, median of 15.

| Runtime | Empty script | Import SDK + new client | Delta | In-process import |
|---|---|---|---|---|
| Node 26.7 | 32.7 ms | 65.8 ms | **+33 ms** | 32.8 ms |
| Bun 1.4.5 | 6.0 ms | 25.6 ms | **+20 ms** | 18.4 ms |
| Deno 2.9.9 | 9.2 ms | 29.4 ms | +20 ms | — |

### 3.4 Bundle and single-binary size (`bun build --compile --minify`, darwin-arm64)

| Artifact | Size | Startup (median of 30) |
|---|---|---|
| Plain-`fetch` app, minified JS | 337 B | — |
| SDK app (`LinearClient`), minified JS | 1,098,560 B (104,528 B gzip). esbuild gives the same: 1,097,866 B | — |
| Partial import (`LinearGraphQLClient` + `parseLinearError`) | **~19 KB** (bun and esbuild). Tree-shakes because documents are `/* @__PURE__ */` | — |
| Webhooks entry only | 3 KB | — |
| Compiled binary, plain fetch | 89,160,066 B | **6.1 ms** |
| Compiled binary, SDK | 90,266,370 B (**+1.1 MB**) | **14.1 ms** |
| Compiled binary, SDK + `--bytecode` | 93,122,946 B (+4.0 MB vs fetch) | 6.7 ms |
| Compiled binary, plain fetch + `--bytecode` | 89,160,066 B | 5.6 ms |

The ~89 MB floor is the Bun runtime itself. See the runtime research doc for alternatives. Importing `LinearClient` defeats tree-shaking, because the `LinearSdk` class references all 703 documents.

**Type-checking.** `tsc --strict --noEmit` on a file that does `import type { LinearDocument }` and uses `IssueFilter` and `IssuesQueryVariables` passes in ~1.1 s wall time, even without `skipLibCheck`. Note that the `.d.mts` files total ~5.5 MB.

---

## 4. Other official packages in linear/linear

| Package | Published? | What it is | Useful to us? |
|---|---|---|---|
| `@linear/sdk` | yes, npm | This SDK | Types, webhooks, DPoP helpers |
| `@linear/import` 4.0.12 | yes, npm (bin `linear-import`) | Interactive importer from Jira, GitHub, Asana, Shortcut, Trello CSV, etc. Built on the SDK. Depends on `inquirer`, `chalk` 4, `ora`, `node-fetch` 2, `lodash` | No. An example of an interactive human CLI, the opposite of our agent-first design |
| `@linear/codegen-doc` 3.3.5 | **no** (private, 404 on npm) | GraphQL Codegen plugin that generates "every field" fragments and documents from the schema | Not directly. Its output is the over-fetching we want to avoid |
| `@linear/codegen-sdk` 4.0.6 | **no** (private) | Codegen plugin that emits the model classes | No |
| `@linear/codegen-test` 2.2.6 | **no** (private) | Generates vitest tests for the client | No |

Sources: `packages/*/package.json` via `gh api`, `npm view`.

**Typed custom queries.** The schema is *not* shipped in the npm package (`files` = `dist`, `oauth`, `webhooks`, `README.md`). Options:

1. **GraphQL Code Generator** with `client-preset` or `typed-document-node` and `documentMode: string`, pointed at `https://raw.githubusercontent.com/linear/linear/master/packages/sdk/src/schema.graphql` (or a vendored copy, or live introspection). This is the exact toolchain Linear uses, and it gives `TypedDocumentString` objects that `fetch` can send as-is and that work with `LinearGraphQLClient.request`. Build-time only, zero runtime cost. [codegen.sdk.yml][cgsdk]
2. **gql.tada**: inferred types from an introspection file, no codegen step. *Not evaluated here; unverified with Linear's 1.6 MB schema, where TS performance could be a concern.*
3. **Reuse SDK types** with `import type { LinearDocument }` for input types (`IssueFilter`, `IssueCreateInput`, enums). This works today (verified). The SDK's *operation* result types (`IssuesQuery`) describe its own fat fragments, so they do not fit our custom selections.

---

## 5. Implications and recommendation

| Criterion | SDK model layer (`LinearClient`) | Raw GraphQL (`fetch` + codegen'd typed documents) | Hybrid (raw for data, SDK for types/webhooks/DPoP) |
|---|---|---|---|
| Requests per command | 1 + N×relations (N+1) | 1 (designed per command) | 1 |
| Payload / tokens | Fat default fragments, ~10–20× | Exactly the fields we print | Same as raw |
| Complexity budget | Poor (~30× in our scenario) | Minimal, tunable | Same as raw |
| Startup / binary | +20–33 ms import, +1.1 MB binary | ~0 | +0 (`import type`) to ~19 KB (`LinearGraphQLClient`) to 3 KB (webhooks) |
| Type safety | Excellent, zero effort | Excellent once codegen is set up | Excellent |
| Schema drift | Weekly majors, must bump to get new fields | Regenerate when we choose; validation fails loudly on removed fields | Same as raw |
| Error / exit-code control | Opinionated classes; transport errors become `Unknown` | Full control | Full control (optionally reuse `RatelimitedLinearError` header parsing) |
| Effort | Lowest | Moderate (one query per command, codegen config) | Moderate |
| "Impress Linear" story | Neutral: what every community CLI does | Shows we understand their API, complexity model and rate limits | Best: uses Linear's own toolchain, explains why the model layer is not used on hot paths |

**Recommendation: hybrid, raw-first.**

1. **Transport.** A tiny `fetch` wrapper (~50 lines) with:
   - auth header (API key or `Bearer`);
   - `User-Agent: linear-agent-cli/<ver>`;
   - timeout via `AbortSignal.timeout`;
   - retry on 429 using `Retry-After`;
   - parsing of `X-Complexity` and the rate-limit headers, exposed under `--verbose` or in `--json` meta, which is a nice benchmark hook;
   - our own error classification into stable exit codes.
2. **Documents.** One hand-written, minimal document per command in `.graphql` files, compiled with GraphQL Code Generator (`documentMode: string`) against a pinned, vendored `schema.graphql`. Add a CI job that re-validates our documents against the latest upstream schema to catch drift.
3. **Field selection.** `--fields` / `--json` field selection can build the selection set dynamically from an allowlist, so agents only pay for the fields they ask for. This is something the SDK model layer cannot do.
4. **Bound every nested connection.** Choose `first` values with the complexity formula in mind.
5. **Take from the SDK only:**
   - `import type { LinearDocument }` for inputs, filters and enums (or generate these ourselves to avoid a 5.5 MB `.d.mts` dependency);
   - `@linear/sdk/webhooks` if we build a webhook or `watch` feature;
   - `@linear/sdk/oauth` if we adopt DPoP-bound OAuth tokens.
6. **Benchmark the SDK as a baseline.** Use the idiomatic SDK as an extra row in our benchmark suite. It quantifies the "N+1 / over-fetch" story for the article, and it is likely close to what Linear's MCP server does internally *(unverified)*.

---

## 6. Open questions

1. **Real-world numbers.**
   - What is the actual RTT to `api.linear.app` from a typical dev machine?
   - What are real response sizes and `X-Complexity` values for the SDK vs custom queries?
   - Next step: re-run `bench/scenarios.mjs` against the real API with a test-workspace key.
2. **Does Linear's API throttle bursts** like 150 concurrent requests, beyond the hourly limits?
3. **Is unauthenticated introspection of `api.linear.app/graphql` officially supported?** Codegen config suggests yes. If so, should we introspect at build time or vendor the schema? Vendoring is reproducible.
4. **gql.tada vs GraphQL Code Generator**: TS server performance on a 1.6 MB schema. Worth a spike.
5. **Does the Linear MCP server really use `LinearClient` model getters**, or its own documents? This affects how we frame benchmark comparisons. Only indirect evidence so far ([PR #1355][pr1355]).
6. **DPoP.** Is it available to all OAuth apps, and is it worth it for a CLI that stores tokens in the keychain? Belongs in the auth research doc.
7. **Persisted queries / APQ.** Does Linear support them? They would shrink request bytes further. *Not investigated.*

---

## Sources

- [npm]: https://www.npmjs.com/package/@linear/sdk (and `npm view @linear/sdk --json`, run 2026-12-12)
- [repo]: https://github.com/linear/linear
- [sdksrc]: https://github.com/linear/linear/tree/master/packages/sdk/src
- [changelog]: https://github.com/linear/linear/blob/master/packages/sdk/CHANGELOG.md
- [cgschema]: https://github.com/linear/linear/blob/master/packages/sdk/codegen.schema.yml
- [cgdoc]: https://github.com/linear/linear/blob/master/packages/sdk/codegen.doc.yml
- [cgsdk]: https://github.com/linear/linear/blob/master/packages/sdk/codegen.sdk.yml
- [pr1285]: https://github.com/linear/linear/pull/1285 (feat(sdk)!: publish as ESM-only)
- [pr1355]: https://github.com/linear/linear/pull/1355 (User-Agent fix; mentions Linear MCP)
- [sdkdocs]: https://linear.app/developers/sdk
- [sdkfetch]: https://linear.app/developers/sdk-fetching-and-modifying-data
- [adv]: https://linear.app/developers/advanced-usage
- [errs]: https://linear.app/developers/sdk-errors
- [rl]: https://linear.app/developers/rate-limiting
- Webhook signing reference (linked from SDK source): https://linear.app/developers/webhooks#securing-webhooks
- Local inspection: `node_modules/@linear/sdk/dist/index.mjs`, `webhooks-*.mjs`, `dpop-*.mjs` (v104.2.0); benchmark scripts at `/private/tmp/claude-501/s/487412037483/scratchpad/sdk/bench/`

[npm]: https://www.npmjs.com/package/@linear/sdk
[repo]: https://github.com/linear/linear
[sdksrc]: https://github.com/linear/linear/tree/master/packages/sdk/src
[changelog]: https://github.com/linear/linear/blob/master/packages/sdk/CHANGELOG.md
[cgschema]: https://github.com/linear/linear/blob/master/packages/sdk/codegen.schema.yml
[cgdoc]: https://github.com/linear/linear/blob/master/packages/sdk/codegen.doc.yml
[cgsdk]: https://github.com/linear/linear/blob/master/packages/sdk/codegen.sdk.yml
[pr1285]: https://github.com/linear/linear/pull/1285
[pr1355]: https://github.com/linear/linear/pull/1355
[sdkdocs]: https://linear.app/developers/sdk
[sdkfetch]: https://linear.app/developers/sdk-fetching-and-modifying-data
[adv]: https://linear.app/developers/advanced-usage
[errs]: https://linear.app/developers/sdk-errors
[rl]: https://linear.app/developers/rate-limiting
