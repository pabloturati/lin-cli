import { AGENT_NAMES, type UserNode } from "./api/queries.ts";
import { HOUR } from "./cache.ts";
import type { Context } from "./context.ts";
import { EXIT, LinError, usage } from "./errors.ts";
import { matchUsers } from "./resolve.ts";

/**
 * `--delegate <name>`: the name of an agent. Linear's `delegateId` is the UUID of an agent (app) user, so
 * a name is matched against the workspace's app users only (`users(filter: {app: {eq: true}})`), with the
 * same rules as other user names: display name, name or email; exact, then unique prefix; any case.
 * Whether app users also appear in team member lists is not documented, so team members are not used.
 *
 * A name fails closed. lin reads the first 250 agents. If Linear says there are more, lin cannot prove that a
 * match in the loaded page is the only one, so every name is refused (`ambiguous`, pass the UUID). Two or more
 * matches are refused too, with the matching agents as candidates. lin never picks one. A UUID is never looked up.
 */
const KEY = "agents:v1";

interface Entry {
  nodes: UserNode[];
  truncated: boolean;
}

/** Display names, or `name (id)` where a display name is shared: the candidates must tell the agents apart. */
function candidateNames(users: UserNode[]): string[] {
  return users.map((u) => (users.filter((x) => x.displayName === u.displayName).length > 1 ? `${u.displayName} (${u.id})` : u.displayName));
}

export class Agents {
  private entry: Entry | undefined;
  private fresh = false;

  constructor(private readonly ctx: Context) {}

  private async load(): Promise<Entry> {
    const d = await this.ctx.client.request(AGENT_NAMES, { filter: { app: { eq: true } } });
    this.entry = { nodes: d.users.nodes, truncated: d.users.pageInfo.hasNextPage };
    this.fresh = true;
    this.ctx.cache.set(KEY, this.entry);
    return this.entry;
  }

  /** The agent's user. A miss, or a truncated list, on cached names reloads them once. A name that cannot be proven unique is refused. */
  async resolve(raw: string): Promise<UserNode> {
    const v = raw.trim().toLowerCase();
    if (v === "me" || v === "") {
      throw usage(v ? "--delegate me is only for issue list" : "--delegate is empty", "name an agent (an app user), pass its UUID, or none");
    }
    this.entry ??= this.ctx.cache.get<Entry>(KEY, HOUR);
    let entry = this.entry ?? (await this.load());
    // A truncated list may be out of date (more agents were added, or removed): look once more before refusing.
    if (entry.truncated && !this.fresh) entry = await this.load();
    if (entry.truncated) throw this.tooMany(raw, entry);
    try {
      return this.pick(entry, raw);
    } catch (e) {
      if (!(e instanceof LinError) || e.code !== "unknown_user" || this.fresh) throw e;
    }
    // Not in the cached names: reload once.
    const all = await this.load();
    if (all.truncated) throw this.tooMany(raw, all);
    return this.pick(all, raw);
  }

  private pick(entry: Entry, raw: string): UserNode {
    const { exact, matches } = matchUsers(entry.nodes, raw);
    if (exact.length === 1) return exact[0]!;
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      const candidates = candidateNames(matches);
      throw new LinError("ambiguous", EXIT.usage, `ambiguous agent: ${raw}`, `${candidates.join(", ")} all match: pass the agent's UUID`, { candidates });
    }
    const candidates = entry.nodes.map((u) => u.displayName);
    throw new LinError(
      "unknown_user",
      EXIT.usage,
      `unknown agent: ${raw}`,
      candidates.length
        ? `--delegate takes an agent (an app user): ${candidates.join(", ")}, a UUID, or none`
        : "this workspace has no agents (app users) lin can see: pass the agent's UUID, or none",
      { candidates },
    );
  }

  private tooMany(raw: string, entry: Entry): LinError {
    const candidates = candidateNames(matchUsers(entry.nodes, raw).matches);
    return new LinError(
      "ambiguous",
      EXIT.usage,
      `cannot tell which agent is ${raw}: this workspace has more agents than lin loads (${entry.nodes.length})`,
      "pass the agent's UUID: lin cannot prove that a name matches only one agent",
      candidates.length ? { candidates } : {},
    );
  }
}

const memo = new WeakMap<Context, Agents>();
/** One per invocation, so a multi-team batch loads the names once. */
export const agentsOf = (ctx: Context): Agents => memo.get(ctx) ?? memo.set(ctx, new Agents(ctx)).get(ctx)!;
