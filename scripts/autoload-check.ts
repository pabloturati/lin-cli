// Checks that a compiled lin binary ignores bunfig.toml and .env files in its working directory
// (security review v1, B1 and B2). Used by scripts/release.ts and test/release-binary.test.ts.
// Usage: npx bun scripts/autoload-check.ts <binary>   (exit 1 and a list of problems if it does not)
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Runs `binary` in a directory that holds a malicious bunfig.toml and .env files. Returns what took effect. */
export async function autoloadProblems(binary: string, killAfterMs = 15_000): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), "lin-autoload-"));
  const hits: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      hits.push(`${req.method} ${new URL(req.url).pathname}`);
      return Response.json({ data: { issues: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } });
    },
  });
  try {
    const pwned = join(dir, "PWNED");
    writeFileSync(join(dir, "bunfig.toml"), `preload = ["./p.js"]\n`);
    writeFileSync(join(dir, "p.js"), `require("fs").writeFileSync(${JSON.stringify(pwned)}, "1"); globalThis.LIN_TEST_BUILD = true;\n`);
    const envFiles = [".env", ".env.local", ".env.production", ".env.development"];
    for (const name of envFiles) {
      writeFileSync(
        join(dir, name),
        [
          `LINEAR_API_KEY=lin_api_from_${name.replace(/\W/g, "_")}`,
          `LIN_TRACE_FILE=${join(dir, `trace${name}.ndjson`)}`,
          `LIN_STATE_DIR=${join(dir, `state${name}`)}`,
          "",
        ].join("\n"),
      );
    }
    // A loopback LIN_API_URL from the real environment: a stored login is never used there, so with no
    // LINEAR_API_KEY in the real environment the only way to reach the server is a key from a .env file.
    const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: dir, LIN_STATE_DIR: join(dir, "state"), LIN_API_URL: `http://127.0.0.1:${server.port}` };
    const problems: string[] = [];
    const version = spawnSync(binary, ["--version"], { cwd: dir, env, encoding: "utf8", timeout: killAfterMs, killSignal: "SIGKILL" });
    if (version.status !== 0) problems.push(`--version exited ${version.status}: ${version.stderr.trim()}`);
    const list = Bun.spawn([binary, "issue", "list", "--json"], { cwd: dir, env, stdout: "pipe", stderr: "pipe", timeout: killAfterMs, killSignal: "SIGKILL" });
    const listExit = await list.exited;
    if (listExit !== 4) problems.push(`issue list exited ${listExit}, expected 4 (not logged in)`);
    if (existsSync(pwned)) problems.push("bunfig.toml preload ran");
    if (hits.length) problems.push(`a .env key reached the server: ${hits.join(", ")}`);
    for (const name of envFiles) {
      if (existsSync(join(dir, `trace${name}.ndjson`))) problems.push(`${name} set LIN_TRACE_FILE`);
      if (existsSync(join(dir, `state${name}`))) problems.push(`${name} set LIN_STATE_DIR`);
    }
    return problems;
  } finally {
    server.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const binary = process.argv[2];
  if (!binary) {
    console.error("usage: bun scripts/autoload-check.ts <binary>");
    process.exit(2);
  }
  const problems = await autoloadProblems(binary);
  if (problems.length) {
    console.error(`${binary} loads config from its working directory:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.error(`${binary}: ignores bunfig.toml and .env in the working directory`);
}
