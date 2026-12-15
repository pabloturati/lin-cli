// Builds the single-file binary with the git sha and build time baked in.
// Usage: [LIN_OAUTH_CLIENT_ID=<id>] npx bun scripts/build.ts [--target bun-darwin-arm64] [--outfile bin/lin]
// LIN_OAUTH_CLIENT_ID (optional) embeds the public OAuth client id for `lin auth login`; it is not a secret.
// LIN_TEST_BUILD is never defined here: test-only switches (LIN_OAUTH_URL, file store) stay off in releases.
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { target: { type: "string" }, outfile: { type: "string", default: "bin/lin" } },
});
const sha = spawnSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).stdout.trim() || "unknown";
const dirty = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" }).stdout.trim() ? "-dirty" : "";
const clientId = process.env.LIN_OAUTH_CLIENT_ID?.trim();
if (clientId && !/^[A-Za-z0-9_-]{8,128}$/.test(clientId)) {
  console.error("LIN_OAUTH_CLIENT_ID does not look like a Linear client id");
  process.exit(2);
}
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
  ...(clientId ? ["--define", `LIN_OAUTH_CLIENT_ID=${JSON.stringify(clientId)}`] : []),
  ...(values.target ? ["--target", values.target] : []),
];
const r = spawnSync(process.execPath, args, { stdio: "inherit" });
process.exit(r.status ?? 1);
