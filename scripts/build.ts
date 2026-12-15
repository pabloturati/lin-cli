// Builds the single-file binary with the git sha and build time baked in.
// Usage: npx bun scripts/build.ts [--target bun-darwin-arm64] [--outfile bin/lin]
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { target: { type: "string" }, outfile: { type: "string", default: "bin/lin" } },
});
const sha = spawnSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).stdout.trim() || "unknown";
const dirty = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" }).stdout.trim() ? "-dirty" : "";
const args = [
  "build",
  "src/main.ts",
  "--compile",
  "--bytecode",
  "--minify-syntax",
  "--outfile",
  values.outfile!,
  "--define",
  `LIN_GIT_SHA=${JSON.stringify(sha + dirty)}`,
  "--define",
  `LIN_BUILD_TIME=${JSON.stringify(new Date().toISOString())}`,
  ...(values.target ? ["--target", values.target] : []),
];
const r = spawnSync(process.execPath, args, { stdio: "inherit" });
process.exit(r.status ?? 1);
