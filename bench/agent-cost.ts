/**
 * What a real agent costs: Claude Code answers the same questions about Linear with `lin` and with Linear's
 * official MCP server, and the token counts it reports are priced. Unlike the other bench scripts, a model is
 * in the loop, so every run SPENDS MONEY (or plan usage): about $3 for the default 5 runs plus a warm-up.
 *
 *   npx bun bench/agent-cost.ts [--runs 5] [--tasks quick,day] [--read-issue MYP-11] [--model claude-opus-5-5]
 *                               [--effort medium] [--max-usd 10] [--out bench/results]
 *
 * Needs `claude` (Claude Code) signed in, `lin auth login`, and Linear's MCP server authorised in Claude Code
 * (`claude mcp add --transport http linear https://mcp.linear.app/mcp`, then /mcp).
 *
 * Fairness: same model, effort, prompts and built-in tools on both sides; no user settings, hooks, skills or
 * CLAUDE.md. lin's side gets `lin skill` (the primer) in the system prompt. MCP's side gets the hosted server
 * with Claude Code's default on-demand tool loading. The order alternates per run, and the first round only
 * warms the prompt cache and is discarded.
 *
 * Safety: only read commands and read tools are allowed, so nothing in Linear can change. The agent's answers
 * are checked and then dropped; only counts, the calls it made and whether the lists were right are written,
 * anonymised.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { Anonymiser, fail, LIN, log, MCP_URL, ROOT, round, runLin, TEAM, TOOL_PREFIX, WRITE_ISSUE } from "./lib/harness.ts";

export type Arm = "lin" | "mcp";
export type Task = "quick" | "day";

export interface Usage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export interface Ask {
  question: string;
  usage: Usage;
  /** What Claude Code reported for this question, USD. */
  reportedUsd: number;
  requests: number;
  seconds: number;
  calls: { tool: string; input: unknown }[];
  denied: number;
}

export interface Session {
  arm: Arm;
  task: Task;
  run: number;
  asks: Ask[];
  /** Every expected issue was listed: finished issues (quick, day), open issues (day). */
  listsCorrect: boolean;
}

/** USD per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing on 2026-12-15. */
export const PRICES: Record<string, { input: number; write5m: number; write1h: number; read: number; output: number }> = {
  "claude-opus-5-5": { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  "claude-sonnet-5-5": { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
};

const READ_TOOLS = [
  "list_issues", "get_issue", "list_comments", "list_issue_statuses", "get_issue_status", "list_teams", "get_team",
  "list_users", "get_user", "whoami", "list_projects", "get_project", "get_workspace", "list_issue_labels",
];
const READ_COMMANDS = ["lin issue list:*", "lin issue view:*", "lin team:*", "lin skill:*", "lin --help"];

export const questions = (task: Task, readIssue: string): string[] =>
  task === "quick"
    ? [`Which issues has my team finished in Linear? The team is ${TEAM}. Give me each number and title.`]
    : [
        `I'm starting my day. Which Linear issues do I have open? My team is ${TEAM}.`,
        "And which ones has the team finished?",
        `What is ${readIssue} about? Two sentences.`,
        `Read ${WRITE_ISSUE} and its comments. Where does it stand?`,
        "What changed in the team in the last 7 days?",
        "Based on all that, what should I work on first? One short paragraph.",
      ];

export function price(u: Usage, model: string, ttl: "5m" | "1h"): number {
  const p = PRICES[model];
  if (!p) return NaN;
  return (u.input * p.input + u.cacheWrite * (ttl === "5m" ? p.write5m : p.write1h) + u.cacheRead * p.read + u.output * p.output) / 1e6;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function summarise(sessions: Session[], model: string) {
  const out: Record<string, unknown>[] = [];
  for (const task of ["quick", "day"] as Task[])
    for (const arm of ["lin", "mcp"] as Arm[]) {
      const s = sessions.filter((x) => x.task === task && x.arm === arm);
      if (!s.length) continue;
      const total = (x: Session, f: (a: Ask) => number) => x.asks.reduce((n, a) => n + f(a), 0);
      const usage: Usage = {
        input: mean(s.map((x) => total(x, (a) => a.usage.input))),
        cacheWrite: mean(s.map((x) => total(x, (a) => a.usage.cacheWrite))),
        cacheRead: mean(s.map((x) => total(x, (a) => a.usage.cacheRead))),
        output: mean(s.map((x) => total(x, (a) => a.usage.output))),
      };
      const reported = s.map((x) => total(x, (a) => a.reportedUsd));
      const calls = s.flatMap((x) => x.asks.flatMap((a) => a.calls));
      const reads = calls.filter((c) => /(list_issues|get_issue)$/.test(c.tool));
      out.push({
        task,
        arm,
        runs: s.length,
        usdApiKey: round(price(usage, model, "5m"), 4),
        usdSubscriptionRate: round(price(usage, model, "1h"), 4),
        usdReported: { mean: round(mean(reported), 4), min: round(Math.min(...reported), 4), max: round(Math.max(...reported), 4) },
        meanTokens: Object.fromEntries(Object.entries(usage).map(([k, v]) => [k, Math.round(v)])),
        meanRequests: round(mean(s.map((x) => total(x, (a) => a.requests)))),
        meanSeconds: round(mean(s.map((x) => total(x, (a) => a.seconds)))),
        listsCorrect: `${s.filter((x) => x.listsCorrect).length}/${s.length}`,
        denied: s.reduce((n, x) => n + total(x, (a) => a.denied), 0),
        ...(arm === "mcp" ? { issueReadsUsingFields: `${reads.filter((c) => "fields" in (c.input as object)).length}/${reads.length}` } : {}),
      });
    }
  return out;
}

async function main() {
  const { values: o } = parseArgs({
    args: process.argv.slice(2),
    options: {
      runs: { type: "string", default: "5" },
      tasks: { type: "string", default: "quick,day" },
      "read-issue": { type: "string", default: "MYP-11" },
      model: { type: "string", default: "claude-opus-5-5" },
      effort: { type: "string", default: "medium" },
      "max-usd": { type: "string", default: "10" },
      out: { type: "string", default: join(ROOT, "bench", "results") },
    },
  });
  const runs = Number(o.runs);
  const maxUsd = Number(o["max-usd"]);
  const tasks = o.tasks!.split(",") as Task[];
  if (!(runs >= 1) || !(maxUsd > 0)) fail("--runs and --max-usd must be positive numbers");
  if (tasks.some((t) => t !== "quick" && t !== "day")) fail("--tasks takes quick, day or both");
  if (!PRICES[o.model!]) fail(`no prices for ${o.model}: add them to PRICES`);

  const startedAt = new Date().toISOString();
  const work = mkdtempSync(join(tmpdir(), "lin-agent-cost-"));
  const files = { none: join(work, "none.json"), mcp: join(work, "mcp.json"), primer: join(work, "primer.txt") };
  writeFileSync(files.none, '{"mcpServers":{}}');
  writeFileSync(files.mcp, JSON.stringify({ mcpServers: { linear: { type: "http", url: MCP_URL } } }));
  writeFileSync(files.primer, (await runLin(["skill"], { offline: true })).stdout);

  const refs = async (argv: string[]) => {
    const r = await runLin(["issue", "list", "--team", TEAM, "--limit", "250", ...argv]);
    if (r.exit !== 0) fail(`lin issue list failed: ${r.stderr}`);
    return [...r.stdout.matchAll(/^([A-Z][A-Z0-9]*-\d+)\s/gm)].map((m) => m[1]!);
  };
  const open = await refs(["--assignee", "me", "--state", "open"]);
  const finished = await refs(["--state", "Done"]);

  // The agent uses the stored logins; no key and no parent Claude Code session reaches it.
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("CLAUDE") && k !== "LINEAR_API_KEY") env[k] = v;
  env.PATH = `${dirname(LIN)}:${env.PATH ?? "/usr/bin:/bin"}`;

  let spent = 0;
  const ask = async (arm: Arm, question: string, resume: string | undefined) => {
    const argv = [
      "claude", "-p", question, "--model", o.model!, "--effort", o.effort!, "--setting-sources", "", "--strict-mcp-config",
      "--disable-slash-commands", "--tools", "Bash,ToolSearch", "--max-budget-usd", "0.8", "--output-format", "stream-json", "--verbose",
      ...(arm === "lin"
        ? ["--mcp-config", files.none, "--allowedTools", READ_COMMANDS.map((c) => `Bash(${c})`).join(","), "--append-system-prompt-file", files.primer]
        : ["--mcp-config", files.mcp, "--allowedTools", READ_TOOLS.map((t) => TOOL_PREFIX + t).join(",")]),
      ...(resume ? ["--resume", resume] : []),
    ];
    const t0 = performance.now();
    const p = Bun.spawn(argv, { cwd: work, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    await p.exited;
    const seconds = round((performance.now() - t0) / 1000);
    const calls: Ask["calls"] = [];
    const messages = new Set<string>();
    let result: Record<string, any> | undefined;
    for (const line of stdout.split("\n")) {
      if (!line.startsWith("{")) continue;
      const e = JSON.parse(line);
      if (e.type === "system" && e.subtype === "init" && arm === "mcp" && !e.mcp_servers?.some((s: any) => s.status === "connected"))
        fail("Linear's MCP server is not connected: authorise it in Claude Code with /mcp");
      if (e.type === "assistant") {
        messages.add(e.message.id);
        for (const b of e.message.content) if (b.type === "tool_use") calls.push({ tool: b.name, input: b.input });
      }
      if (e.type === "result") result = e;
    }
    if (!result || result.is_error) fail(`claude failed: ${(result?.result ?? stderr).slice(0, 300)}`);
    return { result, calls, requests: messages.size, seconds };
  };

  const session = async (arm: Arm, task: Task, run: number): Promise<Session> => {
    const asks: Ask[] = [];
    const answers: string[] = [];
    let id: string | undefined;
    let cumulative = 0;
    for (const question of questions(task, o["read-issue"]!)) {
      const r = await ask(arm, question, id);
      id = r.result.session_id;
      answers.push(r.result.result ?? "");
      // total_cost_usd is cumulative when a session is resumed; usage is not.
      const reportedUsd = r.result.total_cost_usd - cumulative;
      cumulative = r.result.total_cost_usd;
      spent += reportedUsd;
      const u = r.result.usage;
      asks.push({
        question,
        usage: { input: u.input_tokens, cacheWrite: u.cache_creation_input_tokens, cacheRead: u.cache_read_input_tokens, output: u.output_tokens },
        reportedUsd: round(reportedUsd, 6),
        requests: r.requests,
        seconds: r.seconds,
        calls: r.calls,
        denied: r.result.permission_denials?.length ?? 0,
      });
      if (spent > maxUsd) fail(`stopped: $${round(spent, 2)} spent, over --max-usd ${maxUsd}`);
    }
    const has = (text: string, want: string[]) => want.every((ref) => new RegExp(`${ref}\\b`).test(text));
    const listsCorrect = task === "quick" ? has(answers[0]!, finished) : has(answers[0]!, open) && has(answers[1]!, finished);
    log(`${run ? `run ${run}` : "warm-up"}  ${task}  ${arm}  $${round(asks.reduce((n, a) => n + a.reportedUsd, 0), 4)}  lists ${listsCorrect ? "ok" : "WRONG"}  (total $${round(spent, 2)})`);
    return { arm, task, run, asks, listsCorrect };
  };

  const sessions: Session[] = [];
  for (let run = 0; run <= runs; run++)
    for (const task of tasks)
      for (const arm of (run % 2 ? ["lin", "mcp"] : ["mcp", "lin"]) as Arm[]) {
        const s = await session(arm, task, run);
        if (run > 0) sessions.push(s);
      }

  const version = (cmd: string[]) => Bun.spawnSync(cmd, { env }).stdout.toString().trim();
  await write(
    { startedAt, model: o.model!, effort: o.effort!, claudeCode: version(["claude", "--version"]), lin: version([LIN, "--version"]), workspaceIssues: (await refs([])).length },
    sessions,
    o.out!,
  );
}

export interface Meta {
  startedAt: string;
  model: string;
  effort: string;
  claudeCode: string;
  lin: string;
  workspaceIssues: number;
}

export async function write(meta: Meta, sessions: Session[], dir: string) {
  const anon = await Anonymiser.build();
  const body = JSON.stringify(
    anon.deep({ tool: "bench/agent-cost.ts", ...meta, pricesUsdPerMillion: PRICES[meta.model], anonymised: true, summary: summarise(sessions, meta.model), sessions }),
    null,
    2,
  );
  const leaks = anon.leaks(body);
  if (leaks.length) fail(`${leaks.length} private strings left after anonymising; nothing written`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${meta.startedAt.slice(0, 19).replaceAll(":", "-")}Z-agent-cost.json`);
  writeFileSync(file, body + "\n");
  log(`wrote ${file}`);
  for (const row of summarise(sessions, meta.model)) process.stdout.write(JSON.stringify(row) + "\n");
}

if (import.meta.main) await main();
