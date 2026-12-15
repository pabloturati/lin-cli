/**
 * Test-only switches. They exist only when the code is run with `bun --define LIN_TEST_BUILD:true`,
 * which the test suite does and scripts/build.ts never does, so a release binary can never send a token
 * exchange to LIN_OAUTH_URL, read a file store, or shorten a timeout.
 */
declare const LIN_TEST_BUILD: boolean | undefined;

export function isTestBuild(): boolean {
  return typeof LIN_TEST_BUILD !== "undefined" && LIN_TEST_BUILD === true;
}

/** Reads a test-only environment variable; always undefined outside a test build. */
export function testEnv(name: string): string | undefined {
  if (!isTestBuild()) return undefined;
  const v = process.env[name];
  return v === "" ? undefined : v;
}

export function testNumber(name: string, fallback: number): number {
  const v = Number(testEnv(name));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
