// Security review v1, low findings fixed outside their own feature tests: L9 (client id) and L10 (plan text).
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { newRun, render } from "../src/run.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const OAUTH = join(import.meta.dir, "..", "src", "auth", "oauth.ts");

function clientIdWith(defines: string[], env: Record<string, string>): string {
  const r = spawnSync(process.execPath, [...defines, "-e", `import { clientId } from ${JSON.stringify(OAUTH)}; console.log(clientId())`], {
    env: { PATH: process.env.PATH!, ...env },
    encoding: "utf8",
    ...SPAWN_LIMITS,
  });
  return r.stdout.trim();
}

describe("L9: the built-in OAuth client id", () => {
  const builtIn = ["--define", 'LIN_OAUTH_CLIENT_ID:"builtin-client-0001"'];
  test("a release build with a built-in id ignores LIN_OAUTH_CLIENT_ID", () => {
    expect(clientIdWith(builtIn, { LIN_OAUTH_CLIENT_ID: "attacker-client-0002" })).toBe("builtin-client-0001");
  });
  test("a build without one, or a test build, still reads it", () => {
    expect(clientIdWith([], { LIN_OAUTH_CLIENT_ID: "dev-client-0003" })).toBe("dev-client-0003");
    expect(clientIdWith([...builtIn, "--define", "LIN_TEST_BUILD:true"], { LIN_OAUTH_CLIENT_ID: "test-client-0004" })).toBe("test-client-0004");
  });
});

describe("L10: credential shapes never reach the run comment", () => {
  test("plan steps, notes and the summary are scrubbed", () => {
    const run = newRun("ENG-1", "Claude Code");
    run.plan = [{ text: "Use key lin_api_ABCDEF1234567890 to test", done: false }];
    run.notes = [{ at: new Date().toISOString(), text: "token ghp_abcdefplaceholder0123456789abcd" }];
    const body = render(run, { kind: "done", summary: "set AWS AKIAABCDEFGHIJKLMNOP and sk-proj-abcdefgh123" });
    for (const s of ["lin_api_ABCDEF", "ghp_abcdef", "AKIAABCDEF", "sk-proj-abc"]) expect(body).not.toContain(s);
    expect(body.match(/\[redacted\]/g)).toHaveLength(4);
    expect(body).toContain("Use key [redacted] to test");
  });
});
