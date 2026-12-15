import { WORKSPACE_NAMES, type StateNode, type UserNode } from "./api/queries.ts";
import { HOUR } from "./cache.ts";
import type { Context } from "./context.ts";
import { LinError } from "./errors.ts";
import type { IssueFilter } from "./gql/graphql.ts";
import { labelName, resolveLabel, resolveName, resolveState, resolveUser, stateFilter, STATE_KEYWORDS, type LabelNode } from "./resolve.ts";
import { Teams } from "./team-info.ts";

/**
 * Names in `issue list` filters follow the same rules as writes (exact, then unique prefix,
 * case-insensitive; ambiguous or unknown is exit 2 with candidates), then filter by the exact name.
 * With `--team` the names come from the team's cached metadata (the same entry writes use); without it,
 * from one workspace-wide request, cached for an hour. A miss on cached names reloads them once.
 * If a list is longer than lin loads and the name isn't in it, the text goes to Linear as an exact name.
 */
type Kind = "states" | "labels" | "projects" | "milestones" | "users";
type Milestone = { id: string; name: string; project: { name: string } };
interface Entry<T> {
  nodes: T[];
  truncated: boolean;
}

const cacheKey = (k: Kind) => `names:v1:${k}`;

/** One item per name (states repeat across teams): resolution then never sees false ambiguity. */
function unique<T>(items: T[], nameOf: (t: T) => string): T[] {
  const seen = new Map<string, T>();
  for (const i of items) if (!seen.has(nameOf(i).toLowerCase())) seen.set(nameOf(i).toLowerCase(), i);
  return [...seen.values()];
}

export class ListNames {
  private readonly teams: Teams;
  private readonly entries = new Map<Kind, Entry<unknown>>();
  private readonly fresh = new Set<Kind>();
  /** Set when a name went to Linear unresolved (the list was truncated). */
  readonly unresolved: string[] = [];

  constructor(
    private readonly ctx: Context,
    private readonly teamKey?: string,
  ) {
    this.teams = new Teams(ctx);
  }

  /** Fails with `team not found` for an unknown --team (cached teams cost nothing, others one request). */
  async checkTeam() {
    if (this.teamKey) await this.teams.get(this.teamKey);
  }

  /** Loads every kind the flags need in one request (cache first). Kinds the team covers are skipped. */
  async prepare(kinds: Kind[]) {
    const workspace = kinds.filter((k) => k === "milestones" || !this.teamKey);
    const missing: Kind[] = [];
    for (const k of workspace) {
      const hit = this.ctx.cache.get<Entry<unknown>>(cacheKey(k), HOUR);
      if (hit?.nodes) this.entries.set(k, hit);
      else missing.push(k);
    }
    if (missing.length) await this.load(missing);
  }

  private async load(kinds: Kind[]) {
    const has = (k: Kind) => kinds.includes(k);
    const d = await this.ctx.client.request(WORKSPACE_NAMES, {
      states: has("states"),
      labels: has("labels"),
      projects: has("projects"),
      milestones: has("milestones"),
      users: has("users"),
    });
    const got: Partial<Record<Kind, { nodes: unknown[]; pageInfo: { hasNextPage: boolean } } | undefined>> = {
      states: d.workflowStates,
      labels: d.issueLabels,
      projects: d.projects,
      milestones: d.projectMilestones,
      users: d.users,
    };
    for (const k of kinds) {
      const c = got[k];
      const entry = { nodes: c?.nodes ?? [], truncated: c?.pageInfo.hasNextPage ?? false };
      this.entries.set(k, entry);
      this.fresh.add(k);
      this.ctx.cache.set(cacheKey(k), entry);
    }
  }

  /** Resolve against the team (if any) or the workspace list; reload once on a miss; undefined = send as is. */
  private async resolve<N, T>(kind: Kind, raw: string, fn: (nodes: N[]) => T): Promise<T | undefined> {
    if (this.teamKey && kind !== "milestones") return this.teams.named(this.teamKey, kind === "users" ? "members" : kind, raw, fn);
    const attempt = () => fn((this.entries.get(kind) as Entry<N>).nodes);
    try {
      return attempt();
    } catch (e) {
      if (!(e instanceof LinError) || !e.code.startsWith("unknown_")) throw e;
      if (!this.fresh.has(kind)) {
        await this.load([kind]);
        try {
          return attempt();
        } catch (again) {
          if (!(again instanceof LinError) || !again.code.startsWith("unknown_")) throw again;
          e = again;
        }
      }
      if (!(this.entries.get(kind) as Entry<N>).truncated) throw e;
      this.unresolved.push(kind);
      return undefined;
    }
  }

  async state(raw: string): Promise<IssueFilter["state"]> {
    if (STATE_KEYWORDS.has(raw.trim().toLowerCase())) return stateFilter(raw);
    const name = await this.resolve<StateNode, string>(
      "states",
      raw,
      (nodes) => resolveState(unique(nodes, (s) => s.name), raw).name,
    );
    return { name: { eqIgnoreCase: name ?? raw.trim() } };
  }

  async label(raw: string): Promise<IssueFilter> {
    const l = await this.resolve<LabelNode, LabelNode>(
      "labels",
      raw,
      (nodes) => resolveLabel(unique(nodes, labelName), raw),
    );
    if (!l) return { labels: { some: { name: { eqIgnoreCase: raw.trim() } } } };
    const name = { eqIgnoreCase: l.name };
    return { labels: { some: l.parent ? { name, parent: { name: { eqIgnoreCase: l.parent.name } } } : { name } } };
  }

  async project(raw: string): Promise<string> {
    const p = await this.resolve<{ id: string; name: string }, string>(
      "projects",
      raw,
      (nodes) => resolveName(unique(nodes, (n) => n.name), raw, "project").name,
    );
    return p ?? raw.trim();
  }

  /**
   * `--assignee <user>`: one of the team's members with --team, else any workspace user, by display name,
   * name or email. A user lin couldn't load is matched on Linear by exact display name, name or email.
   */
  async assignee(raw: string): Promise<IssueFilter["assignee"]> {
    const u = await this.resolve<UserNode, UserNode>("users", raw, (nodes) => resolveUser(nodes, raw));
    if (u) return { id: { eq: u.id } };
    const exact = { eqIgnoreCase: raw.trim() };
    return { or: [{ displayName: exact }, { name: exact }, { email: exact }] };
  }

  /** Milestones are per project; with --project only that project's milestones are candidates. */
  async milestone(raw: string, project?: string): Promise<string> {
    const m = await this.resolve<Milestone, string>("milestones", raw, (nodes) => {
      const mine = project ? nodes.filter((n) => n.project.name.toLowerCase() === project.toLowerCase()) : nodes;
      return resolveName(unique(mine, (n) => n.name), raw, "milestone").name;
    });
    return m ?? raw.trim();
  }
}
