import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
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
  dir = mkdtempSync(join(tmpdir(), "lin-m2-"));
  mock.requests.length = 0;
  mock.softFail.clear();
  mock.flags.searchRateLimited = false;
});

async function lin(args: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: opts.cwd ?? dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
      LIN_TRACE_FILE: join(dir, "trace.ndjson"),
      GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      ...opts.env,
    },
    stdin: "ignore",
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
const last = () => mock.requests.at(-1)!;
const errorOf = (stderr: string) => JSON.parse(stderr.trim().split("\n").at(-1)!).error;
const trace = () =>
  readFileSync(join(dir, "trace.ndjson"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

/** Fills the team cache so the next command runs warm. */
async function warm(...keys: string[]) {
  for (const k of keys) await lin(["issue", "create", "--team", k, "--title", "warm", "--state", "Todo", "--dry-run"]);
  mock.requests.length = 0;
}

describe("issue list filters", () => {
  test("every filter maps onto IssueFilter; names resolve from the team's metadata first", async () => {
    const r = await lin([
      "issue", "list", "--label", "bug", "--label", "Frontend", "--project", "Mobile App", "--milestone", "Beta",
      "--cycle", "current", "--priority", "urgent,high", "--parent", "eng-1", "--due-before", "2027-01-31",
      "--due-after", "2027-01-01", "--updated-since", "7d", "--team", "ENG",
    ]);
    expect(r.exit).toBe(0);
    // Cold: the team (states, labels, projects) and the workspace's milestones, then the list.
    expect(ops()).toEqual(["WorkspaceNames", "TeamContext", "IssueList"]);
    expect(last().variables.filter).toEqual({
      team: { key: { eqIgnoreCase: "ENG" } },
      and: [
        { labels: { some: { name: { eqIgnoreCase: "Bug" } } } },
        { labels: { some: { name: { eqIgnoreCase: "Frontend" }, parent: { name: { eqIgnoreCase: "Area" } } } } },
      ],
      project: { name: { eqIgnoreCase: "Mobile App" } },
      projectMilestone: { name: { eqIgnoreCase: "Beta" } },
      cycle: { isActive: { eq: true } },
      priority: { in: [1, 2] },
      parent: { id: { eq: "ENG-1" } },
      dueDate: { lt: "2027-01-31", gt: "2027-01-01" },
      updatedAt: { gte: "-P7D" },
    });
  });

  test("cycle next/number/none, one label, none values", async () => {
    await lin(["issue", "list", "--cycle", "next", "--label", "none", "--project", "none", "--parent", "none"]);
    expect(last().variables.filter).toEqual({
      cycle: { isNext: { eq: true } },
      labels: { length: { eq: 0 } },
      project: { null: true },
      parent: { null: true },
    });
    await lin(["issue", "list", "--cycle", "12", "--team", "ENG", "--updated-since", "24h"]);
    expect(last().variables.filter).toEqual({ cycle: { number: { eq: 12 } }, team: { key: { eqIgnoreCase: "ENG" } }, updatedAt: { gte: "-PT24H" } });
  });

  test("bad values are exit 2 before any request", async () => {
    for (const args of [["--cycle", "soon"], ["--priority", "huge"], ["--due-before", "someday"], ["--updated-since", "+3d"]]) {
      const r = await lin(["issue", "list", ...args]);
      expect(r.exit).toBe(2);
    }
    expect(mock.requests).toHaveLength(0);
  });

  test("relative due dates become calendar dates", async () => {
    await lin(["issue", "list", "--due-before", "7d"]);
    expect(last().variables.filter.dueDate.lt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("--search uses searchIssues with the same filter", async () => {
    const r = await lin(["issue", "list", "--search", "login", "--assignee", "me"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("ENG-1");
    expect(r.stdout).not.toContain("ENG-2");
    expect(ops()).toEqual(["IssueSearch"]);
    expect(last().variables).toMatchObject({ term: "login", filter: { assignee: { isMe: { eq: true } } } });
  });

  test("--search over the 30/min limit is exit 5 search_rate_limited", async () => {
    mock.flags.searchRateLimited = true;
    const r = await lin(["issue", "list", "--search", "login", "--json"]);
    expect(r.exit).toBe(5);
    expect(errorOf(r.stderr)).toMatchObject({ code: "search_rate_limited", retryable: true, retry_after_s: 40 });
  });
});

describe("--fields", () => {
  test("only the asked fields, and only their @include variables switched on", async () => {
    const r = await lin(["issue", "list", "--fields", "identifier,state,labels"]);
    expect(r.exit).toBe(0);
    const rows = JSON.parse(r.stdout).items;
    expect(Object.keys(rows[0])).toEqual(["identifier", "state", "labels"]);
    expect(last().variables).toMatchObject({
      withState: true,
      withLabels: true,
      withAssignee: false,
      withTeam: false,
      withDescription: false,
      withRelations: false,
    });
  });

  test("default list sends no include variables (the document's defaults apply)", async () => {
    await lin(["issue", "list", "--json"]);
    expect(Object.keys(last().variables).sort()).toEqual(["after", "filter", "first"]);
  });

  test("unknown field is exit 2 unknown_field listing the valid ones", async () => {
    const r = await lin(["issue", "view", "ENG-1", "--json", "--fields", "identifier,colour"]);
    expect(r.exit).toBe(2);
    const e = errorOf(r.stderr);
    expect(e.code).toBe("unknown_field");
    expect(e.message).toContain("colour");
    expect(e.candidates).toContain("relations");
    expect(mock.requests).toHaveLength(0);
  });

  test("view --fields relations,comments", async () => {
    const r = await lin(["issue", "view", "ENG-1", "--fields", "relations,comments"]);
    // relationsIncludeArchived rides with relations (CONTRACT §5).
    expect(Object.keys(JSON.parse(r.stdout))).toEqual(["relations", "comments", "relationsIncludeArchived"]);
    expect(last().variables).toMatchObject({ withRelations: true, withComments: true, withDescription: false });
  });
});

describe("issue view", () => {
  test("default fields include relations, project, milestone, cycle, estimate, due, parent, branch", async () => {
    await warm("ENG");
    await lin(["issue", "update", "ENG-2", "--project", "Mobile App", "--milestone", "GA", "--cycle", "current", "--estimate", "3", "--due", "2027-02-01", "--parent", "ENG-1"]);
    await lin(["issue", "update", "ENG-2", "--blocks", "ENG-3", "--blocked-by", "ENG-1", "--related-to", "OPS-4"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "view", "ENG-2", "--json"]);
    expect(ops()).toEqual(["IssueView"]);
    expect(JSON.parse(r.stdout)).toMatchObject({
      identifier: "ENG-2",
      project: "Mobile App",
      milestone: "GA",
      cycle: { number: 7, name: "Sprint 7" },
      estimate: 3,
      dueDate: "2027-02-01",
      parent: "ENG-1",
      branchName: "test/eng-2",
      relations: {
        blocks: [{ relationId: expect.any(String), issueId: mock.issue("ENG-3")!.id, identifier: "ENG-3", stateType: "completed" }],
        blockedBy: [{ relationId: expect.any(String), issueId: mock.issue("ENG-1")!.id, identifier: "ENG-1", stateType: "started" }],
        related: [{ relationId: expect.any(String), issueId: mock.issue("OPS-4")!.id, identifier: "OPS-4", stateType: "unstarted" }],
        duplicateOf: [],
        duplicatedBy: [],
      },
      // ENG-1 is still open, so it blocks ENG-2.
      blocked: true,
      relationsIncludeArchived: false,
      delegate: null,
    });
    // The deprecated `similar` type is not in the default output.
    expect(JSON.parse(r.stdout).relations).not.toHaveProperty("similar");
    const text = await lin(["issue", "view", "ENG-2"]);
    expect(text.stdout).toContain("project: Mobile App   milestone: GA   cycle: 7 (Sprint 7)   estimate: 3   due: 2027-02-01");
    expect(text.stdout).toContain("blocks: ENG-3 (completed)   blocked by: ENG-1 (started)   related: OPS-4 (unstarted)");
    // The other side sees the inverse.
    const other = await lin(["issue", "view", "ENG-3", "--fields", "relations"]);
    expect(JSON.parse(other.stdout).relations.blockedBy.map((b: { identifier: string }) => b.identifier)).toEqual(["ENG-2"]);
  });
});

describe("issue create and update: field flags", () => {
  test("create resolves every name from the team cache: cold 2 requests, warm 1", async () => {
    const args = [
      "issue", "create", "--team", "ENG", "--title", "Full", "--label", "bug", "--label", "front", "--project", "back",
      "--milestone", "beta", "--cycle", "next", "--estimate", "5", "--due", "2027-03-01", "--parent", "ENG-1",
    ];
    // milestone belongs to Mobile App, so use that project here
    args[args.indexOf("back")] = "Mobile App";
    const cold = await lin(args);
    expect(cold.exit).toBe(0);
    expect(ops()).toEqual(["TeamContext", "ProjectMilestones", "IssueCreate"]);
    expect(mock.requests.at(-1)!.variables.input).toEqual({
      teamId: "team-1",
      title: "Full",
      id: expect.any(String),
      labelIds: ["lb-bug", "lb-frontend"],
      projectId: "pj-mobile-app",
      projectMilestoneId: "ms-beta",
      cycleId: "cy-8",
      estimate: 5,
      dueDate: "2027-03-01",
      parentId: "ENG-1",
    });
    mock.requests.length = 0;
    const warmRun = await lin(args);
    expect(warmRun.exit).toBe(0);
    expect(ops()).toEqual(["IssueCreate"]);
    expect(trace().at(-1)).toMatchObject({ requests: 1 });
  });

  test("relations ride in the same request as the create (client-chosen id)", async () => {
    await warm("ENG");
    const r = await lin(["issue", "create", "--team", "ENG", "--title", "Blocked thing", "--blocked-by", "ENG-1", "--related-to", "ENG-2", "--json"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueCreateWithRelations"]);
    expect(last().fields).toEqual(["issue:issueCreate", "r0:issueRelationCreate", "r1:issueRelationCreate"]);
    const id = last().variables.issue.id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(last().variables.r0).toEqual({ id: expect.any(String), type: "blocks", issueId: "ENG-1", relatedIssueId: id });
    expect(last().variables.r1).toEqual({ id: expect.any(String), type: "related", issueId: id, relatedIssueId: "ENG-2" });
    const out = JSON.parse(r.stdout);
    const ref = (x: string) => ({ id: mock.issue(x)!.id, identifier: x });
    expect(out.relationsCreated).toEqual([
      { id: expect.any(String), type: "blocks", issue: ref("ENG-1"), relatedIssue: ref(out.identifier) },
      { id: expect.any(String), type: "related", issue: ref(out.identifier), relatedIssue: ref("ENG-2") },
    ]);
  });

  test("update: add/remove labels, none clears, one request when warm", async () => {
    await warm("ENG");
    const r = await lin(["issue", "update", "ENG-2", "--add-label", "design", "--remove-label", "bug", "--due", "none", "--assignee", "none", "--cycle", "none", "--json"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueUpdate"]);
    expect(last().variables.input).toEqual({
      addedLabelIds: ["lb-design"],
      removedLabelIds: ["lb-bug"],
      dueDate: null,
      assigneeId: null,
      cycleId: null,
    });
    expect(JSON.parse(r.stdout).items[0]).toMatchObject({ labels: ["Design"], dueDate: null, assignee: null });
  });

  test("--label none clears all labels; --label with --add-label is exit 2", async () => {
    await warm("ENG");
    await lin(["issue", "update", "ENG-2", "--label", "none"]);
    expect(last().variables.input).toEqual({ labelIds: [] });
    const r = await lin(["issue", "update", "ENG-2", "--label", "bug", "--add-label", "design"]);
    expect(r.exit).toBe(2);
  });

  test("ambiguous prefix is exit 2 with candidates, never a guess", async () => {
    await warm("ENG");
    const r = await lin(["issue", "update", "ENG-2", "--project", "mobile", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "ambiguous", candidates: ["Mobile App", "Mobile Web"] });
    const l = await lin(["issue", "update", "ENG-2", "--add-label", "d", "--json"]);
    expect(errorOf(l.stderr)).toMatchObject({ code: "ambiguous", candidates: ["Design", "Docs"] });
    expect(ops()).toEqual([]); // ambiguity is not retried against a refreshed cache
  });

  test("a label group is not assignable; Group/Child works", async () => {
    await warm("ENG");
    const r = await lin(["issue", "update", "ENG-2", "--add-label", "Area", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "unknown_label", candidates: ["Area/Frontend", "Area/Backend"] });
    const ok = await lin(["issue", "update", "ENG-2", "--add-label", "area/backend"]);
    expect(ok.exit).toBe(0);
    expect(last().variables.input).toEqual({ addedLabelIds: ["lb-backend"] });
  });

  test("an unknown name on cached data refreshes the team once, then fails", async () => {
    await warm("ENG");
    const r = await lin(["issue", "update", "ENG-2", "--add-label", "nope", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr).code).toBe("unknown_label");
    expect(ops()).toEqual(["TeamContext"]);
  });

  test("--milestone without --project uses the issue's project", async () => {
    await warm("ENG");
    await lin(["issue", "update", "ENG-1", "--project", "Mobile App"]);
    mock.requests.length = 0;
    const r = await lin(["issue", "update", "ENG-1", "--milestone", "ga"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueProject", "IssueUpdate"]);
    expect(last().variables.input).toEqual({ projectMilestoneId: "ms-ga" });
  });

  test("cycle current on a team without cycles is exit 2", async () => {
    const r = await lin(["issue", "update", "OPS-4", "--cycle", "current", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr).code).toBe("unknown_cycle");
  });

  test("relations only: no issueUpdate in the request", async () => {
    const r = await lin(["issue", "update", "ENG-3", "--related-to", "ENG-1"]);
    expect(r.exit).toBe(0);
    expect(last().fields).toEqual(["r0:issueRelationCreate"]);
    expect(r.stdout).toContain("relation: ENG-3 related to ENG-1");
  });

  test("a rejected relation rejects the whole request (Linear applies none of it)", async () => {
    const before = mock.issue("ENG-2")!.priority;
    const r = await lin(["issue", "update", "ENG-2", "--priority", "low", "--blocks", "ENG-2", "--json"]);
    expect(r.exit).toBe(6);
    const e = errorOf(r.stderr);
    expect(e.results.map((x: any) => x.status)).toEqual(["not_applied", "failed"]);
    expect(mock.issue("ENG-2")!.priority).toBe(before);
  });
});

describe("multi-ref update", () => {
  test("grouped by team: one batch per team, aliased into one request (cold 3, warm 2)", async () => {
    const r = await lin(["issue", "update", "ENG-1", "eng-2", "OPS-4", "--state", "In Review", "--add-label", "bug", "--json"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueRefs", "TeamContext", "IssueBatchUpdate"]);
    expect(mock.requests[1]!.variables).toEqual({ keys: ["ENG", "OPS"], n: 2 });
    const batch = last();
    expect(batch.fields).toEqual(["g0:issueBatchUpdate", "g1:issueBatchUpdate"]);
    expect(batch.variables.g0).toEqual({ stateId: "st-review", addedLabelIds: ["lb-bug"] });
    expect(batch.variables.g1).toEqual({ stateId: "ops-st-review", addedLabelIds: ["lb-bug"] });
    expect(batch.variables.g0Ids).toEqual([mock.issue("ENG-1")!.id, mock.issue("ENG-2")!.id]);
    const rows = JSON.parse(r.stdout).items;
    expect(rows.map((x: { identifier: string; state: string }) => [x.identifier, x.state])).toEqual([
      ["ENG-1", "In Review"],
      ["ENG-2", "In Review"],
      ["OPS-4", "In Review"],
    ]);
    mock.requests.length = 0;
    await lin(["issue", "update", "ENG-1", "OPS-4", "--state", "In Progress"]);
    expect(ops()).toEqual(["IssueRefs", "IssueBatchUpdate"]);
  });

  test("a name that fails in any group rejects before writing", async () => {
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--add-label", "Design", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "unknown_label", team: "OPS" });
    expect(ops()).not.toContain("IssueBatchUpdate");
  });

  test("an unknown issue is exit 3 and nothing is written", async () => {
    const r = await lin(["issue", "update", "ENG-1", "ENG-404", "--priority", "low", "--json"]);
    expect(r.exit).toBe(3);
    expect(errorOf(r.stderr).missing).toEqual(["ENG-404"]);
    expect(ops()).toEqual(["IssueRefs"]);
  });

  test("one group refused, the other applied: exit 8 partial_failure with per-group results", async () => {
    mock.softFail.add(mock.issue("OPS-4")!.id);
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--priority", "urgent", "--json"]);
    expect(r.exit).toBe(8);
    const e = errorOf(r.stderr);
    expect(e.code).toBe("partial_failure");
    expect(e.results).toEqual([
      { step: "batch_update", team: "ENG", issues: ["ENG-1"], status: "ok" },
      { step: "batch_update", team: "OPS", issues: ["OPS-4"], status: "failed", error: "Linear did not accept the change" },
    ]);
    // What landed is printed in the list envelope before the error.
    expect(JSON.parse(r.stdout).items.map((x: { identifier: string }) => x.identifier)).toEqual(["ENG-1"]);
  });

  test("more than 50 issues in a team are split into batches of 50", async () => {
    const refs = mock.seed("ENG", 52);
    const r = await lin(["issue", "update", ...refs, "--priority", "low"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueRefs", "IssueBatchUpdate"]);
    expect(last().fields).toEqual(["g0:issueBatchUpdate", "g1:issueBatchUpdate"]);
    expect([last().variables.g0Ids.length, last().variables.g1Ids.length]).toEqual([50, 2]);
    expect(r.stdout.trim().split("\n")).toHaveLength(52);
  });

  test("--title and relations take one issue at a time", async () => {
    expect((await lin(["issue", "update", "ENG-1", "ENG-2", "--title", "x"])).exit).toBe(2);
    expect((await lin(["issue", "update", "ENG-1", "ENG-2", "--blocks", "ENG-3"])).exit).toBe(2);
  });
});

describe("issue start", () => {
  test("assigns me, moves to the first started state, prints the branch: warm 1 request", async () => {
    await warm("ENG");
    const r = await lin(["issue", "start", "ENG-2"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toBe("test/eng-2\n");
    expect(r.stderr).toContain("ENG-2 → In Progress");
    expect(ops()).toEqual(["IssueUpdate"]);
    expect(last().variables).toMatchObject({ id: "ENG-2", input: { stateId: "st-progress", assigneeId: "user-1" } });
  });

  test("cold: 2 requests", async () => {
    await lin(["issue", "start", "ENG-2"]);
    expect(ops()).toEqual(["TeamContext", "IssueUpdate"]);
  });

  test("--checkout creates the branch with git (no shell)", async () => {
    const repo = join(dir, "repo");
    mkdirSync(repo);
    const git = (...a: string[]) =>
      Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], {
        cwd: repo,
        env: { PATH: process.env.PATH!, HOME: dir, GIT_CONFIG_NOSYSTEM: "1" },
      });
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "init");
    const r = await lin(["issue", "start", "ENG-1", "--checkout", "--json"], { cwd: repo });
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ identifier: "ENG-1", checkout: { branch: "test/eng-1", created: true } });
    // The stricter schema (checkout has exactly branch and created) accepts what lin prints.
    const schema = JSON.parse(readFileSync(join(import.meta.dir, "..", "schemas", "v2", "issue.schema.json"), "utf8"));
    const valid = new Ajv2020({ strict: true }).compile(schema);
    expect(valid(JSON.parse(r.stdout)), JSON.stringify(valid.errors)).toBe(true);
    expect(git("branch", "--show-current").stdout.toString().trim()).toBe("test/eng-1");
    // Again: switches to the existing branch.
    git("switch", "-q", "main");
    const again = await lin(["issue", "start", "ENG-1", "--checkout", "--json"], { cwd: repo });
    expect(JSON.parse(again.stdout).checkout).toEqual({ branch: "test/eng-1", created: false });
  });

  test("--checkout outside a git repo fails before writing", async () => {
    const r = await lin(["issue", "start", "ENG-1", "--checkout"]);
    expect(r.exit).toBe(2);
    expect(ops()).not.toContain("IssueUpdate");
  });
});

describe("@branch refs", () => {
  test("@branch:<name> with a known team key needs no lookup", async () => {
    await warm("ENG");
    const r = await lin(["issue", "view", "@branch:me/eng-2-crash-on-save"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueView"]);
    expect(last().variables.id).toBe("ENG-2");
  });

  test("an unknown key falls back to issueVcsBranchSearch, then remembers the key", async () => {
    const r = await lin(["issue", "view", "@branch:feature/ops-4-rotate"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueByBranch", "IssueView"]);
    mock.requests.length = 0;
    await lin(["issue", "view", "@branch:feature/ops-4-rotate"]);
    expect(ops()).toEqual(["IssueView"]);
  });

  test("no match is exit 3", async () => {
    const r = await lin(["issue", "view", "@branch:main", "--json"]);
    expect(r.exit).toBe(3);
  });

  test("@branch reads the current git branch; works in update and comment too", async () => {
    const repo = join(dir, "repo");
    mkdirSync(repo);
    const git = (...a: string[]) =>
      Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], {
        cwd: repo,
        env: { PATH: process.env.PATH!, HOME: dir, GIT_CONFIG_NOSYSTEM: "1" },
      });
    git("init", "-q", "-b", "me/eng-1-fix-login");
    const r = await lin(["issue", "update", "@branch", "--priority", "high"], { cwd: repo });
    expect(r.exit).toBe(0);
    expect(last().variables.id).toBe("ENG-1");
    const c = await lin(["issue", "comment", "@branch", "--body", "hi"], { cwd: repo });
    expect(c.exit).toBe(0);
  });

  test("@branch outside a git repo is exit 2", async () => {
    const r = await lin(["issue", "view", "@branch"]);
    expect(r.exit).toBe(2);
  });
});

describe("issue list with an unknown value", () => {
  test("--team NOPE alone is not_found, exit 3, like with other filters", async () => {
    const r = await lin(["issue", "list", "--team", "NOPE", "--json"]);
    expect(r.exit).toBe(3);
    expect(errorOf(r.stderr)).toMatchObject({ code: "not_found", message: "team not found: NOPE", hint: "list teams: lin team" });
    expect(r.stdout).toBe("");
    expect(ops()).toEqual(["TeamContext"]);
    const withState = await lin(["issue", "list", "--team", "NOPE", "--state", "Done"]);
    expect(withState.exit).toBe(3);
    expect(withState.stderr).toContain("team not found: NOPE");
  });

  test("a valid team costs no extra request once cached", async () => {
    await warm("ENG");
    const r = await lin(["issue", "list", "--team", "eng"]);
    expect(r.exit).toBe(0);
    expect(ops()).toEqual(["IssueList"]);
  });

  // One test per flag (two starts each): ten starts in one test ran out of time on a heavily loaded machine.
  for (const args of [
    ["--assignee", "nobody-here"],
    ["--label", "nope-label"],
    ["--project", "nope-project"],
    ["--state", "nope-state"],
    ["--cycle", "soon"],
  ]) {
    test(`unknown ${args[0]} is an error naming valid values, with and without --team`, async () => {
      for (const scope of [["--team", "ENG"], []]) {
        const r = await lin(["issue", "list", ...scope, ...args]);
        expect(r.exit).toBe(2);
        expect(r.stderr).toMatch(/unknown|not a cycle/);
        expect(ops()).not.toContain("IssueList");
      }
    });
  }
});
