// Builds release binaries for four targets, writes SHA256SUMS and prints the Homebrew formula.
// Usage: npx bun scripts/release.ts [--version 0.2.0] [--base-url https://github.com/pabloturati/lin-cli/releases/download/v0.2.0]
//        [--skip-build]   (reuse the files already in dist/)
// Binaries are NOT signed or notarized here: see docs/RELEASING.md.
// The binary for this machine is checked to ignore bunfig.toml and .env in its working directory.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { VERSION } from "../src/version.ts";
import { autoloadProblems } from "./autoload-check.ts";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");
const TARGETS = [
  { bun: "bun-darwin-arm64", name: "lin-darwin-arm64", key: "DARWIN_ARM64" },
  { bun: "bun-darwin-x64", name: "lin-darwin-x64", key: "DARWIN_X64" },
  { bun: "bun-linux-x64", name: "lin-linux-x64", key: "LINUX_X64" },
  { bun: "bun-linux-arm64", name: "lin-linux-arm64", key: "LINUX_ARM64" },
] as const;

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { version: { type: "string" }, "base-url": { type: "string" }, "skip-build": { type: "boolean" } },
});
const version = values.version ?? VERSION;
const baseUrl = (values["base-url"] ?? `https://github.com/pabloturati/lin-cli/releases/download/v${version}`).replace(/\/$/, "");

mkdirSync(DIST, { recursive: true });
if (!values["skip-build"]) {
  for (const t of TARGETS) {
    console.error(`building ${t.name}`);
    const r = spawnSync(process.execPath, [join(ROOT, "scripts", "build.ts"), "--target", t.bun, "--outfile", join(DIST, t.name)], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    if (r.status !== 0) {
      console.error(`build failed for ${t.bun}`);
      process.exit(r.status ?? 1);
    }
  }
}

// Every target is built by scripts/build.ts, which switches off bunfig.toml and .env autoloading
// (NO_AUTOLOAD_FLAGS, security review v1 B1/B2). Prove it on the binary this machine can run.
const host = TARGETS.find((t) => t.bun === `bun-${process.platform}-${process.arch}`);
if (host) {
  const problems = await autoloadProblems(join(DIST, host.name));
  if (problems.length) {
    console.error(`${host.name} loads config from its working directory:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.error(`${host.name}: ignores bunfig.toml and .env in the working directory`);
} else {
  console.error(`no target for this machine; run scripts/autoload-check.ts on a ${TARGETS.map((t) => t.bun).join(" / ")} host`);
}

const shas: Record<string, string> = {};
const sums: string[] = [];
for (const t of TARGETS) {
  const file = join(DIST, t.name);
  if (!existsSync(file)) {
    console.error(`missing ${file}`);
    process.exit(1);
  }
  const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
  shas[t.key] = sha;
  sums.push(`${sha}  ${t.name}`);
}
writeFileSync(join(DIST, "SHA256SUMS"), sums.join("\n") + "\n");
console.error(`wrote dist/SHA256SUMS`);

const tmpl = readFileSync(join(ROOT, "packaging", "homebrew", "lin.rb.tmpl"), "utf8");
const formula = tmpl
  .replaceAll("{{VERSION}}", version)
  .replaceAll("{{BASE_URL}}", baseUrl)
  .replace(/\{\{SHA_([A-Z0-9_]+)\}\}/g, (_, k: string) => shas[k] ?? (console.error(`no sha for ${k}`), process.exit(1)));
writeFileSync(join(DIST, "lin.rb"), formula);
console.error(`wrote dist/lin.rb (copy it to your tap's Formula/lin.rb)\n`);
process.stdout.write(formula);
