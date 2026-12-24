import { setDefaultTimeout } from "bun:test";

/**
 * The per-test timeout for the suite, in milliseconds. Bun's own default is 5,000. Most tests start the CLI
 * as a subprocess. That takes about 0.3 s on an idle machine and about 3 s on one that is badly overloaded
 * (measured with three full runs of the suite side by side on a machine that was busy with other work), and
 * many tests start it several times in a row, so the longest ones took 16 s there. 40 s is that, with room.
 *
 * It is not what catches a hang. A `lin` child that a test helper starts directly is killed after 15 s
 * (SPAWN_LIMITS in test/spawn-limits.ts) and the test then fails with the child's own exit; a wait for the fake
 * server gives up after 8 s. The few tests that run `lin` under script(1) (a pseudo-terminal) are the exception:
 * the kill reaches only the shell above `script`, so a hang there ends at this per-test limit. Either way a hang
 * fails; this limit only has to be above the slowest honest run.
 */
export const DEFAULT_TEST_TIMEOUT_MS = 40_000;

/**
 * For a machine that is overloaded far beyond that (a start of `lin` taking 10 s or more): set
 * `LIN_TEST_TIMEOUT_SCALE=2` (any number from 1 to 10) to multiply the default per-test timeout and the kill
 * limits in test/spawn-limits.ts. The default is 1, so nothing changes unless you ask. A hang still fails, later.
 */
export const TIMEOUT_SCALE = ((): number => {
  const n = Number(process.env.LIN_TEST_TIMEOUT_SCALE ?? "1");
  return Number.isFinite(n) && n >= 1 && n <= 10 ? n : 1;
})();

/**
 * For test/hooks.test.ts only. Its tests start `lin` 5 to 25 times each (hook events, enable, status), and
 * several waits are real time (a throttle window, a flusher); the slowest took over 20 s on the overloaded
 * machine above. Every `lin` child these tests start still has its 15 s kill.
 */
export const HOOKS_TEST_TIMEOUT_MS = 90_000 * TIMEOUT_SCALE;

/**
 * Call once at the top of every test file, after the imports. Bun 1.4.5 applies `setDefaultTimeout` only to
 * the test file that is running when it is called, so a call in a preload (the old test/setup.ts did that)
 * covered the first file and left every later file at 5 s. A test that needs more says so with its own
 * timeout argument and a reason; test/units.test.ts checks that no file forgets this call.
 */
export function useDefaultTimeout(ms: number = DEFAULT_TEST_TIMEOUT_MS * TIMEOUT_SCALE): void {
  setDefaultTimeout(ms);
}
