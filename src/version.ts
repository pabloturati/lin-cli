// Replaced at build time by scripts/build.ts (bun build --define). Source runs report "dev".
declare const LIN_GIT_SHA: string | undefined;
declare const LIN_BUILD_TIME: string | undefined;

export const VERSION = "0.2.0-dev";

export function versionInfo() {
  return {
    version: VERSION,
    gitSha: typeof LIN_GIT_SHA === "string" ? LIN_GIT_SHA : "dev",
    buildTime: typeof LIN_BUILD_TIME === "string" ? LIN_BUILD_TIME : null,
  };
}
