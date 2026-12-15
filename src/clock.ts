import { readFileSync } from "node:fs";
import { testEnv } from "./auth/testhooks.ts";

/**
 * The clock the hook throttle runs on. In a test build, LIN_TEST_CLOCK_FILE names a file holding an
 * offset in ms that tests move forward, so throttle windows can be crossed without sleeping (and without
 * depending on how fast a loaded CI runner starts processes). Release builds always use Date.now().
 */
export function now(): number {
  const file = testEnv("LIN_TEST_CLOCK_FILE");
  if (!file) return Date.now();
  try {
    return Date.now() + (Number(readFileSync(file, "utf8").trim()) || 0);
  } catch {
    return Date.now();
  }
}
