// Tests on a real release binary (scripts/build.ts, no LIN_TEST_BUILD), built once for this file.
// The other suites run `bun src/main.ts`, which cannot show what the compiled binary loads on its own.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoloadProblems } from "../scripts/autoload-check.ts";
import { NO_AUTOLOAD_FLAGS, buildArgs } from "../scripts/build.ts";

const ROOT = join(import.meta.dir, "..");
let dir: string;
let bin: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-release-"));
  bin = join(dir, "lin");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "build.ts"), "--outfile", bin], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`build failed: ${r.stderr}`);
}, 60_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("release binary", () => {
  test("build args switch off every config autoload", () => {
    const args = buildArgs({ outfile: "x", sha: "s" });
    for (const f of ["--no-compile-autoload-bunfig", "--no-compile-autoload-dotenv"]) expect(args).toContain(f);
    expect(NO_AUTOLOAD_FLAGS.every((f) => args.includes(f))).toBe(true);
  });

  test("ignores bunfig.toml preload and .env files in the working directory (B1, B2)", async () => {
    expect(await autoloadProblems(bin)).toEqual([]);
  }, 30_000);
});
