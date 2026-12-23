/**
 * docs/CONTRACT.md, the schemas under schemas/v2 and the source say the same thing: warning codes, exit codes,
 * error keys, the `--fields` vocabulary, and the JSON examples in the docs. No Linear is involved.
 */
import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "../src/errors.ts";
import { FIELDS, ID_FIELDS, OPT_IN } from "../src/fields.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const schema = (n: string) => JSON.parse(read(`schemas/v2/${n}.schema.json`));
const contract = read("docs/CONTRACT.md");

/** The text of one `## ` section of CONTRACT.md (or `### ` when the heading starts with `###`). */
function section(heading: string): string {
  const start = contract.indexOf(`\n${heading}`);
  expect(start, heading).toBeGreaterThan(-1);
  const rest = contract.slice(start + 1);
  const level = heading.match(/^#+/)![0];
  const next = rest.slice(heading.length).search(new RegExp(`\\n#{1,${level.length}} `));
  return next < 0 ? rest : rest.slice(0, heading.length + next);
}

const ajv = new Ajv2020({ strict: true });
for (const n of ["issue", "issue-list", "error", "warning", "team", "team-list", "version", "contract", "trace"]) ajv.addSchema(schema(n));
const validator = (n: string) => ajv.getSchema(schema(n).$id)!;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? (e.name === "gql" ? [] : sourceFiles(p)) : e.name.endsWith(".ts") ? [p] : [];
  });
}

describe("warning codes: §3 table, the schema and the source agree", () => {
  const table = [...section("## 3. stderr").matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]!);
  const known = (schema("warning").properties.warning.properties.code.description as string).replace(/^Known: /, "").replace(/\.$/, "").split(", ");
  /** Codes passed to a `warn(` call: string literals in its first argument (a ternary has two). */
  const inSource = new Set<string>();
  for (const f of sourceFiles(join(ROOT, "src"))) {
    for (const m of readFileSync(f, "utf8").matchAll(/\bwarn\(\s*([^,]+),/g)) for (const s of m[1]!.matchAll(/"([a-z][a-z0-9_]*)"/g)) inSource.add(s[1]!);
  }

  test("the table lists every code the source can warn with, and nothing else", () => {
    expect([...inSource].sort()).toEqual([...table].sort());
  });
  test("the schema's list of known codes is the same list", () => {
    expect([...known].sort()).toEqual([...table].sort());
  });
  test("every extra key in the table is a property of the warning schema", () => {
    const props = Object.keys(schema("warning").properties.warning.properties);
    const keys = [...section("## 3. stderr").matchAll(/^\| `[a-z_]+` \|[^|]*\| ([^|]*)\|/gm)].flatMap((m) => [...m[1]!.matchAll(/`([A-Za-z]+)`/g)].map((k) => k[1]!));
    expect(keys.length).toBeGreaterThan(5);
    for (const k of keys) expect(props, k).toContain(k);
  });
});

describe("exit codes: §4 table and src/errors.ts agree", () => {
  test("rows 0-8 are the values of EXIT", () => {
    const rows = [...section("## 4. Errors").matchAll(/^\| (\d) \|/gm)].map((m) => Number(m[1]));
    expect(rows).toEqual(Object.values(EXIT).sort());
    expect(schema("error").properties.error.properties.exit.enum).toEqual(rows.filter((n) => n > 0));
  });
});

describe("error keys: the ones §4 names are properties of the error schema", () => {
  test("every `key` in the 'Further keys may appear' sentence", () => {
    const text = section("## 4. Errors");
    const sentence = text.slice(text.indexOf("Further keys may appear"), text.indexOf("- `retryable`"));
    const keys = [...sentence.matchAll(/`([A-Za-z_]+)`/g)].map((m) => m[1]!).filter((k) => !["confirmation_required", "revoke_failed", "lin api", "false"].includes(k));
    expect(keys).toContain("destructiveArgs");
    const props = Object.keys(schema("error").properties.error.properties);
    for (const k of keys) expect(props, k).toContain(k);
  });
});

describe("the --fields vocabulary is in the issue schema", () => {
  const props = Object.keys(schema("issue").properties);
  test("every field name, every id field and every opt-in field", () => {
    for (const f of [...Object.keys(FIELDS), ...ID_FIELDS, ...OPT_IN]) expect(props, f).toContain(f);
  });
  test("every field §6 names (default sets and opt-in groups)", () => {
    const text = section("## 6. Issue objects");
    const sets = [...text.matchAll(/^- `issue [^`]*`: (?:the list set plus )?`([^`]+)`/gm)].flatMap((m) => m[1]!.split(" "));
    const opt = text.slice(text.indexOf("**Opt-in fields**"), text.indexOf("Ids are Linear's UUIDs"));
    const optIn = [...opt.matchAll(/`([A-Za-z ]+)`/g)].flatMap((m) => m[1]!.split(" ")).filter((f) => f && f !== "ids" && !f.startsWith("fields"));
    expect(sets.length).toBeGreaterThan(20);
    expect(optIn.length).toBeGreaterThan(20);
    for (const f of [...sets, ...optIn]) expect(props, f).toContain(f);
  });
  test("§6 and the schema say a blocker with no state, or an unknown type, is open", () => {
    expect(contract).toContain("counts as open");
    const d: string = schema("issue").properties.blocked.description;
    expect(d).toContain("unknown");
    expect(d).toContain("counts as open");
  });
});

describe("JSON in the docs parses, and validates where a schema exists", () => {
  test("§4: the error example is an error line", () => {
    const block = section("## 4. Errors").match(/```json\n([\s\S]*?)```/)![1]!;
    const v = validator("error");
    expect(v(JSON.parse(block)), JSON.stringify(v.errors)).toBe(true);
  });
  test("§6: the relations example is a relations object", () => {
    const block = section("## 6. Issue objects").match(/```json\n([\s\S]*?)```/)![1]!;
    const v = validator("issue");
    const issue = JSON.parse(`{${block}}`);
    expect(v(issue), JSON.stringify(v.errors)).toBe(true);
  });
  test("§1 and §2: the one-line shapes written as JSON are JSON once the placeholders are filled", () => {
    const version = JSON.parse('{"version": "0.3.0", "contract": 2, "gitSha": "abc", "buildTime": null}');
    expect(validator("version")(version)).toBe(true);
    expect(contract).toContain('`{"version": "0.3.0", "contract": 2, "gitSha": "…", "buildTime": "…" \\| null}`');
    expect(validator("issue-list")({ items: [], pageInfo: { hasNextPage: false, endCursor: null } })).toBe(true);
  });
  test("every ```json fence in CONTRACT.md and USAGE.md is valid JSON or a fragment that is", () => {
    for (const doc of [contract, read("docs/USAGE.md")]) {
      for (const m of doc.matchAll(/```json\n([\s\S]*?)```/g)) {
        const text = m[1]!.trim();
        const ok = (t: string) => {
          try {
            JSON.parse(t);
            return true;
          } catch {
            return false;
          }
        };
        expect(ok(text) || ok(`{${text}}`), text.slice(0, 60)).toBe(true);
      }
    }
  });
});
