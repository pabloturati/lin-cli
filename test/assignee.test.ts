/**
 * `--assignee <user>` on issue list, create and update: display name, name or email, exact or unique
 * prefix, any case; unknown or ambiguous is exit 2 with candidates. Runs `lin` from source against the
 * fake Linear server, whose ENG members are test, jane, janet and bob and OPS members test, bob, jamal, jess.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveUser } from "../src/resolve.ts";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
let mock: ReturnType<typeof startMockLinear>;
let dir: string;

beforeEach(() => {
  mock = startMockLinear();
  dir = mkdtempSync(join(tmpdir(), "lin-assignee-"));
});
afterEach(() => {
  mock.stop();
  rmSync(dir, { recursive: true, force: true });
});

async function lin(args: string[]) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
      LIN_CACHE_DIR: join(dir, "cache"),
    },
    stdin: "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, exit };
}

const ops = () => mock.requests.map((r) => r.operation);
const last = (op: string) => mock.requests.filter((r) => r.operation === op).at(-1)!;
const errorOf = (stderr: string) => JSON.parse(stderr.trim().split("\n").at(-1)!).error;
/** The items of a list envelope (`issue list --json`, `issue update --json`). */
const rows = (stdout: string) => JSON.parse(stdout).items as Record<string, any>[];

describe("resolveUser", () => {
  const users = [
    { id: "u1", name: "Jane Doe", displayName: "jane", email: "jane.doe@example.com" },
    { id: "u2", name: "Janet Smith", displayName: "janet", email: "jsmith@example.com" },
    { id: "u3", name: "Robert Stone", displayName: "bob", email: "bob@example.com" },
  ];
  test("exact display name, name or email wins over a longer prefix match, any case", () => {
    expect(resolveUser(users, "Jane").id).toBe("u1");
    expect(resolveUser(users, "janet smith").id).toBe("u2");
    expect(resolveUser(users, " BOB@example.com ").id).toBe("u3");
  });
  test("unique prefix of any of the three", () => {
    expect(resolveUser(users, "rob").id).toBe("u3");
    expect(resolveUser(users, "jsm").id).toBe("u2");
    expect(resolveUser(users, "jane.").id).toBe("u1");
  });
  test("ambiguous lists only the matches; unknown lists everyone plus me, none", () => {
    expect(() => resolveUser(users, "ja")).toThrow("ambiguous user: ja");
    try {
      resolveUser(users, "ja");
    } catch (e: any) {
      expect(e).toMatchObject({ code: "ambiguous", exit: 2, extra: { candidates: ["jane", "janet"] } });
    }
    try {
      resolveUser(users, "zed");
    } catch (e: any) {
      expect(e).toMatchObject({ code: "unknown_user", exit: 2, hint: "valid: jane, janet, bob, me, none" });
    }
  });
});

describe("issue update --assignee <user>", () => {
  test("a unique prefix of a member's name assigns them, in one request when the team is cached", async () => {
    const r = await lin(["issue", "update", "ENG-2", "--assignee", "rob", "--json"]);
    expect(r.exit).toBe(0);
    expect(last("IssueUpdate").variables.input).toEqual({ assigneeId: "user-4" });
    expect(JSON.parse(r.stdout).items[0].assignee).toBe("bob");
    expect(mock.issue("ENG-2")!.assigneeId).toBe("user-4");
    mock.requests.length = 0;
    expect((await lin(["issue", "update", "ENG-2", "--assignee", "JANE.DOE@example.com"])).exit).toBe(0);
    expect(ops()).toEqual(["IssueUpdate"]);
    expect(mock.issue("ENG-2")!.assigneeId).toBe("user-2");
  });

  test("ambiguous: exit 2 with only the matching people, nothing sent", async () => {
    const r = await lin(["issue", "update", "ENG-2", "--assignee", "ja", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "ambiguous", candidates: ["jane", "janet"] });
    expect(ops()).not.toContain("IssueUpdate");
  });

  test("unknown: exit 2 listing the team's members, after one reload of a cached team", async () => {
    await lin(["issue", "update", "ENG-2", "--assignee", "me"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "update", "ENG-2", "--assignee", "jamal"]);
    expect(r.exit).toBe(2);
    expect(r.stderr).toContain("unknown user: jamal");
    expect(r.stderr).toContain("valid: test, jane, janet, bob, me, none");
    expect(ops()).toEqual(["TeamContext"]);
  });

  test("a member past the first page is found with one prefix lookup", async () => {
    mock.hiddenMembers.push({ id: "user-99", name: "Zoe Late", displayName: "zoe", email: "zoe@example.com" });
    const r = await lin(["issue", "update", "ENG-2", "--assignee", "zo"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["TeamContext", "TeamNameLookup", "IssueUpdate"]);
    expect(last("TeamNameLookup").variables).toMatchObject({ key: "ENG", name: "zo", members: true, labels: false });
    expect(mock.issue("ENG-2")!.assigneeId).toBe("user-99");
  });

  test("several teams: a name that means one person everywhere is one batch per team", async () => {
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--assignee", "bob", "--json"]);
    expect(r.exit).toBe(0);
    expect(rows(r.stdout).map((x) => x.assignee)).toEqual(["bob", "bob"]);
    expect(mock.issue("OPS-4")!.assigneeId).toBe("user-4");
  });

  test("several teams: a prefix that means different people per team is ambiguous, nothing changed", async () => {
    // "js": janet (jsmith@) in ENG, jess (jsnow@) in OPS.
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--assignee", "js", "--json"]);
    expect(r.exit).toBe(2);
    const err = errorOf(r.stderr);
    expect(err).toMatchObject({ code: "ambiguous", candidates: ["janet", "jess"] });
    expect(err.message).toContain("janet in ENG; jess in OPS");
    expect(ops()).not.toContain("IssueBatchUpdate");
  });

  test("several teams: someone who is not a member of every team is unknown there, nothing changed", async () => {
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--assignee", "jamal", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "unknown_user", team: "ENG" });
    expect(ops()).not.toContain("IssueBatchUpdate");
  });
});

describe("issue create --assignee <user>", () => {
  test("by display name", async () => {
    const r = await lin(["issue", "create", "--team", "OPS", "--title", "Pager", "--assignee", "Jamal", "--json"]);
    expect(r.exit).toBe(0);
    expect(last("IssueCreate").variables.input.assigneeId).toBe("user-5");
    expect(JSON.parse(r.stdout).assignee).toBe("jamal");
  });

  test("none still only makes sense on update; empty is exit 2", async () => {
    expect((await lin(["issue", "create", "--team", "ENG", "--title", "x", "--assignee", ""])).exit).toBe(2);
  });
});

describe("issue list --assignee <user>", () => {
  test("with --team: resolved from the team's members and filtered by id", async () => {
    await lin(["issue", "update", "ENG-2", "--assignee", "janet"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "list", "--team", "ENG", "--assignee", "JSMITH", "--json"]);
    expect(r.exit).toBe(0);
    expect(last("IssueList").variables.filter.assignee).toEqual({ id: { eq: "user-3" } });
    expect(rows(r.stdout).map((x) => x.identifier)).toEqual(["ENG-2"]);
    // Team metadata came from the cache the update wrote: one request.
    expect(ops()).toEqual(["IssueList"]);
  });

  test("without --team: from the workspace's users (cached), so OPS-only members work too", async () => {
    await lin(["issue", "update", "OPS-4", "--assignee", "jamal"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "list", "--assignee", "jamal r", "--json"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["WorkspaceNames", "IssueList"]);
    expect(last("WorkspaceNames").variables).toMatchObject({ users: true, states: false });
    expect(rows(r.stdout).map((x) => x.identifier)).toEqual(["OPS-4"]);
    mock.requests.length = 0;
    await lin(["issue", "list", "--assignee", "jamal", "--json"]);
    expect(ops()).toEqual(["IssueList"]);
  });

  test("ambiguous and unknown are exit 2 with candidates; me and none don't load names", async () => {
    const a = await lin(["issue", "list", "--assignee", "ja", "--json"]);
    expect(a.exit).toBe(2);
    expect(errorOf(a.stderr)).toMatchObject({ code: "ambiguous", candidates: ["jane", "janet", "jamal"] });
    const u = await lin(["issue", "list", "--team", "OPS", "--assignee", "janet", "--json"]);
    expect(u.exit).toBe(2);
    expect(errorOf(u.stderr)).toMatchObject({ code: "unknown_user", candidates: ["test", "bob", "jamal", "jess"] });
    mock.requests.length = 0;
    expect((await lin(["issue", "list", "--assignee", "ME"])).exit).toBe(0);
    expect((await lin(["issue", "list", "--assignee", "none"])).exit).toBe(0);
    expect(ops()).toEqual(["IssueList", "IssueList"]);
    expect(mock.requests[0]!.variables.filter.assignee).toEqual({ isMe: { eq: true } });
    expect(mock.requests[1]!.variables.filter.assignee).toEqual({ null: true });
  });
});
