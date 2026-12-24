import { TIMEOUT_SCALE } from "./setup.ts";

/**
 * Options for every test helper that starts the CLI (or a build) as a subprocess: a child that hangs is
 * killed instead of holding the suite until the per-test timeout. The limit is below the per-test
 * default in test/setup.ts (40 s), so a test that starts one child fails with the child's own exit, not with a bare
 * timeout. A test with several children in a row can still run out of time first: it is kept short or says why
 * it has more. `LIN_TEST_TIMEOUT_SCALE` (test/setup.ts) multiplies both limits on a machine that is badly overloaded.
 */
export const SPAWN_LIMITS = { timeout: 15_000 * TIMEOUT_SCALE, killSignal: "SIGKILL" } as const;

/** The same for a build: it compiles a binary, so it gets longer (the test hooks that run it allow more). */
export const BUILD_LIMITS = { timeout: 90_000 * TIMEOUT_SCALE, killSignal: "SIGKILL" } as const;
