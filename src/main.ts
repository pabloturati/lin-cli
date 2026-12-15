#!/usr/bin/env bun
import { agentEnd, agentPlan, agentStart } from "./commands/agent.ts";
import { authLogin, authLogout, authStatus } from "./commands/auth.ts";
import { issueComment, issueCreate, issueList, issueUpdate, issueView } from "./commands/issue.ts";
import { runHook } from "./commands/hook.ts";
import { PRIMER, skill, skillInstall, skillUninstall } from "./commands/skill.ts";
import { team } from "./commands/team.ts";
import { makeContext, Output, parse, type Command } from "./context.ts";
import { EXIT, LinError } from "./errors.ts";
import { newStats, writeTrace } from "./trace.ts";
import { VERSION, versionInfo } from "./version.ts";

const startupMs = performance.now();

export const COMMANDS: Command[] = [
  issueList,
  issueView,
  issueCreate,
  issueUpdate,
  issueComment,
  team,
  agentStart,
  agentPlan,
  agentEnd,
  skill,
  skillInstall,
  skillUninstall,
  authLogin,
  authStatus,
  authLogout,
];

function find(argv: string[]): { cmd?: Command; rest: string[]; prefix: string[] } {
  // Longest path match: "issue list" before "issue".
  const words: string[] = [];
  for (const a of argv) {
    if (a.startsWith("-")) break;
    words.push(a);
  }
  for (let n = Math.min(words.length, 2); n > 0; n--) {
    const path = words.slice(0, n);
    const cmd = COMMANDS.find((c) => c.path.join(" ") === path.join(" "));
    if (cmd) return { cmd, rest: argv.slice(n), prefix: path };
  }
  return { rest: argv, prefix: words.slice(0, 1) };
}

function overview(prefix: string[]): string {
  const list = COMMANDS.filter((c) => !prefix.length || c.path[0] === prefix[0]);
  const shown = list.length ? list : COMMANDS;
  const w = Math.max(...shown.map((c) => c.path.join(" ").length));
  return [
    `lin ${VERSION}: an unofficial, agent-first CLI for Linear`,
    "",
    ...shown.map((c) => `  lin ${c.path.join(" ").padEnd(w)}  ${c.summary}`),
    "",
    "Add --help to any command for examples. Agents: run `lin skill` once.",
  ].join("\n");
}

async function main(argv: string[]): Promise<{ exit: number; cmd: string; errorCode: string | null; out: Output }> {
  const out = new Output();
  const stats = newStats();
  const json = argv.includes("--json");

  if (argv[0] === "--version" || argv[0] === "version") {
    const v = versionInfo();
    out.line(json ? JSON.stringify(v) : `lin ${v.version} (${v.gitSha})`);
    return { exit: 0, cmd: "version", errorCode: null, out };
  }
  // Harness hooks: internal, never fails (always exit 0), not in COMMANDS or the overview.
  if (argv[0] === "agent" && argv[1] === "hook") {
    try {
      return { exit: await runHook(argv.slice(2), out), cmd: "agent.hook", errorCode: null, out };
    } catch (e) {
      // Only the human sub-commands (enable/disable/status) throw.
      const err = e instanceof LinError ? e : new LinError("internal", EXIT.internal, e instanceof Error ? e.message : String(e));
      report(err, json);
      return { exit: err.exit, cmd: "agent.hook", errorCode: err.code, out };
    }
  }
  const { cmd, rest, prefix } = find(argv);
  if (!cmd) {
    if (!argv.length) {
      // Bare `lin`: a person gets the overview; an agent (no TTY) gets the primer.
      out.line(process.stdout.isTTY ? overview([]) : PRIMER);
      return { exit: 0, cmd: "root", errorCode: null, out };
    }
    const help = argv.includes("--help") || argv.includes("-h");
    const known = COMMANDS.some((c) => c.path[0] === prefix[0]);
    if (help || known) {
      out.line(overview(known ? prefix : []));
      return { exit: help ? 0 : EXIT.usage, cmd: "help", errorCode: help ? null : "usage", out };
    }
    const err = new LinError("usage", EXIT.usage, `unknown command: ${argv[0]}`, "run lin --help");
    report(err, json);
    return { exit: err.exit, cmd: "unknown", errorCode: err.code, out };
  }

  try {
    const args = parse(cmd, rest);
    if (args.values.help) {
      out.line(`lin ${cmd.path.join(" ")}: ${cmd.summary}\n\n${cmd.help}`);
      return { exit: 0, cmd: "help", errorCode: null, out };
    }
    const ctx = makeContext(stats, args, out);
    stats.cache = ctx.cache;
    await cmd.run(ctx, args);
    return { exit: 0, cmd: cmd.id, errorCode: null, out };
  } catch (e) {
    const err =
      e instanceof LinError ? e : new LinError("internal", EXIT.internal, e instanceof Error ? e.message : String(e));
    if (!err.extra.quiet) report(err, json);
    return { exit: err.exit, cmd: cmd.id, errorCode: err.code, out };
  } finally {
    lastStats = stats;
  }
}

/** Kept outside main() so the trace sees requests even when a command throws. */
let lastStats = newStats();

function report(err: LinError, json: boolean) {
  if (json) {
    process.stderr.write(JSON.stringify(err.toJSON()) + "\n");
    return;
  }
  const lines = [`error[${err.code}]: ${err.message}`];
  if (err.hint) lines.push(err.hint.startsWith("try:") ? err.hint : `hint: ${err.hint}`);
  process.stderr.write(lines.join("\n") + "\n");
}

// No top-level await: `bun build --bytecode` emits CommonJS.
async function entry() {
  const argv = process.argv.slice(2);
  const started = performance.now();
  const r = await main(argv);
  writeTrace({
    cmd: r.cmd,
    argv,
    exit: r.exit,
    errorCode: r.errorCode,
    startupMs,
    wallMs: performance.now() - started + startupMs,
    stdoutBytes: r.out.bytes,
    endpoint: process.env.LIN_API_URL || "https://api.linear.app/graphql",
    stats: lastStats,
  });
  process.exitCode = r.exit;
}

void entry();
