import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function stateDir(): string {
  const dir =
    process.env.LIN_STATE_DIR ||
    join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "lin");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** A run is bound to the worktree it happens in, so parallel agents in different worktrees don't collide. */
export function worktreeKey(): string {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : process.cwd();
}

export interface Run {
  issueId: string;
  identifier: string;
  commentId: string;
  commentUrl: string;
  agent: string;
  runBy: string;
  startedAt: string;
  plan: { text: string; done: boolean }[];
  active: number | null;
  notes: { at: string; text: string }[];
}

const file = () => join(stateDir(), "runs.json");

function readAll(): Record<string, Run> {
  try {
    return JSON.parse(readFileSync(file(), "utf8"));
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Run>) {
  const tmp = file() + `.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
}

export function getRun(key = worktreeKey()): Run | undefined {
  return readAll()[key];
}

export function saveRun(run: Run, key = worktreeKey()) {
  const all = readAll();
  all[key] = run;
  writeAll(all);
}

export function clearRun(key = worktreeKey()) {
  const all = readAll();
  delete all[key];
  writeAll(all);
}
