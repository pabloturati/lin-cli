import { ISSUE_CONTEXT, ISSUE_PROJECT, PROJECT_MILESTONES, TEAM_CONTEXT, TEAM_NAME_LOOKUP, type TeamNode, type UserNode } from "./api/queries.ts";
import { HOUR } from "./cache.ts";
import type { Context } from "./context.ts";
import { EXIT, LinError, usage } from "./errors.ts";
import { resolveLabel, resolveName, resolveState, resolveUser, type LabelNode } from "./resolve.ts";

/**
 * Team metadata that writes need to turn names into UUIDs: states, labels (groups flagged), projects,
 * the active and upcoming cycles, members (for --assignee), plus the viewer id. Cached for an hour per team; when a name misses
 * against cached data, the team is reloaded once (per invocation) before the miss becomes an error.
 */
export interface TeamInfo {
  viewerId: string;
  team: TeamNode;
}

const cacheKey = (key: string) => `team:v4:${key.toUpperCase()}`;
const TEAM_KEYS = "team-keys";

export class Teams {
  /** Keys loaded from Linear during this invocation: never refreshed twice. */
  private readonly fresh = new Set<string>();
  private readonly loaded = new Map<string, TeamInfo>();
  /** Teams and milestone lists that came from the disk cache: what a stale id may have come from. */
  private readonly fromCache = new Set<string>();
  /** A reload in flight per team, so parallel misses (several labels) share one request. */
  private readonly reloads = new Map<string, Promise<TeamInfo>>();

  constructor(private readonly ctx: Context) {}

  /** One team, from cache or one request. */
  async get(key: string): Promise<TeamInfo> {
    return (await this.getMany([key])).get(key.toUpperCase())!;
  }

  /** Several teams: cache hits, then every miss in a single request. */
  async getMany(keys: string[]): Promise<Map<string, TeamInfo>> {
    const wanted = [...new Set(keys.map((k) => k.toUpperCase()))];
    const out = new Map<string, TeamInfo>();
    const missing: string[] = [];
    for (const k of wanted) {
      const mem = this.loaded.get(k);
      const hit = mem ?? this.ctx.cache.get<TeamInfo>(cacheKey(k), HOUR);
      if (hit?.team?.labels && hit.team.members) {
        out.set(k, hit);
        if (!mem) this.fromCache.add(cacheKey(k));
      } else missing.push(k);
    }
    if (missing.length) for (const [k, v] of await this.load(missing)) out.set(k, v);
    for (const [k, v] of out) this.loaded.set(k, v);
    return out;
  }

  private async load(keys: string[]): Promise<Map<string, TeamInfo>> {
    const d = await this.ctx.client.request(TEAM_CONTEXT, { keys, n: keys.length });
    const out = new Map<string, TeamInfo>();
    for (const t of d.teams.nodes) out.set(t.key.toUpperCase(), this.store({ viewerId: d.viewer.id, team: t }));
    const lost = keys.filter((k) => !out.has(k));
    if (lost.length) {
      throw new LinError("not_found", EXIT.notFound, `team not found: ${lost.join(", ")}`, "list teams: lin team");
    }
    return out;
  }

  /** Keeps a freshly fetched team (from TeamContext or IssueContext). */
  store(info: TeamInfo): TeamInfo {
    const k = info.team.key.toUpperCase();
    this.fresh.add(k);
    this.loaded.set(k, info);
    this.ctx.cache.set(cacheKey(k), info);
    rememberTeamKey(this.ctx, k);
    return info;
  }

  /** For a UUID ref: one request returns the issue's identifier and its team's metadata. */
  async forIssueUuid(id: string): Promise<{ identifier: string; info: TeamInfo }> {
    const c = await this.ctx.client.request(ISSUE_CONTEXT, { id });
    if (!c.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${id}`);
    return { identifier: c.issue.identifier, info: this.store({ viewerId: c.viewer.id, team: c.issue.team }) };
  }

  /**
   * Runs a name lookup against the team; if it fails with unknown_* on cached data, reloads the team
   * once and tries again. Ambiguity is not retried: a reload would not make a name less ambiguous.
   */
  async resolve<T>(key: string, fn: (info: TeamInfo) => T): Promise<T> {
    const k = key.toUpperCase();
    const info = await this.get(k);
    try {
      return fn(info);
    } catch (e) {
      if (!(e instanceof LinError) || !e.code.startsWith("unknown_")) throw e;
      if (this.fresh.has(k) && !this.reloads.has(k)) throw e;
      return fn(await this.reload(k));
    }
  }

  /** At most one reload per team per invocation, shared by everything that missed at the same time. */
  private reload(k: string): Promise<TeamInfo> {
    let p = this.reloads.get(k);
    if (!p) {
      p = this.load([k]).then((m) => m.get(k)!);
      this.reloads.set(k, p);
    }
    return p;
  }

  /**
   * Linear rejected an id (`stale_reference`): drop every team and milestone list this invocation took
   * from the disk cache, so the next resolution loads them again. False if nothing came from the cache
   * (then a retry would send the same ids).
   */
  invalidate(): boolean {
    if (!this.fromCache.size) return false;
    for (const key of this.fromCache) {
      this.ctx.cache.delete(key);
      if (key.startsWith("team:")) this.loaded.delete(key.split(":").at(-1)!);
    }
    this.fromCache.clear();
    this.reloads.clear();
    return true;
  }

  state(key: string, raw: string) {
    return this.resolve(key, (i) => resolveState(i.team.states.nodes, raw).id);
  }

  async label(key: string, raw: string) {
    return (await this.named<LabelNode, LabelNode>(key, "labels", raw, (nodes) => resolveLabel(nodes, raw))).id;
  }

  async project(key: string, raw: string) {
    return (await this.named<{ id: string; name: string }, { id: string; name: string }>(key, "projects", raw, (nodes) =>
      resolveName(nodes, raw, "project"),
    )).id;
  }

  /**
   * A label or project by name: the team's cached first page, a reload on a miss, then, if the team has
   * more than that page holds, one prefix lookup (TEAM_NAME_LOOKUP) resolved with the same rules.
   */
  async named<N, T>(key: string, kind: "states" | "labels" | "projects" | "members", raw: string, fn: (nodes: N[]) => T): Promise<T> {
    const k = key.toUpperCase();
    try {
      return await this.resolve(k, (i) => fn(i.team[kind].nodes as N[]));
    } catch (e) {
      if (!(e instanceof LinError) || !e.code.startsWith("unknown_") || kind === "states") throw e;
      const team = this.loaded.get(k)?.team;
      if (!team || !team[kind].pageInfo?.hasNextPage) throw e;
      // "Group/Child": the child's own name is what Linear filters on.
      const name = kind === "labels" ? raw.trim().split("/").at(-1)!.trim() : raw.trim();
      const d = await this.ctx.client.request(TEAM_NAME_LOOKUP, {
        key: k,
        name,
        labels: kind === "labels",
        projects: kind === "projects",
        members: kind === "members",
      });
      const found = (d.teams.nodes[0]?.[kind]?.nodes ?? []) as N[];
      try {
        return fn(found);
      } catch (again) {
        // Still unknown: report it against the team's list (the fuller set of candidates).
        if (again instanceof LinError && again.code.startsWith("unknown_")) throw e;
        throw again;
      }
    }
  }

  /** A member of the team by display name, name or email (exact, then unique prefix). */
  user(key: string, raw: string): Promise<UserNode> {
    return this.named<UserNode, UserNode>(key, "members", raw, (nodes) => resolveUser(nodes, raw));
  }

  /** `--assignee`: me (the viewer), none (null) or a member of the team. */
  async assignee(key: string, raw: string): Promise<string | null> {
    const v = raw.trim().toLowerCase();
    if (v === "none") return null;
    if (v === "me") return (await this.get(key)).viewerId;
    return (await this.user(key, raw)).id;
  }

  /** current | next | <number>. Cycles are per team. */
  cycle(key: string, raw: string) {
    return this.resolve(key, (i) => {
      const t = i.team;
      const v = raw.toLowerCase();
      const known = [t.activeCycle, ...t.cycles.nodes].filter((c) => c !== null);
      const listed = [...new Set(known.map((c) => String(c.number)))];
      const fail = (msg: string) =>
        new LinError("unknown_cycle", EXIT.usage, msg, `valid: current, next${listed.length ? ", " + listed.join(", ") : ""}`, {
          candidates: ["current", "next", ...listed],
        });
      if (v === "current") {
        if (!t.activeCycle) throw fail(`team ${t.key} has no active cycle`);
        return t.activeCycle.id;
      }
      if (v === "next") {
        const next = t.cycles.nodes.find((c) => c.isNext);
        if (!next) throw fail(`team ${t.key} has no next cycle`);
        return next.id;
      }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1) throw fail(`not a cycle: ${raw}`);
      const c = known.find((x) => x.number === n);
      if (!c) throw fail(`team ${t.key} has no current or upcoming cycle ${n}`);
      return c.id;
    });
  }

  /** A milestone of a project (by UUID). Milestones are cached per project, reloaded once on a miss. */
  async milestone(projectId: string, raw: string): Promise<string> {
    type M = { name: string; milestones: { id: string; name: string }[] };
    const load = async (): Promise<M> => {
      const d = await this.ctx.client.request(PROJECT_MILESTONES, { id: projectId });
      const m = { name: d.project.name, milestones: d.project.projectMilestones.nodes };
      this.ctx.cache.set(`milestones:${projectId}`, m);
      return m;
    };
    const cached = this.ctx.cache.get<M>(`milestones:${projectId}`, HOUR);
    if (cached) this.fromCache.add(`milestones:${projectId}`);
    const m = cached ?? (await load());
    try {
      return resolveName(m.milestones, raw, "milestone").id;
    } catch (e) {
      if (!cached || !(e instanceof LinError) || e.code !== "unknown_milestone") throw e;
      return resolveName((await load()).milestones, raw, "milestone").id;
    }
  }

  /** The milestone for `issue update --milestone` without `--project`: in the issue's current project. */
  async milestoneOfIssueProject(issueRef: string, raw: string): Promise<string> {
    const d = await this.ctx.client.request(ISSUE_PROJECT, { id: issueRef });
    const p = d.issue.project;
    if (!p) throw usage(`${issueRef} is not in a project, so it has no milestones`, "add --project <name>");
    this.ctx.cache.set(`milestones:${p.id}`, { name: p.name, milestones: p.projectMilestones.nodes });
    return resolveName(p.projectMilestones.nodes, raw, "milestone").id;
  }
}

/** Team keys seen so far, for matching `@branch` names without a request. */
export function knownTeamKeys(ctx: Context): string[] {
  return ctx.cache.get<string[]>(TEAM_KEYS, 30 * 24 * HOUR) ?? [];
}

export function rememberTeamKey(ctx: Context, key: string) {
  const keys = new Set(ctx.cache.peek<string[]>(TEAM_KEYS) ?? []);
  if (keys.has(key)) return;
  keys.add(key);
  ctx.cache.set(TEAM_KEYS, [...keys]);
}
