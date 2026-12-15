import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateDir, withLock } from "../state.ts";

/**
 * $LIN_STATE_DIR/installs.json: what `lin skill install` wrote, so a re-install is idempotent and an
 * uninstall removes only what is still ours (an owned file whose hash changed was edited by a person).
 */

export interface InstallRecord {
  harness: string;
  /** "global", or the repo path for a project install. */
  scope: string;
  at: string;
  linVersion: string;
  /** Path of lin written into the hooks, when hooks were installed. */
  bin?: string;
  hooks: boolean;
  /** Owned files: path → sha256 of what we wrote. */
  owned: Record<string, string>;
  /** Shared files we merged into or added a block to. */
  shared: string[];
  /** Permission rules we added (only these are removed again). */
  permissions?: { path: string; added: Record<string, string[]> };
}

interface Manifest {
  version: 1;
  installs: Record<string, InstallRecord>;
}

const FILE = "installs.json";

export function readManifest(): Manifest {
  try {
    const m = JSON.parse(readFileSync(join(stateDir(), FILE), "utf8")) as Manifest;
    if (m && m.version === 1 && m.installs) return m;
  } catch {
    // none yet
  }
  return { version: 1, installs: {} };
}

export function updateManifest(fn: (m: Manifest) => void) {
  withLock(() => {
    const m = readManifest();
    fn(m);
    const file = join(stateDir(), FILE);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(m, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, file);
  });
}

export const installKey = (harness: string, scope: string) => `${harness}:${scope}`;

/** Harnesses whose hooks are installed (user level). */
export function hooksInstalled(): string[] {
  return Object.values(readManifest().installs)
    .filter((r) => r.hooks)
    .map((r) => r.harness);
}
