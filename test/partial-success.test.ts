/**
 * Exit 8 (docs/CONTRACT.md §4.1) is the same on every path that can half-land: `issue update` with one ref
 * plus relations, `issue update` with several refs, `issue create` with relations and `issue start
 * --checkout`. stdout holds the command's normal document with only what landed; the error's `results` has
 * one `{step, status}` per step; nothing is said to be undone. Against the fake Linear: these are facts
 * about lin, not about Linear.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Composer, runComposed, type StepResult } from "../src/api/compose.ts";
import { failure } from "../src/commands/issue.ts";
import type { LinearClient } from "../src/api/client.ts";
import { errorOf, runLin } from "./lin-run.ts";
import { startMockLinear } from "./mock-linear.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

let mock: ReturnType<typeof startMockLinear>;
let dir: string;
beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-partial-"));
  mock.requests.length = 0;
  mock.softFail.clear();
  mock.relationSoftFail.clear();
});

const lin = (args: string[], cwd?: string) => runLin(mock, dir, args, { cwd });
const ajv = new Ajv2020({ strict: true });
const schema = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "..", "schemas", "v2", `${name}.schema.json`), "utf8"));
const validIssue = ajv.compile(schema("issue"));
// compile() above registered the issue schema, which the list schema refers to.
const validList = ajv.compile(schema("issue-list"));
const validError = ajv.compile(schema("error"));

/** Every exit 8: the error is the last stderr line, retryable false, and each result has step and status. */
function expectPartial(stderr: string) {
  const line = JSON.parse(stderr.trim().split("\n").at(-1)!);
  expect(validError(line), JSON.stringify(validError.errors)).toBe(true);
  const e = line.error;
  expect(e).toMatchObject({ code: "partial_failure", exit: 8, retryable: false });
  expect(e.hint).toContain("nothing is undone");
  for (const r of e.results) {
    expect(typeof r.step).toBe("string");
    expect(["ok", "failed", "not_applied", "unknown"]).toContain(r.status);
  }
  return e;
}

describe("exit 8 is one shape on every path", () => {
  test("issue update, one ref, a field and a relation; the relation is refused", async () => {
    const [a, b] = mock.seed("ENG", 2) as [string, string];
    mock.relationSoftFail.add(mock.issue(b)!.id);
    const r = await lin(["issue", "update", a, "--priority", "low", "--blocks", b, "--json"]);
    expect(r.exit).toBe(8);
    const doc = JSON.parse(r.stdout);
    expect(validList(doc), JSON.stringify(validList.errors)).toBe(true);
    // The update landed and is printed; the refused relation is not in relationsCreated.
    expect(doc.items.map((x: { identifier: string }) => x.identifier)).toEqual([a]);
    expect(doc.relationsCreated).toEqual([]);
    const e = expectPartial(r.stderr);
    expect(e.results).toEqual([
      { step: "issue_update", issue: a, status: "ok" },
      { step: "relation_create", type: "blocks", issue: a, relatedIssue: b, status: "failed", error: "Linear did not accept the change" },
    ]);
  });

  test("issue update, relations only, one of two refused: relationsCreated holds the one that landed", async () => {
    const [a, b, c] = mock.seed("ENG", 3) as [string, string, string];
    mock.relationSoftFail.add(mock.issue(c)!.id);
    const r = await lin(["issue", "update", a, "--related-to", b, "--blocked-by", c, "--json"]);
    expect(r.exit).toBe(8);
    const doc = JSON.parse(r.stdout);
    expect(doc.items).toEqual([]);
    expect(doc.relationsCreated).toEqual([
      { id: expect.any(String), type: "related", issue: { id: mock.issue(a)!.id, identifier: a }, relatedIssue: { id: mock.issue(b)!.id, identifier: b } },
    ]);
    const e = expectPartial(r.stderr);
    // In request order (--blocks, --blocked-by, --related-to). --blocked-by C is "C blocks A": the pair as sent.
    expect(e.results.map((x: { step: string; status: string; issue: string }) => [x.step, x.status, x.issue])).toEqual([
      ["relation_create", "failed", c],
      ["relation_create", "ok", a],
    ]);
  });

  test("issue update, several refs: the batch shape carries step too", async () => {
    mock.softFail.add(mock.issue("OPS-4")!.id);
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--priority", "urgent", "--json"]);
    expect(r.exit).toBe(8);
    expect(JSON.parse(r.stdout).items.map((x: { identifier: string }) => x.identifier)).toEqual(["ENG-1"]);
    expect(expectPartial(r.stderr).results).toEqual([
      { step: "batch_update", team: "ENG", issues: ["ENG-1"], status: "ok" },
      { step: "batch_update", team: "OPS", issues: ["OPS-4"], status: "failed", error: "Linear did not accept the change" },
    ]);
  });

  test("issue update, several refs, nothing landed: stdout is empty and the exit is not 8", async () => {
    mock.softFail.add(mock.issue("ENG-1")!.id);
    mock.softFail.add(mock.issue("OPS-4")!.id);
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--priority", "urgent", "--json"]);
    expect(r.exit).toBe(6);
    expect(r.stdout).toBe("");
    expect(errorOf(r.stderr)).toMatchObject({ hint: "nothing was applied" });
  });

  test("issue create with a refused relation: the created issue is printed, the error says the create stays", async () => {
    const [b] = mock.seed("ENG", 1) as [string];
    mock.relationSoftFail.add(mock.issue(b)!.id);
    const r = await lin(["issue", "create", "--team", "ENG", "--title", "half", "--blocks", b, "--json"]);
    expect(r.exit).toBe(8);
    const doc = JSON.parse(r.stdout);
    expect(validIssue(doc), JSON.stringify(validIssue.errors)).toBe(true);
    expect(doc.title).toBe("half");
    expect(doc.relationsCreated).toEqual([]);
    const e = expectPartial(r.stderr);
    expect(e.results[0]).toEqual({ step: "issue_create", issue: doc.id, status: "ok" });
    expect(e.results[1]).toMatchObject({ step: "relation_create", relatedIssue: b, status: "failed" });
  });

  test("text mode prints what landed too, then the error", async () => {
    const [a, b] = mock.seed("ENG", 2) as [string, string];
    mock.relationSoftFail.add(mock.issue(b)!.id);
    const r = await lin(["issue", "update", a, "--priority", "low", "--blocks", b]);
    expect(r.exit).toBe(8);
    expect(r.stdout).toContain(a);
    expect(r.stdout).not.toContain("relation:");
  });

  test("issue start --checkout: the start landed, the checkout failed; the issue is printed without checkout", async () => {
    const repo = join(dir, "repo");
    mkdirSync(repo);
    const git = (...a: string[]) =>
      Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], {
        cwd: repo,
        env: { PATH: process.env.PATH!, HOME: dir, GIT_CONFIG_NOSYSTEM: "1" },
      });
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "init");
    // A branch named "test" makes "test/eng-1" impossible to create (a ref cannot be both).
    git("branch", "test");
    const r = await lin(["issue", "start", "ENG-1", "--checkout", "--json"], repo);
    expect(r.exit).toBe(8);
    const doc = JSON.parse(r.stdout);
    expect(validIssue(doc), JSON.stringify(validIssue.errors)).toBe(true);
    expect(doc).toMatchObject({ identifier: "ENG-1", stateType: "started" });
    expect(doc.checkout).toBeUndefined();
    const e = expectPartial(r.stderr);
    expect(e.message).toContain("stays applied");
    expect(e.results).toEqual([
      { step: "start", issue: "ENG-1", status: "ok" },
      { step: "checkout", branch: "test/eng-1", status: "failed", error: expect.any(String), error_code: "git_failed" },
    ]);
    // The issue really is started on the (fake) server: nothing was rolled back.
    expect(mock.issue("ENG-1")!.stateId).toBe("st-progress");
  });
});

describe("runComposed: an answer with no payload and no error for a step is unknown, not failed", () => {
  test("unknown", async () => {
    const c = new Composer("X");
    c.relation("r0", { id: crypto.randomUUID(), type: "blocks" as never, issueId: "ENG-1", relatedIssueId: "ENG-2" });
    c.relation("r1", { id: crypto.randomUUID(), type: "blocks" as never, issueId: "ENG-1", relatedIssueId: "ENG-3" });
    const client = { requestPartial: async () => ({ data: { r0: { success: true } }, errors: [] }) } as unknown as LinearClient;
    const { results } = await runComposed(client, c, {});
    expect(results.map((r) => r.status)).toEqual(["ok", "unknown"]);
  });
});

describe("unknown outcomes are never reported as nothing applied", () => {
  const step = (status: StepResult["status"], extra: Partial<StepResult> = {}): StepResult => ({ alias: "r0", kind: "relation", status, ...extra });

  test("one failed, one unknown, nothing landed: exit 7 network, not retryable, not 'nothing was applied'", () => {
    const e = failure([step("failed", { error: "Linear did not accept the change", exit: 6 }), step("unknown")], []);
    expect(e.exit).toBe(7);
    expect(e.code).toBe("network");
    expect(e.retryable).toBe(false);
    expect(e.hint).not.toContain("nothing was applied");
    expect(e.message).toContain("unknown outcome");
  });

  test("one landed, one unknown: exit 8 and the hint says to read the issue first", () => {
    const e = failure([step("ok"), step("unknown")], []);
    expect(e.exit).toBe(8);
    expect(e.retryable).toBe(false);
    expect(e.hint).toContain("read the issue");
  });

  test("only failures: the failing step's own error, nothing was applied", () => {
    const e = failure([step("failed", { error: "bad", error_code: "invalid_input", exit: 6 }), step("not_applied")], []);
    expect([e.exit, e.code, e.hint]).toEqual([6, "invalid_input", "nothing was applied"]);
  });

  test("runComposed: an error nested under a payload that says success is ok (the write landed)", async () => {
    const c = new Composer("X");
    c.relation("r0", { id: crypto.randomUUID(), type: "blocks" as never, issueId: "ENG-1", relatedIssueId: "ENG-2" });
    c.relation("r1", { id: crypto.randomUUID(), type: "blocks" as never, issueId: "ENG-1", relatedIssueId: "ENG-3" });
    const client = {
      requestPartial: async () => ({
        data: { r0: { success: true, issueRelation: null }, r1: null },
        errors: [
          { message: "nested read failed", path: ["r0", "issueRelation"] },
          { message: "Entity not found", path: ["r1"] },
        ],
      }),
      graphqlError: () => ({ message: "Entity not found", code: "not_found", exit: 3 }),
    } as unknown as LinearClient;
    const { results } = await runComposed(client, c, {});
    expect(results.map((r) => r.status)).toEqual(["ok", "failed"]);
  });
});
