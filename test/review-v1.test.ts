/**
 * Regression tests for docs/review/v1/code-review.md: one describe per finding (H1 … L17).
 * Everything runs `lin` from source against the fake Linear server; no network.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMockLinear } from "./mock-linear.ts";

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
let mock: ReturnType<typeof startMockLinear>;
let dir: string;
const dirs: string[] = [];

beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => {
  mock.stop();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-review-"));
  dirs.push(dir);
  mock.requests.length = 0;
  mock.faults.length = 0;
});

interface Opts {
  stdin?: string;
  env?: Record<string, string>;
}

async function lin(args: string[], opts: Opts = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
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
