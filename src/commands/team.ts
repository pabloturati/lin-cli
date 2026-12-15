import { TEAM_DETAIL, TEAMS } from "../api/queries.ts";
import type { Command } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";

interface TeamDetail {
  id: string;
  key: string;
  name: string;
  states: { nodes: { name: string; type: string; position: number }[] };
  labels: { nodes: { name: string }[] };
  members: { nodes: { name: string; displayName: string }[] };
}

export const team: Command = {
  id: "team",
  path: ["team"],
  summary: "List teams, or show one team's states, labels and members",
  options: {},
  help: `Examples:
  lin team            list teams (key, name)
  lin team ENG        workflow states with types, labels, members
  lin team ENG --json`,
  async run(ctx, args) {
    const [key, ...rest] = args.positionals;
    if (rest.length) throw usage(`unexpected argument: ${rest[0]}`);
    if (!key) {
      const d = await ctx.client.request<{ teams: { nodes: { id: string; key: string; name: string }[] } }>(TEAMS);
      for (const t of d.teams.nodes) {
        if (ctx.json) ctx.out.json(t);
        else ctx.out.line(`${t.key}  ${t.name}`);
      }
      return;
    }
    const d = await ctx.client.request<{ teams: { nodes: TeamDetail[] } }>(TEAM_DETAIL, { key });
    const t = d.teams.nodes[0];
    if (!t) throw new LinError("not_found", EXIT.notFound, `team not found: ${key}`, "list teams: lin team");
    const states = [...t.states.nodes].sort((a, b) => a.position - b.position);
    if (ctx.json) {
      ctx.out.json({
        id: t.id,
        key: t.key,
        name: t.name,
        states: states.map((s) => ({ name: s.name, type: s.type })),
        labels: t.labels.nodes.map((l) => l.name),
        members: t.members.nodes.map((m) => m.displayName),
      });
      return;
    }
    ctx.out.line(`${t.key}  ${t.name}`);
    ctx.out.line(`states: ${states.map((s) => `${s.name} (${s.type})`).join(", ")}`);
    ctx.out.line(`labels: ${t.labels.nodes.map((l) => l.name).join(", ") || "none"}`);
    ctx.out.line(`members: ${t.members.nodes.map((m) => m.displayName).join(", ")}`);
  },
};
