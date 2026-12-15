import {
  COMMENT_CREATE,
  ISSUE_CONTEXT,
  ISSUE_CREATE,
  ISSUE_ID,
  ISSUE_LIST,
  ISSUE_UPDATE,
  ISSUE_VIEW,
  TEAM_CONTEXT,
  type IssueNode,
  type StateNode,
} from "../api/queries.ts";
import { one, required, str, type Command, type Context, type Parsed } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { issueBlock, issueJson, issueLine } from "../format.ts";
import { issueRef, priority } from "../refs.ts";
import { resolveState, stateFilter } from "../resolve.ts";
import { HOUR } from "../cache.ts";

const MAX_LIMIT = 250;

function assigneeFilter(raw: string) {
  if (raw === "me") return { isMe: { eq: true } };
  if (raw === "none") return { null: true };
  return { displayName: { eqIgnoreCase: raw } };
}

/** For mutations: me or none. Other people need a user lookup, which is out of scope for the PoC. */
function assigneeId(raw: string | undefined, viewerId: string): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === "me") return viewerId;
  if (raw === "none") return null;
  throw usage(`--assignee supports "me" or "none" in this version`);
}

function printIssue(ctx: Context, issue: IssueNode) {
  if (ctx.json) ctx.out.json(issueJson(issue));
  else ctx.out.line(issueBlock(issue));
}

export const issueList: Command = {
  id: "issue.list",
  path: ["issue", "list"],
  summary: "List issues, newest activity first",
  options: {
    assignee: { type: "string" },
    state: { type: "string" },
    team: { type: "string" },
    limit: { type: "string" },
    after: { type: "string" },
  },
  help: `Examples:
  lin issue list --assignee me --state open
  lin issue list --team ENG --state started --limit 10 --json

Flags:
  --assignee me|none|<display name>
  --state    open|closed|<state type>|<state name>
  --team     <team key>
  --limit    1-${MAX_LIMIT} (default 25)
  --after    <cursor> from the previous page (printed on stderr)
  --json     one JSON object per line`,
  async run(ctx, args) {
    const filter: Record<string, unknown> = {};
    const a = str(args.values.assignee);
    const s = str(args.values.state);
    const t = str(args.values.team);
    if (a) filter.assignee = assigneeFilter(a);
    if (s) filter.state = stateFilter(s);
    if (t) filter.team = { key: { eqIgnoreCase: t } };
    const limit = Number(str(args.values.limit) ?? 25);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw usage(`--limit must be 1-${MAX_LIMIT}`);

    const data = await ctx.client.request<{
      issues: { nodes: IssueNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
    }>(ISSUE_LIST, { filter, first: limit, after: str(args.values.after) ?? null });
    const { nodes, pageInfo } = data.issues;
    for (const i of nodes) ctx.out.line(ctx.json ? JSON.stringify(issueJson(i)) : issueLine(i));
    if (!ctx.json) ctx.out.line(`(${nodes.length}${pageInfo.hasNextPage ? `, more: --after ${pageInfo.endCursor}` : ""})`);
    else if (pageInfo.hasNextPage) process.stderr.write(JSON.stringify({ next: pageInfo.endCursor }) + "\n");
  },
};

export const issueView: Command = {
  id: "issue.view",
  path: ["issue", "view"],
  summary: "Show one issue with its description",
  options: { comments: { type: "boolean" }, "comments-limit": { type: "string" } },
  help: `Examples:
  lin issue view ENG-123
  lin issue view ENG-123 --comments --json

Flags:
  --comments          include comments (newest 20)
  --comments-limit N  how many comments
  --json              one JSON object`,
  async run(ctx, args) {
    const id = issueRef(one(args, "issue reference, e.g. ENG-123"));
    const limit = Number(str(args.values["comments-limit"]) ?? 20);
    const data = await ctx.client.request<{ issue: IssueNode | null }>(ISSUE_VIEW, {
      id,
      withComments: Boolean(args.values.comments || args.values["comments-limit"]),
      commentsFirst: limit,
    });
    if (!data.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${id}`);
    printIssue(ctx, data.issue);
  },
};

interface TeamCtx {
  viewer: { id: string };
  teams: { nodes: { id: string; key: string; states: { nodes: StateNode[] } }[] };
}

export interface TeamInfo {
  viewerId: string;
  team: { id: string; key: string; states: StateNode[] };
}

/** Team id, workflow states and the viewer id: cached for an hour, refetched once if a name misses. */
export async function teamInfo(ctx: Context, key: string, fresh = false): Promise<TeamInfo> {
  const load = async (): Promise<TeamInfo> => {
    const d = await ctx.client.request<TeamCtx>(TEAM_CONTEXT, { key });
    const t = d.teams.nodes[0];
    if (!t) throw new LinError("not_found", EXIT.notFound, `team not found: ${key}`, "list teams: lin team");
    return { viewerId: d.viewer.id, team: { id: t.id, key: t.key, states: t.states.nodes } };
  };
  if (fresh) {
    const v = await load();
    ctx.cache.set(`team:${key.toUpperCase()}`, v);
    return v;
  }
  return ctx.cache.through(`team:${key.toUpperCase()}`, HOUR, load);
}

/** Resolves a state name against cached states; on a miss, refreshes the cache once before failing. */
export async function stateFor(ctx: Context, info: TeamInfo, raw: string): Promise<StateNode> {
  try {
    return resolveState(info.team.states, raw);
  } catch (e) {
    if (ctx.cache.hits === 0) throw e;
    const fresh = await teamInfo(ctx, info.team.key, true);
    return resolveState(fresh.team.states, raw);
  }
}

/** The team key in an identifier: ENG-123 → ENG. */
const teamKeyOf = (ref: string) => (/^[A-Z][A-Z0-9]*-\d+$/.test(ref) ? ref.split("-")[0]! : undefined);

export const issueCreate: Command = {
  id: "issue.create",
  path: ["issue", "create"],
  summary: "Create an issue",
  options: {
    team: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    state: { type: "string" },
    assignee: { type: "string" },
    priority: { type: "string" },
    parent: { type: "string" },
    "dry-run": { type: "boolean" },
  },
  help: `Examples:
  lin issue create --team ENG --title "Fix login loop" --assignee me --priority high
  echo "Steps..." | lin issue create --team ENG --title "Crash on save" --description -

Flags:
  --team <key> --title <text>   required
  --description <md>|-          markdown, or - for stdin
  --state <name|type>  --assignee me|none  --priority urgent|high|medium|low|0-4
  --parent <ref>  --dry-run (print the mutation, send nothing)`,
  async run(ctx, args) {
    const teamKey = required(args, "team");
    const title = required(args, "title");
    const description = await ctx.text(str(args.values.description));
    const info = await teamInfo(ctx, teamKey);
    const input: Record<string, unknown> = { teamId: info.team.id, title };
    if (description !== undefined) input.description = description;
    const s = str(args.values.state);
    if (s) input.stateId = (await stateFor(ctx, info, s)).id;
    const assignee = assigneeId(str(args.values.assignee), info.viewerId);
    if (assignee !== undefined) input.assigneeId = assignee;
    const p = str(args.values.priority);
    if (p) input.priority = priority(p);
    const parent = str(args.values.parent);
    if (parent) input.parentId = await issueUuid(ctx, issueRef(parent));
    await mutate(ctx, args, ISSUE_CREATE, { input }, "issueCreate");
  },
};

export const issueUpdate: Command = {
  id: "issue.update",
  path: ["issue", "update"],
  summary: "Change an issue's state, assignee, priority or title",
  options: {
    state: { type: "string" },
    assignee: { type: "string" },
    priority: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    "dry-run": { type: "boolean" },
  },
  help: `Examples:
  lin issue update ENG-123 --state "In Progress" --assignee me
  lin issue update ENG-123 --state completed
  lin issue update ENG-123 --priority urgent --dry-run

Flags:
  --state <name|type>  --assignee me|none  --priority urgent|high|medium|low|0-4
  --title <text>  --description <md>|-  --dry-run`,
  async run(ctx, args) {
    const id = issueRef(one(args, "issue reference, e.g. ENG-123"));
    const s = str(args.values.state);
    const a = str(args.values.assignee);
    const p = str(args.values.priority);
    const title = str(args.values.title);
    const description = await ctx.text(str(args.values.description));
    if (!s && !a && !p && title === undefined && description === undefined) {
      throw usage("nothing to update", "pass at least one of --state --assignee --priority --title --description");
    }
    const input: Record<string, unknown> = {};
    if (p) input.priority = priority(p);
    if (title !== undefined) input.title = title;
    if (description !== undefined) input.description = description;
    if (s || a) {
      // Names need the team's states and the viewer id. The identifier names the team, so this is
      // usually a cache hit; a UUID ref costs one extra read.
      const key = teamKeyOf(id);
      let info: TeamInfo;
      if (key) info = await teamInfo(ctx, key);
      else {
        const c = await ctx.client.request<{
          viewer: { id: string };
          issue: { team: { id: string; key: string; states: { nodes: StateNode[] } } } | null;
        }>(ISSUE_CONTEXT, { id });
        if (!c.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${id}`);
        info = { viewerId: c.viewer.id, team: { ...c.issue.team, states: c.issue.team.states.nodes } };
      }
      if (s) input.stateId = (await stateFor(ctx, info, s)).id;
      const assignee = assigneeId(a, info.viewerId);
      if (assignee !== undefined) input.assigneeId = assignee;
    }
    await mutate(ctx, args, ISSUE_UPDATE, { id, input }, "issueUpdate");
  },
};

export const issueComment: Command = {
  id: "issue.comment",
  path: ["issue", "comment"],
  summary: "Add a comment to an issue",
  options: { body: { type: "string" }, "dry-run": { type: "boolean" } },
  help: `Examples:
  lin issue comment ENG-123 --body "Fixed in #42"
  git log -1 --format=%B | lin issue comment ENG-123 --body -

Flags:
  --body <md>|-   required; - reads stdin
  --dry-run`,
  async run(ctx, args) {
    const ref = issueRef(one(args, "issue reference, e.g. ENG-123"));
    const body = await ctx.text(required(args, "body"));
    if (!body?.trim()) throw usage("--body is empty");
    const issueId = await issueUuid(ctx, ref);
    const data = await mutate<{ commentCreate: { comment: { id: string; url: string } } }>(
      ctx,
      args,
      COMMENT_CREATE,
      { input: { issueId, body } },
      null,
    );
    if (!data) return;
    const c = data.commentCreate.comment;
    if (ctx.json) ctx.out.json({ id: c.id, url: c.url });
    else ctx.out.line(c.url);
  },
};

/** Turns ENG-123 into the issue's UUID; UUIDs pass through without a request. */
export async function issueUuid(ctx: Context, ref: string): Promise<string> {
  if (ref.includes("-") && ref.length === 36) return ref;
  const d = await ctx.client.request<{ issue: { id: string } | null }>(ISSUE_ID, { id: ref });
  if (!d.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${ref}`);
  return d.issue.id;
}

/** Runs a mutation, or prints it under --dry-run. Prints the resulting issue when `issueKey` names one. */
async function mutate<T = Record<string, { success: boolean; issue: IssueNode }>>(
  ctx: Context,
  args: Parsed,
  doc: string,
  variables: Record<string, unknown>,
  issueKey: string | null,
): Promise<T | null> {
  if (args.values["dry-run"]) {
    const op = doc.match(/mutation (\w+)/)?.[1];
    ctx.out.json({ dryRun: true, operation: op, variables });
    return null;
  }
  const data = await ctx.client.request<T>(doc, variables);
  if (issueKey) {
    const r = (data as Record<string, { success: boolean; issue: IssueNode }>)[issueKey]!;
    if (!r.success) throw new LinError("invalid_input", EXIT.rejected, "Linear did not accept the change");
    printIssue(ctx, r.issue);
  }
  return data;
}
