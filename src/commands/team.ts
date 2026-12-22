import { TEAM_DETAIL, TEAMS } from "../api/queries.ts";
import type { Context, Parsed } from "../context.ts";
import type { TeamsQuery } from "../gql/graphql.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { labelName } from "../resolve.ts";

/** `lin team`: flags and help are in src/commands/index.ts (team). */
export async function run(ctx: Context, args: Parsed): Promise<void> {
  const [key, ...rest] = args.positionals;
  if (rest.length) throw usage(`unexpected argument: ${rest[0]}`);
  if (!key) {
    // Every team: page until Linear says there are no more (100 per page, at most 100 pages). A list that stops
    // early (the page cap, or a page that says there is more but gives no cursor) is never reported as complete.
    const teams: { id: string; key: string; name: string }[] = [];
    let after: string | null = null;
    let more = false;
    for (let page = 0; page < 100; page++) {
      const d: TeamsQuery = await ctx.client.request(TEAMS, { after });
      teams.push(...d.teams.nodes);
      more = d.teams.pageInfo.hasNextPage;
      after = d.teams.pageInfo.endCursor ?? null;
      if (!more || !after) break;
    }
    if (more) {
      ctx.warn("incomplete_list", `only ${teams.length} teams were read; Linear has more`, { count: teams.length });
    }
    if (ctx.json) ctx.out.list(teams.map((t) => ({ id: t.id, key: t.key, name: t.name })), { hasNextPage: more, endCursor: more ? after : null });
    else for (const t of teams) ctx.out.line(`${t.key}  ${t.name}`);
    return;
  }
  const d = await ctx.client.request(TEAM_DETAIL, { key });
  const t = d.teams.nodes[0];
  if (!t) throw new LinError("not_found", EXIT.notFound, `team not found: ${key}`, "list teams: lin team");
  const states = [...t.states.nodes].sort((a, b) => a.position - b.position);
  // Assignable labels only, named the way --label takes them.
  const labels = t.labels.nodes.filter((l) => !l.isGroup);
  const members = t.members.nodes;
  const more = { states: t.states.pageInfo.hasNextPage, labels: t.labels.pageInfo.hasNextPage, members: t.members.pageInfo.hasNextPage };
  const cut = Object.keys(more).filter((k) => more[k as keyof typeof more]);
  if (ctx.json) {
    ctx.out.json({
      id: t.id,
      key: t.key,
      name: t.name,
      states: states.map((s) => ({ id: s.id, name: s.name, type: s.type, position: s.position })),
      labels: labels.map((l) => ({ id: l.id, name: labelName(l) })),
      members: members.map((m) => ({ id: m.id, name: m.name, displayName: m.displayName })),
      ...(cut.length ? { incomplete: cut } : {}),
    });
    return;
  }
  const tail = (b: boolean) => (b ? " (more not shown)" : "");
  ctx.out.line(`${t.key}  ${t.name}`);
  ctx.out.line(`states: ${states.map((s) => `${s.name} (${s.type})`).join(", ")}${tail(more.states)}`);
  ctx.out.line(`labels: ${labels.map(labelName).join(", ") || "none"}${tail(more.labels)}`);
  ctx.out.line(`members: ${members.map((m) => m.displayName).join(", ")}${tail(more.members)}`);
}
