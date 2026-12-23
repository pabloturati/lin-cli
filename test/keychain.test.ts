// Security review v1, M4: the macOS keychain write keeps the secret out of argv (`security -i` on stdin).
// A fake `security` on disk records argv and stdin; the real tool is exercised by LIN_TEST_KEYCHAIN=1 (units.test.ts).
import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_SECURITY_LINE, macKeychainAt } from "../src/auth/keychain.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const dir = mkdtempSync(join(tmpdir(), "lin-sec-"));
const fake = join(dir, "security");
writeFileSync(
  fake,
  [
    "#!/bin/sh",
    `echo "$*" >> "${dir}/argv.log"`,
    'if [ "$1" = "-i" ]; then',
    `  cat > "${dir}/stdin.last"`,
    `  set -- $(cat "${dir}/stdin.last")`,
    '  while [ $# -gt 0 ]; do case "$1" in -a) acct="$2"; shift 2;; -w) val="$2"; shift 2;; *) shift;; esac; done',
    `  printf '%s' "$val" > "${dir}/$acct.val"; exit 0`,
    "fi",
    'if [ "$1" = "find-generic-password" ]; then',
    '  while [ $# -gt 0 ]; do case "$1" in -a) acct="$2"; shift 2;; *) shift;; esac; done',
    `  [ -f "${dir}/$acct.val" ] || exit 44; cat "${dir}/$acct.val"; echo; exit 0`,
    "fi",
    "exit 1",
  ].join("\n"),
);
chmodSync(fake, 0o755);
const kc = macKeychainAt(fake);
const argvLog = () => (existsSync(join(dir, "argv.log")) ? readFileSync(join(dir, "argv.log"), "utf8") : "");

describe("macOS keychain writes (fake security)", () => {
  test("the secret goes on stdin; argv is just -i; the value round-trips", () => {
    const secret = JSON.stringify({ access_token: "tok_SECRET_123", quote: `a"b\\n' -A -l x`, u: "é✓" });
    kc.set("lin-test-m4", secret);
    expect(argvLog().trim().split("\n").at(-1)).toBe("-i");
    expect(argvLog()).not.toContain("tok_SECRET_123");
    expect(argvLog()).not.toContain(Buffer.from("tok_SECRET_123").toString("hex"));
    const line = readFileSync(join(dir, "stdin.last"), "utf8");
    expect(line).toMatch(/^add-generic-password -U -s io\.github\.pabloturati\.lin -a lin-test-m4 -w v1:[0-9a-f]+\n$/);
    expect(kc.get("lin-test-m4")).toBe(secret);
  });

  test(`a command line over ${MAX_SECURITY_LINE} bytes is an error, never truncated, nothing run`, () => {
    const before = argvLog();
    expect(() => kc.set("lin-test-big", "x".repeat(2000))).toThrow(expect.objectContaining({ code: "persist_failed", exit: 4 }));
    expect(argvLog()).toBe(before);
    // A realistic OAuth blob fits with room to spare.
    const blob = JSON.stringify({
      v: 1, type: "oauth", org_id: crypto.randomUUID(), user_id: crypto.randomUUID(), access_token: `lin_oauth_${"a".repeat(64)}`,
      refresh_token: `lin_oauth_${"b".repeat(64)}`, expires_at: new Date().toISOString(), issued_at: new Date().toISOString(),
      client_id: "c".repeat(32), scopes: ["read", "issues:create", "comments:create"],
    });
    expect(() => kc.set("lin-test-blob", blob)).not.toThrow();
  });

  test("invalid account names never reach security", () => {
    const before = argvLog();
    expect(() => kc.set("a b; rm -rf ~", "x")).toThrow(expect.objectContaining({ code: "usage" }));
    expect(argvLog()).toBe(before);
  });
});
