import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keychainDelete, keychainGet, keychainSet, macKeychain, secretTool } from "../src/auth/keychain.ts";
import { parseScopes, sameSecret } from "../src/auth/oauth.ts";
import { addSecret, redact } from "../src/redact.ts";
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
    expect(argv).toContain("store --label=lin (dev.trackside.lin) service dev.trackside.lin account lin-test-linux");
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
