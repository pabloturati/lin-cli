# 05 — Linear's official MCP server (benchmark baseline)

Research date: 2026-12-12. Status: research phase. Every claim has a source in brackets, and the full list is under Sources at the end. **[UNVERIFIED]** marks claims we could not confirm from a primary source. **[MEASURED]** marks probes we ran ourselves against `mcp.linear.app` on 2026-12-12, without credentials.

---

## TL;DR

- **Endpoint and transport.** The server is hosted at `https://mcp.linear.app/mcp` and uses Streamable HTTP. A read-only variant is at `https://mcp.linear.app/mcp/readonly`. The old `/sse` endpoint is deprecated in the docs and **already returns 404** [MEASURED][S1][S2].
- **Auth.**
  - Interactive clients use OAuth 2.1 with PKCE (S256) and dynamic client registration at `/register`. The server also advertises Client ID Metadata Documents (CIMD) and an enterprise `jwt-bearer` / ID-JAG grant for Okta [MEASURED][S1].
  - Non-interactive clients can send an **OAuth token or a Linear personal API key** as `Authorization: Bearer <token>` [S1]. A benchmark harness can therefore use one API key for both our CLI and the MCP server.
  - Scopes are `read` and `write`, and access can be limited to selected teams [S1][S3].
- **Tool count has grown about 3.4× in 13 months.**
  - Nov 2025: 23 tools [S5].
  - Early 2026: 42 tools [S6].
  - May 2026: 47 tools [S8].
  - **Oct 2026: 78 tools**, according to Composio's mirror of the server (version `20261018_00`) [S4].
  - Linear publishes no official tool reference.
- **Schema token cost.**
  - Our reconstruction of the 78 tool definitions from Composio's docs comes to **~73 K characters, roughly 18 K tokens at 4 chars/token**. That is a lower bound, because nested schemas, item types and annotations are lost in their tables.
  - Earlier measurements: 17.3 K tokens for 23 tools via Claude Code `/context` [S5], and ~12.8 K tokens (51 K chars) for 42 tools [S6].
  - **Plausible current range: 18–30 K tokens when loaded upfront [UNVERIFIED until we run `tools/list`].**
  - The read-only endpoint would expose about 40 read tools, roughly 30 K characters (~7.5 K tokens) by our reconstruction.
- **Response format.**
  - Tools return **minified JSON as a single `text` content block**. They do not use MCP `structuredContent`, and they do not return markdown [S5][S9].
  - `get_issue` returned about 1.0 K characters (~250–300 tokens) for a short issue [S9].
  - `list_issues` returns up to 50 items by default (maximum 250). It now accepts a **`fields` parameter for field selection** [S4], which matters a lot for a fair comparison.
- **Clients now hide most of this cost.**
  - **Claude Code defers MCP tool definitions by default.** It loads only tool names and server instructions until the model searches for a tool. `ENABLE_TOOL_SEARCH=false` forces upfront loading [S10].
  - **Codex** reportedly made MCP tool search the default in June 2026 [S13, UNVERIFIED].
  - **Cursor** syncs MCP tool descriptions to files, a feature it calls "dynamic context discovery". It reports a 46.9% token reduction in runs that called MCP tools [S12].
  - **A benchmark that only compares "MCP with all schemas loaded" against our CLI would be a strawman.**
- **Public CLI-vs-MCP numbers mostly favour the CLI on tokens.**
  - Examples: GitHub tasks at 1,421 vs 59,417 input tokens [S14]; Scalekit's GitHub study at 10–32× and 100% vs 72% reliability [S16].
  - The only Linear-specific figure is Quandri's "~65×" claim, which has no published methodology [S6].
  - The most rigorous study (Scale Labs, 50 tasks) found **frontier models perform about the same over MCP and CLI**. In that study the CLI took 2–3× more turns and was 20–40% slower [S17].

---

## 1. Transport

| Item | Value | Source |
|---|---|---|
| Primary endpoint | `https://mcp.linear.app/mcp` (Streamable HTTP, read-write) | [S1] |
| Read-only endpoint | `https://mcp.linear.app/mcp/readonly`, which exposes only read tools. Its own protected-resource metadata is at `/.well-known/oauth-protected-resource/mcp/readonly` | [S1], [MEASURED] |
| SSE | `https://mcp.linear.app/sse` is deprecated. The Feb 2026 changelog says SSE errors would phase in over about 2 months. **It returns `404 Not Found` today** | [S2], [MEASURED] |
| Root | `GET https://mcp.linear.app/` returns a 302 redirect to `https://linear.app/docs/mcp` | [MEASURED] |
| Server instructions | Since Nov 2026 the server sends "default instructions on how to use its tools effectively" in the `initialize` result | [S3] |
| MCP registry | The read-only endpoint is listed in the official MCP registry (Nov 2026) | [S3] |

Background: the MCP spec replaced the HTTP+SSE transport with Streamable HTTP in revision 2025-03-26. Streamable HTTP uses a single endpoint that accepts POSTed JSON-RPC and may answer with `application/json` or `text/event-stream`, and it can issue an `Mcp-Session-Id` header [S18].

## 2. Authentication

### What the server advertises [MEASURED]

An unauthenticated `POST /mcp` returns:

```
HTTP/2 401
www-authenticate: Bearer realm="OAuth", resource_metadata="https://mcp.linear.app/.well-known/oauth-protected-resource/mcp", scope="read write"
```

An invalid bearer token returns `401` with `error="invalid_token"` and the body `{"error":"invalid_token","error_description":"Invalid access token"}`. The docs say this response does not distinguish an expired token from a revoked one [S1].

`/.well-known/oauth-authorization-server` contains:

- `authorization_endpoint`: `/authorize`
- `token_endpoint` and `revocation_endpoint`: `/token`
- `registration_endpoint`: `/register`. This is **open dynamic client registration (RFC 7591)**. A `POST {}` returns `invalid_client_metadata: redirect_uris is required`.
- `scopes_supported`: `read`, `write`, `openid`, `email`
- `grant_types_supported`: `authorization_code`, `refresh_token`, and `urn:ietf:params:oauth:grant-type:jwt-bearer` (the ID-JAG profile used for Okta enterprise-managed auth [S3])
- `code_challenge_methods_supported`: `S256`
- `token_endpoint_auth_methods_supported`: `none`, `client_secret_basic`, `client_secret_post`
- `client_id_metadata_document_supported: true` (CIMD, from the 2025-11-25 spec revision [S18])
- `authorization_response_iss_parameter_supported: true`

### Documented options [S1]

- **OAuth 2.1 with dynamic client registration** is the interactive default. Refresh tokens have a 25-day refresh window.
- **Direct bearer token.** "An OAuth access token or Linear API key can be sent in an `Authorization: Bearer <token>` header." Linear suggests this for app users, restricted read-only keys, and existing OAuth apps.
- **Read-only access** can be had four ways:
  1. Pick read-only on the consent screen.
  2. Use the `/mcp/readonly` endpoint.
  3. Request only the `read` scope.
  4. Use an API key that has only the Read permission.
- **Team scoping.** Access can be limited to selected teams, shipped 2026-12-03 [S3]. This restricts team data only, not workspace-level data.
- **Multiple workspaces.** Each sign-in is tied to one workspace. With `mcp-remote` you need a separate `MCP_REMOTE_CONFIG_DIR` per workspace.
- **Enterprise.** Okta enterprise-managed auth shipped Aug 2026 [S3]. Claude Team/Enterprise "auto-connect" is in beta [S1].

### Rate limits

The MCP docs list **no MCP-specific rate limits** [S1]. The server presumably uses the GraphQL API behind the scenes, so the API limits likely apply [UNVERIFIED]. Those limits are [S11]:

- API key: 2,500 requests/hour and 3,000,000 complexity points/hour.
- OAuth: 5,000 requests/hour and 2,000,000 points/hour, per user or app user.
- Maximum 10,000 points per single query.

One MCP tool call may issue several GraphQL requests [UNVERIFIED].

## 3. How clients connect

| Client | Command or config | Source |
|---|---|---|
| Claude Code | `claude mcp add --transport http linear-server https://mcp.linear.app/mcp`, then `/mcp` to authenticate | [S1] |
| Claude Code (API key, non-interactive) | `claude mcp add --transport http linear-server https://mcp.linear.app/mcp --header "Authorization: Bearer $LINEAR_API_KEY"`. The header form is from Claude Code docs [S10] and bearer API keys are from Linear docs [S1]. We have not tested the combination | [S1][S10] |
| Codex | `codex mcp add linear --url https://mcp.linear.app/mcp`. Older setups may need `[features] experimental_use_rmcp_client = true`. Alternatively add `[mcp_servers.linear] url = ...` and run `codex mcp login linear` | [S1] |
| Cursor | One-click deeplink, or search the MCP tools page | [S1] |
| VS Code, Windsurf, Zed, others | stdio bridge: `npx -y mcp-remote https://mcp.linear.app/mcp`. If you hit auth errors, `rm -rf ~/.mcp-auth` | [S1] |
| Claude.ai / Desktop | Connectors directory | [S1] |

The tool names Claude Code shows to the model are prefixed with the server's configured name, for example `mcp__linear-server__get_issue` or `mcp__claude_ai_Linear__get_issue` [S8][S9].

## 4. Tool list

### 4.1 Evolution

| Date | Count | Notable changes | Source |
|---|---|---|---|
| Nov 2025 | 23 | `create_issue` and `update_issue` were separate tools; `search_documentation` existed | [S5] |
| Feb 2026 | n/a | Added initiatives, initiative updates, milestones, project updates, project labels, and image loading. "Improved tool documentation reducing token usage." Broad loading of resources by URL | [S2] |
| ~Feb 26, 2026 | n/a | `create_issue` and `update_issue` merged into `save_issue`. Same "save_*" pattern for comments, projects and others | [S19, third-party] |
| early 2026 | 42 | Size measured | [S6] |
| May 2026 | 47 | Adds `get_diff`, `list_diffs`, `get_diff_threads` (Linear diffs/code review), customers, two-step attachment upload, `save_document` | [S8] (Claude Code 2.1.142 init message in a Braintrust test cassette) |
| Sep–Nov 2026 | n/a | `list_teams`/`get_team` report `visibility` and `retiredAt`. `list_issues` gets a `completedAt` filter. `list_customer_needs` added. Default server instructions added | [S3] |
| Oct 18, 2026 | **78** | Adds releases and release notes, templates, notifications, agent skills, workspace, label retire/restore, diff review/merge, and issue sharing | [S4] |

Third-party listings disagree. Speakeasy, cited by Corsair (Nov 2026), says 31 tools [S19]. Remote-MCP lists 21 tools with outdated names [S20]. **The only authoritative answer is a live `tools/list` (§4.4).**

### 4.2 Tool names (Composio mirror, version `20261018_00`, 78 tools) [S4]

Composio exposes Linear's own hosted server through dynamic client registration. Its auth is listed as "DCR_OAUTH", and its descriptions match the real ones we saw in transcripts. We take these as Linear's actual definitions, re-rendered as tables [S4].

- **Issues:** `list_issues`, `get_issue`, `save_issue`, `share_issue`, `unshare_issue`, `list_issue_statuses`, `get_issue_status`, `extract_images`
- **Comments:** `list_comments`, `save_comment`, `delete_comment`
- **Labels:** `list_issue_labels`, `create_issue_label`, `save_issue_label`, `retire_issue_label`, `restore_issue_label`, `list_project_labels`, `save_project_label`, `retire_project_label`, `restore_project_label`, `list_initiative_labels`, `create_initiative_label`, `save_initiative_label`, `retire_initiative_label`, `restore_initiative_label`
- **Projects, milestones and updates:** `list_projects`, `get_project`, `save_project`, `list_milestones`, `get_milestone`, `save_milestone`, `get_status_updates`, `save_status_update`, `delete_status_update`
- **Initiatives:** `list_initiatives`, `get_initiative`, `save_initiative`
- **Teams, users and workspace:** `list_teams`, `get_team`, `list_users`, `get_user`, `get_workspace`
- **Cycles:** `list_cycles`
- **Documents:** `list_documents`, `get_document`, `save_document`
- **Attachments:** `get_attachment`, `prepare_attachment_upload`, `create_attachment_from_upload`, `create_attachment` (deprecated base64 fallback), `delete_attachment`
- **Customers:** `list_customers`, `save_customer`, `delete_customer`, `save_customer_need`, `delete_customer_need`
- **Diffs (code review):** `list_diffs`, `get_diff`, `get_diff_threads`, `save_diff_comment`, `delete_diff_comment`, `resolve_diff_thread`, `submit_diff_review`, `merge_diff`
- **Releases:** `list_releases`, `get_release`, `save_release`, `list_release_pipelines`, `list_release_notes`, `get_release_note`, `save_release_note`
- **Templates:** `list_templates`, `get_template`
- **Notifications:** `get_notifications`, `mark_notification`
- **Agent skills:** `list_agent_skills`, `get_agent_skill`
- **Docs:** `search_documentation`

The list has **no issue-delete tool** [S4][S19]. `list_customer_needs`, which the changelog announced in Oct 2026 [S3], is missing from the 20261018 snapshot. That gap suggests the list changes often, and it is one more reason to snapshot `tools/list` on the day we run the benchmark.

### 4.3 Key schemas, verbatim from [S4], abridged

**`list_issues`**: "List issues in the user's Linear workspace, including active Triage Intelligence suggestions for issues in triage. For my issues, use "me" as the assignee. Use "null" for no assignee." All 18 parameters are optional:

- Filters: `team`, `cycle`, `label`, `state`, `project`, `release`, `assignee` (ID, name, email or `"me"`), `delegate`, `parentId`, `priority` (0–4)
- Search: `query` (searches the title and description)
- Date filters: `createdAt` and `updatedAt`, as ISO-8601 dates or durations such as `-P1D`
- Paging and sorting: `limit` (default 50, maximum 250), `cursor`, `orderBy` (`createdAt` | `updatedAt`)
- Output: `includeArchived`, and **`fields` (array): "Fields to include in each result. `id` is always included. Omit or pass an empty array for the default response."**

Most filters take a name or an ID, so the model does not have to look up UUIDs first. Fiberplane praised this flat design [S5].

**`get_issue`**: "Retrieve detailed information about an issue by ID, including attachments, git branch name, and active Triage Intelligence suggestions…" It takes `id` (required; UUID or identifier such as `LIN-123`), plus `includeReleases`, `includeRelations` and `includeCustomerNeeds`.

**`save_issue`** has 32 parameters and is the largest tool. "If `id` is provided, updates … otherwise creates. When creating, `team` is required, and `title` is required unless `template` is set." Its parameters include:

- Core fields: `title`, `description` (markdown), `state`, `assignee`, `priority`, `labels`, `project`, `cycle`, `milestone`, `estimate`, `dueDate`, `template`, `delegate`, SLA fields
- Incremental edits: `addLabels`, `removeLabels`, and **`patch`**, which applies partial, anchor-based edits atomically to the description
- Relations: `blocks`, `blockedBy`, `relatedTo`, `duplicateOf`, each with matching `remove*` options
- Releases: `addReleases`, `setReleases`, `removeReleases`
- Links: `links`

Priority uses this mapping: "0=None, 1=Urgent, 2=High, 3=Medium, 4=Low" [S4][S5].

### 4.4 How to fetch the real `tools/list` ourselves

Linear docs say a personal API key works as a bearer token [S1]. Steps 1–3 below follow the Streamable HTTP lifecycle in the MCP spec [S18]. The server may reply as JSON or as SSE, so strip `data:` lines when needed.

```bash
export LINEAR_API_KEY=lin_api_...          # Settings → Security & access → API keys
EP=https://mcp.linear.app/mcp              # or .../mcp/readonly
H=(-H "Authorization: Bearer $LINEAR_API_KEY" -H 'Content-Type: application/json' \
   -H 'Accept: application/json, text/event-stream')

# 1) initialize — capture the Mcp-Session-Id response header (if issued) and server instructions
curl -sS -D headers.txt "${H[@]}" "$EP" -d '{"jsonrpc":"2.0","id":1,"method":"initialize",
  "params":{"protocolVersion":"2025-06-18","capabilities":{},
  "clientInfo":{"name":"bench","version":"0.1"}}}' > init.raw
SID=$(grep -i '^mcp-session-id:' headers.txt | awk '{print $2}' | tr -d '\r')
S=(); [ -n "$SID" ] && S=(-H "Mcp-Session-Id: $SID" -H 'MCP-Protocol-Version: 2025-06-18')

# 2) initialized notification
curl -sS "${H[@]}" "${S[@]}" "$EP" -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'

# 3) tools/list (follow nextCursor if present)
curl -sS "${H[@]}" "${S[@]}" "$EP" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | sed -n 's/^data: //p; /^{/p' | jq '.result' > tools-list.json

jq '.tools | length' tools-list.json
jq -c '.tools[]' tools-list.json | awk '{print length}' | paste -sd+ | bc   # total chars
```

The same session can call a tool, which also gives us real response shapes:
`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_issues","arguments":{"assignee":"me","limit":50}}}`.

A no-code alternative is `npx @modelcontextprotocol/inspector`, using the Streamable HTTP transport with the URL and a bearer header.

### 4.5 Token cost of the definitions

| Measurement | Tools | Chars | Tokens | Method | Source |
|---|---|---|---|---|---|
| Fiberplane, Nov 2025 | 23 | n/a | **17,300** | Claude Code `/context`, which includes Claude Code's own per-tool wrapping | [S5] |
| Quandri, 2026 | 42 | 51,229 | ~12,807 | chars/4, extrapolated from sampled tools. `save_issue` was 2,479 chars and `list_issues` 1,588 | [S6] |
| **Our reconstruction, Oct 2026** | **78** | **72,959** | **~18,240** | chars/4 over minified JSON rebuilt from Composio's tables. **Lower bound**: it lacks nested `patch` and `links` item schemas, array `items`, annotations and `title`. `save_issue` is about 5.2 K chars | [S4], our script |
| Our reconstruction, read-only subset | 40 | 30,353 | ~7,590 | Same method, keeping only `list_*`, `get_*`, `search_*` and `extract_*` tools | [S4] |

Notes:

- chars/4 is rough. JSON schemas tokenize less efficiently than prose because of punctuation and camelCase. Measure exactly with **Anthropic's `POST /v1/messages/count_tokens`**:
  1. Send the tools mapped to `{name, description, input_schema}` with a trivial user message.
  2. Subtract a baseline count taken with no tools.
  3. Repeat per model family, because tokenizers differ.

  For OpenAI models, use `o200k` via tiktoken, which is what Heybeckon used [S15]. Inside Claude Code, `/context` shows the real per-session cost [S10].
- The Feb 2026 changelog says Linear deliberately trimmed tool documentation to save tokens [S2], so descriptions are fairly terse. Most of the size comes from the number of parameters.
- Claude Code truncates upfront tool descriptions at 4,096 characters, and descriptions loaded via tool search at 16,384 [S10]. `create_attachment` (about 1.6 K-character description) is under that limit.

## 5. Response shapes and sizes

- **Format.** Each tool returns one `{"type":"text","text":"<minified JSON>"}` content block. There is no `structuredContent` and no markdown rendering [S5]. Real transcripts confirm this [S9].
- **`get_issue`** returned ~970–1,030 characters, about 250–300 tokens [S9]. That example had a short description and no comments. Here is an abridged real response; the IDs are real UUIDs in the original:

  ```json
  {"id":"dd02…","identifier":"ENT-98","title":"move help.go back into the main cli package",
   "description":"…","projectMilestone":{"id":"…","name":"R1"},"url":"https://linear.app/…",
   "gitBranchName":"alex/ent-98-…","createdAt":"…","updatedAt":"…","status":"In Progress",
   "labels":["Improvement"],"attachments":[],"documents":[],"createdBy":"Alex Ong","createdById":"…",
   "assignee":"Alex Ong","assigneeId":"…","project":"Troy","projectId":"…","team":"Entire","teamId":"…"}
  ```

  The response is already denormalized and fairly compact: names sit next to IDs, and nested objects are minimal. The UUIDs (36 characters each, about 6 of them) make up a large share of the tokens.
- **List tools** return an envelope with a page of results, for example `list_documents` → `{"content":[],"pageInfo":{"hasNextPage":false,"hasPreviousPage":false}}` [S9]. The exact key for `list_issues`, whether `issues`, `content` or `nodes`, is **[UNVERIFIED]**.
- **`list_issues` size [UNVERIFIED estimate].** The default `limit` is 50. If each item is about the size of `get_issue` minus the long description, a page would be about 20–50 K characters (5–12 K tokens). The new `fields` parameter can cut this a lot. **We must measure this.** For context, the GitHub MCP release object in OpenRouter's test was ~20 K tokens [S14].
- **Large outputs in Claude Code.** Claude Code warns at 10 K tokens of output. Its default cap is `MAX_MCP_OUTPUT_TOKENS=25000`, and text results over 50 K characters are saved to a file and replaced by a reference [S10]. A 250-item `list_issues` call could trip these limits.
- **Errors** are plain text, for example "Entity not found: Project" or "Argument Validation Error - before is not a valid pagination cursor identifier" [S5]. One real call to `search_documentation` returned the internal error `(0 , import_dist.default) is not a function` [S9], a sign of occasional server bugs.

## 6. Known limitations

- **No official tool reference or changelog per tool.** The tool set changes silently, roughly weekly by count [S3][S4][S8]. Version-pin by snapshotting `tools/list`.
- **No issue delete.** There are no bulk operations; there is one entity per `save_*` call [S4]. The schemas list no batch or array tools.
- **One workspace per auth session** [S1].
- **Team scoping does not cover workspace data** [S1].
- **Remote server reliability.** Scalekit's MCP failures were connection timeouts on a remote server, though against GitHub, not Linear [S16]. The docs have troubleshooting steps for dropped connections and `~/.mcp-auth` problems [S1].
- **ChatGPT personal plans** get only read tools from custom MCP servers [S19].
- **Context cost scales with tool count** unless the client defers tools (§7).

## 7. Client-side features that reduce schema overhead (critical for fair benchmarking)

| Client | Feature | Default? | Effect | Source |
|---|---|---|---|---|
| **Claude Code** | MCP tool search: only tool names and server instructions load at startup, and the model calls `ToolSearch` to load full schemas | **On by default** for Opus 4 / Sonnet 4 / Haiku 4.5 and later | `ENABLE_TOOL_SEARCH`: `false` = upfront; `auto` / `auto:N` = defer only when definitions exceed N% (default 10%) of context; per-server `alwaysLoad` | [S10] |
| Anthropic API | Tool Search Tool, `defer_loading: true` (beta `advanced-tool-use-2025-11-20`) | Opt-in | Anthropic reports **85% fewer tokens** (~72 K → ~8.7 K) on a 50+ tool MCP set, and Opus 4.5 accuracy rising from 79.5% to 88.1% | [S21] |
| Anthropic pattern | "Code execution with MCP" (tools as code APIs) | Pattern, not a product | Anthropic's example went from 150 K to 2 K tokens (−98.7%). Independent checks found about 77–80% | [S22] |
| **Codex CLI** | MCP tool search, deferred via the Responses API `defer_loading`. "Code Mode" surface | Reportedly default since v0.142 (Jun 2026) | n/a | [S13] **[UNVERIFIED, third-party blog]** |
| **Cursor** | Dynamic context discovery: MCP tool descriptions are synced to files and read on demand | Default (Jan 2026) | **−46.9% total agent tokens** in runs that called an MCP tool | [S12] |
| OpenRouter | `openrouter:tool_search`, deferred | Opt-in | 46 GitHub tools: upfront cost 578 tokens on Claude. Whole-task input tokens on Sonnet dropped from 59.4 K to 30.3 K, **but rose for Haiku (99 K → 155 K) and Gemini** | [S14] |

**Implication:** with tool search on, the Linear MCP server's upfront cost in Claude Code is roughly 78 tool names plus the server's instructions, likely a few hundred to about 1.5 K tokens [UNVERIFIED]. Each tool used then costs one `ToolSearch` round-trip plus its full schema, which is about 1.3 K tokens for `save_issue`. That narrows the gap with a CLI considerably. A CLI also has to be discovered, through a skill file, `--help`, or training-data familiarity.

## 8. Public CLI vs MCP comparisons

| Study | Setup | Result | Caveats | Source |
|---|---|---|---|---|
| **OpenRouter** (Nov 2026) | GitHub: latest release plus 3 newest bug issues. gh CLI vs gh+skill vs GitHub MCP v2.0.2 with 2, 46 or 91 tools. 4 models, 3 runs, medians | Sonnet 5.5 input tokens: **CLI 1,421; skill 3,315; MCP-2 23,228; MCP-46 59,417; MCP-91 101,351**. MCP-2 with results capped at 4 K chars: 5,357. Definitions add 19.4 K tokens per request (46 tools, Haiku) | One task. **Results, not schemas, dominated the cost.** Tool search helped some models and hurt others | [S14] |
| **Scalekit** (2026) | 75 runs, Sonnet 4, gh vs GitHub Copilot MCP (43 tools) | **10–32× fewer tokens for CLI** (simplest task 1,365 vs 44,026). Reliability **CLI 25/25, MCP 18/25** (ConnectTimeouts). An 800-token skill cut CLI tool calls by about ⅓ | Vendor (auth company). Single-developer scenario | [S16] |
| **Heybeckon** (Nov 2026) | Static count, o200k tokenizer | GitHub MCP v2.0.3: 46 tools = 11,131 tokens; 91 tools = 23,156. Three gh help pages = 2,012 | Schemas only, no tasks | [S15] |
| **Quandri** (2026) | Claude Code env, 4 servers | Linear: 42 tools, ~12.8 K tokens. Claims "MCP consumes ~65× more tokens than the CLI approach" for a Linear issue lookup | Table missing, chars/4, **no reproducible method** | [S6] |
| **Fiberplane** (Nov 2025) | Linear MCP design review | 17.3 K tokens for 23 tools. Suggests a `ResponseFormat` concise/detailed option and TSV/CSV for lists | No live runs | [S5] |
| **Scale Labs** (Jul 2026) | 50 long-horizon tasks, 113–140 tools, MCP vs CLI vs both vs hybrid; Opus 4.6/4.8, GPT-5.4/5.5 | CLI helps weaker models on retrieval-heavy work (Opus 4.6: 8.5% → 17.7% on Env 2). **Opus 4.8 is about the same across interfaces.** Opus 4.8 CLI: 42 turns, 3.85 M tokens, $3.52/run vs MCP 16 turns, 2.23 M, $2.84. CLI is 20–40% slower | CLI discovered via skill plus `--help`. Harness confounds. Some internal inconsistencies | [S17] |
| **AWS reproduction** (dev.to, Apr 2026) | Sonnet 4.6, custom 150-line loop, aws CLI vs aws-api-mcp-server, 5 tasks, n=10 | CLI 43–60% fewer input tokens, equal tool calls, equal success. MCP faster on 4 of 5 tasks. The early CLI deficit was fixed by adding the date and a batch input | Small n | [S23] |
| **linear-cli** (Finesssee) docs | Claim | "~50–100 tokens per CLI command vs ~500–2,000 per MCP call" | No methodology. From the CLI's own authors | [S24] |
| Anthropic | Engineering posts | Tool definitions reaching 134 K tokens before deferral, and a 58-tool, 5-server setup at ~55 K tokens | Motivating anecdotes | [S21] |

What these studies agree on:

1. Loading schemas upfront is the cost people talk about most, but **response payloads often matter more**.
2. Gains from the CLI shrink with capable models and with client-side deferral.
3. **Turns and latency can go against the CLI** when the agent has to discover commands.

**No rigorous, reproducible Linear-specific study exists.** That leaves room for our benchmark.

## 9. Implications for benchmarking fairly

1. **Test several MCP configurations, not one.** Name them explicitly:
   - **(a) MCP-upfront**: `ENABLE_TOOL_SEARCH=false`, the worst case and the "classic" MCP.
   - **(b) MCP-deferred**: Claude Code's default tool search, what most users get today.
   - **(c) MCP-readonly**: `/mcp/readonly`, for read-only tasks.
   - Optionally **(d)**: a raw API harness with `defer_loading`.

   Report (b) as the headline baseline. Showing only (a) is a strawman that Linear engineers would notice immediately.
2. **Give the CLI the same discovery cost.** Count the tokens of whatever teaches the agent the CLI: a skill file, `--help` calls, or `AGENTS.md` lines. Run a "cold" variant in which the CLI has no skill and must use `--help`. Scale Labs and Scalekit both show this changes the turn count [S16][S17].
3. **Use the MCP server's best features.** Let the MCP agent use `fields` on `list_issues`, `limit`, name-based filters, and `patch` on `save_issue` [S4]. Don't write prompts that push it toward large responses. Consider a condition where the system prompt is tuned to tell the agent to use `fields`.
4. **Pin and snapshot versions.** Before each run, save `tools/list` output (§4.4), the Claude Code version, the model ID, and the CLI version. The tool set changes often [S3][S4].
5. **Same auth and same workspace for both sides.** Use one personal API key as a bearer token for both MCP and CLI [S1], one seeded test workspace, and reset state between runs. Watch rate limits: API key 2,500 req/h [S11].
6. **Measure from the API, not from estimates.** Use `usage.input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` and `output_tokens` per request, from the Claude Code / Agent SDK stream-json transcripts. Separate three things:
   - per-session fixed overhead (schemas, system prompt)
   - per-call result tokens
   - turn count
   
   Report cost both with and without prompt caching. Caching makes schemas cheap but does not free context [S14].
7. **Count success, not just tokens.** Score with deterministic checks against the Linear API, such as whether the issue exists with the right state and labels. Also measure wall-clock latency, where MCP has won in some studies [S17][S23], and error and retry rates.
8. **Run several models and harnesses.** At least Claude Code with one frontier and one small model. Ideally also Codex, since its tool-search behaviour differs [S13]. Haiku-class models behaved differently with tool search in [S14].
9. **n ≥ 5–10 per task per condition, with medians and spread.** Most published studies use n=3 or a single task.
10. **Tasks should include cases where MCP should do well:** single targeted reads and writes, name resolution such as `assignee:"me"`, and template-based creation. Also include cases where a CLI should do well: bulk listing with filtering or `jq`, multi-step pipelines, and large result sets. A balanced task suite is more credible to the Linear team.

## 10. Open questions

1. What exactly does today's `tools/list` contain: the count, the full schemas, and whether it uses `annotations` (`readOnlyHint` etc.), `outputSchema` or `_meta` (`anthropic/alwaysLoad`, `anthropic/maxResultSizeChars`)? We need one API-key run of §4.4 to answer this.
2. What are the server `instructions` text and its size? That is the upfront cost under tool search.
3. What is the exact `list_issues` envelope, the default field set, and the average size per item, both with and without `fields`?
4. Does the MCP server apply its own rate limits beyond the GraphQL limits? How many GraphQL calls does one tool call make?
5. Does the server send `Mcp-Session-Id`, does it stream SSE responses, and does it support `resources/*` or `prompts/*`? The Feb 2026 changelog mentions resources loaded by URL [S2].
6. Is Codex's tool-search default confirmed in official release notes [S13]?
7. Can we exactly reproduce Claude Code's deferred-tool listing (names only, or names plus short descriptions?) to model the upfront cost? Use `/context` to check.
8. Linear may ship output-format options such as concise mode or TSV, which Fiberplane suggested [S5]. Track the changelog during the project.

---

## Sources

- [S1] Linear Docs — MCP server: https://linear.app/docs/mcp
- [S2] Linear changelog, 2026-02-05 "Linear MCP for product management" (SSE deprecation, new tools): https://linear.app/changelog/2026-02-05-linear-mcp-for-product-management
- [S3] Linear changelog (markdown feed; entries 2026-08-13 Okta, 2026-09-14, 2026-10-08, 2026-11-05, 2026-12-03 team scoping): https://linear.app/changelog.md
- [S4] Composio — Linear MCP toolkit docs (78 tools, version 20261018_00, full parameter tables): https://docs.composio.dev/toolkits/linear_mcp.md
- [S5] Fiberplane — "The Linear Team Made a Good MCP" (2025-11-04): https://blog.fiberplane.com/blog/mcp-server-analysis-linear/
- [S6] Quandri Engineering — "MCP is dead": https://www.quandri.io/engineering-blog/mcp-is-dead
- [S8] Braintrust SDK test cassette showing the Linear MCP tool list in a Claude Code 2.1.142 init message (committed 2026-05-20): https://github.com/braintrustdata/braintrust-sdk-python/blob/dc5be6b8e58fcf52e0907af1864ed7658ebdf9e4/py/src/braintrust/integrations/claude_agent_sdk/cassettes/latest/test_agent_error_logged_on_spans.json
- [S9] Real Claude Code transcript with Linear MCP calls and results (Jan 2026), entireio/cli-checkpoints: https://github.com/entireio/cli-checkpoints/blob/0204a02aa4db244ecc883664382a3a3875651a57/8e/0a64736bc7/0/full.jsonl
- [S10] Claude Code docs — MCP (transports, `--header`, OAuth, output limits, tool search, `ENABLE_TOOL_SEARCH`, `alwaysLoad`): https://code.claude.com/docs/en/mcp
- [S11] Linear Developers — Rate limiting: https://linear.app/developers/rate-limiting
- [S12] Cursor — Dynamic context discovery: https://cursor.com/blog/dynamic-context-discovery ; InfoQ coverage: https://www.infoq.com/news/2026/01/cursor-dynamic-context-discovery
- [S13] (Third-party, unverified) "MCP Tool Search by Default" — Codex CLI v0.142: https://codex.danielvaughan.com/2026/06/25/codex-cli-mcp-tool-search-default-livemcpbench-retrieval-bottleneck-scalable-discovery/ ; Codex MCP docs: https://developers.openai.com/codex/mcp ; related PR: https://github.com/openai/codex/pull/36781
- [S14] OpenRouter — "MCP vs CLI vs Skills: Token Cost Compared" (2026-11-11): https://openrouter.ai/blog/insights/mcp-vs-cli-vs-skills/
- [S15] Heybeckon — "MCP vs CLI for Coding Agents" (2026-11-01): https://www.heybeckon.ai/blog/mcp-vs-cli-for-coding-agents/
- [S16] Scalekit — MCP vs CLI benchmark: https://scalekit.com/blog/mcp-vs-cli-use
- [S17] Scale Labs — "MCP vs. CLI: Does an AI Agent's Tool Interface Still Matter?" (2026-07-08): https://labs.scale.com/blog/mcp-vs-cli
- [S18] Model Context Protocol specification (transports; authorization incl. RFC 9728 protected resource metadata, DCR, CIMD): https://modelcontextprotocol.io/specification/2025-11-25/basic/transports and https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
- [S19] Corsair — "Linear MCP Server: Setup, Read-Only Mode, Delete Controls" (2026-11-24): https://corsair.dev/blog/linear-mcp
- [S20] Remote-MCP directory — Linear (stale listing): https://www.remote-mcp.com/servers/linear
- [S21] Anthropic Engineering — Advanced tool use (Tool Search Tool): https://www.anthropic.com/engineering/advanced-tool-use ; docs: https://platform.claude.com/docs/agents-and-tools/tool-use/tool-search-tool
- [S22] Anthropic Engineering — Code execution with MCP: https://www.anthropic.com/engineering/code-execution-with-mcp ; AIMultiple check: https://aimultiple.com/code-execution-with-mcp
- [S23] dev.to (webramos) — "MCP vs CLI for AI Agents: a real AWS benchmark": https://dev.to/webramos/mcp-vs-cli-for-ai-agents-a-real-aws-benchmark-and-why-the-popular-narrative-asks-the-wrong-4h8
- [S24] linear-cli (Finesssee) AI-agents doc: https://docs.rs/crate/linear-cli/0.3.8/source/docs/ai-agents.md
- [MEASURED] Our own unauthenticated probes on 2026-12-12: `POST https://mcp.linear.app/mcp` and `/mcp/readonly` (401 + `WWW-Authenticate`), `GET /.well-known/oauth-protected-resource[/mcp]`, `GET /.well-known/oauth-authorization-server`, `POST /register` (400 `invalid_client_metadata`), `GET /sse` (404), `GET /` (302 to docs). Reconstruction script: rebuilt minified JSON tool definitions from [S4] and summed character counts. Scratch copy at `/private/tmp/claude-501/s/487412037483/scratchpad/parse.py`, not durable.
