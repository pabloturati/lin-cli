import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "../scripts/gen-policy.ts";
import { classify } from "../src/api/policy.ts";
import { SAFE_MUTATIONS } from "../src/api/safe-mutations.gen.ts";
import { confirmDestructive } from "../src/commands/api.ts";
import { openIssueUrl } from "../src/commands/open.ts";
import { keychainDelete, keychainGet, keychainSet } from "../src/auth/keychain.ts";
import { issueRef, priority } from "../src/refs.ts";
import { resolveState } from "../src/resolve.ts";
import { redactArgv } from "../src/trace.ts";

describe("refs", () => {
  test("identifiers, UUIDs and URLs", () => {
    expect(issueRef("eng-12")).toBe("ENG-12");
    expect(issueRef("https://linear.app/acme/issue/ENG-7/some-title")).toBe("ENG-7");
    expect(issueRef("0F0E0D0C-0000-4000-8000-000000000001")).toBe("0f0e0d0c-0000-4000-8000-000000000001");
    expect(() => issueRef("12")).toThrow("not an issue reference");
  });
  test("priority names and numbers", () => {
    expect(priority("Urgent")).toBe(1);
    expect(priority("4")).toBe(4);
    expect(() => priority("9")).toThrow();
  });
});

describe("state resolution", () => {
  const states = [
    { id: "a", name: "In Progress", type: "started", position: 2 },
    { id: "b", name: "In Review", type: "started", position: 3 },
    { id: "c", name: "Done", type: "completed", position: 4 },
  ];
  test("exact name, type, unique prefix", () => {
    expect(resolveState(states, "done").id).toBe("c");
    expect(resolveState(states, "started").id).toBe("a");
    expect(resolveState(states, "in r").id).toBe("b");
  });
  test("ambiguous prefix is an error, never a guess", () => {
    expect(() => resolveState(states, "in")).toThrow("ambiguous");
  });
});

describe("trace redaction", () => {
  test("user text becomes a byte count", () => {
    expect(redactArgv(["issue", "create", "--title", "héllo", "--description=abc", "--team", "ENG"])).toEqual([
      "issue", "create", "--title", "<6 bytes>", "--description=<3 bytes>", "--team", "ENG",
    ]);
  });
});

describe("lin api policy", () => {
  test("root fields by real name, through aliases, inline and named fragments", () => {
    const c = classify(
      'mutation { a: commentCreate(input: {}) { success } ... on Mutation { b: issueDelete(id: "x") { success } } ...F } fragment F on Mutation { teamDelete(id: "t") { success } ...F }',
    );
    expect(c).toEqual({ kind: "mutation", name: undefined, fields: ["commentCreate", "issueDelete", "teamDelete"], destructive: ["issueDelete", "teamDelete"] });
  });
  test("queries, introspection and @skip", () => {
    expect(classify("{ __schema { queryType { name } } viewer { id } }")).toMatchObject({ kind: "query", destructive: [] });
    // @skip does not make a field safe: classify as if it runs.
    expect(classify('mutation { issueDelete(id: "x") @skip(if: true) { success } }').destructive).toEqual(["issueDelete"]);
  });
  test("unknown fragments, empty documents and unknown operation names are input errors", () => {
    expect(() => classify("{ ...Nope }")).toThrow("unknown fragment");
    expect(() => classify("fragment F on Query { viewer { id } }")).toThrow("no operation");
    expect(() => classify("query A { viewer { id } }", "B")).toThrow("no operation named B");
  });
  test("the allowlist fails closed", () => {
    expect(SAFE_MUTATIONS.has("issueCreate")).toBe(true);
    expect(SAFE_MUTATIONS.has("reactionCreate")).toBe(true);
    for (const f of ["issueDelete", "issueArchive", "webhookCreate", "organizationUpdate", "apiKeyCreate", "userSuspend", "teamMembershipCreate"]) {
      expect(SAFE_MUTATIONS.has(f)).toBe(false);
    }
  });
  test("the generated allowlist matches the pinned schema", () => {
    const root = join(import.meta.dir, "..");
    const sdl = readFileSync(join(root, "schema", "linear.graphql"), "utf8");
    expect(readFileSync(join(root, "src", "api", "safe-mutations.gen.ts"), "utf8")).toBe(render(sdl));
  });
  test("destructive confirmation: refused without a TTY, needs the exact word on one", async () => {
    const c = classify('mutation Wipe { issueDelete(id: "x") { success } }');
    const tty = (answer: string) => ({ isTTY: true, ask: async () => answer });
    await expect(confirmDestructive(c, { isTTY: false, ask: async () => "Wipe" })).rejects.toMatchObject({ code: "confirmation_required", exit: 4 });
    await expect(confirmDestructive(c, tty("wipe"))).rejects.toMatchObject({ code: "confirmation_required" });
    await expect(confirmDestructive(c, tty(" Wipe\n"))).resolves.toBeUndefined();
    const anon = classify('mutation { issueDelete(id: "x") { success } }');
    await expect(confirmDestructive(anon, tty("issueDelete"))).resolves.toBeUndefined();
  });
});

describe("lin open (fake launcher)", () => {
  const url = "https://linear.app/acme/issue/ENG-1";
  const fake = (works: (t: string) => boolean) => {
    const calls: string[] = [];
    return { calls, launch: (t: string) => (calls.push(t), works(t)) };
  };
  test("macOS: the desktop app first", () => {
    const f = fake(() => true);
    expect(openIssueUrl(url, { web: false, platform: "darwin" }, f.launch)).toBe("app");
    expect(f.calls).toEqual(["linear://linear.app/acme/issue/ENG-1"]);
  });
  test("falls back to the browser when the app can't open", () => {
    const f = fake((t) => t.startsWith("https:"));
    expect(openIssueUrl(url, { web: false, platform: "darwin" }, f.launch)).toBe("browser");
    expect(f.calls).toEqual(["linear://linear.app/acme/issue/ENG-1", url]);
  });
  test("--web and Linux go straight to the browser; total failure is null", () => {
    const f = fake(() => true);
    expect(openIssueUrl(url, { web: true, platform: "darwin" }, f.launch)).toBe("browser");
    expect(openIssueUrl(url, { web: false, platform: "linux" }, f.launch)).toBe("browser");
    expect(f.calls).toEqual([url, url]);
    expect(openIssueUrl(url, { web: false, platform: "darwin" }, () => false)).toBeNull();
  });
});

// Writes to the real login keychain, so it only runs when asked: LIN_TEST_KEYCHAIN=1 bun test
describe.skipIf(process.platform !== "darwin" || !process.env.LIN_TEST_KEYCHAIN)("keychain", () => {
  test("hostile values round-trip unchanged", () => {
    const account = "lin-test-roundtrip";
    for (const value of [`a'b"c\\d$e\`f`, "-leading-dash", "x".repeat(1200), "lin_api_ünicode✓"]) {
      keychainSet(account, value);
      expect(keychainGet(account)).toBe(value);
    }
    expect(keychainDelete(account)).toBe(true);
    expect(keychainGet(account)).toBeNull();
  });
});
