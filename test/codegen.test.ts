/**
 * The GraphQL documents are checked against the pinned schema here as well as by `npm run codegen`:
 * - every generated document validates (catches a hand-edited src/gql or a schema update);
 * - every graphql(`...`) source in src/ has a generated entry (catches "forgot to run codegen");
 * - the documents composed at run time (aliased batches and relations) validate too.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSchema, parse, print, validate, type GraphQLSchema } from "graphql";
import { Composer } from "../src/api/compose.ts";
import { INCLUDE_VARS, ISSUE_FIELDS, SEARCH_FIELDS } from "../src/api/queries.ts";
import * as generated from "../src/gql/graphql.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
let schema: GraphQLSchema | undefined;
const getSchema = () => (schema ??= buildSchema(readFileSync(join(ROOT, "schema", "linear.graphql"), "utf8")));

function errorsOf(text: string): string[] {
  return validate(getSchema(), parse(text)).map((e) => e.message);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "gql" ? [] : sourceFiles(p);
    return e.name.endsWith(".ts") ? [p] : [];
  });
}

describe("codegen", () => {
  test("every generated operation validates against schema/linear.graphql", () => {
    const docs = Object.entries(generated).filter(([k]) => k.endsWith("Document"));
    expect(docs.length).toBeGreaterThan(15);
    for (const [name, doc] of docs) {
      expect({ name, errors: errorsOf(String(doc)) }).toEqual({ name, errors: [] });
    }
  });

  test("generated output is up to date with every graphql(`...`) in src/", () => {
    const gql = readFileSync(join(ROOT, "src", "gql", "gql.ts"), "utf8");
    const keys = new Set([...gql.matchAll(/^ {4}("(?:[^"\\]|\\.)*"): typeof types\./gm)].map((m) => JSON.parse(m[1]!) as string));
    const sources = sourceFiles(join(ROOT, "src")).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/\bgraphql\(`(\s*(?:query|mutation|fragment)\b[^`]*)`\)/g)].map((m) => ({ file: f, text: m[1]! })),
    );
    expect(sources.length).toBeGreaterThan(15);
    const stale = sources.filter((s) => !keys.has(s.text)).map((s) => `${s.file}: ${s.text.trim().split("\n")[0]}`);
    expect(stale).toEqual([]); // run: npm run codegen
  });

  test("Issue and IssueSearchResult fragments select the same fields", () => {
    const body = (d: unknown) => print(parse(String(d))).replace(/^fragment \w+ on \w+ /, "");
    expect(body(SEARCH_FIELDS)).toBe(body(ISSUE_FIELDS));
  });

  test("INCLUDE_VARS lists exactly the fragment's include variables", () => {
    // `$includeArchived` is the one other variable: it goes to the relation connections (not an @include switch).
    const used = [...String(ISSUE_FIELDS).matchAll(/\$(\w+)/g)].map((m) => m[1]).filter((v) => v !== "includeArchived");
    expect([...new Set(used)].sort()).toEqual([...INCLUDE_VARS].sort());
  });

  test("composed mutations validate", () => {
    const batch = new Composer("IssueBatchUpdate");
    batch.batch("g0", ["a"], { stateId: "s" });
    batch.batch("g1", ["b"], { stateId: "t" });
    const create = new Composer("IssueCreateWithRelations");
    create.create("issue", { teamId: "t", title: "x" });
    create.relation("r0", { type: "blocks", issueId: "a", relatedIssueId: "b" });
    const update = new Composer("IssueUpdateWithRelations");
    update.update("issue", "ENG-1", { priority: 1 });
    update.relation("r0", { type: "related", issueId: "a", relatedIssueId: "b" });
    const relationsOnly = new Composer("IssueUpdateWithRelations");
    relationsOnly.relation("r0", { type: "blocks", issueId: "a", relatedIssueId: "b" });
    for (const c of [batch, create, update, relationsOnly]) {
      const { query } = c.build({ withRelations: true });
      expect(errorsOf(query)).toEqual([]);
    }
  });
});
