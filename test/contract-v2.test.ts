/**
 * JSON contract 2 (docs/CONTRACT.md), checked against the fake Linear (test/mock-linear.ts). Results here
 * are about lin's output shapes and requests, not about Linear's own behaviour: the fake implements the
 * pieces of Linear's semantics that lin relies on (nested paging, blocked-by filters, archived issues).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { completeIssues } from "../src/collections.ts";
import { ISSUE_FIELDS, type IssueNode } from "../src/api/queries.ts";
import { jsonMode, warningLine } from "../src/context.ts";
import { pick } from "../src/fields.ts";
import { blockedOf, issueJson, relationsOf } from "../src/format.ts";
import { VERSION } from "../src/version.ts";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
const MAIN = join(ROOT, "src", "main.ts");
const SCHEMA_DIR = join(ROOT, "schemas", "v2");
const schemaFile = (name: string) => JSON.parse(readFileSync(join(SCHEMA_DIR, `${name}.schema.json`), "utf8"));

// One Ajv with every schema loaded, so $refs between them resolve.
const ajv = new Ajv2020({ strict: true });
const NAMES = ["issue", "issue-list", "error", "warning", "team", "team-list", "version", "contract", "trace"];
for (const n of NAMES) ajv.addSchema(schemaFile(n));
const validator = (name: string) => ajv.getSchema(schemaFile(name).$id)!;

let mock: ReturnType<typeof startMockLinear>;
let dir: string;
beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-v2-"));
  mock.requests.length = 0;
  mock.softFail.clear();
  mock.issue("ENG-2")!.delegateId = null; // earlier tests write it; each test starts from none
});

async function lin(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
      LIN_BIN: "/opt/test/bin/lin",
      GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      ...env,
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
const ofOp = (op: string) => mock.requests.filter((r) => r.operation === op);

/** stderr in JSON mode: every line is a warning or an error, and the error comes last. */
function stderrLines(stderr: string): { warning?: any; error?: any }[] {
  const lines = stderr.split("\n").filter(Boolean);
  const parsed = lines.map((l) => JSON.parse(l));
  parsed.forEach((p, i) => {
    const name = "warning" in p ? "warning" : "error";
    const v = validator(name);
    expect(v(p), `${l(lines[i])}: ${JSON.stringify(v.errors)}`).toBe(true);
    if (name === "error") expect(i).toBe(parsed.length - 1);
  });
  return parsed;
}
const l = (s: string | undefined) => (s ?? "").slice(0, 200);

/** stdout in JSON mode: exactly one JSON document and a newline. Returns it. */
function oneDocument(stdout: string): any {
  expect(stdout.endsWith("\n")).toBe(true);
  expect(stdout.trimEnd().split("\n")).toHaveLength(1);
  return JSON.parse(stdout);
}

const listDoc = (stdout: string) => {
  const d = oneDocument(stdout);
  const v = validator("issue-list");
  expect(v(d), JSON.stringify(v.errors)).toBe(true);
  return d;
};
const issueDoc = (stdout: string) => {
  const d = oneDocument(stdout);
  const v = validator("issue");
  expect(v(d), JSON.stringify(v.errors)).toBe(true);
  return d;
};

const DEFAULT_LIST_KEYS = [
  "identifier", "id", "title", "state", "stateType", "priority", "priorityLabel", "assignee", "team", "labels", "estimate",
  "dueDate", "url", "branchName", "createdAt", "updatedAt",
];

// ---------------------------------------------------------------------------------------------------------
describe("every JSON command prints one document and only JSON lines on stderr", () => {
  const cases: { name: string; args: string[]; schema?: string; check?: (d: any) => void }[] = [
    { name: "issue list", args: ["issue", "list", "--json"], schema: "issue-list" },
    { name: "issue list --fields", args: ["issue", "list", "--fields", "identifier,state"], schema: "issue-list" },
    { name: "issue view", args: ["issue", "view", "ENG-1", "--json"], schema: "issue" },
    { name: "issue create", args: ["issue", "create", "--team", "ENG", "--title", "New", "--json"], schema: "issue" },
    { name: "issue update (one ref)", args: ["issue", "update", "ENG-1", "--priority", "high", "--json"], schema: "issue-list" },
    { name: "issue update (many refs)", args: ["issue", "update", "ENG-1", "OPS-4", "--priority", "high", "--json"], schema: "issue-list" },
    { name: "issue update with a relation", args: ["issue", "update", "ENG-1", "--blocks", "ENG-2", "--json"], schema: "issue-list" },
    { name: "issue start", args: ["issue", "start", "ENG-2", "--json"], schema: "issue" },
    { name: "issue comment", args: ["issue", "comment", "ENG-1", "--body", "hi", "--json"], check: (d) => expect(Object.keys(d).sort()).toEqual(["id", "url"]) },
    { name: "issue update --dry-run", args: ["issue", "update", "ENG-1", "--priority", "low", "--dry-run"], check: (d) => expect(d.dryRun).toBe(true) },
    { name: "team", args: ["team", "--json"], schema: "team-list" },
    { name: "team KEY", args: ["team", "ENG", "--json"], schema: "team" },
    { name: "contract", args: ["contract", "--json"], schema: "contract" },
    { name: "--version", args: ["--version", "--json"], schema: "version" },
    { name: "open --print", args: ["open", "ENG-1", "--print", "--json"], check: (d) => expect(d).toEqual({ url: "https://linear.app/test/issue/ENG-1", opened: null }) },
    {
      name: "skill install --dry-run",
      args: ["skill", "install", "claude-code", "--global", "--dry-run", "--json"],
      check: (d) => {
        expect(d.pageInfo).toEqual({ hasNextPage: false, endCursor: null });
        expect(d.items.length).toBeGreaterThan(0);
        expect(d.items.every((i: { path: string; action: string }) => i.path && i.action)).toBe(true);
      },
    },
  ];
  for (const c of cases) {
    test(c.name, async () => {
      const r = await lin(c.args);
      expect(r.exit, r.stderr).toBe(0);
      const doc = c.schema === "issue-list" ? listDoc(r.stdout) : c.schema === "issue" ? issueDoc(r.stdout) : oneDocument(r.stdout);
      if (c.schema && c.schema !== "issue-list" && c.schema !== "issue") {
        const v = validator(c.schema);
        expect(v(doc), JSON.stringify(v.errors)).toBe(true);
      }
      c.check?.(doc);
      stderrLines(r.stderr);
    });
  }

  test("a failure: stdout empty, one error line", async () => {
    const r = await lin(["issue", "view", "ENG-404", "--json"]);
    expect(r.exit).toBe(3);
    expect(r.stdout).toBe("");
    const lines = stderrLines(r.stderr);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.error!.code).toBe("not_found");
  });

  test("--fields and --ndjson imply JSON mode for errors too", async () => {
    for (const flag of [["--fields", "nope"], ["--ndjson", "--limit", "0"]]) {
      const r = await lin(["issue", "list", ...flag]);
      expect(r.exit).toBe(2);
      expect(stderrLines(r.stderr)).toHaveLength(1);
    }
  });

  test("a create retried with --id: the already_exists warning is a JSON line (text mode: plain text)", async () => {
    const id = crypto.randomUUID();
    const base = ["issue", "create", "--team", "ENG", "--title", "Once", "--id", id];
    expect((await lin([...base, "--json"])).exit).toBe(0);
    const again = await lin([...base, "--json"]);
    expect(again.exit).toBe(0);
    const w = stderrLines(again.stderr);
    expect(w).toEqual([{ warning: { code: "already_exists", message: expect.any(String), id } }]);
    issueDoc(again.stdout);
    expect(ofOp("IssueCreate")).toHaveLength(1);
    const text = await lin(base);
    expect(text.stderr).toContain("already exists");
    expect(text.stderr).not.toContain('"warning"');
    // The same for a comment.
    const cid = crypto.randomUUID();
    await lin(["issue", "comment", "ENG-1", "--body", "x", "--id", cid, "--json"]);
    const cw = await lin(["issue", "comment", "ENG-1", "--body", "x", "--id", cid, "--json"]);
    expect(stderrLines(cw.stderr)[0]!.warning!.code).toBe("already_exists");
    expect(oneDocument(cw.stdout)).toMatchObject({ id: cid });
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("--ndjson", () => {
  test("one issue per line, default keys, no envelope; more pages: a has_next_page warning with the cursor", async () => {
    const r = await lin(["issue", "list", "--ndjson", "--limit", "2"]);
    expect(r.exit).toBe(0);
    const rows = r.stdout.trimEnd().split("\n").map((x) => JSON.parse(x));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(Object.keys(row)).toEqual(DEFAULT_LIST_KEYS);
      const v = validator("issue");
      expect(v(row), JSON.stringify(v.errors)).toBe(true);
    }
    const w = stderrLines(r.stderr);
    expect(w).toEqual([{ warning: { code: "has_next_page", message: expect.any(String), endCursor: "c2" } }]);
    // The cursor works.
    const next = await lin(["issue", "list", "--json", "--limit", "2", "--after", "c2"]);
    expect(listDoc(next.stdout).items).toHaveLength(2);
  });

  test("the last page has no warning; --ndjson and --json can't be combined", async () => {
    const r = await lin(["issue", "list", "--ndjson", "--limit", "250"]);
    expect(r.stderr).toBe("");
    const both = await lin(["issue", "list", "--ndjson", "--json"]);
    expect(both.exit).toBe(2);
    expect(stderrLines(both.stderr)[0]!.error!.code).toBe("usage");
  });

  test("--ndjson is only on issue list", async () => {
    const r = await lin(["issue", "view", "ENG-1", "--ndjson"]);
    expect(r.exit).toBe(2);
    expect(stderrLines(r.stderr)[0]!.error!.code).toBe("usage");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("the default sets did not change; opt-in fields appear only when asked", () => {
  test("issue list --json keeps exactly the contract 1 keys", async () => {
    const d = listDoc((await lin(["issue", "list", "--json"])).stdout);
    for (const row of d.items) expect(Object.keys(row)).toEqual(DEFAULT_LIST_KEYS);
  });

  test("issue view adds project milestone cycle parent relations blocked delegate description", async () => {
    const d = issueDoc((await lin(["issue", "view", "ENG-1", "--json"])).stdout);
    expect(Object.keys(d)).toEqual([
      "identifier", "id", "title", "state", "stateType", "priority", "priorityLabel", "assignee", "delegate", "team", "labels",
      "project", "milestone", "cycle", "estimate", "dueDate", "parent", "relations", "blocked", "relationsIncludeArchived", "url",
      "branchName", "createdAt", "updatedAt", "description",
    ]);
  });

  test("create, update and start print the list set plus project milestone cycle parent", async () => {
    const d = issueDoc((await lin(["issue", "create", "--team", "ENG", "--title", "Keys", "--json"])).stdout);
    expect(Object.keys(d)).toEqual([...DEFAULT_LIST_KEYS.slice(0, 10), "project", "milestone", "cycle", "estimate", "dueDate", "parent", ...DEFAULT_LIST_KEYS.slice(12)]);
  });

  test("--fields ids gives every id, equal to the fake's own", async () => {
    const e = mock.issue("ENG-2")!;
    Object.assign(e, { projectId: "pj-mobile-app", milestoneId: "ms-beta", cycleId: "cy-7", parentId: mock.issue("ENG-1")!.id, delegateId: "user-7" });
    const d = issueDoc((await lin(["issue", "view", "ENG-2", "--fields", "ids"])).stdout);
    expect(d).toEqual({
      id: e.id,
      teamId: "team-1",
      stateId: e.stateId,
      assigneeId: "user-1",
      delegateId: "user-7",
      projectId: "pj-mobile-app",
      milestoneId: "ms-beta",
      cycleId: "cy-7",
      parentId: mock.issue("ENG-1")!.id,
      labelIds: e.labelIds,
      creatorId: "user-1",
    });
    // Only what was asked is resolved by Linear.
    expect(ofOp("IssueView")[0]!.variables).toMatchObject({ withTeam: true, withState: true, withDelegate: true, withCreator: true, withDescription: false, withRelations: false });
    // A list too, and an issue without any of them has nulls, not missing keys.
    const list = listDoc((await lin(["issue", "list", "--fields", "ids", "--assignee", "me"])).stdout);
    for (const row of list.items) expect(Object.keys(row)).toEqual(Object.keys(d));
  });

  test("identity and lifecycle fields", async () => {
    mock.issue("ENG-2")!.startedAt = "2026-12-05T10:00:00.000Z";
    const d = issueDoc((await lin(["issue", "view", "ENG-2", "--fields", "number,previousIdentifiers,startedAt,completedAt,canceledAt,archivedAt,triagedAt,creator"])).stdout);
    expect(d).toEqual({
      number: 2,
      previousIdentifiers: [],
      startedAt: "2026-12-05T10:00:00.000Z",
      completedAt: null,
      canceledAt: null,
      archivedAt: null,
      triagedAt: null,
      creator: "test",
    });
  });

  test("unknown field lists the vocabulary, ids included", async () => {
    const r = await lin(["issue", "list", "--fields", "colour"]);
    const e = stderrLines(r.stderr)[0]!.error as any;
    expect(e.candidates).toEqual(expect.arrayContaining(["ids", "labelIds", "blocked", "delegateId", "archivedAt"]));
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("collections are complete (CONTRACT §5)", () => {
  test("30 blockers: all 30 in relations.blockedBy, read with a follow-up request, never a silent 25", async () => {
    const target = mock.seed("ENG", 1)[0]!;
    const blockers = mock.addBlockers(target, 30);
    const r = await lin(["issue", "view", target, "--json"]);
    const d = issueDoc(r.stdout);
    expect(d.relations.blockedBy.map((b: { identifier: string }) => b.identifier).sort()).toEqual([...blockers].sort());
    expect(d.relations.blockedBy.every((b: { stateType: string }) => b.stateType === "unstarted")).toBe(true);
    expect(d.blocked).toBe(true);
    expect(d).not.toHaveProperty("incomplete");
    expect(ops()).toEqual(["IssueView", "IssueCollections"]);
    expect(ofOp("IssueCollections")[0]!.variables).toMatchObject({ id: mock.issue(target)!.id, withInverse: true, withRelations: false, withLabels: false, inverseAfter: "c25" });
    expect(r.stderr).toBe("");
  });

  test("30 outgoing relations: all 30 in relations.blocks", async () => {
    const source = mock.seed("ENG", 1)[0]!;
    const targets = mock.seed("ENG", 30);
    for (const t of targets) mock.addRelation("blocks", source, t);
    const d = issueDoc((await lin(["issue", "view", source, "--json"])).stdout);
    expect(d.relations.blocks).toHaveLength(30);
    expect(ofOp("IssueCollections")[0]!.variables).toMatchObject({ withRelations: true, withInverse: false });
  });

  test("the follow-up also runs for lists, and only for the collections that were requested", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 30);
    mock.issue(t)!.labelIds = [];
    mock.addLabels(t, 21);
    // A list does not ask for relations: no follow-up for them, labels are completed.
    const d = listDoc((await lin(["issue", "list", "--json", "--limit", "250"])).stdout);
    const row = d.items.find((x: { identifier: string }) => x.identifier === t);
    expect(row.labels).toHaveLength(21);
    expect(ofOp("IssueCollections").every((q) => q.variables.withRelations === false && q.variables.withInverse === false)).toBe(true);
    expect(ofOp("IssueCollections")).toHaveLength(1);
    mock.requests.length = 0;
    const r = listDoc((await lin(["issue", "list", "--fields", "identifier,blocked", "--limit", "250"])).stdout);
    expect(r.items.find((x: { identifier: string }) => x.identifier === t)).toEqual({ identifier: t, blocked: true, relationsIncludeArchived: false });
  });

  test("25 labels: 25 in labels and in labelIds", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.issue(t)!.labelIds = [];
    mock.addLabels(t, 25);
    const r = await lin(["issue", "view", t, "--fields", "identifier,labels,labelIds"]);
    const d = oneDocument(r.stdout);
    expect(d.labels).toHaveLength(25);
    expect(d.labelIds).toHaveLength(25);
    expect(d.labels).toEqual(mock.issue(t)!.labelIds.map((_, n) => `Bulk ${n + 1}`));
    expect(ofOp("IssueCollections")[0]!.variables).toMatchObject({ withLabels: true, labelsAfter: "c20" });
  });

  test("a completed blocker is stateType completed and does not block; an open one does", async () => {
    const [target, open, done] = mock.seed("ENG", 3) as [string, string, string];
    mock.issue(done)!.stateId = "st-done";
    mock.addRelation("blocks", done, target);
    let d = issueDoc((await lin(["issue", "view", target, "--json"])).stdout);
    expect(d.relations.blockedBy).toEqual([{ relationId: expect.any(String), issueId: mock.issue(done)!.id, identifier: done, stateType: "completed" }]);
    expect(d.blocked).toBe(false);
    mock.addRelation("blocks", open, target);
    d = issueDoc((await lin(["issue", "view", target, "--json"])).stdout);
    expect(d.blocked).toBe(true);
    expect(d.relations.blockedBy.map((b: { stateType: string }) => b.stateType).sort()).toEqual(["completed", "unstarted"]);
    // The text block shows the states too.
    const text = await lin(["issue", "view", target]);
    expect(text.stdout).toContain(`blocked by: ${done} (completed), ${open} (unstarted)`);
  });

  test("a blocker in a duplicate-type state does not block (a closed type, like completed and canceled)", async () => {
    const [target, dup] = mock.seed("ENG", 2) as [string, string];
    mock.issue(dup)!.stateId = "st-duplicate";
    mock.addRelation("blocks", dup, target);
    const d = issueDoc((await lin(["issue", "view", target, "--json"])).stdout);
    expect(d.relations.blockedBy).toEqual([{ relationId: expect.any(String), issueId: mock.issue(dup)!.id, identifier: dup, stateType: "duplicate" }]);
    expect(d.blocked).toBe(false);
    // `--state closed` counts the type too, and the fake treats the blocker as closed for --not-blocked.
    expect((await lin(["issue", "list", "--state", "closed", "--fields", "identifier", "--limit", "250"])).stdout).toContain(dup);
    expect((await lin(["issue", "list", "--not-blocked", "--fields", "identifier", "--limit", "250"])).stdout).toContain(target);
  });

  test("related is deduplicated across both directions; duplicates are arrays", async () => {
    const [a, b, c] = mock.seed("ENG", 3) as [string, string, string];
    mock.addRelation("related", a, b);
    mock.addRelation("related", c, a);
    mock.addRelation("duplicate", a, c);
    const d = issueDoc((await lin(["issue", "view", a, "--json"])).stdout);
    expect(d.relations.related.map((x: { identifier: string }) => x.identifier).sort()).toEqual([b, c].sort());
    expect(d.relations.duplicateOf.map((x: { identifier: string }) => x.identifier)).toEqual([c]);
    expect(d.relations.duplicatedBy).toEqual([]);
  });

  test("similar is out of the default output, in JSON and in text; it never blocks", async () => {
    const [a, b, c] = mock.seed("ENG", 3) as [string, string, string];
    mock.addRelation("similar", a, b);
    mock.addRelation("similar", c, a);
    const json = issueDoc((await lin(["issue", "view", a, "--json"])).stdout);
    expect(Object.keys(json.relations)).toEqual(["blocks", "blockedBy", "related", "duplicateOf", "duplicatedBy"]);
    expect(json.blocked).toBe(false);
    expect((await lin(["issue", "view", a])).stdout).not.toContain("similar");
    const withFields = oneDocument((await lin(["issue", "view", a, "--fields", "relations"])).stdout);
    expect(withFields.relations).not.toHaveProperty("similar");
  });

  test("--include-similar adds relations.similar: both directions, once each, and it still does not block", async () => {
    const [a, b, c, d2] = mock.seed("ENG", 4) as [string, string, string, string];
    mock.addRelation("similar", a, b);
    mock.addRelation("similar", c, a);
    mock.addRelation("similar", a, d2);
    mock.addRelation("similar", d2, a); // the same pair the other way round
    const json = issueDoc((await lin(["issue", "view", a, "--include-similar", "--json"])).stdout);
    expect(Object.keys(json.relations)).toEqual(["blocks", "blockedBy", "related", "duplicateOf", "duplicatedBy", "similar"]);
    expect(json.relations.similar.map((x: { identifier: string }) => x.identifier).sort()).toEqual([b, c, d2].sort());
    expect(json.relations.related).toEqual([]);
    expect(json.relations.blockedBy).toEqual([]);
    expect(json.blocked).toBe(false);
    expect((await lin(["issue", "view", a, "--include-similar"])).stdout).toMatch(new RegExp(`similar: .*${b} \\(unstarted\\)`));
    // On a list too.
    const list = listDoc((await lin(["issue", "list", "--include-similar", "--fields", "identifier,relations", "--limit", "250"])).stdout);
    expect(list.items.find((x: { identifier: string }) => x.identifier === a).relations.similar).toHaveLength(3);
    const plain = listDoc((await lin(["issue", "list", "--fields", "identifier,relations", "--limit", "250"])).stdout);
    expect(plain.items.every((x: { relations: object }) => !("similar" in x.relations))).toBe(true);
  });

  test("leaving similar out drops only entries of type similar: a blocks relation is never lost, blocked is the same", async () => {
    const [a, b, c, d2] = mock.seed("ENG", 4) as [string, string, string, string];
    mock.addRelation("similar", b, a); // a similar entry from an open issue
    mock.addRelation("blocks", c, a); // a real blocker, open
    mock.addRelation("blocks", a, d2);
    for (const flags of [[], ["--include-similar"]]) {
      const json = issueDoc((await lin(["issue", "view", a, "--json", ...flags])).stdout);
      expect(json.relations.blockedBy.map((x: { identifier: string }) => x.identifier)).toEqual([c]);
      expect(json.relations.blocks.map((x: { identifier: string }) => x.identifier)).toEqual([d2]);
      expect(json.blocked).toBe(true);
    }
    // Same through the unit functions, with a relation list that holds both types.
    const node = {
      identifier: "ENG-1",
      relations: { nodes: [{ id: "r1", type: "similar", relatedIssue: { id: "i2", identifier: "ENG-2", state: { type: "started" } } }], pageInfo: { hasNextPage: false } },
      inverseRelations: { nodes: [{ id: "r2", type: "blocks", issue: { id: "i3", identifier: "ENG-3", state: { type: "started" } } }], pageInfo: { hasNextPage: false } },
    } as unknown as IssueNode;
    expect(relationsOf(node)!.blockedBy.map((x) => x.identifier)).toEqual(["ENG-3"]);
    expect(blockedOf(node)).toBe(true);
    expect(relationsOf(node, { includeSimilar: true })!.similar!.map((x) => x.identifier)).toEqual(["ENG-2"]);
  });

  test("writes complete too: issue update prints all 30 relations when asked for them", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 30);
    const d = listDoc((await lin(["issue", "update", t, "--priority", "low", "--fields", "identifier,relations,blocked"])).stdout);
    expect(d.items[0].relations.blockedBy).toHaveLength(30);
    expect(ofOp("IssueCollections")).toHaveLength(1);
  });
});

// A stub client: pages of 10 from a fixed list of relations, to check the cap without a 2,000-entry fixture.
describe("warnings (unit)", () => {
  test("a warning is one JSON line that validates, whatever the message holds", () => {
    const line = warningLine("browser_unavailable", "line one\nline two \u001b[31m", { url: "https://example.com/a" });
    expect(line.includes("\n")).toBe(false);
    const v = validator("warning");
    expect(v(JSON.parse(line)), JSON.stringify(v.errors)).toBe(true);
    expect(JSON.parse(line).warning.url).toBe("https://example.com/a");
  });

  test("JSON mode is --json, --fields or --ndjson", () => {
    expect(jsonMode(["issue", "list", "--json"])).toBe(true);
    expect(jsonMode(["issue", "list", "--fields=id"])).toBe(true);
    expect(jsonMode(["issue", "list", "--fields", "id"])).toBe(true);
    expect(jsonMode(["issue", "list", "--ndjson"])).toBe(true);
    expect(jsonMode(["issue", "list"])).toBe(false);
  });
});

describe("the cap (unit)", () => {
  const rel = (n: number) => ({ id: `r${n}`, type: "blocks", issue: { id: `i${n}`, identifier: `ENG-${100 + n}`, state: { type: "started" } } });
  const node = (total: number, pageSize: number): IssueNode =>
    ({
      id: "issue-1",
      identifier: "ENG-1",
      title: "t",
      priority: 3,
      priorityLabel: "Medium",
      estimate: null,
      dueDate: null,
      url: "u",
      branchName: "b",
      createdAt: "c",
      updatedAt: "u",
      labelIds: [],
      state: { id: "s", name: "Todo", type: "unstarted" },
      relations: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
      inverseRelations: {
        nodes: Array.from({ length: pageSize }, (_, n) => rel(n)),
        pageInfo: { hasNextPage: total > pageSize, endCursor: `c${pageSize}` },
      },
    }) as unknown as IssueNode;
  const stub = (total: number, pageSize: number) => {
    const calls: Record<string, unknown>[] = [];
    return {
      calls,
      client: {
        request: async (_doc: unknown, v: Record<string, unknown>) => {
          calls.push(v);
          const from = Number(String(v.inverseAfter).replace("c", ""));
          const nodes = Array.from({ length: Math.min(pageSize, total - from) }, (_, n) => rel(from + n));
          return { issue: { inverseRelations: { nodes, pageInfo: { hasNextPage: from + nodes.length < total, endCursor: `c${from + nodes.length}` } } } };
        },
      },
    };
  };

  test("under the cap: everything is read, nothing is flagged", async () => {
    const s = stub(35, 10);
    const n = node(35, 10);
    const warnings: string[] = [];
    await completeIssues(s.client as never, [n], { cap: 100, warn: (c) => warnings.push(c) });
    expect(n.inverseRelations!.nodes).toHaveLength(35);
    expect(n.incomplete).toBeUndefined();
    expect(warnings).toEqual([]);
    expect(s.calls).toHaveLength(3);
  });

  test("past the cap: incomplete, blocked is null, one warning", async () => {
    const s = stub(100, 10);
    const n = node(100, 10);
    const warnings: { code: string; extra?: Record<string, unknown> }[] = [];
    await completeIssues(s.client as never, [n], { cap: 30, warn: (code, _m, extra) => warnings.push({ code, extra }) });
    expect(n.inverseRelations!.nodes.length).toBe(30);
    expect(n.incomplete).toEqual(["relations"]);
    expect(warnings).toEqual([{ code: "incomplete_collection", extra: { identifier: "ENG-1", collections: ["relations"] } }]);
    const json = pick(issueJson(n), ["identifier", "blocked"]);
    expect(json).toEqual({ identifier: "ENG-1", blocked: null, relationsIncludeArchived: false, incomplete: ["relations"] });
    // Even a complete-looking blocker list can't say "not blocked": every one here is open, but an unread one could not be.
    expect(issueJson(n).blocked).toBeNull();
  });

  test("a failed follow-up is an error for a read, and 'incomplete' after a write", async () => {
    const failing = { request: async () => { throw new (await import("../src/errors.ts")).LinError("network", 7, "boom"); } };
    await expect(completeIssues(failing as never, [node(100, 10)], { cap: 30, warn: () => {} })).rejects.toThrow("boom");
    const n = node(100, 10);
    await completeIssues(failing as never, [n], { cap: 30, warn: () => {}, soft: true });
    expect(n.incomplete).toEqual(["relations"]);
  });

  test("a page that gives nothing to follow does not loop", async () => {
    const stuck = { request: async () => ({ issue: { inverseRelations: { nodes: [], pageInfo: { hasNextPage: true, endCursor: "c10" } } } }) };
    const n = node(100, 10);
    await completeIssues(stuck as never, [n], { cap: 100, warn: () => {} });
    expect(n.incomplete).toEqual(["relations"]);
  });

  test("hasNextPage without an endCursor: marked incomplete with no request (a re-read of page one would duplicate it)", async () => {
    const s = stub(100, 10);
    const n = node(100, 10);
    n.inverseRelations!.pageInfo.endCursor = null;
    const warnings: { code: string; extra?: Record<string, unknown> }[] = [];
    await completeIssues(s.client as never, [n], { cap: 100, warn: (code, _m, extra) => warnings.push({ code, extra }) });
    expect(s.calls).toHaveLength(0);
    expect(n.inverseRelations!.nodes).toHaveLength(10); // no duplicates, nothing added
    expect(n.incomplete).toEqual(["relations"]);
    expect(warnings).toEqual([{ code: "incomplete_collection", extra: { identifier: "ENG-1", collections: ["relations"] } }]);
    expect(issueJson(n).blocked).toBeNull();
  });

  test("the fragment keeps first-page sizes of 20 labels and 25 relations", () => {
    const text = String(ISSUE_FIELDS);
    expect(text).toContain("labels(first: 20)");
    // (the relation connections also take includeArchived: see "--include-archived reaches the relations")
    expect(text).toContain("relations(first: 25,");
    expect(text).toContain("inverseRelations(first: 25,");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("filters for scheduling", () => {
  const filterOf = () => ofOp("IssueList").at(-1)!.variables.filter;

  test("--blocked, --not-blocked and --blocking send Linear's filters", async () => {
    await lin(["issue", "list", "--blocked"]);
    expect(filterOf()).toEqual({ hasBlockedByRelations: { eq: true } });
    await lin(["issue", "list", "--not-blocked"]);
    expect(filterOf()).toEqual({ hasBlockedByRelations: { eq: false } });
    await lin(["issue", "list", "--blocking", "--team", "ENG"]);
    expect(filterOf()).toEqual({ team: { key: { eqIgnoreCase: "ENG" } }, hasBlockingRelations: { eq: true } });
    const both = await lin(["issue", "list", "--blocked", "--not-blocked", "--json"]);
    expect(both.exit).toBe(2);
    expect(stderrLines(both.stderr)[0]!.error!.code).toBe("usage");
  });

  test("they select what the fake says Linear does: a blocker counts only while it is open", async () => {
    const [open, done, blockedByOpen, blockedByDone] = mock.seed("ENG", 4) as [string, string, string, string];
    mock.issue(done)!.stateId = "st-done";
    mock.addRelation("blocks", open, blockedByOpen);
    mock.addRelation("blocks", done, blockedByDone);
    const ids = async (...flags: string[]) =>
      listDoc((await lin(["issue", "list", "--limit", "250", "--fields", "identifier", ...flags])).stdout).items.map((x: { identifier: string }) => x.identifier);
    const blocked = await ids("--blocked");
    expect(blocked).toContain(blockedByOpen);
    expect(blocked).not.toContain(blockedByDone);
    const free = await ids("--not-blocked");
    expect(free).toContain(blockedByDone);
    expect(free).not.toContain(blockedByOpen);
    const blocking = await ids("--blocking");
    expect(blocking).toContain(open);
    expect(blocking).not.toContain(done);
  });

  test("--delegate: me, none, a uuid, an agent's name", async () => {
    const agent = "user-7"; // the fake's app user "Build Agent"
    mock.issue("ENG-1")!.delegateId = agent;
    await lin(["issue", "list", "--delegate", "me"]);
    expect(filterOf()).toEqual({ delegate: { isMe: { eq: true } } });
    await lin(["issue", "list", "--delegate", "none"]);
    expect(filterOf()).toEqual({ delegate: { null: true } });
    const uuid = "11111111-2222-4333-8444-555555555555";
    mock.requests.length = 0;
    await lin(["issue", "list", "--delegate", uuid]);
    expect(filterOf()).toEqual({ delegate: { id: { eq: uuid } } });
    expect(ops()).toEqual(["IssueList"]); // a uuid needs no lookup
    mock.requests.length = 0;
    const byName = await lin(["issue", "list", "--delegate", "build", "--fields", "identifier,delegate,delegateId"]);
    expect(filterOf()).toEqual({ delegate: { id: { eq: agent } } });
    expect(ops()).toEqual(["AgentNames", "IssueList"]);
    expect(ofOp("AgentNames")[0]!.variables).toEqual({ filter: { app: { eq: true } } }); // app users only, filtered by Linear
    expect(listDoc(byName.stdout).items).toContainEqual({ identifier: "ENG-1", delegate: "build-agent", delegateId: agent });
    expect(listDoc(byName.stdout).items.every((x: { delegateId: string }) => x.delegateId === agent)).toBe(true);
    // A person is not an agent: exit 2, and the candidates are the agents.
    const human = await lin(["issue", "list", "--delegate", "jane", "--json"]);
    expect(human.exit).toBe(2);
    expect((stderrLines(human.stderr)[0]!.error as any).candidates).toEqual(["build-agent"]);
    expect(ofOp("IssueList")).toHaveLength(1); // the failed run sent no list request
    const none = listDoc((await lin(["issue", "list", "--delegate", "none", "--fields", "identifier,delegate", "--limit", "250"])).stdout);
    expect(none.items.find((x: { identifier: string }) => x.identifier === "ENG-1")).toBeUndefined();
    expect(none.items.every((x: { delegate: unknown }) => x.delegate === null)).toBe(true);
  });

  test("--delegate on create and update: agent name, uuid, none", async () => {
    const dry = async (...a: string[]) => JSON.parse((await lin([...a, "--dry-run"])).stdout).variables;
    expect((await dry("issue", "update", "ENG-1", "--delegate", "build-agent")).input).toEqual({ delegateId: "user-7" });
    expect((await dry("issue", "update", "ENG-1", "--delegate", "none")).input).toEqual({ delegateId: null });
    const uuid = "11111111-2222-4333-8444-555555555555";
    mock.requests.length = 0;
    expect((await dry("issue", "update", "ENG-1", "--delegate", uuid)).input).toEqual({ delegateId: uuid });
    expect(ops()).toEqual([]); // no lookup at all for a uuid on a ref with a team key
    expect((await dry("issue", "create", "--team", "ENG", "--title", "x", "--delegate", "Build Agent")).input).toMatchObject({ delegateId: "user-7" });
    const bad = await lin(["issue", "create", "--team", "ENG", "--title", "x", "--delegate", "none", "--json"]);
    expect(bad.exit).toBe(2);
    expect(mock.requests.some((q) => q.operation === "IssueCreate")).toBe(false);
  });

  test("a delegate written by update is read back by view; a person or an unknown name is exit 2 with the agents as candidates", async () => {
    const w = await lin(["issue", "update", "ENG-2", "--delegate", "build-agent", "--fields", "identifier,delegate,delegateId"]);
    expect(listDoc(w.stdout).items).toEqual([{ identifier: "ENG-2", delegate: "build-agent", delegateId: "user-7" }]);
    expect(mock.issue("ENG-2")!.delegateId).toBe("user-7");
    const v = issueDoc((await lin(["issue", "view", "ENG-2", "--json"])).stdout);
    expect(v.delegate).toBe("build-agent");
    for (const name of ["nobody", "jane", "me"]) {
      const bad = await lin(["issue", "update", "ENG-2", "--delegate", name, "--json"]);
      expect(bad.exit, name).toBe(2);
      const e = stderrLines(bad.stderr)[0]!.error as any;
      if (name !== "me") expect(e.candidates).toEqual(["build-agent"]);
    }
    expect(mock.issue("ENG-2")!.delegateId).toBe("user-7"); // nothing was written
    const clear = await lin(["issue", "update", "ENG-2", "--delegate", "none", "--fields", "delegate"]);
    expect(listDoc(clear.stdout).items).toEqual([{ delegate: null }]);
    expect(mock.issue("ENG-2")!.delegateId).toBeNull(); // the clear was stored; the next test starts from none
  });

  test("the fake follows the schema: delegateId takes an agent's id, so a person's id is refused", async () => {
    // Straight to the fake on loopback: lin itself only sends agent ids here.
    const write = async (id: string) => {
      const res = await fetch(mock.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "lin_api_placeholder" },
        body: JSON.stringify({ query: "mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }", variables: { id: "ENG-2", input: { delegateId: id } } }),
      });
      return (await res.json()) as { data: unknown; errors?: { message: string }[] };
    };
    const refused = await write("user-2"); // jane, a person
    expect(refused.data).toBeNull();
    expect(refused.errors![0]!.message).toContain("agent");
    expect(mock.issue("ENG-2")!.delegateId).toBeNull();
    expect((await write("user-7")).data).toEqual({ issueUpdate: { success: true } }); // the agent
    expect(mock.issue("ENG-2")!.delegateId).toBe("user-7");
    mock.issue("ENG-2")!.delegateId = null;
  });

  test("--include-archived sends includeArchived: true; an archived issue shows only with it, with archivedAt", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    const without = await lin(["issue", "list", "--fields", "identifier,archivedAt", "--limit", "250"]);
    expect(ofOp("IssueList").at(-1)!.variables).not.toHaveProperty("includeArchived");
    expect(listDoc(without.stdout).items.map((x: { identifier: string }) => x.identifier)).not.toContain(t);
    const withIt = await lin(["issue", "list", "--include-archived", "--fields", "identifier,archivedAt", "--limit", "250"]);
    expect(ofOp("IssueList").at(-1)!.variables.includeArchived).toBe(true);
    expect(listDoc(withIt.stdout).items.find((x: { identifier: string }) => x.identifier === t)).toEqual({ identifier: t, archivedAt: "2026-12-10T10:00:00.000Z" });
    // Search takes it too.
    await lin(["issue", "list", "--search", "Seeded", "--include-archived"]);
    expect(ofOp("IssueSearch").at(-1)!.variables.includeArchived).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("ids and the other envelopes", () => {
  test("team KEY: ids on states, labels and members; no truncation, no incomplete key", async () => {
    const d = oneDocument((await lin(["team", "ENG", "--json"])).stdout);
    expect(d.id).toBe("team-1");
    expect(d.states[0]).toEqual({ id: "st-backlog", name: "Backlog", type: "backlog", position: 0 });
    expect(d.labels).toContainEqual({ id: "lb-bug", name: "Bug" });
    expect(d.labels).toContainEqual({ id: "lb-frontend", name: "Area/Frontend" });
    expect(d.labels.map((x: { name: string }) => x.name)).not.toContain("Area");
    expect(d.members[0]).toEqual({ id: "user-1", name: "Test User", displayName: "test" });
    expect(d).not.toHaveProperty("incomplete");
    expect(d).not.toHaveProperty("truncated");
  });

  test("team without a key pages through every team", async () => {
    mock.addTeams(120);
    mock.requests.length = 0;
    const d = oneDocument((await lin(["team", "--json"])).stdout);
    const v = validator("team-list");
    expect(v(d), JSON.stringify(v.errors)).toBe(true);
    expect(d.items).toHaveLength(122);
    expect(d.pageInfo).toEqual({ hasNextPage: false, endCursor: null });
    expect(ofOp("Teams").map((q) => q.variables.after ?? null)).toEqual([null, "c100"]);
  });

  test("relationsCreated: ids on update (top level of the envelope) and create (on the object)", async () => {
    const [a, b] = mock.seed("ENG", 2) as [string, string];
    const u = listDoc((await lin(["issue", "update", a, "--blocks", b, "--json"])).stdout);
    expect(u.relationsCreated).toEqual([
      { id: expect.any(String), type: "blocks", issue: { id: mock.issue(a)!.id, identifier: a }, relatedIssue: { id: mock.issue(b)!.id, identifier: b } },
    ]);
    // A relations-only update changes no issue: the list is empty, the relations are at the top level.
    expect(u.items).toEqual([]);
    const withField = listDoc((await lin(["issue", "update", a, "--priority", "low", "--related-to", b, "--json"])).stdout);
    expect(withField.items.map((x: { identifier: string }) => x.identifier)).toEqual([a]);
    expect(withField.relationsCreated).toHaveLength(1);
    // Under --fields they are still reported.
    const f = oneDocument((await lin(["issue", "update", a, "--priority", "high", "--related-to", b, "--fields", "identifier"])).stdout);
    expect(f.items).toEqual([{ identifier: a }]);
    expect(f.relationsCreated).toHaveLength(1);
    const c = issueDoc((await lin(["issue", "create", "--team", "ENG", "--title", "R", "--blocked-by", a, "--json"])).stdout);
    expect(c.relationsCreated[0]).toMatchObject({ type: "blocks", issue: { identifier: a }, relatedIssue: { identifier: c.identifier } });
  });

  test("exit 8: the envelope of what landed on stdout, the error last on stderr", async () => {
    mock.softFail.add(mock.issue("OPS-4")!.id);
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--priority", "urgent", "--json"]);
    expect(r.exit).toBe(8);
    expect(listDoc(r.stdout).items.map((x: { identifier: string }) => x.identifier)).toEqual(["ENG-1"]);
    const lines = stderrLines(r.stderr);
    expect(lines.at(-1)!.error!.code).toBe("partial_failure");
  });

  test("issue start --json is one object", async () => {
    const r = await lin(["issue", "start", "ENG-2", "--json"]);
    expect(issueDoc(r.stdout)).toMatchObject({ identifier: "ENG-2", stateType: "started" });
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("discovery", () => {
  test("--version --json has contract 2", async () => {
    expect(JSON.parse((await lin(["--version", "--json"])).stdout)).toMatchObject({ version: VERSION, contract: 2 });
  });

  // One test per schema: each starts lin once, so a busy machine cannot run one test out of time.
  for (const name of NAMES) {
    test(`lin contract --schema ${name} prints the file`, async () => {
      const r = await lin(["contract", "--schema", name]);
      expect(r.exit).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual(schemaFile(name));
    });
  }

  test("lin contract --json lists every schema with its $id", async () => {
    const all = JSON.parse((await lin(["contract", "--json"])).stdout);
    expect(all.contract).toBe(2);
    expect(all.version).toBe(VERSION);
    expect(all.schemas).toEqual(Object.fromEntries(NAMES.map((n) => [n, `https://lin.invalid/schemas/v2/${n}.schema.json`])));
    expect(all.commands.map((c: { id: string }) => c.id)).toContain("contract");
    expect(all.commands.find((c: { id: string }) => c.id === "issue.list").flags.map((f: { name: string }) => f.name)).toEqual(
      expect.arrayContaining(["blocked", "not-blocked", "blocking", "delegate", "include-archived", "ndjson"]),
    );
    // The commands part is the committed commands.json.
    const file = JSON.parse(readFileSync(join(SCHEMA_DIR, "commands.json"), "utf8"));
    expect({ globalFlags: all.globalFlags, commands: all.commands }).toEqual({ globalFlags: file.globalFlags, commands: file.commands });
    expect(file.version).toBe(2);
  });

  test("an unknown schema is exit 2 unknown_schema with the valid names", async () => {
    const r = await lin(["contract", "--schema", "nope", "--json"]);
    expect(r.exit).toBe(2);
    const e = stderrLines(r.stderr)[0]!.error as any;
    expect(e.code).toBe("unknown_schema");
    expect(e.candidates).toEqual(expect.arrayContaining(NAMES));
  });

  test("lin contract without --json is a short summary", async () => {
    const r = await lin(["contract"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("JSON contract 2");
    expect(r.stdout.split("\n").length).toBeLessThan(10);
  });

  test("every file in schemas/v2 is a schema lin knows (or commands.json)", () => {
    expect(readdirSync(SCHEMA_DIR).filter((f) => f !== "commands.json").map((f) => f.replace(".schema.json", "")).sort()).toEqual([...NAMES].sort());
  });

  test("the warning schema rejects a warning without a code", () => {
    expect(validator("warning")({ warning: { message: "x" } })).toBe(false);
    expect(validator("warning")({ warning: { code: "x", message: "x" } })).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("error codes: the schema's enum and the source stay in step", () => {
  /** Codes in `new LinError(<code>, ...)`: string literals in the first argument, plus the `unknown_<kind>` codes. */
  function codesInSource(): Set<string> {
    const codes = new Set<string>();
    const kinds = new Set<string>();
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) {
          if (e.name !== "gql") walk(p);
        } else if (e.name.endsWith(".ts")) {
          const text = readFileSync(p, "utf8");
          for (const m of text.matchAll(/new LinError\(\s*([^,]+),/g)) for (const s of m[1]!.matchAll(/"([a-z][a-z0-9_]*)"/g)) codes.add(s[1]!);
          // Built from a kind: `unknown_${kind}` in resolveName(items, raw, "<kind>").
          for (const m of text.matchAll(/resolveName\([^;]*?,\s*"([a-z]+)"/g)) kinds.add(m[1]!);
        }
      }
    };
    walk(join(ROOT, "src"));
    for (const k of kinds) codes.add(`unknown_${k}`);
    return codes;
  }

  test("every code lin can emit is in error.schema.json, and nothing else is", () => {
    const enumCodes: string[] = schemaFile("error").properties.error.properties.code.enum;
    expect([...codesInSource()].sort()).toEqual([...enumCodes].sort());
  });

  test("the scan sees the codes that are easy to miss", () => {
    const c = codesInSource();
    for (const code of ["partial_failure", "search_rate_limited", "oauth_state_mismatch", "unknown_state", "unknown_user", "unknown_project", "unknown_milestone", "unknown_schema", "timeout", "network"]) {
      expect(c.has(code), code).toBe(true);
    }
  });

  test("the exit codes are 1-8", () => {
    expect(schemaFile("error").properties.error.properties.exit.enum).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("completeness, end to end (the follow-up page stops early)", () => {
  /** An issue with 30 blockers (more than the 25 of a first page), whose follow-up page comes back empty with "more to come". */
  function stopped() {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 30);
    const stop = () =>
      mock.tamper.push({
        operation: "IssueCollections",
        when: (v) => v.id === mock.issue(t)!.id,
        edit: (data) => {
          data.issue.inverseRelations = { nodes: [], pageInfo: { hasNextPage: true, endCursor: "c25" } };
        },
      });
    stop();
    return { t, stop };
  }
  const incompleteWarning = (stderr: string) => stderrLines(stderr).filter((x) => x.warning?.code === "incomplete_collection").map((x) => x.warning);

  test("issue view --json: incomplete, blocked null, one incomplete_collection warning that matches its schema", async () => {
    const { t } = stopped();
    const r = await lin(["issue", "view", t, "--json"]);
    expect(r.exit).toBe(0);
    const d = issueDoc(r.stdout);
    expect(d.incomplete).toEqual(["relations"]);
    expect(d.blocked).toBeNull();
    expect(incompleteWarning(r.stderr)).toEqual([
      { code: "incomplete_collection", message: `${t}: relations could not be read in full`, identifier: t, collections: ["relations"] },
    ]);
    expect(ofOp("IssueCollections")).toHaveLength(1);
  });

  test("--fields still prints incomplete; so does a list", async () => {
    const { t } = stopped();
    const r = await lin(["issue", "list", "--fields", "identifier,blocked", "--limit", "250"]);
    const row = listDoc(r.stdout).items.find((x: { identifier: string }) => x.identifier === t);
    expect(row).toEqual({ identifier: t, blocked: null, relationsIncludeArchived: false, incomplete: ["relations"] });
    expect(incompleteWarning(r.stderr)).toHaveLength(1);
  });

  test("--ndjson keeps incomplete on the item and the warning on stderr", async () => {
    const { t } = stopped();
    const r = await lin(["issue", "list", "--ndjson", "--fields", "identifier,blocked", "--limit", "250"]);
    const rows = r.stdout.trimEnd().split("\n").map((x) => JSON.parse(x));
    expect(rows.find((x: { identifier: string }) => x.identifier === t)).toEqual({ identifier: t, blocked: null, relationsIncludeArchived: false, incomplete: ["relations"] });
    // Every other row is complete, and the stream has no envelope.
    expect(rows.filter((x: { incomplete?: unknown }) => x.incomplete !== undefined)).toHaveLength(1);
    expect(rows.every((x: { items?: unknown }) => x.items === undefined)).toBe(true);
    expect(incompleteWarning(r.stderr)).toHaveLength(1);
  });

  test("text mode shows incomplete on the issue and a plain note on stderr", async () => {
    const { t } = stopped();
    const r = await lin(["issue", "view", t]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("incomplete: relations (not all were read; do not act on them)");
    expect(r.stderr).toContain(`${t}: relations could not be read in full`);
    expect(() => JSON.parse(r.stderr)).toThrow(); // text, not a JSON line
  });

  test("a follow-up page that is complete gives neither incomplete nor a warning (the control)", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 30);
    const r = await lin(["issue", "view", t, "--json"]);
    const d = issueDoc(r.stdout);
    expect(d).not.toHaveProperty("incomplete");
    expect(d.blocked).toBe(true);
    expect(r.stderr).toBe("");
  });

  test("name_unresolved: a user list longer than lin loads, so the name goes to Linear as an exact name", async () => {
    mock.tamper.push({ operation: "WorkspaceNames", edit: (data) => (data.users.pageInfo.hasNextPage = true) });
    const r = await lin(["issue", "list", "--assignee", "zed.nobody", "--json"]);
    expect(r.exit).toBe(0);
    const w = stderrLines(r.stderr).map((x) => x.warning);
    expect(w).toEqual([{ code: "name_unresolved", message: expect.stringContaining("more than lin loads"), names: ["users"] }]);
    expect(listDoc(r.stdout).items).toEqual([]);
    const exact = { eqIgnoreCase: "zed.nobody" };
    expect(ofOp("IssueList").at(-1)!.variables.filter).toEqual({ assignee: { or: [{ displayName: exact }, { name: exact }, { email: exact }] } });
  });

  test("team (no key): a page that says there is more but gives no cursor is never reported as complete", async () => {
    mock.tamper.push({ operation: "Teams", edit: (data) => (data.teams.pageInfo = { hasNextPage: true, endCursor: null }) });
    const r = await lin(["team", "--json"]);
    expect(r.exit).toBe(0);
    const d = oneDocument(r.stdout);
    const v = validator("team-list");
    expect(v(d), JSON.stringify(v.errors)).toBe(true);
    expect(d.pageInfo).toEqual({ hasNextPage: true, endCursor: null });
    expect(d.items.length).toBeGreaterThan(0);
    expect(stderrLines(r.stderr).map((x) => x.warning)).toEqual([
      { code: "incomplete_list", message: `only ${d.items.length} teams were read; Linear has more`, count: d.items.length },
    ]);
    expect(ofOp("Teams")).toHaveLength(1); // it did not ask again from the start
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("--include-archived reaches the relations", () => {
  test("an archived issue's blockers are read with --include-archived (the fake hides an archived issue's relations otherwise)", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    mock.addBlockers(t, 1);
    const r = await lin(["issue", "list", "--include-archived", "--fields", "identifier,blocked", "--limit", "250"]);
    const row = listDoc(r.stdout).items.find((x: { identifier: string }) => x.identifier === t);
    expect(row).toEqual({ identifier: t, blocked: true, relationsIncludeArchived: true });
    expect(ofOp("IssueList").at(-1)!.variables.includeArchived).toBe(true);
    // The document passes the variable to both relation connections.
    expect(ofOp("IssueList").at(-1)!.query).toMatch(/relations\(first: 25, includeArchived: \$includeArchived\)/);
    expect(ofOp("IssueList").at(-1)!.query).toMatch(/inverseRelations\(first: 25, includeArchived: \$includeArchived\)/);
  });

  test("the follow-up page asks for archived relations too, so a long list is read in full", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    mock.addBlockers(t, 30);
    mock.requests.length = 0;
    const r = await lin(["issue", "list", "--include-archived", "--fields", "identifier,relations,blocked", "--limit", "250"]);
    const row = listDoc(r.stdout).items.find((x: { identifier: string }) => x.identifier === t);
    expect(row.relations.blockedBy).toHaveLength(30);
    expect(row.blocked).toBe(true);
    expect(row).not.toHaveProperty("incomplete");
    const follow = ofOp("IssueCollections").filter((q) => q.variables.id === mock.issue(t)!.id);
    expect(follow).toHaveLength(1);
    expect(follow[0]!.variables.includeArchived).toBe(true);
    expect(follow[0]!.query.replace(/\s+/g, " ")).toContain("inverseRelations( first: 250 after: $inverseAfter includeArchived: $includeArchived )");
  });

  test("without the flag nothing about archived is sent", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 30);
    mock.requests.length = 0;
    await lin(["issue", "list", "--fields", "identifier,blocked", "--limit", "250"]);
    expect(ofOp("IssueList").at(-1)!.variables).not.toHaveProperty("includeArchived");
    expect(ofOp("IssueCollections").every((q) => !("includeArchived" in q.variables))).toBe(true);
    expect(ofOp("IssueCollections").length).toBeGreaterThan(0);
  });
});
