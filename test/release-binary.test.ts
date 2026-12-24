// Tests on a real release binary (scripts/build.ts, no LIN_TEST_BUILD), built once for this file.
// The other suites run `bun src/main.ts`, which cannot show what the compiled binary loads on its own.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoloadProblems } from "../scripts/autoload-check.ts";
import { NO_AUTOLOAD_FLAGS, buildArgs } from "../scripts/build.ts";
import { startMockLinear } from "./mock-linear.ts";
import { BUILD_LIMITS, SPAWN_LIMITS } from "./spawn-limits.ts";
import { TIMEOUT_SCALE, useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
let dir: string;
let bin: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-release-"));
  bin = join(dir, "lin");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "build.ts"), "--outfile", bin], { cwd: ROOT, encoding: "utf8", ...BUILD_LIMITS });
  if (r.status !== 0) throw new Error(`build failed: ${r.stderr}`);
}, 120_000 * TIMEOUT_SCALE); // compiles the binary: BUILD_LIMITS kills a hung build at 90 s, so this fails first with the build's own exit
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("release binary", () => {
  test("build args switch off every config autoload", () => {
    const args = buildArgs({ outfile: "x", sha: "s" });
    for (const f of ["--no-compile-autoload-bunfig", "--no-compile-autoload-dotenv"]) expect(args).toContain(f);
    expect(NO_AUTOLOAD_FLAGS.every((f) => args.includes(f))).toBe(true);
  });

  test("ignores bunfig.toml preload and .env files in the working directory (B1, B2)", async () => {
    expect(await autoloadProblems(bin, SPAWN_LIMITS.timeout)).toEqual([]);
  }, 60_000 * TIMEOUT_SCALE); // two starts of the compiled binary, each with its own 15 s kill; the longer limit is for a slow machine

  test("loads each command's module on dispatch (review v1 L15): every kind of command still runs", async () => {
    const mock = startMockLinear();
    // Async: the fake server runs in this process, so a blocking spawn would never get an answer.
    const run = async (args: string[]) => {
      const proc = Bun.spawn([bin, ...args], {
        cwd: dir,
        env: {
          PATH: process.env.PATH!,
          HOME: dir,
          LIN_API_URL: mock.url,
          LINEAR_API_KEY: "lin_api_placeholder",
          LIN_STATE_DIR: join(dir, "state"),
          LIN_CACHE_DIR: join(dir, "cache"),
        },
        stdin: "ignore",
        stdout: "pipe",
        ...SPAWN_LIMITS,
        stderr: "pipe",
      });
      const [stdout, exit] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
      return { exit, stdout };
    };
    try {
      expect((await run(["--version"])).stdout).toStartWith("lin ");
      expect((await run([])).stdout).toContain("Linear from the shell"); // no TTY: the primer, loaded on demand
      expect((await run(["skill"])).stdout).toContain("lin issue list");
      expect((await run(["issue", "update", "--help"])).stdout).toContain("--assignee me|none|<user>");
      const list = await run(["issue", "list", "--assignee", "me", "--json"]);
      expect(list.exit).toBe(0);
      expect(JSON.parse(list.stdout).items[0].identifier).toMatch(/^ENG-\d+$/);
      // The schemas are bundled into the binary (docs/CONTRACT.md §1).
      const schema = await run(["contract", "--schema", "issue"]);
      expect(schema.exit).toBe(0);
      expect(JSON.parse(schema.stdout).$id).toBe("https://lin.invalid/schemas/v2/issue.schema.json");
      expect(JSON.parse((await run(["--version", "--json"])).stdout).contract).toBe(2);
      expect((await run(["issue", "update", "ENG-2", "--assignee", "bob"])).stdout).toStartWith("ENG-2  Todo");
      expect((await run(["team", "ENG"])).stdout).toContain("members: test, jane, janet, bob");
      expect((await run(["api", "{ viewer { name } }"])).stdout).toContain("Test User");
      expect((await run(["api", 'mutation { issueDelete(id: "x") { success } }', "--allow-mutation", "--json"])).exit).toBe(4);
      expect((await run(["agent", "hook", "session-start"])).exit).toBe(0);
      expect((await run(["nope"])).exit).toBe(2);
    } finally {
      mock.stop();
    }
  }, 60_000 * TIMEOUT_SCALE); // 13 starts of the compiled binary in a row, each with its own 15 s kill
});
