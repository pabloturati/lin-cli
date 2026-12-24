/**
 * Regression tests for docs/review/v1/code-review.md: one describe per finding (H1 … L17).
 * Everything runs `lin` from source against the fake Linear server; no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
let mock: ReturnType<typeof startMockLinear>;
let dir: string;

// A fresh fake Linear and a fresh temp dir per test: no test depends on another's writes (L17).
beforeEach(() => {
  mock = startMockLinear();
  dir = mkdtempSync(join(tmpdir(), "lin-review-"));
});
afterEach(() => {
  mock.stop();
  rmSync(dir, { recursive: true, force: true });
});

interface Opts {
  stdin?: string;
  env?: Record<string, string>;
  /** Run as a test build (bun --define LIN_TEST_BUILD:true) so LIN_TEST_* switches apply. */
  testBuild?: boolean;
}

async function lin(args: string[], opts: Opts = {}) {
  const define = opts.testBuild ? ["--define", "LIN_TEST_BUILD:true"] : [];
  const proc = Bun.spawn([process.execPath, ...define, MAIN, ...args], {
    cwd: dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
      LIN_CACHE_DIR: join(dir, "cache"),
      LIN_TRACE_FILE: join(dir, "trace.ndjson"),
      GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      ...opts.env,
    },
    stdin: opts.stdin !== undefined ? new TextEncoder().encode(opts.stdin) : "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

const ops = () => mock.requests.map((r) => r.operation);
const errorOf = (stderr: string) => JSON.parse(stderr.trim().split("\n").at(-1)!).error;
const trace = () =>
  readFileSync(join(dir, "trace.ndjson"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

describe("H1: writes are safe to retry", () => {
  test("a comment whose answer is lost is not retryable, names its id, and --id makes the retry safe", async () => {
    const before = mock.comments.length;
    mock.faults.push({ operation: "CommentCreate", hangMs: 1500 });
    const r = await lin(["issue", "comment", "ENG-2", "--body", "x", "--timeout", "1", "--json"]);
    expect(r.exit).toBe(7);
    const err = errorOf(r.stderr);
    expect(err).toMatchObject({ code: "timeout", retryable: false });
    expect(err.hint).toContain(`--id ${err.id}`);
    // The create carried the client id, and it landed.
    expect(mock.requests.find((q) => q.operation === "CommentCreate")!.variables.input.id).toBe(err.id);
    expect(mock.comments.length).toBe(before + 1);

    mock.requests.length = 0;
    const again = await lin(["issue", "comment", "ENG-2", "--body", "x", "--id", err.id, "--json"]);
    expect(again.exit).toBe(0);
    expect(JSON.parse(again.stdout).id).toBe(err.id);
    expect(ops()).toEqual(["CommentById"]);
    expect(mock.comments.length).toBe(before + 1);
  });

  test("issue create always sends a client id; a retry with --id finds the issue instead of creating a twin", async () => {
    mock.faults.push({ operation: "IssueCreate", hangMs: 1500 });
    const r = await lin(["issue", "create", "--team", "ENG", "--title", "Once", "--timeout", "1", "--json"]);
    expect(r.exit).toBe(7);
    const err = errorOf(r.stderr);
    expect(err.retryable).toBe(false);
    const created = mock.issue(err.id)!;
    expect(created.title).toBe("Once");

    mock.requests.length = 0;
    const again = await lin(["issue", "create", "--team", "ENG", "--title", "Once", "--id", err.id, "--json"]);
    expect(again.exit).toBe(0);
    expect(JSON.parse(again.stdout).identifier).toBe(created.identifier);
    expect(ops()).not.toContain("IssueCreate");
  });

  test("an update that times out stays retryable: it only sets values", async () => {
    mock.faults.push({ operation: "IssueUpdate", hangMs: 1500 });
    const r = await lin(["issue", "update", "ENG-2", "--priority", "high", "--timeout", "1", "--json"]);
    expect(r.exit).toBe(7);
    expect(errorOf(r.stderr)).toMatchObject({ code: "timeout", retryable: true });
  });

  test("relations carry client ids too; --id must be a UUID", async () => {
    const r = await lin(["issue", "create", "--team", "ENG", "--title", "t", "--blocks", "ENG-1", "--dry-run"]);
    const v = JSON.parse(r.stdout).variables;
    expect(v.r0.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(v.issue.id).toMatch(/^[0-9a-f-]{36}$/);
    const bad = await lin(["issue", "comment", "ENG-1", "--body", "x", "--id", "nope"]);
    expect(bad.exit).toBe(2);
  });
});

/** Fills the team cache so the next command runs warm. */
async function warm(...keys: string[]) {
  for (const k of keys) await lin(["issue", "create", "--team", k, "--title", "warm", "--state", "Todo", "--dry-run"]);
  mock.requests.length = 0;
}

const cacheFiles = () => readdirSync(join(dir, "cache"));

/** Rewrites a cached team entry, as if Linear had since replaced an id. */
function corruptTeam(key: string, from: string, to: string) {
  const f = cacheFiles().find((n) => n.includes(`team-v4-${key}`))!;
  const p = join(dir, "cache", f);
  writeFileSync(p, readFileSync(p, "utf8").split(from).join(to));
}

describe("H3: the cache is scoped per credential", () => {
  test("two API keys never share the workspace URL or team ids; file names never hold the key", async () => {
    const a = { env: { LINEAR_API_KEY: "lin_api_workspaceA" } };
    const b = { env: { LINEAR_API_KEY: "lin_api_workspaceB" } };
    await lin(["open", "ENG-1"], a);
    expect(ops()).toEqual(["Viewer"]);
    await lin(["open", "ENG-1"], a);
    expect(ops()).toEqual(["Viewer"]);
    await lin(["open", "ENG-1"], b);
    expect(ops()).toEqual(["Viewer", "Viewer"]);
    for (const f of cacheFiles()) expect(f).not.toMatch(/lin_api|workspaceA|workspaceB/);
  });

  test("LIN_PROFILE values that only differ in punctuation don't collide", async () => {
    const { Cache, cacheScope } = await import("../src/cache.ts");
    process.env.LIN_CACHE_DIR = join(dir, "c2");
    const scope = (p: string) => {
      const saved = { ...process.env };
      delete process.env.LINEAR_API_KEY;
      delete process.env.LINEAR_ACCESS_TOKEN;
      process.env.LIN_PROFILE = p;
      const s = cacheScope(() => null);
      process.env = saved;
      return s;
    };
    expect(scope("a:b")).not.toBe(scope("a_b"));
    const c = new Cache({ read: true, write: true }, () => "s");
    c.set("x:y", 1);
    c.set("x_y", 2);
    expect(c.get("x:y", 1000)).toBe(1);
    delete process.env.LIN_CACHE_DIR;
  });
});

describe("H4: stale cached ids", () => {
  test("a rejected cached id reloads the team once and retries; the cache is repaired", async () => {
    await warm("ENG");
    corruptTeam("ENG", "st-review", "st-deleted");
    const r = await lin(["issue", "update", "ENG-1", "--state", "In Review", "--json"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueUpdate", "TeamContext", "IssueUpdate"]);
    expect(mock.issue("ENG-1")!.stateId).toBe("st-review");
    mock.requests.length = 0;
    await lin(["issue", "update", "ENG-1", "--state", "In Progress"]);
    expect(ops()).toEqual(["IssueUpdate"]);
  });

  test("the same for a multi-team batch", async () => {
    await warm("ENG", "OPS");
    corruptTeam("OPS", "ops-st-done", "ops-st-gone");
    const r = await lin(["issue", "update", "ENG-2", "OPS-4", "--state", "Done"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueRefs", "IssueBatchUpdate", "TeamContext", "IssueBatchUpdate"]);
    expect(mock.issue("OPS-4")!.stateId).toBe("ops-st-done");
  });

  test("rejected again after the reload: exit 6 stale_reference, never exit 3 not_found", async () => {
    await warm("ENG");
    const rejected = { errors: [{ message: "Entity not found in validateAccess: stateId" }] };
    mock.faults.push({ operation: "IssueUpdate", status: 200, body: rejected }, { operation: "IssueUpdate", status: 200, body: rejected });
    const r = await lin(["issue", "update", "ENG-1", "--state", "In Review", "--json"]);
    expect(r.exit).toBe(6);
    expect(errorOf(r.stderr)).toMatchObject({ code: "stale_reference", field: "stateId" });
    expect(ops()).toEqual(["IssueUpdate", "TeamContext", "IssueUpdate"]);
  });

  test("--fresh skips reading the cache but rewrites it", async () => {
    await warm("ENG");
    corruptTeam("ENG", "st-review", "st-deleted");
    await lin(["issue", "update", "ENG-1", "--state", "In Review", "--fresh"]);
    expect(ops()).toEqual(["TeamContext", "IssueUpdate"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "update", "ENG-1", "--state", "In Review"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueUpdate"]);
  });
});

describe("M3: label misses share one reload", () => {
  test("three unknown labels cost one TeamContext, not three", async () => {
    await warm("ENG");
    const r = await lin(["issue", "update", "ENG-2", "--label", "nope1", "--label", "nope2", "--label", "nope3", "--json"]);
    expect(r.exit).toBe(2);
    expect(ops()).toEqual(["TeamContext"]);
  });
});

describe("H5: list filters resolve names like writes do", () => {
  test("a unique prefix resolves; the filter uses the exact name; names are cached", async () => {
    const r = await lin(["issue", "list", "--state", "in prog", "--json"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["WorkspaceNames", "IssueList"]);
    expect(mock.requests.at(-1)!.variables.filter).toEqual({ state: { name: { eqIgnoreCase: "In Progress" } } });
    expect(JSON.parse(r.stdout).items.map((x: { identifier: string }) => x.identifier)).toEqual(["ENG-1"]);
    mock.requests.length = 0;
    await lin(["issue", "list", "--state", "in prog"]);
    expect(ops()).toEqual(["IssueList"]);
  });

  test("ambiguous and unknown names are exit 2 with candidates, never an empty list", async () => {
    const p = await lin(["issue", "list", "--project", "mobile", "--json"]);
    expect(p.exit).toBe(2);
    expect(errorOf(p.stderr)).toMatchObject({ code: "ambiguous", candidates: ["Mobile App", "Mobile Web"] });
    const l = await lin(["issue", "list", "--label", "nosuchlabel", "--json"]);
    expect(l.exit).toBe(2);
    expect(errorOf(l.stderr).code).toBe("unknown_label");
    expect(ops()).not.toContain("IssueList");
  });

  test("with --team, names come from the team's cached metadata (shared with writes)", async () => {
    await warm("ENG");
    const r = await lin(["issue", "list", "--team", "eng", "--state", "in rev", "--label", "front"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueList"]);
    expect(mock.requests.at(-1)!.variables.filter.state).toEqual({ name: { eqIgnoreCase: "In Review" } });
  });

  test("open, closed and state types are still type filters; --cycle <n> needs --team (L12)", async () => {
    await lin(["issue", "list", "--state", "started"]);
    expect(ops()).toEqual(["IssueList"]);
    expect(mock.requests[0]!.variables.filter.state).toEqual({ type: { eq: "started" } });
    const c = await lin(["issue", "list", "--cycle", "7"]);
    expect(c.exit).toBe(2);
  });

  test("an ambiguous state lists only its matches (L4)", async () => {
    await warm("ENG");
    const r = await lin(["issue", "update", "ENG-2", "--state", " in ", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "ambiguous", candidates: ["In Progress", "In Review"] });
  });
});

describe("M10: the fake Linear honours @include and name filters", () => {
  test("list --json only carries the selected fields", async () => {
    const r = await lin(["issue", "list", "--json"]);
    const first = JSON.parse(r.stdout).items[0];
    expect(first).not.toHaveProperty("description");
    expect(first).not.toHaveProperty("relations");
    expect(first).toHaveProperty("labels");
    const narrow = await lin(["issue", "view", "ENG-1", "--fields", "identifier,state"]);
    expect(JSON.parse(narrow.stdout)).toEqual({ identifier: "ENG-1", state: "In Progress" });
  });

  test("label, project and milestone filters narrow the result", async () => {
    const r = await lin(["issue", "list", "--label", "feature", "--json"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout).items).toEqual([]);
  });
});

describe("M1: text from stdin", () => {
  test("empty stdin for --description - is exit 2 and sends nothing", async () => {
    for (const stdin of ["", "\n", "   \n"]) {
      const r = await lin(["issue", "update", "ENG-1", "--title", "x", "--description", "-"], { stdin });
      expect(r.exit).toBe(2);
    }
    expect(mock.requests).toHaveLength(0);
    expect(mock.issue("ENG-1")!.description).toBe("Description of Fix login loop");
  });

  test("one trailing newline is dropped; the rest is kept", async () => {
    const r = await lin(["issue", "update", "ENG-1", "--description", "-", "--dry-run"], { stdin: "line 1\n\nline 3\n" });
    expect(JSON.parse(r.stdout).variables.input.description).toBe("line 1\n\nline 3");
  });

  test("a terminal on stdin is exit 2 with a hint, never a hang", async () => {
    const { requirePipe, pipedText } = await import("../src/stdin.ts");
    expect(() => requirePipe("--description", true)).toThrow(/nothing is piped/);
    try {
      requirePipe("--body", true);
    } catch (e) {
      expect((e as { exit: number; hint: string }).exit).toBe(2);
      expect((e as { hint: string }).hint).toContain("--body -");
    }
    expect(() => requirePipe("--body", false)).not.toThrow();
    expect(pipedText("--body", "hi\r\n")).toBe("hi");
  });

  test("--summary - on agent end refuses empty stdin too", async () => {
    const r = await lin(["agent", "end", "--summary", "-"], { stdin: "" });
    expect(r.exit).toBe(2);
  });
});

describe("M2: field flags reject empty values and --state none", () => {
  test("--state none is exit 2, also for a UUID ref (was exit 1 internal)", async () => {
    const uuid = mock.issue("ENG-2")!.id;
    const r = await lin(["issue", "update", uuid, "--state", "none", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr).code).toBe("usage");
  });

  test("an empty value (an unset $VAR) is exit 2, never a silent no-op", async () => {
    for (const args of [["--state", ""], ["--label", ""], ["--due", " "], ["--description", ""], ["--title", ""]]) {
      const r = await lin(["issue", "update", "ENG-1", ...args]);
      expect(r.exit).toBe(2);
    }
    expect(mock.requests).toHaveLength(0);
  });
});

describe("M4: lin open @branch", () => {
  test("@branch:<name> and @branch resolve; the URL uses the cached workspace", async () => {
    await warm("ENG");
    const r = await lin(["open", "@branch:me/eng-2-fix", "--json"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout).url).toBe("https://linear.app/test/issue/ENG-2");
    expect(ops()).toEqual(["Viewer"]);
    Bun.spawnSync(["git", "init", "-q", "-b", "feat/eng-1-login", dir], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } });
    const b = await lin(["open", "@branch"]);
    expect(b.exit).toBe(0);
    expect(b.stdout.trim()).toBe("https://linear.app/test/issue/ENG-1");
  });
});

describe("M11, M12, M13, L3: command-line seams", () => {
  test("a mistyped subcommand is an error on stderr with candidates, JSON with --json", async () => {
    const r = await lin(["issue", "lst"]);
    expect(r.exit).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("unknown subcommand: issue lst");
    const j = await lin(["issue", "--json"]);
    expect(j.exit).toBe(2);
    expect(errorOf(j.stderr)).toMatchObject({ code: "usage", candidates: ["list", "view", "create", "update", "start", "comment"] });
    const help = await lin(["issue", "--help"]);
    expect(help.exit).toBe(0);
    expect(help.stdout).toContain("lin issue list");
  });

  test("--fields exists only where issues are printed; under --fields, errors are JSON", async () => {
    const t = await lin(["team", "--fields", "key"]);
    expect(t.exit).toBe(2);
    expect(errorOf(t.stderr).message).toContain("--fields");
    const c = await lin(["issue", "comment", "ENG-1", "--body", "hi", "--fields", "id"]);
    expect(c.exit).toBe(2);
    const v = await lin(["issue", "view", "ENG-99", "--fields", "identifier"]);
    expect(v.exit).toBe(3);
    expect(errorOf(v.stderr).code).toBe("not_found");
  });

  test("commands that take no positionals reject them", async () => {
    for (const args of [
      ["issue", "list", "ENG-1"],
      ["issue", "create", "Title here", "--team", "ENG", "--title", "t"],
      ["agent", "end", "done", "--summary", "x"],
      ["skill", "extra"],
    ]) {
      const r = await lin(args);
      expect(r.exit).toBe(2);
      expect(r.stderr).toContain("unexpected argument");
    }
    expect(mock.requests).toHaveLength(0);
  });

  test("global flags may come before the command path", async () => {
    const r = await lin(["--json", "issue", "list"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout).items[0]).toHaveProperty("identifier");
    const t = await lin(["--timeout", "5", "team"]);
    expect(t.exit).toBe(0);
  });
});

describe("M6: the trace sizes all user text", () => {
  test("search, error, plan, agent plan steps, pr, names: byte counts; refs and enums stay", async () => {
    const { redactArgv } = await import("../src/trace.ts");
    const { argvShape } = await import("../src/cli.ts");
    const r = (argv: string[], id: string) => redactArgv(argv, argvShape(id));
    expect(r(["issue", "list", "--search", "AcmeCorpLayoffs", "--state", "open", "--limit", "5"], "issue.list")).toEqual([
      "issue", "list", "--search", "<15 bytes>", "--state", "open", "--limit", "5",
    ]);
    expect(r(["agent", "end", "--error", "SecretRootCause", "--pr", "https://github.com/acme/secret/pull/1"], "agent.end")).toEqual([
      "agent", "end", "--error", "<15 bytes>", "--pr", "<37 bytes>",
    ]);
    expect(r(["agent", "plan", "Migrate_payroll_db", "--done", "1", "--note", "n"], "agent.plan")).toEqual([
      "agent", "plan", "<18 bytes>", "--done", "1", "--note", "<1 bytes>",
    ]);
    expect(r(["agent", "start", "ENG-1", "--plan", "Fix_Acme_leak", "--agent", "Me"], "agent.start")).toEqual([
      "agent", "start", "ENG-1", "--plan", "<13 bytes>", "--agent", "<2 bytes>",
    ]);
    expect(r(["--json", "issue", "update", "ENG-1", "@branch:me/acme-x", "--project", "Acme deal", "--assignee", "me", "--label", "none"], "issue.update")).toEqual([
      "--json", "issue", "update", "ENG-1", "@branch:<9 bytes>", "--project", "<9 bytes>", "--assignee", "me", "--label", "none",
    ]);
    // A boolean flag never swallows the next word; an unknown flag's value is sized.
    expect(r(["issue", "view", "--json", "ENG-1", "--comments"], "issue.view")).toEqual(["issue", "view", "--json", "ENG-1", "--comments"]);
    expect(r(["api", "{ viewer { name } }", "--var", "a=b"], "api")).toEqual(["api", "<19 bytes>", "--var", "<3 bytes>"]);
  });

  test("end to end: a search never reaches the trace file", async () => {
    await lin(["issue", "list", "--search", "AcmeCorpLayoffs"]);
    expect(readFileSync(join(dir, "trace.ndjson"), "utf8")).not.toContain("Acme");
  });
});

describe("M5: --dry-run on agent start, plan and end", () => {
  test("prints the comment body and the operation; writes no state and sends no mutation", async () => {
    const s = await lin(["agent", "start", "ENG-1", "--plan", "A; B", "--dry-run"]);
    expect(s.exit).toBe(0);
    const out = JSON.parse(s.stdout);
    expect(out).toMatchObject({ dryRun: true, operation: "CommentCreate", issue: "ENG-1" });
    expect(out.body).toContain("- [ ] A");
    expect(mock.requests).toHaveLength(0);
    const plan = await lin(["agent", "plan", "--done", "1"]);
    expect(plan.exit).toBe(2); // the dry run left no run behind
  });

  // Its own test: the first part above needs a state with no run, this one starts one. Split so that each test is
  // a few starts of lin and a slow machine fails nothing; every check is the same.
  test("on a real run: --dry-run on plan and end changes nothing, and the run's plan is untouched", async () => {
    await lin(["agent", "start", "ENG-1", "--plan", "A; B"]);
    const before = mock.requests.length;
    const p = await lin(["agent", "plan", "--done", "1", "--note", "half way", "--dry-run"]);
    expect(JSON.parse(p.stdout)).toMatchObject({ operation: "CommentUpdate" });
    expect(JSON.parse(p.stdout).body).toContain("- [x] A");
    const e = await lin(["agent", "end", "--summary", "all done", "--dry-run"]);
    expect(JSON.parse(e.stdout).body).toContain("all done");
    expect(mock.requests.length).toBe(before);
    // The real run is untouched: plan still has nothing ticked.
    const real = await lin(["agent", "plan", "--active", "2", "--json"]);
    expect(JSON.parse(real.stdout).plan).toEqual([
      { text: "A", done: false },
      { text: "B", done: false },
    ]);
  });
});

describe("M14: secrets in run text never reach Linear", () => {
  test("summary, notes and plan steps are redacted with the shared patterns", async () => {
    await lin(["agent", "start", "ENG-1", "--plan", "use sk-ant-abcdefghijk1234; ok"]);
    await lin(["agent", "plan", "--note", "password=hunter2 and ghp_abcdefghijklmnopqrstuvwxyz"]);
    await lin(["agent", "end", "--summary", "rotated key AKIAABCDEFGHIJKLMNOP"]);
    const body = mock.comments.at(-1)!.body;
    expect(body).not.toMatch(/AKIAABCDEFGHIJKLMNOP|hunter2|ghp_abc|sk-ant-abc/);
    expect(body).toContain("rotated key [redacted]");
    expect(body).toContain("password=[redacted]");
  });

  test("one pattern list: redact() covers what hook.log used to cover alone", async () => {
    const { redact } = await import("../src/redact.ts");
    expect(redact("x sk-abcdefgh12 y")).toBe("x [redacted] y");
    expect(redact("task-abcdefghij")).toBe("task-abcdefghij"); // not an sk- key
    // Built in two pieces so the fixture lint does not see a private key header in the source.
    expect(redact("-----BEGIN RSA " + "PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----")).toBe("[redacted private key]");
    expect(redact("xoxb-1234567890-abc")).toBe("[redacted]");
  });
});

describe("M8, L5: long label and project lists; lin team", () => {
  test("a project past the team's first page is found by one targeted lookup", async () => {
    mock.hiddenProjects.push({ id: "pj-new", name: "Zeta Launch" });
    const r = await lin(["issue", "update", "ENG-2", "--project", "zeta"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["TeamContext", "TeamNameLookup", "IssueUpdate"]);
    expect(mock.issue("ENG-2")!.projectId).toBe("pj-new");
  });

  test("still unknown after the lookup: exit 2 with the team's candidates", async () => {
    mock.hiddenProjects.push({ id: "pj-new", name: "Zeta Launch" });
    const r = await lin(["issue", "update", "ENG-2", "--project", "nothing-like-it", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "unknown_project" });
  });

  test("lin team prints Group/Label, leaves out groups, and says when lists are cut", async () => {
    const r = await lin(["team", "ENG"]);
    expect(r.stdout).toContain("labels: Bug, Feature, Design, Docs, Area/Frontend, Area/Backend\n");
    expect(r.stdout).not.toContain("more not shown");
    const j = await lin(["team", "ENG", "--json"]);
    expect(JSON.parse(j.stdout).labels.map((l: { name: string }) => l.name)).toContain("Area/Backend");
  });
});

describe("L7, L9, L10, L1: exit codes, dates, moved issues, shared patterns", () => {
  test("a held state lock is exit 7 state_locked, retryable", async () => {
    mkdirSync(join(dir, "state"), { recursive: true });
    writeFileSync(join(dir, "state", "state.lock"), `${process.pid} ${Date.now()}`);
    const r = await lin(["agent", "plan", "--note", "x", "--json"], { testBuild: true, env: { LIN_TEST_LOCK_WAIT_MS: "200" } });
    expect(r.exit).toBe(7);
    expect(errorOf(r.stderr)).toMatchObject({ code: "state_locked", retryable: true });
  });

  test("an impossible date is refused instead of rolling over", async () => {
    const { calendarDate } = await import("../src/refs.ts");
    expect(() => calendarDate("2026-02-30", "--due")).toThrow(/not a date/);
    expect(calendarDate("2028-02-29", "--due")).toBe("2028-02-29");
    const r = await lin(["issue", "update", "ENG-2", "--due", "2026-02-31"]);
    expect(r.exit).toBe(2);
    expect(mock.requests).toHaveLength(0);
  });

  test("a multi-ref update finds an issue by its old identifier after a move", async () => {
    const moved = mock.issue("ENG-3")!;
    Object.assign(moved, { identifier: "OPS-9", teamKey: "OPS", stateId: `ops-${moved.stateId}`, previousIdentifiers: ["ENG-3"] });
    const r = await lin(["issue", "update", "ENG-2", "ENG-3", "--priority", "high"]);
    expect(r.exit).toBe(0);
    expect(mock.issue("OPS-9")!.priority).toBe(2);
    expect(mock.issue("ENG-2")!.priority).toBe(2);
  });

  test("one identifier pattern: refs, URLs and the trace agree", async () => {
    const { issueRef, isIdentifier, ISSUE_IN_TEXT } = await import("../src/refs.ts");
    expect(issueRef("https://linear.app/acme/issue/eng-12/title")).toBe("ENG-12");
    expect(isIdentifier("ENG-12")).toBe(true);
    expect(isIdentifier("feature-12-x")).toBe(false);
    expect(ISSUE_IN_TEXT.test("me/eng-12-fix")).toBe(true);
  });
});

describe("H2: a 5xx with a JSON error body is exit 7 and retried", () => {
  test("queries retry and then report server_error, retryable", async () => {
    for (let i = 0; i < 3; i++) mock.faults.push({ operation: "IssueList", status: 503 });
    const r = await lin(["issue", "list", "--json"]);
    expect(r.exit).toBe(7);
    expect(errorOf(r.stderr)).toMatchObject({ code: "server_error", retryable: true, requestId: "req-3" });
    expect(ops()).toEqual(["IssueList", "IssueList", "IssueList"]);
  });

  test("one 503 then success: the query is retried and the command succeeds", async () => {
    mock.faults.push({ operation: "IssueList", status: 503 });
    const r = await lin(["issue", "list"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueList", "IssueList"]);
  });

  test("lock timeouts are transient; usage limits are exit 5", async () => {
    mock.faults.push({ operation: "IssueList", status: 200, body: { errors: [{ message: "x", extensions: { type: "lock timeout" } }] } });
    mock.faults.push({ operation: "IssueList", status: 200, body: { errors: [{ message: "y", extensions: { type: "usage limit exceeded" } }] } });
    const r = await lin(["issue", "list", "--json"]);
    expect(r.exit).toBe(5);
    expect(errorOf(r.stderr).code).toBe("usage_limited");
  });
});

describe("L14: issue update prints the same shape for one ref and for several", () => {
  const lines = (s: string) => s.replace(/\n$/, "").split("\n");

  test("text: one compact line per issue, whatever the number of refs", async () => {
    const one = await lin(["issue", "update", "ENG-1", "--priority", "high"]);
    expect(one.exit).toBe(0);
    expect(lines(one.stdout)).toEqual([expect.stringMatching(/^ENG-1  In Progress  High  test  Fix login loop  updated \d{4}-\d\d-\d\d$/)]);
    const many = await lin(["issue", "update", "ENG-1", "OPS-4", "--priority", "high"]);
    expect(many.exit).toBe(0);
    expect(lines(many.stdout)).toHaveLength(2);
    expect(lines(many.stdout)[0]).toBe(lines(one.stdout)[0]!);
  });

  test("json: one {items, pageInfo} document, with the same keys for one ref and for several", async () => {
    const one = await lin(["issue", "update", "ENG-1", "--priority", "low", "--json"]);
    const many = await lin(["issue", "update", "ENG-1", "OPS-4", "--priority", "low", "--json"]);
    expect(lines(one.stdout)).toHaveLength(1);
    expect(lines(many.stdout)).toHaveLength(1);
    const a = JSON.parse(one.stdout).items;
    const b = JSON.parse(many.stdout).items;
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(2);
    expect(Object.keys(a[0])).toEqual(Object.keys(b[0]));
    expect(b[0]).toEqual(a[0]);
    const f = await lin(["issue", "update", "ENG-1", "--priority", "low", "--fields", "identifier,priority"]);
    expect(lines(f.stdout)).toEqual(['{"items":[{"identifier":"ENG-1","priority":4}],"pageInfo":{"hasNextPage":false,"endCursor":null}}']);
  });

  test("with relations: the issue's line, then one line per relation", async () => {
    const r = await lin(["issue", "update", "ENG-2", "--priority", "low", "--blocks", "ENG-3"]);
    expect(r.exit).toBe(0);
    expect(lines(r.stdout)).toEqual([expect.stringMatching(/^ENG-2  Todo  Low  test  Crash on save/), "relation: ENG-2 blocks ENG-3"]);
  });
});

describe("L15: command modules load on dispatch", () => {
  const SRC = join(import.meta.dir, "..", "src");
  /** Static `import ... from "x"` specifiers (not `import("x")`, not type-only imports). */
  const staticImports = (file: string) =>
    [...readFileSync(join(SRC, file), "utf8").matchAll(/^import (?!type )[^;]*? from "([^"]+)";/gms)].map((m) => m[1]!);

  test("cli.ts and the registry import no command module, the primer or the hooks statically", () => {
    expect(staticImports("cli.ts").filter((s) => s.startsWith("./commands/"))).toEqual(["./commands/index.ts"]);
    expect(staticImports("cli.ts")).not.toContain("./install/content.ts");
    expect(staticImports("commands/index.ts")).toEqual(["../context.ts"]);
  });

  test("every command runs through a lazy loader; the default plan in help matches src/run.ts", async () => {
    const { COMMANDS } = await import("../src/cli.ts");
    const { DEFAULT_PLAN_TEXT } = await import("../src/commands/index.ts");
    const { PHASES } = await import("../src/run.ts");
    expect(DEFAULT_PLAN_TEXT).toBe(PHASES.join("; "));
    expect(COMMANDS.find((c) => c.id === "agent.start")!.help).toContain(`(default: ${DEFAULT_PLAN_TEXT})`);
    const src = readFileSync(join(SRC, "commands", "index.ts"), "utf8");
    expect(src.match(/run: lazy\(load\.\w+, \(m\) => m\.\w+\)/g)!.length).toBe(COMMANDS.length);
  });
});
