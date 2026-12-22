/**
 * A tiny in-memory stand-in for api.linear.app. Queries are answered by operation name; mutations run
 * root field by root field (so aliased batches and relations work), and like Linear [live] a failing
 * field makes the whole request return `data: null` with nothing applied. It records every request and
 * sends the same rate-limit and complexity headers Linear does, so tests can check the trace too.
 */
import { createMockOAuth } from "./mock-oauth.ts";
import {
  Kind,
  parse,
  type FieldNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionNode,
  type SelectionSetNode,
  type ValueNode,
} from "graphql";

export interface Recorded {
  operation: string;
  variables: Record<string, any>;
  authorization: string | null;
  query: string;
  /** Root fields as `alias:name` (alias omitted when absent). */
  fields: string[];
}

export interface Fault {
  operation?: string;
  /** Answer with this HTTP status (and `body`, default a JSON INTERNAL_SERVER_ERROR) without running anything. */
  status?: number;
  body?: unknown;
  /** Run the request, then wait this long before answering (a lost answer, with --timeout below it). */
  hangMs?: number;
}

type User = { id: string; name: string; displayName: string; email: string; app?: boolean };
const ME: User = { id: "user-1", name: "Test User", displayName: "test", email: "test@example.com" };
const user = (n: number, name: string, displayName: string, email: string): User => ({ id: `user-${n}`, name, displayName, email });
const JANE = user(2, "Jane Doe", "jane", "jane.doe@example.com");
const JANET = user(3, "Janet Smith", "janet", "jsmith@example.com");
const BOB = user(4, "Robert Stone", "bob", "bob@example.com");
const JAMAL = user(5, "Jamal Reed", "jamal", "jreed@example.com");
const JESS = user(6, "Jess Snow", "jess", "jsnow@example.com");
/**
 * Who is in which team: "ja" is ambiguous in ENG (jane, janet) and means jamal in OPS; "js" is janet
 * (jsmith@) in ENG but jess (jsnow@) in OPS.
 */
const MEMBERS: Record<string, User[]> = { ENG: [ME, JANE, JANET, BOB], OPS: [ME, BOB, JAMAL, JESS] };
const USERS = [ME, JANE, JANET, BOB, JAMAL, JESS];
/**
 * An agent (an app user, `User.app`): the only kind of user `delegateId` accepts. It is in no team's member list
 * and not in the workspace user list: whether Linear lists app users there is not documented.
 */
const AGENT: User = { ...user(7, "Build Agent", "build-agent", "build-agent@example.com"), app: true };

const states = (p: string) => [
  { id: `${p}st-backlog`, name: "Backlog", type: "backlog", position: 0 },
  { id: `${p}st-todo`, name: "Todo", type: "unstarted", position: 1 },
  { id: `${p}st-progress`, name: "In Progress", type: "started", position: 2 },
  { id: `${p}st-review`, name: "In Review", type: "started", position: 3 },
  { id: `${p}st-done`, name: "Done", type: "completed", position: 4 },
  { id: `${p}st-canceled`, name: "Canceled", type: "canceled", position: 5 },
  { id: `${p}st-duplicate`, name: "Duplicate", type: "duplicate", position: 6 },
];

const WORKSPACE_LABELS = [
  { id: "lb-bug", name: "Bug", isGroup: false, parent: null },
  { id: "lb-feature", name: "Feature", isGroup: false, parent: null },
];

export const TEAMS = [
  {
    id: "team-1",
    key: "ENG",
    name: "Engineering",
    states: states(""),
    labels: [
      ...WORKSPACE_LABELS,
      { id: "lb-design", name: "Design", isGroup: false, parent: null },
      { id: "lb-docs", name: "Docs", isGroup: false, parent: null },
      { id: "lb-area", name: "Area", isGroup: true, parent: null },
      { id: "lb-frontend", name: "Frontend", isGroup: false, parent: { name: "Area" } },
      { id: "lb-backend", name: "Backend", isGroup: false, parent: { name: "Area" } },
    ],
    projects: [
      { id: "pj-mobile-app", name: "Mobile App" },
      { id: "pj-mobile-web", name: "Mobile Web" },
      { id: "pj-rewrite", name: "Backend Rewrite" },
    ],
    activeCycle: { id: "cy-7", number: 7, name: "Sprint 7" },
    cycles: [
      { id: "cy-7", number: 7, name: "Sprint 7", isActive: true, isNext: false },
      { id: "cy-8", number: 8, name: null, isActive: false, isNext: true },
    ],
  },
  {
    id: "team-2",
    key: "OPS",
    name: "Operations",
    states: states("ops-"),
    labels: [...WORKSPACE_LABELS, { id: "lb-oncall", name: "Oncall", isGroup: false, parent: null }],
    projects: [{ id: "pj-infra", name: "Infra" }],
    activeCycle: null,
    cycles: [],
  },
];

const MILESTONES: Record<string, { id: string; name: string }[]> = {
  "pj-mobile-app": [
    { id: "ms-beta", name: "Beta" },
    { id: "ms-ga", name: "GA" },
  ],
};
const PROJECTS = TEAMS.flatMap((t) => t.projects);
const CYCLES = TEAMS.flatMap((t) => t.cycles);
const LABELS = TEAMS.flatMap((t) => t.labels);
const PRIORITY = ["No priority", "Urgent", "High", "Medium", "Low"];

interface Issue {
  id: string;
  identifier: string;
  teamKey: string;
  title: string;
  description: string;
  url: string;
  branchName: string;
  priority: number;
  createdAt: string;
  updatedAt: string;
  stateId: string;
  assigneeId: string | null;
  labelIds: string[];
  projectId: string | null;
  milestoneId: string | null;
  cycleId: string | null;
  estimate: number | null;
  dueDate: string | null;
  parentId: string | null;
  number: number;
  delegateId: string | null;
  creatorId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  canceledAt: string | null;
  archivedAt: string | null;
  triagedAt: string | null;
  previousIdentifiers: string[];
}

let seq = 0;
function issue(teamKey: string, n: number, title: string, state = "st-todo", assigned = true): Issue {
  seq++;
  const prefix = teamKey === "ENG" ? "" : "ops-";
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    identifier: `${teamKey}-${n}`,
    teamKey,
    title,
    description: `Description of ${title}`,
    url: `https://linear.app/test/issue/${teamKey}-${n}`,
    branchName: `test/${teamKey.toLowerCase()}-${n}`,
    priority: 3,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: `2026-12-${String(n).padStart(2, "0")}T10:00:00.000Z`,
    stateId: prefix + state,
    assigneeId: assigned ? ME.id : null,
    labelIds: ["lb-bug"],
    projectId: null,
    milestoneId: null,
    cycleId: null,
    estimate: null,
    dueDate: null,
    parentId: null,
    number: n,
    delegateId: null,
    creatorId: ME.id,
    startedAt: null,
    completedAt: null,
    canceledAt: null,
    archivedAt: null,
    triagedAt: null,
    previousIdentifiers: [],
  };
}

/** Resolves a GraphQL argument value (literal or variable) to plain JSON. */
function value(node: ValueNode, vars: Record<string, any>): any {
  switch (node.kind) {
    case Kind.VARIABLE:
      return vars[node.name.value];
    case Kind.INT:
    case Kind.FLOAT:
      return Number(node.value);
    case Kind.STRING:
    case Kind.ENUM:
      return node.value;
    case Kind.BOOLEAN:
      return node.value;
    case Kind.NULL:
      return null;
    case Kind.LIST:
      return node.values.map((v) => value(v, vars));
    case Kind.OBJECT:
      return Object.fromEntries(node.fields.map((f) => [f.name.value, value(f.value, vars)]));
  }
}

/** One comparator (StringComparator, NumberComparator, …): every given operator must hold. */
function cmp(v: any, c: any): boolean {
  if (c === undefined) return true;
  for (const [op, x] of Object.entries<any>(c)) {
    const ok = (() => {
      switch (op) {
        case "eq":
          return v === x;
        case "eqIgnoreCase":
          return v !== null && String(v).toLowerCase() === String(x).toLowerCase();
        case "in":
          return x.includes(v);
        case "lt":
          return v !== null && v < x;
        case "gt":
          return v !== null && v > x;
        case "gte":
          return v !== null && v >= x;
        default:
          throw new Error(`mock: unsupported comparator ${op}`);
      }
    })();
    if (!ok) return false;
  }
  return true;
}

function known(c: object, keys: string[]): boolean {
  for (const k of Object.keys(c)) if (!keys.includes(k)) throw new Error(`mock: unsupported filter key ${k}`);
  return true;
}

/** Linear's relative durations as lin sends them (-P7D, -PT24H, -P2W), or an ISO date. */
function when(v: string): string {
  const m = v.match(/^-P(T?)(\d+)([DHW])$/);
  if (!m) return v;
  const unit = m[3] === "H" ? 3_600_000 : m[3] === "W" ? 7 * 86_400_000 : 86_400_000;
  return new Date(Date.now() - Number(m[2]) * unit).toISOString();
}

type Fragments = Record<string, FragmentDefinitionNode>;

function included(sel: SelectionNode, vars: Record<string, any>): boolean {
  for (const d of sel.directives ?? []) {
    const arg = d.arguments?.find((a) => a.name.value === "if");
    if (!arg) continue;
    const on = Boolean(value(arg.value, vars));
    if (d.name.value === "include" && !on) return false;
    if (d.name.value === "skip" && on) return false;
  }
  return true;
}

/**
 * A nested connection (`labels(first: 20, after: $c)`): the nodes cut to the page asked for, with a
 * `pageInfo` whose cursor is an index. A connection that fits in one page keeps the pageInfo it was given.
 */
function paged(raw: any, field: FieldNode, vars: Record<string, any>): any {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.nodes)) return raw;
  const arg = (n: string) => {
    const a = field.arguments?.find((x) => x.name.value === n);
    return a ? value(a.value, vars) : undefined;
  };
  // The fake's assumption, not a measured fact (Linear does not document it): an archived issue's relations are hidden
  // unless the connection is asked with `includeArchived: true`.
  if (raw.hiddenUnlessArchived && arg("includeArchived") !== true) raw = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  const first = arg("first");
  if (typeof first !== "number") return raw;
  const after = arg("after");
  const start = typeof after === "string" ? Number(after.replace(/^c/, "")) : 0;
  if (start === 0 && raw.nodes.length <= first) return { ...raw, pageInfo: raw.pageInfo ?? { hasNextPage: false, endCursor: null } };
  const nodes = raw.nodes.slice(start, start + first);
  return { ...raw, nodes, pageInfo: { hasNextPage: start + first < raw.nodes.length, endCursor: nodes.length ? `c${start + nodes.length}` : null } };
}

/**
 * Returns only what the document selected, with aliases, fragments and @include/@skip applied, the way
 * Linear does. So a test sees exactly the shape lin would get, not every field a handler happens to build.
 */
function shape(v: any, set: SelectionSetNode | undefined, frags: Fragments, vars: Record<string, any>, depth = 0): any {
  if (!set || v === null || v === undefined || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => shape(x, set, frags, vars, depth));
  const out: Record<string, any> = {};
  const visit = (s: SelectionSetNode) => {
    for (const sel of s.selections) {
      if (!included(sel, vars)) continue;
      if (sel.kind === Kind.INLINE_FRAGMENT) visit(sel.selectionSet);
      else if (sel.kind === Kind.FRAGMENT_SPREAD) visit(frags[sel.name.value]!.selectionSet);
      else {
        const key = sel.alias?.value ?? sel.name.value;
        // Nested connections honour first/after like Linear does; root fields are paged by their handlers.
        const raw = depth > 0 ? paged(v[sel.name.value], sel, vars) : v[sel.name.value];
        const next = shape(raw, sel.selectionSet, frags, vars, depth + 1);
        out[key] = out[key] && typeof out[key] === "object" && next && typeof next === "object" ? { ...out[key], ...next } : next;
      }
    }
  };
  visit(set);
  return out;
}

export function startMockLinear() {
  const requests: Recorded[] = [];
  const oauth = createMockOAuth();
  seq = 0;
  let issues: Issue[] = [
    issue("ENG", 1, "Fix login loop", "st-progress"),
    issue("ENG", 2, "Crash on save"),
    issue("ENG", 3, "Old bug", "st-done", false),
    { ...issue("OPS", 4, "Rotate keys"), updatedAt: "2026-11-30T10:00:00.000Z" },
  ];
  let relations: { id: string; type: string; issueId: string; relatedIssueId: string }[] = [];
  const comments: { id: string; issueId: string; body: string; createdAt: string }[] = [];
  const moreTeams: { id: string; key: string; name: string }[] = [];
  /** Issue ids whose batch returns `success: false` (Linear's only partial outcome). */
  const softFail = new Set<string>();
  /** Issue ids: a relation to or from one of them comes back `success: false` (exit 8 tests). */
  const relationSoftFail = new Set<string>();
  /** Set to make the next searchIssues answer 429. */
  const flags = { searchRateLimited: false, agentsTruncated: false };
  /** More agents (app users) than the built-in one: tests add them to make names ambiguous. */
  const extraAgents: User[] = [];
  /** One-shot faults, taken by the first request whose operation matches (or any, without `operation`). */
  const faults: Fault[] = [];
  /**
   * One-shot edits to a successful answer, taken by the first request whose operation (and `when`, if given) matches: a test uses it to
   * make a page stop early (`hasNextPage: true` with no more nodes, or with no cursor) the way a real answer might.
   */
  const tamper: { operation: string; when?: (variables: Record<string, any>) => boolean; edit: (data: any, variables: Record<string, any>) => void }[] = [];

  const teamOf = (key: string) => TEAMS.find((t) => t.key === key)!;
  const byRef = (ref: string) =>
    issues.find((i) => i.id === ref || i.identifier === String(ref).toUpperCase() || (i.previousIdentifiers ?? []).includes(String(ref).toUpperCase()));
  const must = (ref: string) => {
    const i = byRef(ref);
    if (!i) throw new Error("Entity not found: Issue");
    return i;
  };

  /** Labels made by tests (`addLabels`), past the fixed ones. */
  const extraLabels: { id: string; name: string; isGroup: boolean; parent: null }[] = [];
  const allLabels = () => [...LABELS, ...extraLabels];
  const userRef = (id: string | null) => (id ? (({ id, name, displayName }) => ({ id, name, displayName }))(userById(id)) : null);

  const view = (i: Issue) => {
    const team = teamOf(i.teamKey);
    const state = team.states.find((s) => s.id === i.stateId)!;
    const cycle = CYCLES.find((c) => c.id === i.cycleId);
    const other = (id: string) => {
      const o = issues.find((x) => x.id === id)!;
      return { id: o.id, identifier: o.identifier, state: { type: teamOf(o.teamKey).states.find((s) => s.id === o.stateId)!.type } };
    };
    return {
      ...i,
      priorityLabel: PRIORITY[i.priority],
      state: { id: state.id, name: state.name, type: state.type },
      assignee: userRef(i.assigneeId),
      delegate: userRef(i.delegateId),
      creator: userRef(i.creatorId),
      team: { id: team.id, key: i.teamKey },
      labels: { nodes: i.labelIds.map((id) => ({ name: allLabels().find((l) => l.id === id)!.name })) },
      project: i.projectId ? { id: i.projectId, name: projectsAll().find((p) => p.id === i.projectId)!.name } : null,
      projectMilestone: i.milestoneId
        ? { id: i.milestoneId, name: Object.values(MILESTONES).flat().find((m) => m.id === i.milestoneId)!.name }
        : null,
      cycle: cycle ? { id: cycle.id, number: cycle.number, name: cycle.name } : null,
      parent: i.parentId ? (({ id, identifier }) => ({ id, identifier }))(other(i.parentId)) : null,
      relations: {
        nodes: relations.filter((r) => r.issueId === i.id).map((r) => ({ id: r.id, type: r.type, relatedIssue: other(r.relatedIssueId) })),
        hiddenUnlessArchived: i.archivedAt !== null,
      },
      inverseRelations: {
        nodes: relations.filter((r) => r.relatedIssueId === i.id).map((r) => ({ id: r.id, type: r.type, issue: other(r.issueId) })),
        hiddenUnlessArchived: i.archivedAt !== null,
      },
      comments: {
        nodes: comments
          .filter((c) => c.issueId === i.id)
          .map((c) => ({ ...c, user: { name: ME.name, displayName: ME.displayName } })),
      },
    };
  };

  /** ENG projects past the first page Linear returns (TeamFields): only a targeted lookup finds them. */
  const hiddenProjects: { id: string; name: string }[] = [];
  const projectsAll = () => [...PROJECTS, ...hiddenProjects];
  /** ENG members past the first page (TeamFields lists 50): only TeamNameLookup or the workspace list finds them. */
  const hiddenMembers: User[] = [];
  const membersOf = (key: string) => [...(MEMBERS[key] ?? []), ...(key === "ENG" ? hiddenMembers : [])];
  const userById = (id: string) => [...USERS, AGENT, ...extraAgents, ...hiddenMembers].find((u) => u.id === id) ?? ME;
  const last = { hasNextPage: false };

  const teamFields = (t: (typeof TEAMS)[number]) => ({
    id: t.id,
    key: t.key,
    name: t.name,
    states: { nodes: t.states },
    labels: { nodes: t.labels, pageInfo: last },
    projects: { nodes: t.projects, pageInfo: { hasNextPage: t.key === "ENG" && hiddenProjects.length > 0 } },
    activeCycle: t.activeCycle,
    cycles: { nodes: t.cycles },
    members: { nodes: MEMBERS[t.key] ?? [], pageInfo: { hasNextPage: t.key === "ENG" && hiddenMembers.length > 0 } },
  });

  /** Applies IssueUpdateInput the way Linear does, including the id checks that make it reject. */
  function apply(i: Issue, input: any) {
    const team = teamOf(i.teamKey);
    const known = (ok: boolean, field: string) => {
      if (!ok) throw new Error(`Entity not found in validateAccess: ${field}`);
    };
    if (input.labelIds && (input.addedLabelIds || input.removedLabelIds)) throw new Error("Argument Validation Error");
    if (input.stateId) {
      known(team.states.some((s) => s.id === input.stateId), "stateId");
      i.stateId = input.stateId;
    }
    if ("assigneeId" in input) {
      known(input.assigneeId === null || [...USERS, ...hiddenMembers].some((u) => u.id === input.assigneeId), "assigneeId");
      i.assigneeId = input.assigneeId;
    }
    if ("delegateId" in input) {
      known(input.delegateId === null || [...USERS, AGENT, ...extraAgents, ...hiddenMembers].some((u) => u.id === input.delegateId), "delegateId");
      // The schema: "The UUID of an agent user". The wording of the refusal is the fake's own.
      if (input.delegateId !== null && !userById(input.delegateId).app) throw new Error("Argument Validation Error: delegateId must be the id of an agent (app user)");
      i.delegateId = input.delegateId;
    }
    if (input.priority !== undefined) i.priority = input.priority;
    if (input.title !== undefined) i.title = input.title;
    if (input.description !== undefined) i.description = input.description;
    for (const id of [...(input.labelIds ?? []), ...(input.addedLabelIds ?? [])]) known(team.labels.some((l) => l.id === id && !l.isGroup), "labelIds");
    if (input.labelIds) i.labelIds = [...input.labelIds];
    if (input.addedLabelIds) i.labelIds = [...new Set([...i.labelIds, ...input.addedLabelIds])];
    if (input.removedLabelIds) i.labelIds = i.labelIds.filter((l) => !input.removedLabelIds.includes(l));
    if ("projectId" in input) {
      known(input.projectId === null || [...team.projects, ...(team.key === "ENG" ? hiddenProjects : [])].some((p) => p.id === input.projectId), "projectId");
      i.projectId = input.projectId;
      if (input.projectId === null) i.milestoneId = null;
    }
    if ("projectMilestoneId" in input) i.milestoneId = input.projectMilestoneId;
    if ("cycleId" in input) {
      known(input.cycleId === null || team.cycles.some((c) => c.id === input.cycleId), "cycleId");
      i.cycleId = input.cycleId;
    }
    if ("estimate" in input) i.estimate = input.estimate;
    if ("dueDate" in input) i.dueDate = input.dueDate;
    if ("parentId" in input) i.parentId = input.parentId === null ? null : must(input.parentId).id;
  }

  const mutations: Record<string, (a: any) => unknown> = {
    issueCreate: ({ input }) => {
      const team = TEAMS.find((t) => t.id === input.teamId);
      if (!team) throw new Error("Entity not found in validateAccess: teamId");
      if (input.id && issues.some((x) => x.id === input.id)) throw new Error("Entity already exists: Issue");
      const n = issues.length + 1;
      const i = issue(team.key, n, input.title, "st-todo", false);
      if (team.key !== "ENG") i.stateId = "ops-st-todo";
      if (input.id) i.id = input.id;
      i.labelIds = [];
      issues.push(i);
      apply(i, input);
      return { success: true, issue: view(i) };
    },
    issueUpdate: ({ id, input }) => {
      const i = must(id);
      apply(i, input);
      return { success: true, issue: view(i) };
    },
    issueBatchUpdate: ({ ids, input }) => {
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50) throw new Error("Argument Validation Error");
      const list = ids.map((id: string) => {
        if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Argument Validation Error: ids must be UUIDs");
        return must(id);
      });
      if (list.some((i) => softFail.has(i.id))) return { success: false, issues: [], lastSyncId: 1 };
      for (const i of list) apply(i, input);
      return { success: true, issues: list.map(view), lastSyncId: 1 };
    },
    issueRelationCreate: ({ input }) => {
      const a = must(input.issueId);
      const b = must(input.relatedIssueId);
      if (a.id === b.id) throw new Error("Argument Validation Error");
      // The schema's issueRelation is non-null, so a refused one still names the pair; nothing is stored.
      if (relationSoftFail.has(a.id) || relationSoftFail.has(b.id)) {
        const pair = { id: input.id ?? crypto.randomUUID(), type: input.type, issue: { id: a.id, identifier: a.identifier }, relatedIssue: { id: b.id, identifier: b.identifier } };
        return { success: false, lastSyncId: 1, issueRelation: pair };
      }
      const r = { id: input.id ?? crypto.randomUUID(), type: input.type, issueId: a.id, relatedIssueId: b.id };
      relations = relations.filter((x) => !(x.issueId === a.id && x.relatedIssueId === b.id));
      relations.push(r);
      return {
        success: true,
        issueRelation: {
          id: r.id,
          type: r.type,
          issue: { id: a.id, identifier: a.identifier },
          relatedIssue: { id: b.id, identifier: b.identifier },
        },
      };
    },
    commentCreate: ({ input }) => {
      // Like issueCreate, the id is the client's to choose; a second create with it is refused [UNVERIFIED wording].
      if (input.id && comments.some((c) => c.id === input.id)) throw new Error("Entity already exists: Comment");
      // issueId takes an identifier as well as a UUID [live, research 11 §3.1].
      const on = must(input.issueId);
      const c = { id: input.id ?? crypto.randomUUID(), issueId: on.id, body: input.body, createdAt: new Date().toISOString() };
      comments.push(c);
      return { success: true, comment: { id: c.id, url: `https://linear.app/test/comment/${c.id}` } };
    },
    // From `lin api` tests.
    reactionCreate: ({ input }) => ({ success: true, emoji: input?.emoji }),
    commentUpdate: ({ id, input }) => {
      const c = comments.find((x) => x.id === id);
      if (!c) throw new Error("Entity not found: Comment");
      c.body = input.body;
      return { success: true, comment: { id: c.id, url: `https://linear.app/test/comment/${c.id}` } };
    },
  };

  const queries: Record<string, (v: any) => unknown> = {
    // Raw documents from `lin api`: an anonymous one, and a named one the tests send.
    anonymous: () => ({ viewer: { name: ME.name } }),
    Mine: (v) => ({ issues: { nodes: issues.slice(0, v.first ?? 50).map((i) => ({ identifier: i.identifier })) } }),
    Viewer: () => ({ viewer: { ...ME, organization: { id: "org-1", name: "Test Org", urlKey: "test" } } }),
    IssueList: (v) => ({ issues: listIssues(v) }),
    IssueSearch: (v) => {
      if (flags.searchRateLimited) throw Object.assign(new Error("Rate limit exceeded"), { status: 429 });
      const term = String(v.term).toLowerCase();
      const r = listIssues(v, (i) => i.title.toLowerCase().includes(term));
      return { searchIssues: { ...r, totalCount: r.nodes.length } };
    },
    IssueView: (v) => {
      const out: any = view(must(v.id));
      if (!v.withComments) delete out.comments;
      return { issue: out };
    },
    IssueId: (v) => {
      const i = must(v.id);
      return { issue: { id: i.id, identifier: i.identifier, url: i.url } };
    },
    WorkspaceNames: () => {
      const page = <T,>(nodes: T[]) => ({ nodes, pageInfo: { hasNextPage: false } });
      const labels = [...new Map(LABELS.map((l) => [l.id, l])).values()];
      const milestones = Object.entries(MILESTONES).flatMap(([pid, ms]) =>
        ms.map((m) => ({ ...m, project: { name: PROJECTS.find((p) => p.id === pid)!.name } })),
      );
      return {
        workflowStates: page(TEAMS.flatMap((t) => t.states)),
        issueLabels: page(labels),
        projects: page(projectsAll()),
        projectMilestones: page(milestones),
        users: page([...USERS, ...hiddenMembers]),
      };
    },
    CommentById: (v) => {
      const c = comments.find((x) => x.id === v.id);
      if (!c) throw new Error("Entity not found: Comment");
      const on = issues.find((i) => i.id === c.issueId)!;
      return { comment: { id: c.id, url: `https://linear.app/test/comment/${c.id}`, issue: { id: on.id, identifier: on.identifier } } };
    },
    TeamContext: (v) => ({
      viewer: { id: ME.id },
      teams: { nodes: TEAMS.filter((t) => v.keys.includes(t.key)).slice(0, v.n).map(teamFields) },
    }),
    IssueContext: (v) => {
      const i = must(v.id);
      return { viewer: { id: ME.id }, issue: { id: i.id, identifier: i.identifier, team: teamFields(teamOf(i.teamKey)) } };
    },
    IssueRefs: (v) => ({
      issues: {
        nodes: issues
          .filter((i) => v.refs.some((r: string) => byRef(r) === i))
          .slice(0, v.n)
          .map((i) => ({ id: i.id, identifier: i.identifier, previousIdentifiers: i.previousIdentifiers ?? [], team: { key: i.teamKey } })),
      },
    }),
    ProjectMilestones: (v) => {
      const p = projectsAll().find((x) => x.id === v.id);
      if (!p) throw new Error("Entity not found: Project");
      return { project: { id: p.id, name: p.name, projectMilestones: { nodes: MILESTONES[p.id] ?? [] } } };
    },
    IssueProject: (v) => {
      const i = must(v.id);
      const p = projectsAll().find((x) => x.id === i.projectId);
      return {
        issue: { project: p ? { id: p.id, name: p.name, projectMilestones: { nodes: MILESTONES[p.id] ?? [] } } : null },
      };
    },
    IssueByBranch: (v) => {
      const m = String(v.branchName).match(/([a-z]+)-(\d+)/i);
      const i = m ? byRef(`${m[1]}-${m[2]}`) : undefined;
      return { issueVcsBranchSearch: i ? { id: i.id, identifier: i.identifier, team: { key: i.teamKey } } : null };
    },
    AgentNames: (v) => {
      known(v.filter ?? {}, ["app"]);
      const want = v.filter?.app?.eq;
      return {
        users: {
          nodes: [AGENT, ...extraAgents, ...USERS].filter((u) => want === undefined || Boolean(u.app) === want),
          pageInfo: { hasNextPage: flags.agentsTruncated },
        },
      };
    },
    Teams: (v) => {
      const all = [...TEAMS, ...moreTeams].map(({ id, key, name }) => ({ id, key, name }));
      const start = typeof v.after === "string" ? Number(v.after.replace(/^c/, "")) : 0;
      const nodes = all.slice(start, start + (v.first ?? 100));
      return { teams: { nodes, pageInfo: { hasNextPage: start + nodes.length < all.length, endCursor: `c${start + nodes.length}` } } };
    },
    // The rest of one issue's labels and relations: the nested connections are paged by shape().
    IssueCollections: (v) => ({ issue: view(must(v.id)) }),
    TeamDetail: (v) => ({
      teams: { nodes: TEAMS.filter((t) => t.key === String(v.key).toUpperCase()).map(teamFields) },
    }),
    TeamNameLookup: (v) => {
      const t = TEAMS.find((x) => x.key === v.key);
      const starts = (n: { name: string }) => n.name.toLowerCase().startsWith(String(v.name).toLowerCase());
      const projects = t ? [...t.projects, ...(t.key === "ENG" ? hiddenProjects : [])] : [];
      const v0 = String(v.name).toLowerCase();
      const members = t ? membersOf(t.key).filter((u) => [u.displayName, u.name, u.email].some((x) => x.toLowerCase().startsWith(v0))) : [];
      return {
        teams: {
          nodes: t ? [{ labels: { nodes: t.labels.filter(starts) }, projects: { nodes: projects.filter(starts) }, members: { nodes: members } }] : [],
        },
      };
    },
    AgentStart: (v) => {
      const i = byRef(v.id);
      return { viewer: { name: ME.name }, issue: i ? { id: i.id, identifier: i.identifier } : null };
    },
  };

  function listIssues(v: any, extra: (i: Issue) => boolean = () => true) {
    // Archived issues are left out unless the request says includeArchived (Linear's default).
    const list = issues.filter((i) => v.includeArchived || !i.archivedAt).filter(extra).filter((i) => matches(i, v.filter ?? {}));
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const start = typeof v.after === "string" ? Number(v.after.replace(/^c/, "")) : 0;
    const nodes = list.slice(start, start + v.first).map(view);
    return { nodes, pageInfo: { hasNextPage: start + v.first < list.length, endCursor: nodes.length ? `c${start + nodes.length}` : null } };
  }

  const isOpenIssue = (i: Issue) => !["completed", "canceled", "duplicate"].includes(teamOf(i.teamKey).states.find((s) => s.id === i.stateId)!.type);
  /**
   * Linear's hasBlockedByRelations / hasBlockingRelations: a "blocks" relation counts only while both
   * issues are open. `blockedBy` true: this issue is the target of one; false: it is the source.
   */
  const hasBlocks = (i: Issue, blockedBy: boolean) =>
    isOpenIssue(i) &&
    relations.some((r) => {
      if (r.type !== "blocks") return false;
      const mine = blockedBy ? r.relatedIssueId : r.issueId;
      const theirs = issues.find((x) => x.id === (blockedBy ? r.issueId : r.relatedIssueId))!;
      return mine === i.id && isOpenIssue(theirs);
    });

  /** IssueFilter, as far as lin uses it. An unknown key fails loudly, so a filter can't be silently ignored. */
  function matches(i: Issue, f: any): boolean {
    const team = teamOf(i.teamKey);
    const state = team.states.find((s) => s.id === i.stateId)!;
    const cycle = CYCLES.find((c) => c.id === i.cycleId);
    const milestone = Object.values(MILESTONES).flat().find((m) => m.id === i.milestoneId);
    for (const [k, c] of Object.entries<any>(f)) {
      const ok = (() => {
        switch (k) {
          case "and":
            return c.every((g: any) => matches(i, g));
          case "or":
            return c.some((g: any) => matches(i, g));
          case "assignee":
            if (c.isMe) return i.assigneeId === ME.id;
            if (c.null) return !i.assigneeId;
            return !!i.assigneeId && userMatches(userById(i.assigneeId), c);
          case "hasBlockedByRelations":
            known(c, ["eq"]);
            return hasBlocks(i, true) === c.eq;
          case "hasBlockingRelations":
            known(c, ["eq"]);
            return hasBlocks(i, false) === c.eq;
          case "delegate":
            if (c.isMe) return i.delegateId === ME.id;
            if (c.null) return !i.delegateId;
            return !!i.delegateId && userMatches(userById(i.delegateId), c);
          case "state":
            return cmp(state.type, c.type) && cmp(state.name, c.name) && cmp(state.id, c.id) && known(c, ["type", "name", "id"]);
          case "team":
            return cmp(i.teamKey, c.key) && known(c, ["key"]);
          case "priority":
            return cmp(i.priority, c);
          case "labels": {
            const mine = i.labelIds.map((id) => allLabels().find((l) => l.id === id)!);
            if (c.length) return cmp(mine.length, c.length);
            return mine.some(
              (l) => cmp(l.name, c.some.name) && cmp(l.id, c.some.id) && (!c.some.parent || cmp(l.parent?.name ?? null, c.some.parent.name)),
            );
          }
          case "project": {
            if (c.null) return i.projectId === null;
            const p = projectsAll().find((x) => x.id === i.projectId);
            return !!p && cmp(p.name, c.name) && cmp(p.id, c.id);
          }
          case "projectMilestone":
            if (c.null) return i.milestoneId === null;
            return !!milestone && cmp(milestone.name, c.name) && cmp(milestone.id, c.id);
          case "cycle":
            if (c.null) return i.cycleId === null;
            if (!cycle) return false;
            return cmp(cycle.isActive, c.isActive) && cmp(cycle.isNext, c.isNext) && cmp(cycle.number, c.number);
          case "parent":
            if (c.null) return i.parentId === null;
            return i.parentId !== null && i.parentId === byRef(c.id.eq)?.id;
          case "dueDate":
            return i.dueDate !== null && cmp(i.dueDate, c);
          case "updatedAt":
            return cmp(i.updatedAt, { gte: when(c.gte) });
          default:
            throw new Error(`mock: unsupported issue filter ${k}`);
        }
      })();
      if (!ok) return false;
    }
    return true;
  }

  /** NullableUserFilter, as far as lin uses it. */
  function userMatches(u: User, c: any): boolean {
    known(c, ["id", "displayName", "name", "email", "or"]);
    if (c.or && !c.or.some((g: any) => userMatches(u, g))) return false;
    return cmp(u.id, c.id) && cmp(u.displayName, c.displayName) && cmp(u.name, c.name) && cmp(u.email, c.email);
  }

  function runMutation(op: OperationDefinitionNode, vars: Record<string, any>, frags: Fragments) {
    // Linear applies a request with several mutations all or nothing [live]: snapshot, roll back on error.
    const snapshot = { issues: structuredClone(issues), relations: structuredClone(relations) };
    const data: Record<string, unknown> = {};
    for (const sel of op.selectionSet.selections) {
      const field = sel as FieldNode;
      const name = field.name.value;
      const alias = field.alias?.value ?? name;
      const args = Object.fromEntries((field.arguments ?? []).map((a) => [a.name.value, value(a.value, vars)]));
      const h = mutations[name];
      try {
        if (!h) throw new Error(`mock: no mutation ${name}`);
        data[alias] = shape(h(args), field.selectionSet, frags, vars);
      } catch (e) {
        issues = snapshot.issues;
        relations = snapshot.relations;
        return { errors: [{ message: (e as Error).message, path: [alias] }], data: null };
      }
    }
    return { data };
  }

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
      const doc = parse(query);
      const op = doc.definitions.find(
        (d) => d.kind === Kind.OPERATION_DEFINITION && (!operationName || d.name?.value === operationName),
      ) as OperationDefinitionNode;
      const operation = op.name?.value ?? "anonymous";
      const frags: Fragments = Object.fromEntries(
        doc.definitions.filter((d) => d.kind === Kind.FRAGMENT_DEFINITION).map((d) => [d.name.value, d]),
      );
      const fields = op.selectionSet.selections.map((s) => {
        const f = s as FieldNode;
        return f.alias ? `${f.alias.value}:${f.name.value}` : f.name.value;
      });
      requests.push({ operation, variables, authorization: req.headers.get("authorization"), query, fields });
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
      // Defaults declared in the document apply when a variable is not sent.
      const vars: Record<string, any> = {};
      for (const d of op.variableDefinitions ?? []) {
        if (d.defaultValue) vars[d.variable.name.value] = value(d.defaultValue, {});
      }
      Object.assign(vars, variables ?? {});
      const at = faults.findIndex((f) => !f.operation || f.operation === operation);
      const fault = at === -1 ? undefined : faults.splice(at, 1)[0]!;
      if (fault?.status) {
        const body = fault.body ?? { errors: [{ message: "Internal server error", extensions: { code: "INTERNAL_SERVER_ERROR" } }] };
        return Response.json(body, { status: fault.status, headers });
      }
      if (op.operation === "mutation") {
        const result = runMutation(op, vars, frags);
        // Applied, then the answer is lost: the client times out on a write that landed.
        if (fault?.hangMs) await Bun.sleep(fault.hangMs);
        return Response.json(result, { headers });
      }
      if (fault?.hangMs) await Bun.sleep(fault.hangMs);
      const h = queries[operation];
      if (!h) return Response.json({ errors: [{ message: `mock: no handler for ${operation}` }] }, { status: 400, headers });
      try {
        const data = shape(h(vars), op.selectionSet, frags, vars);
        const t = tamper.findIndex((x) => x.operation === operation && (!x.when || x.when(vars)));
        if (t !== -1) tamper.splice(t, 1)[0]!.edit(data, vars);
        return Response.json({ data }, { headers });
      } catch (e) {
        if ((e as { status?: number }).status === 429) {
          return Response.json(
            { errors: [{ message: "Rate limit exceeded", extensions: { code: "RATELIMITED" } }] },
            { status: 429, headers: { ...headers, "retry-after": "40" } },
          );
        }
        return Response.json({ errors: [{ message: (e as Error).message }] }, { status: 200, headers });
      }
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}/graphql`,
    origin: `http://127.0.0.1:${server.port}`,
    requests,
    oauth,
    comments,
    softFail,
    relationSoftFail,
    flags,
    /** Adds an agent (an app user); returns it. `flags.agentsTruncated` makes the agent list say there are more. */
    addAgent: (displayName: string, name = displayName, email = `${displayName.toLowerCase().replace(/\W+/g, "-")}@example.com`): User => {
      const a: User = { id: `user-${100 + extraAgents.length}`, name, displayName, email, app: true };
      extraAgents.push(a);
      return a;
    },
    clearAgents: () => {
      extraAgents.length = 0;
      flags.agentsTruncated = false;
    },
    faults,
    tamper,
    hiddenProjects,
    hiddenMembers,
    issue: (ref: string) => byRef(ref),
    /** `from` blocks/relates to `to` (a "blocked by" is the other way round). Returns the relation id. */
    addRelation: (type: string, from: string, to: string) => {
      const r = { id: crypto.randomUUID(), type, issueId: must(from).id, relatedIssueId: must(to).id };
      relations.push(r);
      return r.id;
    },
    /** Adds `count` new issues blocking (or related to) `ref`, each open by default; returns their identifiers. */
    addBlockers: (ref: string, count: number, type = "blocks") =>
      Array.from({ length: count }, () => {
        const i = issue("ENG", issues.length + 1, "Blocker");
        issues.push(i);
        relations.push({ id: crypto.randomUUID(), type, issueId: i.id, relatedIssueId: must(ref).id });
        return i.identifier;
      }),
    /** Adds `count` labels to the issue (new labels named Bulk 1, Bulk 2, ...). */
    addLabels: (ref: string, count: number) => {
      const i = must(ref);
      for (let n = 1; n <= count; n++) {
        const l = { id: `lb-bulk-${n}`, name: `Bulk ${n}`, isGroup: false, parent: null };
        if (!extraLabels.some((x) => x.id === l.id)) extraLabels.push(l);
        i.labelIds.push(l.id);
      }
    },
    /** Archives an issue: it is hidden from lists unless includeArchived. */
    archive: (ref: string) => {
      must(ref).archivedAt = "2026-12-10T10:00:00.000Z";
    },
    /** Adds `count` teams (T001, T002, ...) that only the `teams` list returns. */
    addTeams: (count: number) => {
      for (let n = 1; n <= count; n++) moreTeams.push({ id: `team-x${n}`, key: `T${String(n).padStart(3, "0")}`, name: `Team ${n}` });
    },
    /** Adds `count` plain issues to a team; returns their identifiers. */
    seed: (teamKey: string, count: number) =>
      Array.from({ length: count }, () => {
        const i = issue(teamKey, issues.length + 1, "Seeded");
        if (teamKey !== "ENG") i.stateId = "ops-st-todo";
        issues.push(i);
        return i.identifier;
      }),
    relations: () => relations,
    stop: () => server.stop(true),
  };
}
