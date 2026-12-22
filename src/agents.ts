import { AGENT_NAMES, type UserNode } from "./api/queries.ts";
import { HOUR } from "./cache.ts";
import type { Context } from "./context.ts";
import { EXIT, LinError, usage } from "./errors.ts";
import { resolveUser } from "./resolve.ts";

/**
 * `--delegate <name>`: the name of an agent. Linear's `delegateId` is the UUID of an agent (app) user, so
 * a name is matched against the workspace's app users only (`users(filter: {app: {eq: true}})`), with the
 * same rules as other user names: display name, name or email; exact, then unique prefix; any case.
 * Whether app users also appear in team member lists is not documented, so team members are not used.
 */
const KEY = "agents:v1";

interface Entry {
  nodes: UserNode[];
  truncated: boolean;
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

  /** The agent's user id. A miss on cached names reloads them once. */
  async resolve(raw: string): Promise<UserNode> {
    const v = raw.trim().toLowerCase();
    if (v === "me" || v === "") {
      throw usage(v ? "--delegate me is only for issue list" : "--delegate is empty", "name an agent (an app user), pass its UUID, or none");
    }
    this.entry ??= this.ctx.cache.get<Entry>(KEY, HOUR);
    const entry = this.entry ?? (await this.load());
    try {
      return resolveUser(entry.nodes, raw);
    } catch (e) {
      if (!(e instanceof LinError) || e.code !== "unknown_user") throw e;
      const all = this.fresh ? entry : await this.load();
      try {
        return resolveUser(all.nodes, raw);
      } catch (again) {
        if (!(again instanceof LinError) || again.code !== "unknown_user") throw again;
        const candidates = all.nodes.map((u) => u.displayName);
        throw new LinError(
          "unknown_user",
          EXIT.usage,
          `unknown agent: ${raw}`,
          all.truncated
            ? "this workspace has more agents than lin loads: pass the agent's UUID"
            : candidates.length
              ? `--delegate takes an agent (an app user): ${candidates.join(", ")}, a UUID, or none`
              : "this workspace has no agents (app users) lin can see: pass the agent's UUID, or none",
          { candidates },
        );
      }
    }
  }
}

const memo = new WeakMap<Context, Agents>();
/** One per invocation, so a multi-team batch loads the names once. */
export const agentsOf = (ctx: Context): Agents => memo.get(ctx) ?? memo.set(ctx, new Agents(ctx)).get(ctx)!;
