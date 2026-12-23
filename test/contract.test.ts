import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMANDS } from "../src/cli.ts";
import { EXIT, LinError } from "../src/errors.ts";
import { FIELDS } from "../src/fields.ts";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
const MAIN = join(ROOT, "src", "main.ts");
const ajv = new Ajv2020({ strict: true });
const load = (name: string) => JSON.parse(readFileSync(join(ROOT, "schemas", "v2", name), "utf8"));
const validator = (name: string) => ajv.compile(load(name));

let mock: ReturnType<typeof startMockLinear>;
let dir: string;
beforeAll(() => {
  mock = startMockLinear();
  dir = mkdtempSync(join(tmpdir(), "lin-contract-"));
});
afterAll(() => mock.stop());

async function lin(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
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

describe("help", () => {
  for (const c of COMMANDS) {
    test(`lin ${c.path.join(" ")} --help: at most 40 lines, Examples first`, async () => {
      const r = await lin([...c.path, "--help"]);
      expect(r.exit).toBe(0);
      const lines = r.stdout.replace(/\n$/, "").split("\n");
      expect(lines.length).toBeLessThanOrEqual(40);
      expect(lines[0]).toStartWith(`lin ${c.path.join(" ")}`);
      const first = lines.slice(1).find((l) => l.trim() !== "");
      expect(first).toStartWith("Examples");
    });
  }
});

describe("commands.json", () => {
  test("is up to date with the COMMANDS registry", async () => {
    const proc = Bun.spawn([process.execPath, join(ROOT, "scripts", "gen-contract.ts"), "--check"], { stdout: "pipe", stderr: "pipe", ...SPAWN_LIMITS });
    expect(await proc.exited).toBe(0);
  });
  test("ids are unique and every command has a path", () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of COMMANDS) expect(c.path.length).toBeGreaterThan(0);
  });
});

describe("schemas", () => {
  test("version --json", async () => {
    const r = await lin(["--version", "--json"]);
    const validate = validator("version.schema.json");
    const v = JSON.parse(r.stdout);
    expect(validate(v), JSON.stringify(validate.errors)).toBe(true);
    expect(v.contract).toBe(2);
  });

  test("trace records from success, usage error and help runs", async () => {
    const file = join(dir, "trace.ndjson");
    await lin(["issue", "list", "--assignee", "me", "--json"], { LIN_TRACE_FILE: file });
    await lin(["issue", "view"], { LIN_TRACE_FILE: file });
    await lin(["issue", "create", "--title", "secret text", "--help"], { LIN_TRACE_FILE: file });
    await lin(["nonsense"], { LIN_TRACE_FILE: file });
    const records = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(records.length).toBe(4);
    const validate = validator("trace.schema.json");
    for (const r of records) {
      expect(validate(r), JSON.stringify(validate.errors)).toBe(true);
    }
    expect(records[1].error_code).toBe("usage");
  });

  test("error envelope: sample and a real --json failure", async () => {
    const validate = validator("error.schema.json");
    const sample = new LinError("unknown_field", EXIT.usage, "unknown field: x", "valid: a, b", { candidates: ["a", "b"] });
    expect(validate(JSON.parse(JSON.stringify(sample.toJSON()))), JSON.stringify(validate.errors)).toBe(true);
    const noHint = new LinError("network", EXIT.network, "boom");
    expect(validate(JSON.parse(JSON.stringify(noHint.toJSON())))).toBe(true);
    expect(validate({ error: { code: "Bad Code", exit: 99, message: "x", retryable: false } })).toBe(false);

    const r = await lin(["issue", "view", "--json"]);
    expect(r.exit).toBe(2);
    expect(validate(JSON.parse(r.stderr.trim().split("\n").pop()!)), r.stderr).toBe(true);
  });

  test("issue objects from the fake server validate; vocabulary matches fields.ts", async () => {
    const schema = load("issue.schema.json");
    // The vocabulary of --fields, plus the keys a command adds on its own (comments, incomplete, checkout, relationsCreated, relationsIncludeArchived).
    expect(Object.keys(schema.properties).sort()).toEqual([...Object.keys(FIELDS), "checkout", "comments", "incomplete", "relationsCreated", "relationsIncludeArchived"].sort());
    const validate = ajv.compile(schema);
    const validateList = ajv.compile(load("issue-list.schema.json"));
    const r = await lin(["issue", "list", "--assignee", "me", "--json"]);
    const list = JSON.parse(r.stdout);
    expect(validateList(list), JSON.stringify(validateList.errors)).toBe(true);
    expect(list.items.length).toBeGreaterThan(0);
    for (const row of list.items) expect(validate(row), JSON.stringify(validate.errors)).toBe(true);
    const v = await lin(["issue", "view", "ENG-2", "--json", "--comments", "--fields", "identifier,state,labels,relations,description,comments"]);
    expect(validate(JSON.parse(v.stdout)), JSON.stringify(validate.errors) + v.stdout + v.stderr).toBe(true);
  });
});

describe("ci", () => {
  test("workflow YAML parses and has the expected jobs", () => {
    const wf = (Bun as unknown as { YAML: { parse(s: string): any } }).YAML.parse(readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8"));
    expect(Object.keys(wf.jobs).sort()).toEqual(["macos", "test"]);
    expect(JSON.stringify(wf.jobs.macos)).toContain("LIN_TEST_KEYCHAIN=1");
  });
});
