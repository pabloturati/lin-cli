import { describe, expect, test } from "bun:test";
import { keychainDelete, keychainGet, keychainSet } from "../src/auth/keychain.ts";
import { identifierInBranch } from "../src/branch.ts";
import { calendarDate, issueRef, priorities, priority, since } from "../src/refs.ts";
import { resolveLabel, resolveName, resolveState } from "../src/resolve.ts";
import { redactArgv } from "../src/trace.ts";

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
