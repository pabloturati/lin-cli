/**
 * Relations and `blocked` (docs/CONTRACT.md §5-§7), against the fake Linear:
 * - unknown or incomplete blocker evidence is never "not blocked", and `duplicate` counts as closed (provisional);
 * - `--include-archived` on `issue view`, and `relationsIncludeArchived` as the evidence for what was asked;
 * - `similar` is out of the default output and comes back only with `--include-similar`.
 * What the fake does with `includeArchived` is its own assumption: Linear's behaviour is not verified.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IssueNode } from "../src/api/queries.ts";
import { blockedOf, isOpen, issueJson, relationsOf } from "../src/format.ts";
import { pick } from "../src/fields.ts";
import { runLin } from "./lin-run.ts";
import { startMockLinear } from "./mock-linear.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const SCHEMAS = join(import.meta.dir, "..", "schemas", "v2");
const ajv = new Ajv2020({ strict: true });
for (const n of ["issue", "issue-list"]) ajv.addSchema(JSON.parse(readFileSync(join(SCHEMAS, `${n}.schema.json`), "utf8")));
const validIssue = ajv.getSchema("https://lin.invalid/schemas/v2/issue.schema.json")!;
const validList = ajv.getSchema("https://lin.invalid/schemas/v2/issue-list.schema.json")!;

let mock: ReturnType<typeof startMockLinear>;
let dir: string;
beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-evidence-"));
  mock.requests.length = 0;
  mock.tamper.length = 0;
});

const lin = (args: string[]) => runLin(mock, dir, args);
const ofOp = (op: string) => mock.requests.filter((r) => r.operation === op);
const view = async (...args: string[]) => {
  const r = await lin(["issue", "view", ...args, "--json"]);
  expect(r.exit, r.stderr).toBe(0);
  const d = JSON.parse(r.stdout);
  expect(validIssue(d), JSON.stringify(validIssue.errors)).toBe(true);
  return d;
};

/** A node with the given blockers (the issue each blocker is, with its state), the way Linear's answer carries them. */
const nodeWithBlockers = (blockers: { type?: string; state?: { type: string } | null }[], incomplete?: string[]): IssueNode =>
  ({
    identifier: "ENG-1",
    id: "i1",
    relations: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
    inverseRelations: {
      nodes: blockers.map((b, n) => ({ id: `r${n}`, type: "blocks", issue: { id: `b${n}`, identifier: `ENG-${10 + n}`, ...(b.state === undefined ? {} : { state: b.state }) } })),
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    ...(incomplete ? { incomplete } : {}),
  }) as unknown as IssueNode;

// ---------------------------------------------------------------------------------------------------------
describe("A. blocked: closed states, and evidence that is never read as 'not blocked'", () => {
  test("completed, canceled and duplicate are closed; anything else is open (unit)", () => {
    for (const t of ["completed", "canceled", "duplicate"]) expect(isOpen(t), t).toBe(false);
    for (const t of ["triage", "backlog", "unstarted", "started", "unknown", "someNewType", ""]) expect(isOpen(t), t).toBe(true);
  });

  test("a blocker whose state is missing, or of a type lin does not know, makes blocked true (unit)", () => {
    expect(blockedOf(nodeWithBlockers([{ state: { type: "completed" } }]))).toBe(false);
    expect(blockedOf(nodeWithBlockers([{ state: { type: "duplicate" } }]))).toBe(false); // provisional
    expect(blockedOf(nodeWithBlockers([{ state: null }]))).toBe(true);
    expect(blockedOf(nodeWithBlockers([{}]))).toBe(true);
    expect(blockedOf(nodeWithBlockers([{ state: { type: "someNewType" } }]))).toBe(true);
    // One closed blocker does not hide an unknown one.
    expect(blockedOf(nodeWithBlockers([{ state: { type: "completed" } }, { state: { type: "someNewType" } }]))).toBe(true);
    // Relations not read in full: null, even if every blocker read is closed.
    expect(blockedOf(nodeWithBlockers([{ state: { type: "completed" } }], ["relations"]))).toBeNull();
    expect(relationsOf(nodeWithBlockers([{ state: null }]))!.blockedBy[0]!.stateType).toBe("unknown");
    expect(pick(issueJson(nodeWithBlockers([{}])), ["blocked"])).toEqual({ blocked: true, relationsIncludeArchived: false });
  });

  test("end to end: a blocker with no state is stateType unknown and blocked is true", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 1);
    mock.tamper.push({ operation: "IssueView", edit: (d) => void (d.issue.inverseRelations.nodes[0].issue.state = null) });
    const d = await view(t);
    expect(d.relations.blockedBy.map((x: { stateType: string }) => x.stateType)).toEqual(["unknown"]);
    expect(d.blocked).toBe(true);
  });

  test("end to end: a blocker with a state type lin does not know makes blocked true", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 1);
    mock.tamper.push({ operation: "IssueView", edit: (d) => void (d.issue.inverseRelations.nodes[0].issue.state = { type: "someNewType" }) });
    const r = await lin(["issue", "view", t, "--json"]);
    const d = JSON.parse(r.stdout);
    expect(d.relations.blockedBy[0].stateType).toBe("someNewType");
    expect(d.blocked).toBe(true);
  });

  test("end to end: relations that Linear says are cut, with no cursor to read on, give blocked null (never false)", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    const [b] = mock.addBlockers(t, 1) as [string];
    mock.issue(b)!.stateId = "st-done"; // the only blocker read is closed
    mock.tamper.push({ operation: "IssueView", edit: (d) => void (d.issue.inverseRelations.pageInfo = { hasNextPage: true, endCursor: null }) });
    const d = await view(t);
    expect(d.incomplete).toEqual(["relations"]);
    expect(d.blocked).toBeNull();
  });

  test("duplicate-type states count as closed, for a blocker and for --state closed (provisional)", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    const [b] = mock.addBlockers(t, 1) as [string];
    mock.issue(b)!.stateId = "st-duplicate";
    expect((await view(t)).blocked).toBe(false);
    await lin(["issue", "list", "--state", "closed", "--json"]);
    expect(ofOp("IssueList").at(-1)!.variables.filter.state).toEqual({ type: { in: ["completed", "canceled", "duplicate"] } });
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("F. issue view --include-archived, and relationsIncludeArchived", () => {
  test("view --include-archived sends includeArchived on the request; the evidence says true", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    mock.addBlockers(t, 1);
    const d = await view(t, "--include-archived");
    expect(ofOp("IssueView").at(-1)!.variables.includeArchived).toBe(true);
    expect(d.blocked).toBe(true);
    expect(d.relationsIncludeArchived).toBe(true);
    expect(d.relations.blockedBy).toHaveLength(1);
  });

  test("without the flag: nothing about archived is sent, the evidence says false, and an archived issue's blockers may be missing", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    mock.addBlockers(t, 1);
    const d = await view(t);
    expect(ofOp("IssueView").at(-1)!.variables).not.toHaveProperty("includeArchived");
    expect(d.relationsIncludeArchived).toBe(false);
    // The fake hides an archived issue's relations unless asked: blocked reads false here, and the evidence is why a caller can tell.
    expect(d.blocked).toBe(false);
  });

  test("the follow-up pages ask for archived relations too, so the list is read in full", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    mock.addBlockers(t, 30);
    mock.requests.length = 0;
    const d = await view(t, "--include-archived");
    expect(d.relations.blockedBy).toHaveLength(30);
    expect(d).not.toHaveProperty("incomplete");
    const follow = ofOp("IssueCollections");
    expect(follow).toHaveLength(1);
    expect(follow[0]!.variables.includeArchived).toBe(true);
    // Without the flag, no follow-up carries it.
    mock.requests.length = 0;
    await view(t);
    expect(ofOp("IssueCollections").every((q) => !("includeArchived" in q.variables))).toBe(true);
  });

  test("the evidence is printed with --fields whenever relations or blocked is, and only then", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    const asked = async (fields: string, ...flags: string[]) => JSON.parse((await lin(["issue", "view", t, "--fields", fields, ...flags])).stdout);
    expect(await asked("identifier,blocked")).toEqual({ identifier: t, blocked: false, relationsIncludeArchived: false });
    expect(await asked("identifier,blocked", "--include-archived")).toEqual({ identifier: t, blocked: false, relationsIncludeArchived: true });
    expect(Object.keys(await asked("relations"))).toEqual(["relations", "relationsIncludeArchived"]);
    expect(await asked("identifier,title")).toEqual({ identifier: t, title: "Seeded" });
    expect(await asked("identifier,title", "--include-archived")).toEqual({ identifier: t, title: "Seeded" });
  });

  test("it comes with incomplete, and does not change blocked", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.addBlockers(t, 1);
    mock.tamper.push({ operation: "IssueView", edit: (d) => void (d.issue.inverseRelations.pageInfo = { hasNextPage: true, endCursor: null }) });
    const d = JSON.parse((await lin(["issue", "view", t, "--fields", "blocked"])).stdout);
    expect(d).toEqual({ blocked: null, relationsIncludeArchived: false, incomplete: ["relations"] });
  });

  test("issue list: with --include-archived the evidence is true; the default list keys are unchanged", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    mock.archive(t);
    mock.addBlockers(t, 1);
    const withFlag = JSON.parse((await lin(["issue", "list", "--include-archived", "--fields", "identifier,blocked", "--limit", "250"])).stdout);
    expect(validList(withFlag), JSON.stringify(validList.errors)).toBe(true);
    expect(withFlag.items.find((x: { identifier: string }) => x.identifier === t)).toEqual({ identifier: t, blocked: true, relationsIncludeArchived: true });
    const plain = JSON.parse((await lin(["issue", "list", "--fields", "identifier,blocked", "--limit", "250"])).stdout);
    expect(plain.items.every((x: { relationsIncludeArchived: boolean }) => x.relationsIncludeArchived === false)).toBe(true);
    // Relations are not in the default list set, so the key is not either, with or without the flag.
    for (const flags of [[], ["--include-archived"]]) {
      const d = JSON.parse((await lin(["issue", "list", "--json", ...flags])).stdout);
      for (const row of d.items) expect(row).not.toHaveProperty("relationsIncludeArchived");
    }
  });

  test("create, update and start say false when they print relations or blocked", async () => {
    const t = mock.seed("ENG", 1)[0]!;
    const c = JSON.parse((await lin(["issue", "create", "--team", "ENG", "--title", "E", "--fields", "identifier,blocked"])).stdout);
    expect(c).toEqual({ identifier: expect.any(String), blocked: false, relationsIncludeArchived: false });
    const u = JSON.parse((await lin(["issue", "update", t, "--priority", "low", "--fields", "identifier,relations"])).stdout);
    expect(u.items[0].relationsIncludeArchived).toBe(false);
    const s = JSON.parse((await lin(["issue", "start", t, "--fields", "identifier,blocked"])).stdout);
    expect(s).toEqual({ identifier: t, blocked: false, relationsIncludeArchived: false });
    // And they do not print it when they print neither.
    const plain = JSON.parse((await lin(["issue", "update", t, "--priority", "high", "--json"])).stdout);
    expect(plain.items[0]).not.toHaveProperty("relationsIncludeArchived");
  });

  test("the default issue view has the key, valid against the schema; text output is not changed by it", async () => {
    const d = await view("ENG-1");
    expect(Object.keys(d).slice(Object.keys(d).indexOf("relations"), Object.keys(d).indexOf("relations") + 3)).toEqual(["relations", "blocked", "relationsIncludeArchived"]);
    expect((await lin(["issue", "view", "ENG-1"])).stdout).not.toContain("relationsIncludeArchived");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("E. similar is only on request", () => {
  test("the schema lists five required relation lists and similar as optional", () => {
    const rel = JSON.parse(readFileSync(join(SCHEMAS, "issue.schema.json"), "utf8")).properties.relations;
    expect(rel.required).toEqual(["blocks", "blockedBy", "related", "duplicateOf", "duplicatedBy"]);
    expect(Object.keys(rel.properties)).toContain("similar");
    expect(rel.required).not.toContain("similar");
  });

  test("view and list: no similar key by default, no text line; --include-similar adds it and the output validates", async () => {
    const [a, b] = mock.seed("ENG", 2) as [string, string];
    mock.addRelation("similar", a, b);
    const plain = await view(a);
    expect(plain.relations).not.toHaveProperty("similar");
    expect((await lin(["issue", "view", a])).stdout).not.toMatch(/similar/);
    const on = await view(a, "--include-similar");
    expect(on.relations.similar.map((x: { identifier: string }) => x.identifier)).toEqual([b]);
    expect((await lin(["issue", "view", a, "--include-similar"])).stdout).toMatch(/similar: .*\(unstarted\)/);
    const list = JSON.parse((await lin(["issue", "list", "--include-similar", "--fields", "identifier,relations", "--limit", "250"])).stdout);
    expect(validList(list), JSON.stringify(validList.errors)).toBe(true);
    expect(list.items.find((x: { identifier: string }) => x.identifier === b).relations.similar.map((x: { identifier: string }) => x.identifier)).toEqual([a]);
  });

  test("--include-similar is a flag of issue view and issue list only", async () => {
    const r = await lin(["issue", "update", "ENG-1", "--include-similar", "--priority", "low", "--json"]);
    expect(r.exit).toBe(2);
  });
});
