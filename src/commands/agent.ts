import { COMMENT_CREATE, COMMENT_UPDATE } from "../api/queries.ts";
import { one, str, type Command, type Context } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { resolveRef } from "../branch.ts";
import { clearRun, getRun, saveRun, type Run } from "../state.ts";

/**
 * Comment mode (proposal §2.2, mode D): the agent's run shows up as ONE comment on the issue,
 * edited in place as the plan moves. Needs no hosted service and no agent app: just the user's key.
 * Native agent sessions (mode A) come later and need a registered agent app.
 */

const DEFAULT_PLAN = ["Understand the issue", "Make changes", "Verify", "Open PR"];

const START_CONTEXT = /* GraphQL */ `
  query AgentStart($id: String!) { viewer { name } issue(id: $id) { id identifier } }
`;

type Status = { kind: "working" } | { kind: "done"; summary: string; pr?: string } | { kind: "failed"; error: string; pr?: string };

function render(run: Run, status: Status): string {
  const now = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const label = status.kind === "working" ? "🟡 Working" : status.kind === "done" ? "✅ Done" : "🔴 Stopped";
  const lines = [
    `🤖 **${run.agent}** is working on this issue through \`lin\`, run by ${run.runBy}.`,
    "",
    `**Status:** ${label} · updated ${now}`,
    "",
    "**Plan**",
    ...run.plan.map((s, i) => `- [${s.done ? "x" : " "}] ${s.text}${run.active === i && !s.done && status.kind === "working" ? " ← now" : ""}`),
  ];
  const notes = run.notes.slice(-3);
  if (notes.length) lines.push("", "**Latest notes**", ...notes.map((n) => `- ${n.at.slice(11, 16)} ${n.text}`));
  if (status.kind === "done") lines.push("", "**Summary**", status.summary);
  if (status.kind === "failed") lines.push("", "**Why it stopped**", status.error);
  if (status.kind !== "working" && status.pr) lines.push("", `**Pull request:** ${status.pr}`);
  return lines.join("\n");
}

async function push(ctx: Context, run: Run, status: Status) {
  await ctx.client.request(COMMENT_UPDATE, { id: run.commentId, input: { body: render(run, status) } });
}

function parsePlan(raw: string[]): { text: string; done: boolean }[] {
  const steps = raw.flatMap((r) => r.split(";")).map((s) => s.trim()).filter(Boolean);
  if (steps.length > 12) throw usage("a plan has at most 12 steps");
  return steps.map((text) => ({ text, done: false }));
}

function current(): Run {
  const run = getRun();
  if (!run) throw new LinError("no_active_run", EXIT.usage, "no run in this worktree", "start one: lin agent start ENG-123");
  return run;
}

function report(ctx: Context, run: Run, extra: Record<string, unknown> = {}) {
  if (ctx.json) ctx.out.json({ issue: run.identifier, comment: run.commentUrl, plan: run.plan, active: run.active, ...extra });
  else ctx.out.line(`${run.identifier}: ${run.plan.filter((s) => s.done).length}/${run.plan.length} steps done · ${run.commentUrl}`);
}

export const agentStart: Command = {
  id: "agent.start",
  path: ["agent", "start"],
  summary: "Show this coding run on the issue as one live comment",
  options: { plan: { type: "string" }, agent: { type: "string" } },
  help: `Examples:
  lin agent start ENG-123
  lin agent start ENG-123 --plan "Reproduce; Fix; Add test" --agent "Claude Code"

Posts one comment on the issue and keeps editing it: plan, status, notes, summary.
One run per git worktree. Running start again for the same issue reuses the comment.

Flags:
  --plan "a; b; c"   steps (default: ${DEFAULT_PLAN.join("; ")})
  --agent <name>     shown in the comment (default: $LIN_AGENT_NAME or "Coding agent")`,
  async run(ctx, args) {
    const ref = await resolveRef(ctx, one(args, "issue reference, e.g. ENG-123"));
    const planArg = str(args.values.plan);
    const existing = getRun();
    if (existing && existing.identifier === ref) {
      if (planArg) {
        existing.plan = parsePlan([planArg]);
        existing.active = 0;
      }
      await push(ctx, existing, { kind: "working" });
      saveRun(existing);
      return report(ctx, existing, { reused: true });
    }
    if (existing) {
      throw usage(`this worktree already has a run on ${existing.identifier}`, "finish it first: lin agent end --summary ...");
    }
    const c = await ctx.client.request<{ viewer: { name: string }; issue: { id: string; identifier: string } | null }>(
      START_CONTEXT,
      { id: ref },
    );
    if (!c.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${ref}`);
    const run: Run = {
      issueId: c.issue.id,
      identifier: c.issue.identifier,
      commentId: crypto.randomUUID(), // client-chosen id: a retried create cannot make a second comment
      commentUrl: "",
      agent: str(args.values.agent) || process.env.LIN_AGENT_NAME || "Coding agent",
      runBy: c.viewer.name,
      startedAt: new Date().toISOString(),
      plan: planArg ? parsePlan([planArg]) : DEFAULT_PLAN.map((text) => ({ text, done: false })),
      active: 0,
      notes: [],
    };
    const d = await ctx.client.request<{ commentCreate: { comment: { id: string; url: string } } }>(COMMENT_CREATE, {
      input: { id: run.commentId, issueId: run.issueId, body: render(run, { kind: "working" }) },
    });
    run.commentUrl = d.commentCreate.comment.url;
    saveRun(run);
    report(ctx, run);
  },
};

export const agentPlan: Command = {
  id: "agent.plan",
  path: ["agent", "plan"],
  summary: "Replace the plan, tick steps or add a note",
  options: {
    done: { type: "string", multiple: true },
    active: { type: "string" },
    note: { type: "string" },
  },
  help: `Examples:
  lin agent plan "Reproduce" "Fix" "Add test"     replace the plan
  lin agent plan --done 1 --active 2               tick step 1, work on step 2
  lin agent plan --note "Root cause: stale token"  add a short note

Steps are numbered from 1. Updates the run's comment in place.`,
  async run(ctx, args) {
    const run = current();
    const done = (args.values.done as string[] | undefined) ?? [];
    const active = str(args.values.active);
    const note = str(args.values.note);
    if (!args.positionals.length && !done.length && !active && !note) {
      throw usage("nothing to change", "pass steps, --done <n>, --active <n> or --note <text>");
    }
    if (args.positionals.length) {
      run.plan = parsePlan(args.positionals);
      run.active = 0;
    }
    const step = (raw: string) => {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > run.plan.length) throw usage(`no step ${raw}; the plan has ${run.plan.length}`);
      return n - 1;
    };
    for (const d of done) run.plan[step(d)]!.done = true;
    if (active) run.active = step(active);
    else if (done.length) {
      const next = run.plan.findIndex((s) => !s.done);
      run.active = next === -1 ? null : next;
    }
    if (note) run.notes.push({ at: new Date().toISOString(), text: note.slice(0, 280) });
    await push(ctx, run, { kind: "working" });
    saveRun(run);
    report(ctx, run);
  },
};

export const agentEnd: Command = {
  id: "agent.end",
  path: ["agent", "end"],
  summary: "Finish the run with a summary (or an error)",
  options: { summary: { type: "string" }, error: { type: "string" }, pr: { type: "string" } },
  help: `Examples:
  lin agent end --summary "Fixed the redirect loop; added a regression test" --pr https://github.com/o/r/pull/42
  lin agent end --error "Could not reproduce on main"

Flags:
  --summary <md>|-   what was done (ticks every step)
  --error <text>     why the run stopped
  --pr <url>         link a pull request`,
  async run(ctx, args) {
    const summary = await ctx.text(str(args.values.summary));
    const error = str(args.values.error);
    if (!summary === !error) throw usage("pass exactly one of --summary or --error");
    const run = current();
    const pr = str(args.values.pr);
    if (summary) run.plan.forEach((s) => (s.done = true));
    run.active = null;
    await push(ctx, run, summary ? { kind: "done", summary, pr } : { kind: "failed", error: error!, pr });
    clearRun();
    report(ctx, run, { ended: summary ? "done" : "failed" });
  },
};
