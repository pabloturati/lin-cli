import { setDefaultTimeout } from "bun:test";

/**
 * The per-test timeout for the suite, in milliseconds. Bun's own default is 5,000. Most tests start the CLI
 * as a subprocess (about 0.3 s on an idle machine), and a busy machine can make that ten times slower, so
 * 20 s is room for a slow start, not a retry. A child that hangs is killed sooner than this: SPAWN_LIMITS
 * (test/spawn-limits.ts) stops it after 15 s, so a hang still fails with the child's exit, never as a slow test.
 */
export const DEFAULT_TEST_TIMEOUT_MS = 20_000;

/**
 * Call once at the top of every test file, after the imports. Bun 1.4.5 applies `setDefaultTimeout` only to
 * the test file that is running when it is called, so a call in a preload (the old test/setup.ts did that)
 * covered the first file and left every later file at 5 s. A test that needs more says so with its own
 * timeout argument and a reason; test/units.test.ts checks that no file forgets this call.
 */
export function useDefaultTimeout(): void {
  setDefaultTimeout(DEFAULT_TEST_TIMEOUT_MS);
}
