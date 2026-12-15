import { one, str, type Command, type Context, type Parsed } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { resolveRef } from "../branch.ts";
import { advanceTo, detectAgent, markEnded, newRun, PHASES, render, resolvePending, syncRun, type Final } from "../run.ts";
import { worktreeKey } from "../git.ts";
import { clearRun, getRun, updateRun, type Run } from "../state.ts";

/**
 * Comment mode (proposal §2.2, mode D): the agent's run shows up as ONE comment on the issue,
 * edited in place as the plan moves. Needs no hosted service and no agent app: just the user's key.
 * Native agent sessions (mode A) come later and need a registered agent app.
 *
 * These commands share the run with the harness hooks (`lin agent hook`, src/commands/hook.ts): a hook
 * may have created a local run (not posted yet) or already posted the comment; start/plan/end reuse it.
 *
 * `--dry-run` applies the change to a copy of the run and prints the comment body and the operation
 * (CommentCreate or CommentUpdate): no state is written and nothing is sent.
 */

const DRY_RUN = { "dry-run": { type: "boolean" } } as const;

/**
 * Limits on what an agent can put in the run comment (security review v1 H3: the recipes auto-allow plan and
 * end, which only ever edit this worktree's run comment, so they stay a small channel).
 */
export const LIMITS = { steps: 12, step: 200, agent: 60, summary: 4000, error: 1000 };

function capped(flag: string, value: string, max: number): string {
  if (value.length > max) throw usage(`${flag} is ${value.length} characters; at most ${max}`, "shorten it");
  return value;
}

function parsePlan(raw: string[]): { text: string; done: boolean }[] {
  const steps = raw.flatMap((r) => r.split(";")).map((s) => s.trim()).filter(Boolean);
  if (steps.length > LIMITS.steps) throw usage(`a plan has at most ${LIMITS.steps} steps`);
  return steps.map((text) => ({ text: capped("a plan step", text, LIMITS.step), done: false }));
}

/** A pull request link: an https URL, nothing else. */
function prUrl(raw: string): string {
  let u: URL | undefined;
  try {
    u = new URL(raw);
  } catch {
    // handled below
  }
  if (!u || u.protocol !== "https:" || /\s/.test(raw) || raw.length > 500) throw usage("--pr must be an https:// URL");
  return u.href;
}

function noRun(): LinError {
  return new LinError("no_active_run", EXIT.usage, "no run in this worktree", "start one: lin agent start ENG-123");
}

function report(ctx: Context, run: Run, extra: Record<string, unknown> = {}) {
  if (ctx.json) ctx.out.json({ issue: run.identifier, comment: run.commentUrl, plan: run.plan, active: run.active, ...extra });
  else ctx.out.line(`${run.identifier}: ${run.plan.filter((s) => s.done).length}/${run.plan.length} steps done · ${run.commentUrl}`);
}

async function push(ctx: Context, key: string, final?: Final): Promise<Run> {
  // A hook may have started this run from the branch before knowing the issue.
  if ((await resolvePending(key, ctx)) === "missing") throw new LinError("not_found", EXIT.notFound, "no issue matches this branch");
  const r = await syncRun(key, ctx.client, "explicit", final);
  if (r.result === "missing_issue") throw new LinError("not_found", EXIT.notFound, "issue not found");
  if (r.result === "busy") throw new LinError("busy", EXIT.network, "a hook is posting this run's comment right now", "retry in a few seconds");
  if (!r.run) throw noRun();
  return r.run;
}

/**
 * Applies `change` to this worktree's run: under the state lock, or (with --dry-run) to a copy, printing
 * what would be sent. Returns the run, or null after a dry run.
 */
function change(ctx: Context, args: Parsed, key: string, fn: (run: Run | undefined) => Run, final?: Final): Run | null {
  if (!args.values["dry-run"]) {
    updateRun(key, fn);
    return getRun(key) ?? null;
  }
  const before = getRun(key);
  const run = fn(before ? structuredClone(before) : undefined);
  ctx.out.json({
    dryRun: true,
    operation: run.local ? "CommentCreate" : "CommentUpdate",
    issue: run.identifier,
    body: render({ ...run, runBy: run.runBy || "you" }, final),
  });
  return null;
}

export const agentStart: Command = {
  id: "agent.start",
  path: ["agent", "start"],
  summary: "Show this coding run on the issue as one live comment",
  options: { plan: { type: "string" }, agent: { type: "string" }, ...DRY_RUN },
  help: `Examples:
  lin agent start ENG-123
  lin agent start ENG-123 --plan "Reproduce; Fix; Add test" --agent "Claude Code"

Posts one comment on the issue and keeps editing it: plan, status, notes, summary.
One run per git worktree. Running start again for the same issue reuses the comment,
including one that lin's harness hooks started.

Flags:
  --plan "a; b; c"   steps (default: ${PHASES.join("; ")})
  --agent <name>     shown in the comment (default: $LIN_AGENT_NAME or the detected harness)
  --dry-run          print the comment it would post; change nothing`,
  async run(ctx, args) {
    const ref = await resolveRef(ctx, one(args, "issue reference, e.g. ENG-123"));
    const planArg = str(args.values.plan);
    const agentArg = str(args.values.agent);
    if (agentArg) capped("--agent", agentArg, LIMITS.agent);
    const plan = planArg ? parsePlan([planArg]) : undefined;
    const key = worktreeKey();
    let reused = false;
    const applied = change(ctx, args, key, (existing) => {
      const same = existing !== undefined && (existing.identifier === ref || existing.issueId === ref);
      if (existing && !same && !existing.local) {
        throw usage(`this worktree already has a run on ${existing.identifier}`, "finish it first: lin agent end --summary ...");
      }
      // A local run for another issue (hooks guessed from the branch, nothing posted yet) is replaced.
      reused = same && !existing.local;
      const run = same ? existing : newRun(ref, agentArg || detectAgent());
      if (agentArg) run.agent = agentArg;
      if (plan) {
        run.plan = plan;
        run.active = 0;
        run.planSource = "explicit";
      }
      run.status = "working";
      delete run.since;
      return run;
    });
    if (!applied) return;
    const run = await push(ctx, key);
    report(ctx, run, reused ? { reused: true } : {});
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
    ...DRY_RUN,
  },
  help: `Examples:
  lin agent plan "Reproduce" "Fix" "Add test"     replace the plan
  lin agent plan --done 1 --active 2               tick step 1, work on step 2
  lin agent plan --note "Root cause: stale token"  add a short note

Steps are numbered from 1. Updates the run's comment in place (--dry-run: print it instead).
Your plan wins over the automatic one from hooks and harness task lists.`,
  async run(ctx, args) {
    const done = (args.values.done as string[] | undefined) ?? [];
    const active = str(args.values.active);
    const note = str(args.values.note);
    if (!args.positionals.length && !done.length && !active && !note) {
      throw usage("nothing to change", "pass steps, --done <n>, --active <n> or --note <text>");
    }
    const key = worktreeKey();
    const applied = change(ctx, args, key, (run) => {
      if (!run) throw noRun();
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
      run.planSource = "explicit";
      run.status = "working";
      delete run.since;
      return run;
    });
    if (!applied) return;
    report(ctx, await push(ctx, key));
  },
};

export const agentEnd: Command = {
  id: "agent.end",
  path: ["agent", "end"],
  noPositionals: true,
  summary: "Finish the run with a summary (or an error)",
  options: { summary: { type: "string" }, error: { type: "string" }, pr: { type: "string" }, ...DRY_RUN },
  help: `Examples:
  lin agent end --summary "Fixed the redirect loop; added a regression test" --pr https://github.com/o/r/pull/42
  lin agent end --error "Could not reproduce on main"

Flags:
  --summary <md>|-   what was done (ticks every step; at most 4000 characters)
  --error <text>     why the run stopped
  --pr <url>         link a pull request
  --dry-run          print the final comment; change nothing

Only end finishes a run: when the harness session closes, hooks mark it Paused instead.`,
  async run(ctx, args) {
    const summary = await ctx.text(str(args.values.summary), "--summary");
    const error = str(args.values.error);
    if (!summary === !error) throw usage("pass exactly one of --summary or --error");
    if (summary) capped("--summary", summary, LIMITS.summary);
    if (error) capped("--error", error, LIMITS.error);
    const rawPr = str(args.values.pr);
    const pr = rawPr ? prUrl(rawPr) : undefined;
    const key = worktreeKey();
    const final: Final = summary ? { kind: "done", summary } : { kind: "failed", error: error! };
    const applied = change(
      ctx,
      args,
      key,
      (run) => {
        if (!run) throw noRun();
        if (pr) {
          run.pr = pr;
          advanceTo(run, PHASES.length - 1); // phase plan only: a PR means "Open PR"
        }
        if (summary) run.plan.forEach((s) => (s.done = true));
        run.active = null;
        return run;
      },
      final,
    );
    if (!applied) return;
    const run = await push(ctx, key, final);
    clearRun(key);
    markEnded(key, run);
    report(ctx, run, { ended: summary ? "done" : "failed" });
  },
};
