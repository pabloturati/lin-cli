import { TEAM_DETAIL, TEAMS } from "../api/queries.ts";
import type { Command } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { labelName } from "../resolve.ts";

export const team: Command = {
  id: "team",
  path: ["team"],
  summary: "List teams, or show one team's states, labels and members",
  options: {},
  help: `Examples:
  lin team            list teams (key, name)
  lin team ENG        workflow states with types, labels, members
  lin team ENG --json

Labels inside a group print as Group/Label (what --label takes); groups themselves can't be assigned.
At most 50 labels and 50 members are shown; "(more not shown)" says when there are more.`,
  async run(ctx, args) {
    const [key, ...rest] = args.positionals;
    if (rest.length) throw usage(`unexpected argument: ${rest[0]}`);
    if (!key) {
      const d = await ctx.client.request(TEAMS);
      for (const t of d.teams.nodes) {
        if (ctx.json) ctx.out.json(t);
        else ctx.out.line(`${t.key}  ${t.name}`);
      }
      return;
    }
    const d = await ctx.client.request(TEAM_DETAIL, { key });
    const t = d.teams.nodes[0];
    if (!t) throw new LinError("not_found", EXIT.notFound, `team not found: ${key}`, "list teams: lin team");
    const states = [...t.states.nodes].sort((a, b) => a.position - b.position);
    // Assignable labels only, named the way --label takes them.
    const labels = t.labels.nodes.filter((l) => !l.isGroup).map(labelName);
    const members = t.members.nodes.map((m) => m.displayName);
    const more = { labels: t.labels.pageInfo.hasNextPage, members: t.members.pageInfo.hasNextPage };
    if (ctx.json) {
      ctx.out.json({
        id: t.id,
        key: t.key,
        name: t.name,
        states: states.map((s) => ({ name: s.name, type: s.type })),
        labels,
        members,
        ...(more.labels || more.members ? { truncated: Object.keys(more).filter((k) => more[k as keyof typeof more]) } : {}),
      });
      return;
    }
    const tail = (b: boolean) => (b ? " (more not shown)" : "");
    ctx.out.line(`${t.key}  ${t.name}`);
    ctx.out.line(`states: ${states.map((s) => `${s.name} (${s.type})`).join(", ")}`);
    ctx.out.line(`labels: ${labels.join(", ") || "none"}${tail(more.labels)}`);
    ctx.out.line(`members: ${members.join(", ")}${tail(more.members)}`);
  },
};
