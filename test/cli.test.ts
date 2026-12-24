import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
let mock: ReturnType<typeof startMockLinear>;
let dir: string;

beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-test-"));
  mock.requests.length = 0;
});

async function lin(args: string[], opts: { stdin?: string; env?: Record<string, string> } = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: dir, // not a git repo: the run binding falls back to this directory
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
      LIN_TRACE_FILE: join(dir, "trace.ndjson"),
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

const trace = () =>
  readFileSync(join(dir, "trace.ndjson"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

describe("issue", () => {
  test("list: compact lines, one request, my open issues", async () => {
    const r = await lin(["issue", "list", "--assignee", "me", "--state", "open"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("ENG-2  Todo  Medium  test  Crash on save  updated 2026-12-02");
    expect(r.stdout).not.toContain("ENG-3");
    expect(mock.requests).toHaveLength(1);
    expect(mock.requests[0]!.variables.filter).toEqual({
      assignee: { isMe: { eq: true } },
      state: { type: { in: ["triage", "backlog", "unstarted", "started"] } },
    });
  });

  test("list --json is one {items, pageInfo} document with Linear field names", async () => {
    const r = await lin(["issue", "list", "--json"]);
    const doc = JSON.parse(r.stdout);
    expect(doc.pageInfo.hasNextPage).toBe(false);
    const rows = doc.items;
    expect(rows[0]).toMatchObject({ identifier: "ENG-3", stateType: "completed", priority: 3 });
  });

  test("view: description and comments in one request", async () => {
    const r = await lin(["issue", "view", "eng-1", "--comments"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("ENG-1  Fix login loop");
    expect(r.stdout).toContain("Description of Fix login loop");
    expect(mock.requests).toHaveLength(1);
    expect(mock.requests[0]!.variables).toMatchObject({ id: "ENG-1", withComments: true });
  });

  test("view: accepts an issue URL", async () => {
    const r = await lin(["issue", "view", "https://linear.app/test/issue/ENG-2/crash-on-save"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("ENG-2");
  });

  test("view: unknown issue is exit 3", async () => {
    const r = await lin(["issue", "view", "ENG-999", "--json"]);
    expect(r.exit).toBe(3);
    expect(JSON.parse(r.stderr).error.code).toBe("not_found");
  });

  test("create: names resolved in one read, then one write", async () => {
    const r = await lin(
      ["issue", "create", "--team", "eng", "--title", "New thing", "--state", "started", "--assignee", "me", "--priority", "high", "--description", "-"],
      { stdin: "From **stdin**" },
    );
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("New thing");
    expect(mock.requests.map((q) => q.operation)).toEqual(["TeamContext", "IssueCreate"]);
    expect(mock.requests[1]!.variables.input).toEqual({
      teamId: "team-1",
      title: "New thing",
      id: expect.any(String),
      description: "From **stdin**",
      stateId: "st-progress", // first "started" state by position
      assigneeId: "user-1",
      priority: 2,
    });
  });

  test("create --dry-run sends no mutation", async () => {
    const r = await lin(["issue", "create", "--team", "ENG", "--title", "x", "--dry-run"]);
    expect(JSON.parse(r.stdout)).toMatchObject({ dryRun: true, operation: "IssueCreate" });
    expect(mock.requests.map((q) => q.operation)).toEqual(["TeamContext"]);
  });

  test("update: unknown state lists the valid ones, exit 2, nothing written", async () => {
    const r = await lin(["issue", "update", "ENG-1", "--state", "Shipped"]);
    expect(r.exit).toBe(2);
    expect(r.stderr).toContain("error[unknown_state]");
    expect(r.stderr).toContain("In Progress");
    expect(mock.requests.map((q) => q.operation)).toEqual(["TeamContext"]);
  });

  test("warm cache: a second write needs only the mutation", async () => {
    await lin(["issue", "update", "ENG-2", "--state", "Todo"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "update", "ENG-2", "--state", "In Progress", "--assignee", "me"]);
    expect(r.exit).toBe(0);
    expect(mock.requests.map((q) => q.operation)).toEqual(["IssueUpdate"]);
    expect(trace().at(-1)).toMatchObject({ cache_hits: 1, requests: 1 });
  });

  test("--fresh skips the cache", async () => {
    await lin(["issue", "update", "ENG-2", "--state", "Todo"]);
    mock.requests.length = 0;
    await lin(["issue", "update", "ENG-2", "--state", "Todo", "--fresh"]);
    expect(mock.requests.map((q) => q.operation)).toEqual(["TeamContext", "IssueUpdate"]);
  });

  test("a UUID ref looks the team up through the issue", async () => {
    const r = await lin(["issue", "update", "00000000-0000-4000-8000-000000000002", "--state", "Todo"]);
    expect(r.exit).toBe(0);
    expect(mock.requests.map((q) => q.operation)).toEqual(["IssueContext", "IssueUpdate"]);
  });

  test("update: priority alone needs no lookup", async () => {
    const r = await lin(["issue", "update", "ENG-2", "--priority", "urgent"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("Urgent");
    expect(mock.requests.map((q) => q.operation)).toEqual(["IssueUpdate"]);
  });

  test("comment: body from stdin", async () => {
    const r = await lin(["issue", "comment", "ENG-1", "--body", "-"], { stdin: "Looks good" });
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("https://linear.app/test/comment/");
    expect(mock.comments.at(-1)!.body).toBe("Looks good");
  });
});

describe("errors and usage", () => {
  test("missing flag is exit 2 and names the flag", async () => {
    const r = await lin(["issue", "create", "--team", "ENG"]);
    expect(r.exit).toBe(2);
    expect(r.stderr).toContain("missing --title");
    expect(mock.requests).toHaveLength(0);
  });

  test("unknown flag is exit 2", async () => {
    const r = await lin(["issue", "list", "--colour", "red"]);
    expect(r.exit).toBe(2);
  });

  test("bad credentials are exit 4", async () => {
    const r = await lin(["issue", "list"], { env: { LINEAR_API_KEY: "bad-key" } });
    expect(r.exit).toBe(4);
    expect(r.stderr).toContain("error[auth_expired]");
  });

  test("credentials never go to a non-loopback test endpoint", async () => {
    const r = await lin(["issue", "list"], { env: { LIN_API_URL: "http://evil.example.com/graphql" } });
    expect(r.exit).toBe(2);
  });

  test("bare lin without a TTY prints the primer, and the primer stays short", async () => {
    const r = await lin([]);
    expect(r.stdout).toContain("lin issue list");
    expect(r.stdout.length).toBeLessThan(2200); // ~500 tokens
  });
});

describe("api", () => {
  const err = (r: { stderr: string }) => JSON.parse(r.stderr).error;

  test("a query runs and prints the data object as compact JSON", async () => {
    const r = await lin(["api", "{ viewer { name } }"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ viewer: { name: "Test User" } });
    expect(r.stdout.trim().split("\n")).toHaveLength(1);
  });

  test("--var values are JSON when they parse, strings otherwise; --var beats --vars-json", async () => {
    const doc = "query Mine($first: Int, $who: String) { issues(first: $first) { nodes { identifier } } }";
    const r = await lin(["api", doc, "--vars-json", '{"first": 1, "who": "x"}', "--var", "first=2", "--var", "who=me"]);
    expect(r.exit).toBe(0);
    expect(mock.requests[0]!.variables).toEqual({ first: 2, who: "me" });
    expect(JSON.parse(r.stdout).issues.nodes).toHaveLength(2);
  });

  test("the document comes from stdin with -", async () => {
    const r = await lin(["api", "-"], { stdin: "{ viewer { name } }" });
    expect(r.exit).toBe(0);
    expect(mock.requests[0]!.query).toBe("{ viewer { name } }");
  });

  test("a mutation needs --allow-mutation: exit 2, nothing sent", async () => {
    const r = await lin(["api", 'mutation React { reactionCreate(input: {emoji: "+1"}) { success } }', "--json"]);
    expect(r.exit).toBe(2);
    expect(err(r).code).toBe("mutation_not_allowed");
    expect(mock.requests).toHaveLength(0);
  });

  test("an allowed, non-destructive mutation runs with --allow-mutation", async () => {
    const doc = "mutation React($emoji: String!) { reactionCreate(input: {emoji: $emoji}) { success } }";
    const r = await lin(["api", doc, "--var", "emoji=+1", "--allow-mutation"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ reactionCreate: { success: true } });
  });

  test("an alias does not hide a delete: no TTY means exit 4 confirmation_required", async () => {
    const doc = 'mutation React { ok: reactionCreate(input: {emoji: "+1"}) { success } reactionCreate: issueDelete(id: "ENG-1") { success } }';
    const r = await lin(["api", doc, "--allow-mutation", "--json"]);
    expect(r.exit).toBe(4);
    expect(err(r)).toMatchObject({ code: "confirmation_required", destructive: ["issueDelete"] });
    expect(mock.requests).toHaveLength(0);
  });

  test("a destructive field inside a fragment is found", async () => {
    const doc = 'mutation M { ...F } fragment F on Mutation { ... on Mutation { issueArchive(id: "x") { success } } }';
    const dry = await lin(["api", doc, "--dry-run"]);
    expect(JSON.parse(dry.stdout)).toEqual({
      dryRun: true,
      operation: "M",
      kind: "mutation",
      fields: ["issueArchive"],
      destructive: ["issueArchive"],
      destructiveArgs: [],
      sensitive: [],
    });
    const r = await lin(["api", doc, "--allow-mutation"]);
    expect(r.exit).toBe(4);
    expect(r.stderr).toContain("error[confirmation_required]");
    expect(mock.requests).toHaveLength(0);
  });

  test("an allowed mutation with a destructive argument in the variables: exit 4, nothing sent (security H2)", async () => {
    const doc = 'mutation Trash($i: IssueUpdateInput!) { issueUpdate(id: "ENG-1", input: $i) { success } }';
    const dry = await lin(["api", doc, "--vars-json", '{"i": {"trashed": true}}', "--dry-run"]);
    expect(JSON.parse(dry.stdout)).toMatchObject({ destructive: ["issueUpdate"], destructiveArgs: ["issueUpdate: input.trashed"] });
    const r = await lin(["api", doc, "--vars-json", '{"i": {"trashed": true}}', "--allow-mutation", "--json"]);
    expect(r.exit).toBe(4);
    expect(err(r)).toMatchObject({ code: "confirmation_required", destructiveArgs: ["issueUpdate: input.trashed"] });
    expect(mock.requests).toHaveLength(0);
  });

  test("a query selecting a secret field needs a person: exit 4, nothing sent (security M7)", async () => {
    const r = await lin(["api", "{ webhooks { nodes { url secret } } }", "--json"]);
    expect(r.exit).toBe(4);
    expect(err(r)).toMatchObject({ code: "confirmation_required", sensitive: ["secret"] });
    expect(mock.requests).toHaveLength(0);
  });

  test("several operations need --operation, and only the chosen one is classified", async () => {
    const doc = 'query Mine { issues(first: 1) { nodes { identifier } } } mutation Wipe { issueDelete(id: "x") { success } }';
    const none = await lin(["api", doc, "--json"]);
    expect(none.exit).toBe(2);
    expect(err(none).hint).toContain("Mine, Wipe");
    const q = await lin(["api", doc, "--operation", "Mine"]);
    expect(q.exit).toBe(0);
    expect(mock.requests.at(-1)!.operation).toBe("Mine");
    const m = await lin(["api", doc, "--operation", "Wipe", "--allow-mutation"]);
    expect(m.exit).toBe(4);
    expect(mock.requests).toHaveLength(1);
  });

  test("subscriptions are refused", async () => {
    const r = await lin(["api", "subscription { issueCreated { id } }", "--json"]);
    expect(r.exit).toBe(2);
    expect(err(r).code).toBe("subscription_not_supported");
    expect(mock.requests).toHaveLength(0);
  });

  test("a syntax error is exit 2 and nothing is sent", async () => {
    const r = await lin(["api", "{ viewer { name }", "--json"]);
    expect(r.exit).toBe(2);
    expect(err(r).code).toBe("invalid_query");
    expect(mock.requests).toHaveLength(0);
  });

  test("the trace keeps only the size of the document and variables", async () => {
    await lin(["api", "{ viewer { name } }", "--vars-json", '{"a":1}']);
    expect(trace().at(-1).argv).toEqual(["api", "<19 bytes>", "--vars-json", "<7 bytes>"]);
  });
});

// stdout is a pipe here, so `lin open` only prints: these tests can never launch an app or a browser.
describe("open", () => {
  test("no TTY: prints the URL; the workspace key is cached, so the second run sends nothing", async () => {
    const r = await lin(["open", "eng-1"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toBe("https://linear.app/test/issue/ENG-1\n");
    expect(mock.requests.map((q) => q.operation)).toEqual(["Viewer"]);
    mock.requests.length = 0;
    const again = await lin(["open", "ENG-2", "--web"]);
    expect(again.stdout).toBe("https://linear.app/test/issue/ENG-2\n");
    expect(mock.requests).toHaveLength(0);
  });

  test("--print --json, and an issue URL needs no request", async () => {
    const r = await lin(["open", "https://linear.app/acme/issue/ENG-7/some-title", "--print", "--json"]);
    expect(JSON.parse(r.stdout)).toEqual({ url: "https://linear.app/acme/issue/ENG-7", opened: null });
    expect(mock.requests).toHaveLength(0);
  });

  test("a UUID is looked up; unknown is exit 3", async () => {
    const r = await lin(["open", "00000000-0000-4000-8000-000000000002", "--print"]);
    expect(r.stdout).toBe("https://linear.app/test/issue/ENG-2\n");
    expect(mock.requests.map((q) => q.operation)).toEqual(["IssueId"]);
    expect((await lin(["open", "00000000-0000-4000-8000-000000000099"])).exit).toBe(3);
  });

  test("a bad ref is exit 2", async () => {
    expect((await lin(["open", "nope"])).exit).toBe(2);
  });
});

describe("agent runs (comment mode)", () => {
  test("start, plan, end edit one comment in place", async () => {
    const start = await lin(["agent", "start", "ENG-1", "--plan", "Reproduce; Fix; Test", "--agent", "Claude Code"]);
    expect(start.exit).toBe(0);
    const created = mock.comments.at(-1)!;
    expect(created.body).toContain("**Claude Code** is working on this issue");
    expect(created.body).toContain("- [ ] Reproduce ← now");

    const plan = await lin(["agent", "plan", "--done", "1", "--note", "Root cause found"]);
    expect(plan.exit).toBe(0);
    expect(created.body).toContain("- [x] Reproduce");
    expect(created.body).toContain("- [ ] Fix ← now");
    expect(created.body).toContain("Root cause found");

    const end = await lin(["agent", "end", "--summary", "Fixed it", "--pr", "https://github.com/o/r/pull/1"]);
    expect(end.exit).toBe(0);
    expect(created.body).toContain("✅ Done");
    expect(created.body).toContain("- [x] Test");
    expect(created.body).toContain("https://github.com/o/r/pull/1");

    const createCount = mock.requests.filter((q) => q.operation === "CommentCreate").length;
    expect(createCount).toBe(1);
    // The run is over, so plan has nothing to update.
    expect((await lin(["agent", "plan", "--done", "1"])).exit).toBe(2);
  });

  // Two tests (it was one test of eight starts), so a busy machine cannot run one out of time.
  test("plan and end with no run post nothing anywhere (security H3)", async () => {
    expect((await lin(["agent", "plan", "--note", "x"])).exit).toBe(2);
    expect((await lin(["agent", "end", "--summary", "x"])).exit).toBe(2);
    expect(mock.requests).toHaveLength(0);
  });

  test("plan and end only edit this worktree's run comment, within limits (security H3)", async () => {
    expect((await lin(["agent", "start", "ENG-1"])).exit).toBe(0);
    const id = mock.requests.find((q) => q.operation === "CommentCreate")!.variables.input.id;
    mock.requests.length = 0;
    expect((await lin(["agent", "plan", "--note", "n"])).exit).toBe(0);
    expect(mock.requests.map((q) => [q.operation, q.variables.id])).toEqual([["CommentUpdate", id]]);

    expect((await lin(["agent", "plan", "x".repeat(201)])).exit).toBe(2);
    expect((await lin(["agent", "end", "--summary", "s".repeat(4001)])).exit).toBe(2);
    expect((await lin(["agent", "end", "--error", "e".repeat(1001)])).exit).toBe(2);
    expect((await lin(["agent", "end", "--summary", "ok", "--pr", "javascript:alert(1)"])).exit).toBe(2);
    expect(mock.requests).toHaveLength(1);
  });
});

describe("trace", () => {
  test("one record per invocation with requests, bytes and redacted text", async () => {
    await lin(["issue", "comment", "ENG-1", "--body", "secret text"]);
    const [t] = trace();
    expect(t).toMatchObject({ cmd: "issue.comment", exit: 0, requests: 1, complexity: 12, rate_remaining: 2499 });
    expect(t.argv).toEqual(["issue", "comment", "ENG-1", "--body", "<11 bytes>"]);
    expect(t.bytes_received).toBeGreaterThan(0);
    expect(t.stdout_bytes).toBeGreaterThan(0);
    expect(t.request_ids).toEqual(["req-1"]);
  });
});
