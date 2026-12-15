import { createMockOAuth } from "./mock-oauth.ts";

/**
 * A tiny in-memory stand-in for api.linear.app. It answers by operation name, records every request,
 * and sends the same rate-limit and complexity headers Linear does, so tests can check the trace too.
 */
export interface Recorded {
  operation: string;
  query: string;
  variables: Record<string, any>;
  authorization: string | null;
}

const STATES = [
  { id: "st-backlog", name: "Backlog", type: "backlog", position: 0 },
  { id: "st-todo", name: "Todo", type: "unstarted", position: 1 },
  { id: "st-progress", name: "In Progress", type: "started", position: 2 },
  { id: "st-review", name: "In Review", type: "started", position: 3 },
  { id: "st-done", name: "Done", type: "completed", position: 4 },
  { id: "st-canceled", name: "Canceled", type: "canceled", position: 5 },
];

const TEAM = { id: "team-1", key: "ENG", name: "Engineering" };
const ME = { id: "user-1", name: "Test User", displayName: "test", email: "test@example.com" };

function issue(n: number, title: string, stateId = "st-todo", assigned = true) {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    identifier: `ENG-${n}`,
    number: n,
    title,
    description: `Description of ${title}`,
    url: `https://linear.app/test/issue/ENG-${n}`,
    branchName: `test/eng-${n}`,
    priority: 3,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: `2026-12-${String(n).padStart(2, "0")}T10:00:00.000Z`,
    stateId,
    assigneeId: assigned ? ME.id : null,
  };
}

const PRIORITY = ["No priority", "Urgent", "High", "Medium", "Low"];

export function startMockLinear() {
  const requests: Recorded[] = [];
  const oauth = createMockOAuth();
  const issues = [issue(1, "Fix login loop", "st-progress"), issue(2, "Crash on save"), issue(3, "Old bug", "st-done", false)];
  const comments: { id: string; issueId: string; body: string; createdAt: string }[] = [];

  const view = (i: (typeof issues)[number]) => {
    const state = STATES.find((s) => s.id === i.stateId)!;
    return {
      ...i,
      priorityLabel: PRIORITY[i.priority],
      state: { name: state.name, type: state.type },
      assignee: i.assigneeId ? { name: ME.name, displayName: ME.displayName } : null,
      team: { key: TEAM.key },
      labels: { nodes: [{ name: "Bug" }] },
      parent: null,
      comments: {
        nodes: comments
          .filter((c) => c.issueId === i.id)
          .map((c) => ({ ...c, user: { name: ME.name, displayName: ME.displayName } })),
      },
    };
  };
  const byRef = (ref: string) => issues.find((i) => i.id === ref || i.identifier === ref.toUpperCase());
  const teamWithStates = { ...TEAM, states: { nodes: STATES } };

  const handlers: Record<string, (v: any) => unknown> = {
    // Raw documents from `lin api`: an anonymous one, and two named ones the tests send.
    anonymous: () => ({ viewer: { name: ME.name } }),
    Mine: (v) => ({ issues: { nodes: issues.slice(0, v.first ?? 50).map((i) => ({ identifier: i.identifier })) } }),
    React: (v) => ({ reactionCreate: { success: true, emoji: v.emoji } }),
    Viewer: () => ({ viewer: { ...ME, organization: { id: "org-1", name: "Test Org", urlKey: "test" } } }),
    IssueList: (v) => {
      let list = [...issues];
      const f = v.filter ?? {};
      if (f.assignee?.isMe) list = list.filter((i) => i.assigneeId === ME.id);
      if (f.assignee?.null) list = list.filter((i) => !i.assigneeId);
      if (f.state?.type?.in) list = list.filter((i) => f.state.type.in.includes(STATES.find((s) => s.id === i.stateId)!.type));
      if (f.state?.type?.eq) list = list.filter((i) => STATES.find((s) => s.id === i.stateId)!.type === f.state.type.eq);
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const nodes = list.slice(0, v.first).map(view);
      return { issues: { nodes, pageInfo: { hasNextPage: list.length > v.first, endCursor: "cursor-1" } } };
    },
    IssueView: (v) => {
      const i = byRef(v.id);
      if (!i) throw new Error("Entity not found: Issue");
      const out: any = view(i);
      if (!v.withComments) delete out.comments;
      return { issue: out };
    },
    IssueId: (v) => {
      const i = byRef(v.id);
      if (!i) throw new Error("Entity not found: Issue");
      return { issue: { id: i.id, identifier: i.identifier, url: i.url } };
    },
    TeamContext: (v) => ({
      viewer: { id: ME.id },
      teams: { nodes: v.key.toUpperCase() === TEAM.key ? [teamWithStates] : [] },
    }),
    IssueContext: (v) => {
      const i = byRef(v.id);
      if (!i) throw new Error("Entity not found: Issue");
      return { viewer: { id: ME.id }, issue: { id: i.id, identifier: i.identifier, team: teamWithStates } };
    },
    IssueCreate: (v) => {
      const n = issues.length + 1;
      const i = issue(n, v.input.title, v.input.stateId ?? "st-todo", v.input.assigneeId === ME.id);
      if (v.input.priority !== undefined) i.priority = v.input.priority;
      issues.push(i);
      return { issueCreate: { success: true, issue: view(i) } };
    },
    IssueUpdate: (v) => {
      const i = byRef(v.id);
      if (!i) throw new Error("Entity not found: Issue");
      if (v.input.stateId) i.stateId = v.input.stateId;
      if ("assigneeId" in v.input) i.assigneeId = v.input.assigneeId;
      if (v.input.priority !== undefined) i.priority = v.input.priority;
      if (v.input.title) i.title = v.input.title;
      return { issueUpdate: { success: true, issue: view(i) } };
    },
    CommentCreate: (v) => {
      const c = { id: v.input.id ?? crypto.randomUUID(), issueId: v.input.issueId, body: v.input.body, createdAt: new Date().toISOString() };
      comments.push(c);
      return { commentCreate: { success: true, comment: { id: c.id, url: `https://linear.app/test/comment/${c.id}` } } };
    },
    CommentUpdate: (v) => {
      const c = comments.find((x) => x.id === v.id);
      if (!c) throw new Error("Entity not found: Comment");
      c.body = v.input.body;
      return { commentUpdate: { success: true, comment: { id: c.id, url: `https://linear.app/test/comment/${c.id}` } } };
    },
    Teams: () => ({ teams: { nodes: [TEAM] } }),
    TeamDetail: (v) => ({
      teams: {
        nodes:
          v.key.toUpperCase() === TEAM.key
            ? [{ ...TEAM, states: { nodes: STATES }, labels: { nodes: [{ name: "Bug" }] }, members: { nodes: [ME] } }]
            : [],
      },
    }),
    AgentStart: (v) => {
      const i = byRef(v.id);
      return { viewer: { name: ME.name }, issue: i ? { id: i.id, identifier: i.identifier } : null };
    },
  };

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (new URL(req.url).pathname.startsWith("/oauth/")) return oauth.handle(req);
      const { query, variables, operationName } = (await req.json()) as {
        query: string;
        variables: any;
        operationName?: string;
      };
      const operation = operationName ?? query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? "anonymous";
      requests.push({ operation, query, variables, authorization: req.headers.get("authorization") });
      const headers = {
        "content-type": "application/json",
        "x-complexity": "12",
        "x-ratelimit-requests-remaining": "2499",
        "x-ratelimit-complexity-remaining": "2999988",
        "x-request-id": `req-${requests.length}`,
      };
      if (req.headers.get("authorization") === "bad-key") {
        return Response.json(
          { errors: [{ message: "Authentication required", extensions: { code: "AUTHENTICATION_ERROR" } }] },
          { status: 400, headers },
        );
      }
      const auth = req.headers.get("authorization") ?? "";
      if (auth.startsWith("Bearer ") && !oauth.validAccess(auth.slice(7))) {
        return Response.json(
          { errors: [{ message: "Authentication required, not authenticated", extensions: { code: "AUTHENTICATION_ERROR" } }] },
          { status: 401, headers },
        );
      }
      const h = handlers[operation];
      if (!h) return Response.json({ errors: [{ message: `mock: no handler for ${operation}` }] }, { status: 400, headers });
      try {
        return Response.json({ data: h(variables ?? {}) }, { headers });
      } catch (e) {
        return Response.json({ errors: [{ message: (e as Error).message }] }, { status: 200, headers });
      }
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}/graphql`,
    origin: `http://127.0.0.1:${server.port}`,
    requests,
    comments,
    oauth,
    stop: () => server.stop(true),
  };
}
