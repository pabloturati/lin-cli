import { spawn } from "node:child_process";
import { appendFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { identifierInBranch } from "../branch.ts";
import { makeContext, Output, type Context } from "../context.ts";
import { EXIT, LinError } from "../errors.ts";
import { hooksInstalled } from "../install/manifest.ts";
import { advanceTo, newRun, resolvePending, syncRun, throttleMs, type SyncMode, type SyncResult } from "../run.ts";
import {
  enabledRepos,
  getMeta,
  getRun,
  setRepoEnabled,
  stateDir,
  updateMeta,
  updateRun,
  type Run,
  type Step,
} from "../state.ts";
import { isTestBuild } from "../auth/testhooks.ts";
import { gitInfo, type GitInfo } from "../git.ts";
import { now as clock } from "../clock.ts";
import { redact } from "../redact.ts";
import { ISSUE_IN_TEXT, isIdentifier } from "../refs.ts";
import { readStdin, stdinIsTTY } from "../stdin.ts";
import { knownTeamKeys } from "../team-info.ts";
import { newStats } from "../trace.ts";

/**
 * `lin agent hook <event> --harness <claude-code|codex|opencode>`: the entrypoint harness hooks call
 * (research 12 §4.3). Internal: not in the primer or the contract.
 *
 * Hard rules:
 * - Always exit 0. Every error is logged to $LIN_STATE_DIR/hook.log and swallowed.
 * - Print nothing, except one JSON line of context at session-start (Claude Code and Codex).
 * - Do nothing at all unless a human enabled hooks for this repo (`lin agent hook enable`).
 * - Only local state under the lock; network edits are throttled to one per LIN_HOOK_THROTTLE_MS
 *   (default 60 s), except posting the comment (first edit) and the session-end flush.
 * - Never send command text, file contents or paths to Linear: only phases, plan text and a PR URL.
 *
 * The human sub-commands `enable`, `disable` and `status` live here too.
 */

export const HARNESSES = ["claude-code", "codex", "opencode"] as const;
export type Harness = (typeof HARNESSES)[number];
const AGENT_NAMES: Record<Harness, string> = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode" };

const EVENTS = ["session-start", "prompt", "post-tool", "task-created", "task-completed", "stop", "session-end", "flush"];

/** How long each event may take before the watchdog exits (harness budgets: research 12 §1.2, §2.3). */
const BUDGET_MS: Record<string, number> = { "session-start": 1_500, "session-end": 800 };
const ASYNC_BUDGET_MS = 10_000;
const STDIN_LIMIT = 2 * 1024 * 1024;

export const HOOK_HELP = `lin agent hook: entrypoint for harness hooks (internal)

  lin agent hook enable      let lin's hooks post runs for this repo (and its worktrees)
  lin agent hook disable     stop them in this repo
  lin agent hook status      is this repo enabled; what does the run look like

Harnesses call: lin agent hook <event> --harness <claude-code|codex|opencode>, with JSON on stdin.
Events: ${EVENTS.slice(0, -1).join(", ")}. Always exits 0 and prints nothing
(except one line of context at session-start). Errors go to $LIN_STATE_DIR/hook.log.
LIN_HOOKS=0 turns every hook off. Install hooks with: lin skill install <harness> --global`;

interface Flags {
  event?: string;
  harness?: string;
  key?: string;
  wait: boolean;
}

function parseFlags(argv: string[]): Flags {
  const f: Flags = { wait: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const [name, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
    const val = () => inline ?? argv[++i];
    if (name === "--harness") f.harness = val();
    else if (name === "--key") f.key = val();
    else if (name === "--wait") f.wait = true;
    else if (!a.startsWith("-") && f.event === undefined) f.event = a;
  }
  return f;
}

// ---- logging (never stdout/stderr) ----


export function hookLog(line: string) {
  try {
    const file = join(stateDir(), "hook.log");
    try {
      if (statSync(file).size > 256 * 1024) renameSync(file, file + ".1");
    } catch {
      // no log yet
    }
    appendFileSync(file, `${new Date().toISOString()} ${redact(line).slice(0, 500)}\n`, { mode: 0o600 });
  } catch {
    // logging must never break a hook
  }
}

const debug = (line: string) => {
  if (process.env.LIN_HOOK_DEBUG === "1") hookLog(line);
};

// ---- stdin ----

type Input = Record<string, any>;

/** The harness's JSON. A terminal means a person ran the hook by hand: no input. */
const hookInput = async (): Promise<string> => (stdinIsTTY() ? "" : readStdin(STDIN_LIMIT));

/** JSON on stdin; when it's cut off or broken, salvage the few top-level strings we route on. */
export function parseInput(raw: string): Input {
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    // fall through
  }
  const out: Input = {};
  for (const k of ["tool_name", "cwd", "session_id", "hook_event_name", "source"]) {
    const m = raw.match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.){0,4096})"`));
    if (m) {
      try {
        out[k] = JSON.parse(`"${m[1]}"`);
      } catch {
        // not a string after all
      }
    }
  }
  return out;
}

// ---- what the hooks recognise ----

/** Worth a lookup at all: the branch has an issue-like token (`feat/ENG-123-login`). `main` costs nothing. */

/** The issue a branch names, from cached team keys only (no request); src/branch.ts rules. */
function branchIssue(ctx: Context, branch: string | null): string | null {
  if (!branch || !ISSUE_IN_TEXT.test(branch)) return null;
  return identifierInBranch(branch, knownTeamKeys(ctx)) ?? null;
}

const EDIT_TOOLS = new Set(["edit", "write", "multiedit", "notebookedit", "apply_patch", "patch"]);
const SHELL_TOOLS = new Set(["bash", "shell", "exec_command", "local_shell", "shell_command"]);
const PLAN_TOOLS = new Set(["todowrite", "update_plan"]);

function commandText(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const c = (input as any).command ?? (input as any).cmd;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.filter((x) => typeof x === "string").join(" ");
  return "";
}

const segments = (cmd: string) => cmd.split(/&&|\|\||;|\||\n/).map((s) => s.trim()).filter(Boolean);
const firstWord = (seg: string) => seg.replace(/^(\w+=\S*\s+)+/, "").split(/\s+/)[0]!.replace(/^.*\//, "");

/** The agent's own `lin agent …` calls also fire post-tool: skip them (research 12 §4.3 rule 7). */
export const isLinAgent = (cmd: string) => segments(cmd).some((s) => /^(\S*\/)?lin\s+agent\b/.test(s.replace(/^(\w+=\S*\s+)+/, "")));

const NOT_VERIFY = new Set(["git", "echo", "printf", "gh", "lin", "cat", "less", "head", "tail", "grep", "rg", "ls", "cd", "find", "sed", "awk", "open", "mkdir", "rm", "mv", "cp", "touch"]);
const VERIFY =
  /(^|[\s;&|('"/])(test|tests|vitest|jest|pytest|tox|rspec|phpunit|go\s+(test|vet|build)|cargo\s+(test|check|build|clippy)|bun\s+test|npm\s+(test|t)|make\s+(check|test|build)|tsc|eslint|ruff|mypy|lint|build|ctest|mvn|gradlew?|xcodebuild|swift\s+(test|build))(?=$|[\s;&|)'":.])/;

/** A test, type-check, lint or build command: the phase plan's "Verify". */
export const isVerify = (cmd: string) => segments(cmd).some((s) => !NOT_VERIFY.has(firstWord(s)) && VERIFY.test(s));

const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+|https:\/\/[\w.-]+\/[\w./-]+\/-\/merge_requests\/\d+/;

export function prFrom(cmd: string, response: unknown): string | null {
  if (!/\b(gh\s+pr\s+create|glab\s+mr\s+create)\b/.test(cmd)) return null;
  const text = typeof response === "string" ? response : JSON.stringify(response ?? "");
  return text.match(PR_URL)?.[0] ?? null;
}

/** TodoWrite (`todos[{content,status}]`) and Codex update_plan (`plan[{step,status}]`) → steps. */
export function planFromTool(input: any): { steps: Step[]; active: number | null } | null {
  const list = Array.isArray(input?.todos) ? input.todos : Array.isArray(input?.plan) ? input.plan : null;
  if (!list) return null;
  const items = list
    .filter((t: any) => t && typeof t === "object")
    .slice(0, 20)
    .map((t: any) => ({ text: String(t.content ?? t.step ?? t.text ?? t.subject ?? "").slice(0, 200), status: String(t.status ?? "") }))
    .filter((t: { text: string }) => t.text.trim());
  const steps = items.map((t: { text: string; status: string }) => ({ text: t.text, done: t.status === "completed" }));
  const inProgress = items.findIndex((t: { status: string }) => t.status === "in_progress");
  const firstOpen = steps.findIndex((s: Step) => !s.done);
  return { steps, active: inProgress !== -1 ? inProgress : firstOpen === -1 ? null : firstOpen };
}

const nextOpen = (run: Run) => {
  const i = run.plan.findIndex((s) => !s.done);
  return i === -1 ? null : i;
};

/** Plan priority (proposal §2.4): explicit > tasks > phase. Returns false when an explicit plan wins. */
function takeTaskPlan(run: Run): boolean {
  if (run.planSource === "explicit") return false;
  if (run.planSource !== "tasks") {
    run.plan = [];
    run.active = null;
    run.planSource = "tasks";
  }
  return true;
}

// ---- the handler ----

interface Env {
  harness: Harness;
  input: Input;
  git: GitInfo;
  key: string;
  /** Built on first use: cache (no I/O) and a client with the hook's time budget. */
  ctx: () => Context;
}

export async function runHook(argv: string[], out: Output): Promise<number> {
  const flags = parseFlags(argv);
  if (argv.includes("--help") || argv.includes("-h") || flags.event === undefined) {
    if (flags.event === undefined && !argv.includes("--help") && !argv.includes("-h") && !process.stdout.isTTY) return 0;
    out.line(HOOK_HELP);
    return 0;
  }
  if (flags.event === "enable" || flags.event === "disable" || flags.event === "status") return manage(flags.event, out);

  const started = Date.now();
  const budget = flags.event === "flush" && flags.wait ? throttleMs() + ASYNC_BUDGET_MS : (BUDGET_MS[flags.event] ?? ASYNC_BUDGET_MS);
  // The watchdog: a hook never outlives its harness budget. State writes are atomic, so exiting is safe.
  setTimeout(() => process.exit(0), budget).unref();

  try {
    if (!EVENTS.includes(flags.event)) return 0; // newer configs must not break older binaries
    if (flags.event === "flush") {
      if (flags.key) await flush(flags.key, flags.wait, budget);
      return 0;
    }
    if (!HARNESSES.includes(flags.harness as Harness)) return 0;
    const raw = await hookInput();
    if (process.env.LIN_HOOKS === "0") return 0;
    const input = parseInput(raw);
    const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
    const git = gitInfo(cwd);
    if (!git) return 0;
    if (!enabledRepos().includes(git.repo)) return 0;
    const timeoutS = Math.max(1, Math.floor((budget - (Date.now() - started) - 300) / 1000));
    let ctx: Context | undefined;
    const env: Env = {
      harness: flags.harness as Harness,
      input,
      git,
      key: git.toplevel,
      ctx: () => (ctx ??= hookContext(out, timeoutS)),
    };
    await handle(flags.event, env, out);
  } catch (e) {
    const err = e instanceof LinError ? `${e.code}: ${e.message}` : e instanceof Error ? e.message : String(e);
    hookLog(`${flags.event} ${flags.harness ?? "-"} error ${err}`);
  }
  return 0;
}

function hookContext(out: Output, timeoutS: number): Context {
  return makeContext(newStats(), { values: { timeout: String(timeoutS) }, positionals: [] }, out);
}

async function handle(event: string, env: Env, out: Output) {
  const { input, key } = env;
  switch (event) {
    case "session-start": {
      const source = typeof input.source === "string" ? input.source : "startup";
      const run = ensureRun(env) ?? getRun(key);
      if (run) {
        updateRun(key, (r) => {
          if (!r) return undefined;
          if (typeof input.session_id === "string") r.sessionId = input.session_id;
          r.harness = env.harness;
          // A new session reattaches a paused run. resume/clear/compact only re-emit context.
          if (source === "startup" || source === "fork" || source === "resume") {
            if (r.status === "paused") {
              r.status = "working";
              delete r.since;
            }
          }
          return r;
        });
        if (env.harness !== "opencode") emitContext(out, getRun(key) ?? run);
      }
      debug(`session-start ${env.harness} source=${source} run=${run ? (run.local ? "local" : "posted") : "none"}`);
      return;
    }
    case "prompt": {
      const run = updateRun(key, (r) => {
        if (!r || r.status === "working" || r.status === undefined) return undefined;
        r.status = "working";
        delete r.since;
        return r;
      });
      if (run && !run.local) await push(env, "hook");
      return;
    }
    case "post-tool":
      return postTool(env);
    case "task-created": {
      const id = String(input.task_id ?? "");
      const subject = String(input.task_subject ?? "").slice(0, 200);
      if (!id || !subject.trim()) return;
      const run = updateRun(key, (r) => {
        if (!r || !takeTaskPlan(r)) return undefined;
        if (r.plan.some((s) => s.id === id)) return undefined;
        if (r.plan.length >= 20) return undefined;
        r.plan.push({ text: subject, done: false, id });
        if (r.active === null) r.active = nextOpen(r);
        return r;
      });
      if (run && !run.local) await push(env, "hook");
      return;
    }
    case "task-completed": {
      const id = String(input.task_id ?? "");
      const run = updateRun(key, (r) => {
        const step = r?.planSource === "tasks" ? r.plan.find((s) => s.id === id) : undefined;
        if (!r || !step || step.done) return undefined;
        step.done = true;
        r.active = nextOpen(r);
        return r;
      });
      if (run && !run.local) await push(env, "hook");
      return;
    }
    case "stop": {
      const run = updateRun(key, (r) => {
        if (!r || r.status === "waiting") return undefined;
        r.status = "waiting";
        r.since = new Date().toISOString();
        return r;
      });
      if (!run || run.local) return;
      const result = await push(env, "hook");
      if (result === "throttled") scheduleFlush(key);
      return;
    }
    case "session-end": {
      // Must return in well under a second: write state, hand the network to a detached process.
      const run = updateRun(key, (r) => {
        if (!r) return undefined;
        if (r.local) return null; // nothing was posted: nothing to pause
        r.status = "paused";
        r.since = new Date().toISOString();
        return r;
      });
      if (run && !run.local) detach(["flush", "--key", key]);
      return;
    }
  }
}

/** The run for this worktree, creating a local one (nothing posted) from the branch name if allowed. */
function ensureRun(env: Env): Run | undefined {
  const existing = getRun(env.key);
  if (existing) return existing;
  if (process.env.LIN_AGENT_AUTOSTART === "off") return undefined;
  const branch = env.git.branch;
  if (!branch || !ISSUE_IN_TEXT.test(branch)) return undefined;
  const meta = getMeta(env.key);
  if (meta.miss?.branch === branch) return undefined;
  // Known team key: the issue now, without a request. Otherwise Linear is asked on the first edit.
  const identifier = branchIssue(env.ctx(), branch) ?? "";
  if (identifier && recentlyEnded(env, identifier)) return undefined;
  const sessionId = typeof env.input.session_id === "string" ? env.input.session_id : undefined;
  return updateRun(env.key, (r) => {
    if (r) return undefined; // another hook won the race
    const run = newRun(identifier, process.env.LIN_AGENT_NAME || AGENT_NAMES[env.harness]);
    run.branch = branch;
    run.harness = env.harness;
    if (sessionId) run.sessionId = sessionId;
    return run;
  });
}

/** `lin agent end` finished this issue moments ago (or in this session): don't open a second comment. */
function recentlyEnded(env: Env, identifier: string): boolean {
  const ended = getMeta(env.key).ended;
  const sessionId = typeof env.input.session_id === "string" ? env.input.session_id : undefined;
  return Boolean(ended && ended.identifier === identifier && ((sessionId && ended.sessionId === sessionId) || Date.now() - ended.at < 10 * 60_000));
}

async function postTool(env: Env) {
  const { input, key } = env;
  const tool = String(input.tool_name ?? "").toLowerCase();

  if (EDIT_TOOLS.has(tool)) {
    if (!ensureRun(env)) return;
    const run = updateRun(key, (r) => {
      if (!r) return undefined;
      const moved = advanceTo(r, 1);
      const woke = r.status !== "working" && r.status !== undefined;
      if (woke) {
        r.status = "working";
        delete r.since;
      }
      return moved || woke ? r : undefined;
    });
    if (!run) return;
    if (run.local) {
      if (!run.identifier) {
        if ((await resolvePending(key, env.ctx())) !== "ok") return;
        const resolved = getRun(key);
        if (!resolved) return;
        if (recentlyEnded(env, resolved.identifier)) {
          updateRun(key, (r) => (r && r.local ? null : undefined));
          return;
        }
      }
      const result = await push(env, "start");
      if (result === "missing_issue") updateMeta(key, (m) => ({ ...m, miss: { branch: env.git.branch ?? "", at: Date.now() } }));
    } else await push(env, "hook");
    return;
  }

  if (SHELL_TOOLS.has(tool)) {
    const cmd = commandText(input.tool_input);
    if (!cmd || isLinAgent(cmd)) return;
    const pr = prFrom(cmd, input.tool_response);
    const verify = !pr && isVerify(cmd);
    if (!pr && !verify) return;
    const run = updateRun(key, (r) => {
      if (!r) return undefined;
      if (pr) {
        const changed = r.pr !== pr;
        r.pr = pr;
        return advanceTo(r, 3) || changed ? r : undefined;
      }
      // "Verify" only after "Make changes" started: a test run before any edit is still understanding.
      return r.active === 1 && advanceTo(r, 2) ? r : undefined;
    });
    if (run && !run.local) await push(env, "hook");
    return;
  }

  if (PLAN_TOOLS.has(tool)) {
    const plan = planFromTool(input.tool_input);
    if (!plan || !plan.steps.length) return;
    const run = updateRun(key, (r) => {
      if (!r || !takeTaskPlan(r)) return undefined;
      r.plan = plan.steps;
      r.active = plan.active;
      return r;
    });
    if (run && !run.local) await push(env, "hook");
    return;
  }

  if (tool === "taskupdate") {
    const ti = input.tool_input ?? {};
    const id = String(ti.taskId ?? ti.task_id ?? ti.id ?? "");
    const status = String(ti.status ?? "");
    if (!id) return;
    const run = updateRun(key, (r) => {
      if (!r || !takeTaskPlan(r)) return undefined;
      let i = r.plan.findIndex((s) => s.id === id);
      if (i === -1) {
        const subject = typeof ti.subject === "string" ? ti.subject.slice(0, 200) : "";
        if (!subject.trim() || status === "deleted" || r.plan.length >= 20) return undefined;
        r.plan.push({ text: subject, done: false, id });
        i = r.plan.length - 1;
      }
      const step = r.plan[i]!;
      if (typeof ti.subject === "string" && ti.subject.trim()) step.text = ti.subject.slice(0, 200);
      if (status === "deleted") r.plan.splice(i, 1);
      else if (status === "completed") step.done = true;
      else if (status === "in_progress") {
        step.done = false;
        r.active = i;
      }
      if (status !== "in_progress") r.active = nextOpen(r);
      return r;
    });
    if (run && !run.local) await push(env, "hook");
  }
}

async function push(env: Env, mode: SyncMode): Promise<SyncResult> {
  const r = await syncRun(env.key, env.ctx().client, mode);
  debug(`push ${mode} ${r.result}`);
  return r.result;
}

function emitContext(out: Output, run: Run) {
  if (!run.identifier) return; // not known until the first edit asks Linear
  const id = isIdentifier(run.identifier) ? run.identifier : "this branch's issue";
  let text: string;
  if (run.local) {
    text = `This branch names Linear issue ${id}. lin posts a run comment on the first edit; lin agent plan "a" "b" replaces the default plan.`;
  } else {
    const i = run.active ?? -1;
    const step = i >= 0 && run.plan[i] ? ` (step ${i + 1} of ${run.plan.length}: ${run.plan[i]!.text.slice(0, 60)})` : "";
    text = `Linear issue ${id} has a live run comment from lin${step}. lin agent plan replaces the steps; lin agent end --summary ... --pr URL finishes it.`;
  }
  out.json({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } });
}

// ---- detached work ----

/** argv to run this same lin: the compiled binary, or bun + main.ts from source. */
export function selfCommand(): string[] {
  if (Bun.main.startsWith("/$bunfs/")) return [process.execPath];
  // From source, a test build re-runs itself as one (only `bun --define` sets the flag).
  return isTestBuild() ? [process.execPath, "--define", "LIN_TEST_BUILD:true", Bun.main] : [process.execPath, Bun.main];
}

function detach(args: string[]) {
  const [cmd, ...pre] = selfCommand();
  const child = spawn(cmd!, [...pre, "agent", "hook", ...args], { detached: true, stdio: "ignore", env: process.env });
  child.on("error", () => {});
  child.unref();
}

/** A throttled stop leaves Linear a step behind: one detached process catches up once the throttle allows. */
function scheduleFlush(key: string) {
  const now = clock();
  let start = false;
  updateRun(key, (r) => {
    if (!r || r.local || (r.flushUntil && r.flushUntil > now)) return undefined;
    r.flushUntil = (r.lastPushAt ?? now) + throttleMs() + 1_000;
    start = true;
    return r;
  });
  if (start) detach(["flush", "--key", key, "--wait"]);
}

async function flush(key: string, wait: boolean, budget: number) {
  const client = hookContext(new Output(), 8).client;
  const deadline = Date.now() + budget - 9_000;
  try {
    if (!wait) {
      debug(`flush ${(await syncRun(key, client, "flush")).result}`);
      return;
    }
    for (let i = 0; i < 3; i++) {
      const run = getRun(key);
      if (!run || run.local) return;
      const opensAt = (run.lastPushAt ?? 0) + throttleMs();
      if (Date.now() + (opensAt - clock()) > deadline) return;
      // Short slices, re-reading the clock: the window opens on time even if the clock moves.
      while (clock() < opensAt + 50) {
        if (Date.now() > deadline) return;
        await Bun.sleep(Math.min(250, opensAt + 50 - clock()));
      }
      const r = await syncRun(key, client, "hook");
      debug(`deferred flush ${r.result}`);
      if (r.result !== "throttled") return;
    }
  } catch (e) {
    hookLog(`flush error ${e instanceof LinError ? `${e.code}: ${e.message}` : e instanceof Error ? e.message : String(e)}`);
  } finally {
    updateRun(key, (r) => {
      if (!r || !r.flushUntil) return undefined;
      delete r.flushUntil;
      return r;
    });
  }
}

// ---- enable / disable / status (for humans) ----

function manage(action: "enable" | "disable" | "status", out: Output): number {
  const git = gitInfo();
  if (!git) {
    throw new LinError("usage", EXIT.usage, "not inside a git repository", "cd into the repo whose runs lin should post");
  }
  if (action === "status") {
    const on = enabledRepos().includes(git.repo);
    out.line(`hooks: ${on ? "enabled" : "disabled"} for ${git.repo}`);
    const installed = hooksInstalled();
    out.line(`installed for: ${installed.length ? installed.join(", ") : "no harness (lin skill install <harness> --global)"}`);
    const run = getRun(git.toplevel);
    const named = branchIssue(hookContext(out, 5), git.branch);
    if (!run) out.line(`run: none${named ? ` (branch names ${named}; posted on the first edit)` : ""}`);
    else {
      const done = run.plan.filter((s) => s.done).length;
      out.line(
        `run: ${run.identifier} · ${run.local ? "local, not posted yet" : run.commentUrl} · ${run.status ?? "working"} · plan from ${run.planSource ?? "phase"}, ${done}/${run.plan.length} done`,
      );
    }
    return 0;
  }
  const changed = setRepoEnabled(git.repo, action === "enable");
  if (action === "disable") {
    out.line(changed ? `lin hooks disabled for ${git.repo}` : `lin hooks were not enabled for ${git.repo}`);
    return 0;
  }
  out.line(changed ? `lin hooks enabled for ${git.repo} (and its worktrees)` : `lin hooks already enabled for ${git.repo}`);
  out.line("On a branch named like ENG-123, the first file edit posts one run comment on that issue.");
  if (!hooksInstalled().length) out.line("No harness has lin's hooks yet: lin skill install <claude-code|codex|opencode> --global");
  return 0;
}

