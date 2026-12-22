/**
 * A small runner for tests that start the CLI from source against the fake Linear (test/mock-linear.ts):
 * a minimal environment, a state directory of its own, optional stdin text, and the child's output.
 */
import { join } from "node:path";
import { SPAWN_LIMITS } from "./spawn-limits.ts";

const MAIN = join(import.meta.dir, "..", "src", "main.ts");

export interface RunOptions {
  /** Text for the child's stdin. Without it stdin is closed (no terminal, nothing piped). */
  stdin?: string | Uint8Array;
  cwd?: string;
  env?: Record<string, string>;
}

export async function runLin(mock: { url: string }, dir: string, args: string[], opts: RunOptions = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: opts.cwd ?? dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
      GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      ...opts.env,
    },
    stdin: opts.stdin === undefined ? "ignore" : new Blob([opts.stdin as BlobPart]),
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, exit };
}

/** The last stderr line in JSON mode: the error. */
export const errorOf = (stderr: string) => JSON.parse(stderr.trim().split("\n").at(-1)!).error;
