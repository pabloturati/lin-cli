// Builds the single-file binary with the git sha and build time baked in.
// Usage: [LIN_OAUTH_CLIENT_ID=<id>] npx bun scripts/build.ts [--target bun-darwin-arm64] [--outfile bin/lin]
// LIN_OAUTH_CLIENT_ID (optional) embeds the public OAuth client id for `lin auth login`; it is not a secret.
// LIN_TEST_BUILD is never defined here: test-only switches (LIN_OAUTH_URL, file store) stay off in releases.
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

/**
 * A standalone Bun binary autoloads bunfig.toml and .env from the current directory by default. For lin
 * that means any repo it runs in could preload code into it (bunfig `preload`) or set LIN_*, LINEAR_* and
 * proxy/TLS variables (.env): security review v1, B1 and B2. Every config autoload is switched off, including
 * the two that already default to off, so a Bun upgrade that flips a default changes nothing.
 * scripts/release.ts and test/release-binary.test.ts check a built binary for this.
 */
export const NO_AUTOLOAD_FLAGS = [
  "--no-compile-autoload-bunfig",
  "--no-compile-autoload-dotenv",
  "--no-compile-autoload-tsconfig",
  "--no-compile-autoload-package-json",
] as const;

export function buildArgs(opts: { outfile: string; target?: string; sha: string; clientId?: string }): string[] {
  return [
    "build",
    "src/main.ts",
    "--compile",
    "--bytecode",
    "--minify-syntax",
    ...NO_AUTOLOAD_FLAGS,
    "--outfile",
    opts.outfile,
    "--define",
    `LIN_GIT_SHA=${JSON.stringify(opts.sha)}`,
    "--define",
    `LIN_BUILD_TIME=${JSON.stringify(new Date().toISOString())}`,
    ...(opts.clientId ? ["--define", `LIN_OAUTH_CLIENT_ID=${JSON.stringify(opts.clientId)}`] : []),
    ...(opts.target ? ["--target", opts.target] : []),
  ];
}

if (import.meta.main) {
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
  const r = spawnSync(process.execPath, buildArgs({ outfile: values.outfile!, target: values.target, sha: sha + dirty, clientId }), {
    stdio: "inherit",
  });
  process.exit(r.status ?? 1);
}
