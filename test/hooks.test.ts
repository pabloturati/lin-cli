import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { HOOKS_TEST_TIMEOUT_MS, useDefaultTimeout } from "./setup.ts";

useDefaultTimeout(HOOKS_TEST_TIMEOUT_MS);

/**
 * `lin agent hook` against the fake Linear server, in a temporary git repo and a temporary HOME.
 * Request counts are the point: hooks must stay quiet on the network.
 */

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
let mock: ReturnType<typeof startMockLinear>;
let dir: string;

beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());

function git(args: string[], cwd = dir) {
  const r = spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8", env: { PATH: process.env.PATH!, HOME: dir } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function newRepo(branch = "feat/ENG-1-login") {
  dir = mkdtempSync(join(tmpdir(), "lin-hook-"));
  git(["init", "-q", `--initial-branch=${branch}`]);
  mock.requests.length = 0;
}

beforeEach(() => newRepo());

const env = (extra: Record<string, string> = {}) => ({
  PATH: process.env.PATH!,
  HOME: dir,
  LIN_API_URL: mock.url,
  LINEAR_API_KEY: "lin_api_placeholder",
  LIN_STATE_DIR: join(dir, ".state"),
  LIN_CACHE_DIR: join(dir, ".cache"),
  ...extra,
});

async function lin(args: string[], opts: { stdin?: string; env?: Record<string, string>; cwd?: string } = {}) {
  // The test clock exists only in a test build (src/clock.ts).
  const define = opts.env?.LIN_TEST_CLOCK_FILE ? ["--define", "LIN_TEST_BUILD:true"] : [];
  const proc = Bun.spawn([process.execPath, ...define, MAIN, ...args], {
    cwd: opts.cwd ?? dir,
    env: env(opts.env),
    stdin: opts.stdin !== undefined ? new TextEncoder().encode(opts.stdin) : "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, exit };
}

/** Fire one hook event the way a harness does: JSON on stdin. */
function hook(event: string, input: Record<string, unknown> = {}, opts: { harness?: string; env?: Record<string, string>; raw?: string; cwd?: string } = {}) {
  const payload = opts.raw ?? JSON.stringify({ session_id: "sess-1", cwd: opts.cwd ?? dir, ...input });
  return lin(["agent", "hook", event, "--harness", opts.harness ?? "claude-code"], { stdin: payload, env: opts.env });
}

const edit = (o: Parameters<typeof hook>[2] = {}) => hook("post-tool", { tool_name: "Edit", tool_input: { file_path: join(dir, "a.ts") } }, o);
const bash = (command: string, tool_response: unknown = { stdout: "" }, o: Parameters<typeof hook>[2] = {}) =>
  hook("post-tool", { tool_name: "Bash", tool_input: { command }, tool_response }, o);

const ops = () => mock.requests.map((r) => r.operation);
const count = (op: string) => ops().filter((o) => o === op).length;
const comment = () => mock.comments.at(-1)!.body;
const runs = () => JSON.parse(readFileSync(join(dir, ".state", "runs.json"), "utf8")) as Record<string, any>;
const theRun = () => Object.values(runs())[0];

async function until(cond: () => boolean, ms = 8_000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await Bun.sleep(50);
  }
}

const enable = async () => expect((await lin(["agent", "hook", "enable"])).exit).toBe(0);

/** Teach lin's cache the ENG team key (as any team lookup does), so branches resolve without a request. */
async function warmKeys() {
  expect((await lin(["issue", "update", "ENG-2", "--state", "Todo"])).exit).toBe(0);
  mock.requests.length = 0;
}

describe("gate", () => {
  test("a repo that isn't enabled: nothing happens, nothing is printed", async () => {
    for (const e of ["session-start", "post-tool", "stop", "session-end"]) {
      const r = await hook(e, { tool_name: "Edit" });
      expect(r).toEqual({ stdout: "", stderr: "", exit: 0 });
    }
    expect(mock.requests).toHaveLength(0);
    expect(existsSync(join(dir, ".state", "runs.json"))).toBe(false);
  });

  test("LIN_HOOKS=0 turns hooks off even in an enabled repo", async () => {
    await enable();
    const r = await edit({ env: { LIN_HOOKS: "0" } });
    expect(r.exit).toBe(0);
    expect(mock.requests).toHaveLength(0);
  });

  test("enable, status, disable", async () => {
    await warmKeys();
    const on = await lin(["agent", "hook", "enable"]);
    expect(on.stdout).toContain("lin hooks enabled for");
    const st = await lin(["agent", "hook", "status"]);
    expect(st.stdout).toContain("hooks: enabled");
    expect(st.stdout).toContain("branch names ENG-1");
    expect((await lin(["agent", "hook", "disable"])).stdout).toContain("disabled");
    expect((await lin(["agent", "hook", "status"])).stdout).toContain("hooks: disabled");
  });

  test("enable outside a git repo is a usage error", async () => {
    const plain = mkdtempSync(join(tmpdir(), "lin-plain-"));
    const r = await lin(["agent", "hook", "enable"], { cwd: plain });
    expect(r.exit).toBe(2);
  });
});

describe("never fails", () => {
  const garbage = ["", "not json{{", "[1,2,3]", "null", '{"tool_name": 7, "cwd": 12}', "\u0000\u0001ÿ", "{".repeat(5000), '"just a string"'];

  // One test per (enabled or not, input): 5 or 6 hook starts each (6 when enabled, with `enable`), so a slow machine fails nothing and a hang
  // is one small case. The whole matrix is still checked.
  for (const enabled of [false, true]) {
    garbage.forEach((raw, i) => {
      test(`garbage stdin #${i + 1} (${JSON.stringify(raw.slice(0, 12))}), every event, ${enabled ? "enabled" : "not enabled"}: exit 0, no output`, async () => {
        if (enabled) await enable();
        for (const e of ["session-start", "post-tool", "task-created", "stop", "session-end"]) {
          const r = await hook(e, {}, { raw });
          // Without a cwd in the input the hook uses its own cwd (this enabled repo), so session-start
          // may still print its one line of context. Anything else stays silent.
          if (e === "session-start" && r.stdout) expect(JSON.parse(r.stdout).hookSpecificOutput.hookEventName).toBe("SessionStart");
          else expect(r.stdout).toBe("");
          expect(r.stderr).toBe("");
          expect(r.exit).toBe(0);
        }
      });
    });
  }

  test("unknown events and harnesses, missing flags: exit 0, silent", async () => {
    await enable();
    for (const args of [
      ["agent", "hook", "future-event", "--harness", "claude-code"],
      ["agent", "hook", "post-tool", "--harness", "gemini"],
      ["agent", "hook", "post-tool"],
      ["agent", "hook", "post-tool", "--harness"],
      ["agent", "hook", "stop", "--harness", "codex", "--unknown-flag", "x"],
    ]) {
      const r = await lin(args, { stdin: "{}" });
      expect(r).toEqual({ stdout: "", stderr: "", exit: 0 });
    }
  });

  test("no credentials: the error goes to hook.log, not to the harness", async () => {
    await enable();
    await hook("session-start");
    const r = await edit({ env: { LINEAR_API_KEY: "" } });
    expect(r).toEqual({ stdout: "", stderr: "", exit: 0 });
    expect(readFileSync(join(dir, ".state", "hook.log"), "utf8")).toContain("post-tool claude-code error auth_required");
  });
});

describe("phase plan from hook events", () => {
  test("session start is local; the first edit asks Linear for the branch's issue and posts; session end pauses", async () => {
    await enable();
    // Cold cache: the team key isn't known, so session start can't name the issue and stays silent.
    const start = await hook("session-start", { source: "startup" });
    expect(start).toEqual({ stdout: "", stderr: "", exit: 0 });
    expect(theRun()).toMatchObject({ identifier: "", branch: "feat/ENG-1-login", local: true, agent: "Claude Code", sessionId: "sess-1" });
    expect(mock.requests).toHaveLength(0);

    await hook("prompt", { prompt: "fix the login loop" });
    expect(mock.requests).toHaveLength(0);

    await edit();
    expect(ops()).toEqual(["IssueByBranch", "AgentStart", "CommentCreate"]);
    expect(theRun().identifier).toBe("ENG-1");
    expect(comment()).toContain("**Claude Code** is working on this issue");
    expect(comment()).toContain("- [x] Understand the issue");
    expect(comment()).toContain("- [ ] Make changes ← now");
    expect(theRun().local).toBeUndefined();

    // More edits, a test run, a stop: all inside the 60 s throttle, so no requests.
    await edit();
    await bash("npm test");
    await hook("prompt", { prompt: "again" });
    expect(mock.requests).toHaveLength(3);
    expect(theRun().active).toBe(2); // Verify, locally

    // Session end hands the flush to a detached process: one update, marked Paused.
    const end = await hook("session-end", { reason: "prompt_input_exit" });
    expect(end).toEqual({ stdout: "", stderr: "", exit: 0 });
    await until(() => count("CommentUpdate") === 1);
    expect(comment()).toContain("⏸ Paused, session ended");
    expect(comment()).toContain("- [x] Make changes");
    expect(theRun().status).toBe("paused");

    // A new session reattaches (no network); the run is still there to resume.
    const again = await hook("session-start", { source: "startup", session_id: "sess-2" });
    expect(JSON.parse(again.stdout).hookSpecificOutput.additionalContext).toContain("live run comment");
    expect(theRun()).toMatchObject({ status: "working", sessionId: "sess-2" });
    expect(mock.requests).toHaveLength(4);
  });

  test("throttle: at most one edit per window; a throttled stop is flushed later", async () => {
    await enable();
    await warmKeys();
    // A long window on a clock the test moves: no sleeping, so a slow runner can't cross it by accident.
    const clockFile = join(dir, "clock");
    writeFileSync(clockFile, "0");
    const fast = { env: { LIN_HOOK_THROTTLE_MS: "60000", LIN_TEST_CLOCK_FILE: clockFile } };
    await edit(fast);
    expect(ops()).toEqual(["AgentStart", "CommentCreate"]);
    await bash("npm run lint", {}, fast); // inside the window: nothing sent
    expect(count("CommentUpdate")).toBe(0);
    writeFileSync(clockFile, "61000");
    await bash("bun test", {}, fast); // window passed: one update
    expect(count("CommentUpdate")).toBe(1);
    expect(comment()).toContain("- [ ] Verify ← now");

    await bash("gh pr create --fill", { stdout: "https://github.com/o/r/pull/7\n" }, fast); // throttled
    await hook("stop", {}, fast); // throttled too: schedules one deferred flush
    expect(count("CommentUpdate")).toBe(1);
    expect(theRun().pr).toBe("https://github.com/o/r/pull/7");

    await Bun.sleep(300);
    expect(count("CommentUpdate")).toBe(1); // the deferred flush waits for the window
    writeFileSync(clockFile, "122000");
    await until(() => count("CommentUpdate") === 2);
    expect(comment()).toContain("**Pull request:** https://github.com/o/r/pull/7");
    expect(comment()).toContain("- [ ] Open PR");
    expect(comment()).toContain("💬 Waiting on the developer since");
    await Bun.sleep(1_200); // no second flusher, nothing else pending
    expect(count("CommentUpdate")).toBe(2);
    expect(theRun().flushUntil).toBeUndefined();
  });

  test("a test run before any edit doesn't skip ahead; non-verify commands are ignored", async () => {
    await enable();
    await hook("session-start");
    await bash("npm test");
    expect(theRun().active).toBe(0);
    await edit();
    await bash('git commit -m "add tests"');
    await bash("ls test");
    expect(theRun().active).toBe(1);
  });

  test("the agent's own lin agent calls are not treated as tool activity", async () => {
    await enable();
    await edit();
    await bash('lin agent plan --note "ran the build"');
    expect(theRun().active).toBe(1);
  });

  test("a branch with no issue-like name: no run, no requests", async () => {
    newRepo("main");
    await enable();
    const s = await hook("session-start");
    expect(s.stdout).toBe("");
    await edit();
    expect(mock.requests).toHaveLength(0);
  });

  test("a branch naming an issue that doesn't exist: one lookup, then remembered", async () => {
    newRepo("fix/utf-8-names");
    await enable();
    await edit();
    expect(ops()).toEqual(["IssueByBranch"]);
    await edit();
    await edit();
    expect(ops()).toEqual(["IssueByBranch"]);
    expect(runs()).toEqual({});
  });

  test("worktrees of an enabled repo are enabled too, each with its own run", async () => {
    git(["commit", "-q", "--allow-empty", "-m", "init"]);
    await enable();
    const wt = join(dir, "wt-eng-2");
    git(["worktree", "add", "-q", "-b", "feat/ENG-2-crash", wt]);
    await edit();
    await edit({ cwd: wt });
    expect(count("CommentCreate")).toBe(2);
    expect(Object.values(runs()).map((r) => r.identifier).sort()).toEqual(["ENG-1", "ENG-2"]);
  });
});

describe("plan sources: explicit > task tools > phase", () => {
  test("TodoWrite replaces the phase plan", async () => {
    await enable();
    await hook("session-start");
    await hook("post-tool", {
      tool_name: "TodoWrite",
      tool_input: { todos: [{ content: "Read the code", status: "completed" }, { content: "Patch redirect", status: "in_progress" }, { content: "Add test", status: "pending" }] },
    });
    expect(theRun()).toMatchObject({ planSource: "tasks", active: 1 });
    await edit(); // posts with the task plan, not the phase plan
    expect(comment()).toContain("- [x] Read the code");
    expect(comment()).toContain("- [ ] Patch redirect ← now");
    expect(comment()).not.toContain("Understand the issue");
  });

  test("TaskCreated / TaskUpdate / TaskCompleted mirror Claude Code tasks", async () => {
    await enable();
    await hook("session-start");
    await hook("task-created", { task_id: "1", task_subject: "Reproduce" });
    await hook("task-created", { task_id: "2", task_subject: "Fix" });
    await hook("post-tool", { tool_name: "TaskUpdate", tool_input: { taskId: "2", status: "in_progress" } });
    expect(theRun()).toMatchObject({ active: 1, planSource: "tasks" });
    await hook("task-completed", { task_id: "1" });
    await hook("post-tool", { tool_name: "TaskUpdate", tool_input: { taskId: "2", status: "completed" } });
    expect(theRun().plan.map((s: any) => [s.text, s.done])).toEqual([["Reproduce", true], ["Fix", true]]);
  });

  test("an explicit lin agent plan wins over task tools", async () => {
    await enable();
    await edit();
    const p = await lin(["agent", "plan", "Reproduce", "Fix", "Ship"]);
    expect(p.exit).toBe(0);
    await hook("post-tool", { tool_name: "TodoWrite", tool_input: { todos: [{ content: "Something else", status: "pending" }] } });
    await hook("task-created", { task_id: "9", task_subject: "Other" });
    expect(theRun().plan.map((s: any) => s.text)).toEqual(["Reproduce", "Fix", "Ship"]);
    expect(theRun().planSource).toBe("explicit");
    expect(comment()).toContain("- [ ] Reproduce ← now");
  });

  test("Codex: apply_patch posts, update_plan becomes the plan", async () => {
    await enable();
    await warmKeys();
    const codex = { harness: "codex" };
    const s = await hook("session-start", { source: "startup" }, codex);
    expect(JSON.parse(s.stdout).hookSpecificOutput.additionalContext).toContain("ENG-1");
    await hook("post-tool", { tool_name: "apply_patch", tool_input: { input: "*** Begin Patch" } }, codex);
    expect(ops()).toEqual(["AgentStart", "CommentCreate"]);
    expect(comment()).toContain("**Codex**");
    await hook("post-tool", { tool_name: "update_plan", tool_input: { plan: [{ step: "Find bug", status: "completed" }, { step: "Fix bug", status: "in_progress" }] } }, codex);
    expect(theRun().plan.map((s: any) => s.text)).toEqual(["Find bug", "Fix bug"]);
  });

  test("OpenCode: no context on stdout (the plugin ignores it)", async () => {
    await enable();
    const s = await hook("session-start", { source: "startup" }, { harness: "opencode" });
    expect(s.stdout).toBe("");
    await hook("post-tool", { tool_name: "edit", tool_input: {} }, { harness: "opencode" });
    expect(comment()).toContain("**OpenCode**");
  });
});

describe("explicit commands and hooks share one run", () => {
  test("lin agent start before any edit posts once; the first edit reuses it", async () => {
    await enable();
    await hook("session-start");
    const s = await lin(["agent", "start", "ENG-1"]);
    expect(s.exit).toBe(0);
    expect(ops()).toEqual(["AgentStart", "CommentCreate"]);
    await edit();
    expect(count("CommentCreate")).toBe(1);
    expect(theRun().active).toBe(1);
  });

  test("an explicit start on another issue replaces the branch guess while it is still local", async () => {
    await enable();
    await warmKeys();
    await hook("session-start");
    expect(theRun().identifier).toBe("ENG-1");
    const s = await lin(["agent", "start", "ENG-2"]);
    expect(s.exit).toBe(0);
    expect(theRun().identifier).toBe("ENG-2");
  });

  test("after lin agent end, more edits don't open a second comment", async () => {
    await enable();
    await edit();
    const e = await lin(["agent", "end", "--summary", "Done", "--pr", "https://github.com/o/r/pull/3"]);
    expect(e.exit).toBe(0);
    expect(comment()).toContain("✅ Done");
    expect(comment()).toContain("- [x] Open PR");
    await edit();
    await edit();
    expect(count("CommentCreate")).toBe(1);
  });

  test("session end on a run that was never posted leaves nothing behind", async () => {
    await enable();
    await hook("session-start");
    await hook("session-end");
    expect(runs()).toEqual({});
    await Bun.sleep(300);
    expect(mock.requests).toHaveLength(0);
  });
});

describe("concurrency", () => {
  test("5 parallel task hooks: no step lost", async () => {
    await enable();
    await hook("session-start");
    await Promise.all([1, 2, 3, 4, 5].map((i) => hook("task-created", { task_id: String(i), task_subject: `Task ${i}` })));
    expect(theRun().plan.map((s: any) => s.id).sort()).toEqual(["1", "2", "3", "4", "5"]);
  });

  test("5 parallel first edits: exactly one comment", async () => {
    await enable();
    await hook("session-start");
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => edit()));
    for (const r of results) expect(r).toEqual({ stdout: "", stderr: "", exit: 0 });
    expect(count("IssueByBranch")).toBe(1);
    expect(count("CommentCreate")).toBe(1);
    expect(count("AgentStart")).toBe(1);
    expect(theRun().local).toBeUndefined();
  });
});

describe("Codex sandbox", () => {
  test("no network in the sandbox: exit 7 at once, with the fix as a hint, no request sent", async () => {
    const r = await lin(["issue", "view", "ENG-1", "--json"], { env: { CODEX_SANDBOX_NETWORK_DISABLED: "1" } });
    expect(r.exit).toBe(7);
    const err = JSON.parse(r.stderr).error;
    expect(err.code).toBe("network");
    expect(err.hint).toContain("lin skill install codex --global");
    expect(mock.requests).toHaveLength(0);
  });
});
