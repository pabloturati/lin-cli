import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "../scripts/gen-policy.ts";
import { classify } from "../src/api/policy.ts";
import { SAFE_MUTATIONS } from "../src/api/safe-mutations.gen.ts";
import { keychainDelete, keychainGet, keychainSet, macKeychain, secretTool } from "../src/auth/keychain.ts";
import { parseScopes, sameSecret } from "../src/auth/oauth.ts";
import { identifierInBranch } from "../src/branch.ts";
import { confirmDestructive } from "../src/commands/api.ts";
import { openIssueUrl } from "../src/commands/open.ts";
import { addSecret, redact } from "../src/redact.ts";
import { calendarDate, issueRef, priorities, priority, since } from "../src/refs.ts";
import { resolveLabel, resolveName, resolveState } from "../src/resolve.ts";
import { redactArgv } from "../src/trace.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

describe("name resolution", () => {
  const items = [
    { id: "00000000-0000-4000-8000-000000000001", name: "Mobile App" },
    { id: "00000000-0000-4000-8000-000000000002", name: "Mobile Web" },
    { id: "00000000-0000-4000-8000-000000000003", name: "Backend" },
  ];
  test("exact, then unique prefix, case-insensitive; a UUID matches an id", () => {
    expect(resolveName(items, "mobile web", "project").name).toBe("Mobile Web");
    expect(resolveName(items, "BACK", "project").name).toBe("Backend");
    expect(resolveName(items, "00000000-0000-4000-8000-000000000001", "project").name).toBe("Mobile App");
  });
  test("ambiguous and unknown are exit 2 with candidates", () => {
    let err: unknown;
    try {
      resolveName(items, "mob", "project");
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ code: "ambiguous", exit: 2, extra: { candidates: ["Mobile App", "Mobile Web"] } });
    expect(() => resolveName(items, "zzz", "project")).toThrow("unknown project: zzz");
  });
  test("labels: groups are not assignable, Group/Child disambiguates", () => {
    const labels = [
      { id: "g1", name: "Size", isGroup: true, parent: null },
      { id: "s", name: "Small", isGroup: false, parent: { name: "Size" } },
      { id: "g2", name: "Effort", isGroup: true, parent: null },
      { id: "e", name: "Small", isGroup: false, parent: { name: "Effort" } },
      { id: "b", name: "Bug", isGroup: false, parent: null },
    ];
    expect(resolveLabel(labels, "bug").id).toBe("b");
    expect(resolveLabel(labels, "effort/small").id).toBe("e");
    expect(() => resolveLabel(labels, "small")).toThrow("ambiguous label");
    expect(() => resolveLabel(labels, "Size")).toThrow("Size is a label group");
  });
});

describe("branch names and dates", () => {
  test("identifier inside a branch name, for known team keys only", () => {
    expect(identifierInBranch("pablo/myp-13-lin-test", ["MYP"])).toBe("MYP-13");
    expect(identifierInBranch("feature/ENG-7", ["OPS", "ENG"])).toBe("ENG-7");
    expect(identifierInBranch("feature/xeng-7", ["ENG"])).toBeUndefined();
    expect(identifierInBranch("main", ["ENG"])).toBeUndefined();
  });
  test("relative times and calendar dates", () => {
    expect(since("7d", "--x")).toBe("-P7D");
    expect(since("2w", "--x")).toBe("-P2W");
    expect(since("12h", "--x")).toBe("-PT12H");
    expect(since("2026-12-01", "--x")).toBe("2026-12-01");
    expect(() => since("yesterday", "--x")).toThrow();
    expect(calendarDate("2027-01-05", "--due")).toBe("2027-01-05");
    expect(calendarDate("today", "--due")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(() => calendarDate("2027-13-45", "--due")).toThrow();
    expect(priorities("urgent, high,2")).toEqual([1, 2]);
  });
});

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

describe("redaction", () => {
  test("registered secrets and key patterns never survive", () => {
    addSecret("mock_refresh_abcdef123456");
    expect(redact("token=mock_refresh_abcdef123456 key lin_api_ABCDEFGH1234")).toBe("token=[redacted] key [redacted]");
    expect(redactArgv(["auth", "login", "--complete", "http://127.0.0.1/callback?code=abc"])).toEqual([
      "auth", "login", "--complete", "<34 bytes>",
    ]);
  });
});

describe("oauth helpers", () => {
  test("scopes: default, override, read always on, admin refused", () => {
    expect(parseScopes(undefined)).toEqual(["read", "issues:create", "comments:create"]);
    expect(parseScopes("write")).toEqual(["read", "write"]);
    expect(() => parseScopes("read,admin")).toThrow("admin");
    expect(() => parseScopes("read,bogus")).toThrow("unknown scope");
  });
  test("state comparison", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abc", "abd")).toBe(false);
    expect(sameSecret("abc", "abcd")).toBe(false);
  });
});

// A fake secret-tool on disk: records argv and stdin, stores values in files.
describe("Linux keychain through secret-tool", () => {
  const dir = mkdtempSync(join(tmpdir(), "lin-st-"));
  const script = (name: string, body: string) => {
    const p = join(dir, name);
    writeFileSync(p, `#!/bin/sh\n${body}\n`);
    chmodSync(p, 0o755);
    return p;
  };
  const fake = script(
    "secret-tool",
    [
      'cmd="$1"; for a; do last="$a"; done',
      `echo "$*" >> "${dir}/argv.log"`,
      'case "$cmd" in',
      `  store) cat > "${dir}/stdin.last"; cp "${dir}/stdin.last" "${dir}/$last.val" ;;`,
      `  lookup) [ -f "${dir}/$last.val" ] || exit 1; cat "${dir}/$last.val" ;;`,
      `  clear) rm -f "${dir}/$last.val" ;;`,
      "esac",
    ].join("\n"),
  );

  test("the secret goes on stdin with no trailing newline, never in argv, and round-trips", () => {
    const st = secretTool(fake);
    const value = JSON.stringify({ access_token: "tok\n'\"x" });
    st.set("lin-test-linux", value);
    const stdin = readFileSync(join(dir, "stdin.last"), "utf8");
    expect(stdin.endsWith("\n")).toBe(false);
    expect(stdin.startsWith("v1:")).toBe(true);
    const argv = readFileSync(join(dir, "argv.log"), "utf8");
    expect(argv).toContain("store --label=lin (io.github.pabloturati.lin) service io.github.pabloturati.lin account lin-test-linux");
    expect(argv).not.toContain(stdin);
    expect(argv).not.toContain("tok");
    expect(st.get("lin-test-linux")).toBe(value);
    expect(st.delete("lin-test-linux")).toBe(true);
    expect(st.get("lin-test-linux")).toBeNull();
  });

  test("no secret-tool, or no Secret Service: exit 4 keychain_unavailable, no fallback", () => {
    const missing = secretTool(join(dir, "missing"));
    expect(() => missing.get("x")).toThrow(expect.objectContaining({ code: "keychain_unavailable", exit: 4 }));
    const broken = secretTool(script("broken", 'echo "Cannot autolaunch D-Bus without X11" >&2; exit 1'));
    expect(() => broken.get("x")).toThrow(expect.objectContaining({ code: "keychain_unavailable" }));
    expect(() => broken.set("x", "y")).toThrow(expect.objectContaining({ exit: 4 }));
  });
});

describe("lin api policy", () => {
  test("root fields by real name, through aliases, inline and named fragments", () => {
    const c = classify(
      'mutation { a: commentCreate(input: {}) { success } ... on Mutation { b: issueDelete(id: "x") { success } } ...F } fragment F on Mutation { teamDelete(id: "t") { success } ...F }',
    );
    expect(c).toEqual({
      kind: "mutation",
      name: undefined,
      fields: ["commentCreate", "issueDelete", "teamDelete"],
      destructive: ["issueDelete", "teamDelete"],
      destructiveArgs: [],
      sensitive: [],
    });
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
    for (const f of ["issueDelete", "issueArchive", "webhookCreate", "organizationUpdate", "apiKeyCreate", "userSuspend", "teamMembershipCreate", "teamUpdate", "issueBatchUpdate"]) {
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

  test("an OAuth blob of realistic size round-trips (throwaway account)", () => {
    const account = "lin-test-oauth-blob";
    const blob = JSON.stringify({
      v: 1,
      type: "oauth",
      org_id: crypto.randomUUID(),
      user_id: crypto.randomUUID(),
      access_token: "lin_oauth_" + "a".repeat(64),
      refresh_token: "lin_refresh_" + "b".repeat(64),
      expires_at: new Date().toISOString(),
      issued_at: new Date().toISOString(),
      client_id: "c".repeat(32),
      scopes: ["read", "issues:create", "comments:create"],
    });
    macKeychain.set(account, blob);
    expect(macKeychain.get(account)).toBe(blob);
    expect(macKeychain.delete(account)).toBe(true);
  });
});

describe("test setup", () => {
  test("every test file sets the default timeout itself; bun 1.4.5 does not carry it from a preload to later files", () => {
    const files = readdirSync(import.meta.dir).filter((f) => f.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(20);
    // The call must come before the first test, hook or suite: a test registered earlier keeps bun's 5 s default.
    const missing = files.filter((f) => {
      const src = readFileSync(join(import.meta.dir, f), "utf8");
      const call = src.search(/^useDefaultTimeout\([A-Z_]*\);$/m);
      const first = src.search(/^\s*(describe|test|it|beforeAll|beforeEach|afterAll|afterEach)(\.\w+)*\(/m);
      return call < 0 || (first >= 0 && first < call);
    });
    expect(missing).toEqual([]);
  });
});
