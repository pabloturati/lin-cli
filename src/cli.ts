// Command modules are not imported here: src/commands/index.ts holds their flags and help, and each
// command's code loads when it is dispatched (review v1 L15).
import {
  agentEnd,
  agentPlan,
  agentStart,
  api,
  authLogin,
  authLogout,
  authStatus,
  issueComment,
  issueCreate,
  issueList,
  issueStart,
  issueUpdate,
  issueView,
  open,
  skill,
  skillInstall,
  skillUninstall,
  team,
} from "./commands/index.ts";
import { GLOBAL_OPTIONS, makeContext, Output, parse, type Command } from "./context.ts";
import { EXIT, LinError, usage } from "./errors.ts";
import { redact } from "./redact.ts";
import { newStats, type ArgvShape } from "./trace.ts";
import { escapeJsonControls, stripControls } from "./sanitize.ts";
import { VERSION, versionInfo } from "./version.ts";

export const COMMANDS: Command[] = [
  issueList,
  issueView,
  issueCreate,
  issueUpdate,
  issueStart,
  issueComment,
  team,
  api,
  open,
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

/** Global flags may come before the command path (`lin --json issue list`): skip them when matching it. */
const GLOBAL_FLAGS = new Set(Object.keys(GLOBAL_OPTIONS).map((k) => `--${k}`).concat("-h"));
const takesValue = (flag: string) => GLOBAL_OPTIONS[flag.slice(2)]?.type === "string";

function find(argv: string[]): { cmd?: Command; rest: string[]; prefix: string[] } {
  // The command path: leading words, skipping global flags (and the value of one that takes a value).
  const words: { word: string; at: number }[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const name = a.split("=")[0]!;
    if (GLOBAL_FLAGS.has(name)) {
      if (takesValue(name) && !a.includes("=")) i++;
      continue;
    }
    if (a.startsWith("-")) break;
    words.push({ word: a, at: i });
  }
  // Longest path match: "issue list" before "issue".
  for (let n = Math.min(words.length, 2); n > 0; n--) {
    const path = words.slice(0, n).map((w) => w.word);
    const cmd = COMMANDS.find((c) => c.path.join(" ") === path.join(" "));
    if (cmd) {
      const used = new Set(words.slice(0, n).map((w) => w.at));
      return { cmd, rest: argv.filter((_, i) => !used.has(i)), prefix: path };
    }
  }
  return { rest: argv, prefix: words.slice(0, 2).map((w) => w.word) };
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

export async function main(argv: string[]): Promise<{ exit: number; cmd: string; errorCode: string | null; out: Output }> {
  const out = new Output();
  const stats = newStats();
  // --fields implies --json, errors included.
  const json = argv.includes("--json") || argv.some((a) => a === "--fields" || a.startsWith("--fields="));

  if (argv[0] === "--version" || argv[0] === "version") {
    const v = versionInfo();
    out.line(json ? JSON.stringify(v) : `lin ${v.version} (${v.gitSha})`);
    return { exit: 0, cmd: "version", errorCode: null, out };
  }
  // Harness hooks: internal, never fails (always exit 0), not in COMMANDS or the overview.
  if (argv[0] === "agent" && argv[1] === "hook") {
    try {
      const { runHook } = await import("./commands/hook.ts");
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
      out.line(process.stdout.isTTY ? overview([]) : (await import("./install/content.ts")).PRIMER);
      return { exit: 0, cmd: "root", errorCode: null, out };
    }
    const help = argv.includes("--help") || argv.includes("-h");
    const group = prefix[0];
    const known = group !== undefined && COMMANDS.some((c) => c.path[0] === group);
    if (help) {
      out.line(overview(known ? prefix : []));
      return { exit: 0, cmd: "help", errorCode: null, out };
    }
    const err = known ? unknownSubcommand(group, prefix[1]) : new LinError("usage", EXIT.usage, `unknown command: ${group ?? argv[0]}`, "run lin --help");
    report(err, json);
    return { exit: err.exit, cmd: "unknown", errorCode: err.code, out };
  }

  try {
    const args = parse(cmd, rest);
    if (args.values.help) {
      out.line(`lin ${cmd.path.join(" ")}: ${cmd.summary}\n\n${cmd.help}`);
      return { exit: 0, cmd: "help", errorCode: null, out };
    }
    if (cmd.noPositionals && args.positionals.length) {
      throw usage(`unexpected argument: ${args.positionals[0]}`, `try: lin ${cmd.path.join(" ")} --help`);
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

/** `lin issue lst` or a bare `lin issue`: say so on stderr, with the valid subcommands as candidates. */
function unknownSubcommand(group: string, sub: string | undefined): LinError {
  const candidates = COMMANDS.filter((c) => c.path[0] === group && c.path[1]).map((c) => c.path[1]!);
  const message = sub ? `unknown subcommand: ${group} ${sub}` : `lin ${group} needs a subcommand`;
  return new LinError("usage", EXIT.usage, message, `valid: ${candidates.join(", ")} (lin ${group} --help)`, { candidates });
}

/** For the trace: how many words the command path has, and which flags never take a value. */
export function argvShape(cmdId: string): ArgvShape {
  const cmd = COMMANDS.find((c) => c.id === cmdId);
  const booleans = new Set<string>(["-h"]);
  const strings = new Set<string>();
  for (const o of [GLOBAL_OPTIONS, ...COMMANDS.map((c) => c.options)]) {
    for (const [k, v] of Object.entries(o)) (v.type === "boolean" ? booleans : strings).add(`--${k}`);
  }
  for (const s of strings) booleans.delete(s); // a name that takes a value anywhere may take one here
  return { path: cmd ? cmd.path.length : cmdId === "agent.hook" ? 2 : 0, booleans };
}

/** Kept outside main() so the trace sees requests even when a command throws. */
let lastStats = newStats();
export const lastRunStats = () => lastStats;

function report(err: LinError, json: boolean) {
  if (json) {
    process.stderr.write(escapeJsonControls(redact(JSON.stringify(err.toJSON()))) + "\n");
    return;
  }
  const lines = [`error[${err.code}]: ${err.message}`];
  if (err.hint) lines.push(err.hint.startsWith("try:") ? err.hint : `hint: ${err.hint}`);
  process.stderr.write(stripControls(redact(lines.join("\n"))) + "\n");
}
