import { describe, expect, test } from "bun:test";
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
