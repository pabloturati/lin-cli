import { spawnSync } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { EXIT, LinError } from "./errors.ts";
import { xdgState } from "./paths.ts";

export function stateDir(): string {
  const dir = process.env.LIN_STATE_DIR || join(xdgState(), "lin");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

// ---- lock ----
//
// Harness hooks run in parallel (Claude Code fires one async PostToolUse per tool call), and each one
// does read-modify-write on runs.json. One O_EXCL lock file serialises them. Critical sections are a
// few milliseconds of local file work; network calls happen outside the lock.

const LOCK_WAIT_MS = 5_000;
const LOCK_STALE_MS = 30_000;
let lockDepth = 0;

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A lock is stale when its owner is gone, or it is far older than any critical section. */
function lockIsStale(path: string): boolean {
  try {
    const age = Date.now() - statSync(path).mtimeMs;
    if (age > LOCK_STALE_MS) return true;
    const [pidRaw] = readFileSync(path, "utf8").split(" ");
    const pid = Number(pidRaw);
    // Empty content: the owner is between open() and write(); give it a moment.
    if (!pid) return age > 2_000;
    return !pidAlive(pid);
  } catch {
    return false; // vanished: just retry
  }
}

/** Runs `fn` while holding the state lock. Re-entrant within one process. */
export function withLock<T>(fn: () => T): T {
  if (lockDepth > 0) {
    lockDepth++;
    try {
      return fn();
    } finally {
      lockDepth--;
    }
  }
  const path = join(stateDir(), "state.lock");
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      const fd = openSync(path, "wx", 0o600);
      writeSync(fd, `${process.pid} ${Date.now()}`);
      closeSync(fd);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (lockIsStale(path)) {
        try {
          unlinkSync(path);
        } catch {
          // someone else cleaned it up
        }
        continue;
      }
      if (Date.now() > deadline) {
        throw new LinError("state_locked", EXIT.internal, `lin state is locked (${path})`, "retry; delete the file if no lin is running");
      }
      Bun.sleepSync(3 + Math.random() * 12);
    }
  }
  lockDepth = 1;
  try {
    return fn();
  } finally {
    lockDepth = 0;
    try {
      unlinkSync(path);
    } catch {
      // already gone
    }
  }
}

// ---- small JSON files, written atomically ----

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(join(stateDir(), name), "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown) {
  const file = join(stateDir(), name);
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

// ---- git ----

export interface GitInfo {
  /** This worktree's top level: runs are keyed by it. */
  toplevel: string;
  /** The main repo (shared by all its worktrees): enabled-repos is keyed by it. */
  repo: string;
  /** Current branch, or null when detached. */
  branch: string | null;
}

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

export function gitInfo(cwd = process.cwd()): GitInfo | null {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (r.status !== 0) return null;
  const [toplevel, common] = r.stdout.trim().split("\n");
  if (!toplevel || !common) return null;
  const b = spawnSync("git", ["symbolic-ref", "--short", "-q", "HEAD"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const repo = basename(common) === ".git" ? dirname(common) : common;
  return { toplevel: real(toplevel), repo: real(repo), branch: b.status === 0 ? b.stdout.trim() || null : null };
}

/** A run is bound to the worktree it happens in, so parallel agents in different worktrees don't collide. */
export function worktreeKey(cwd = process.cwd()): string {
  return gitInfo(cwd)?.toplevel ?? real(cwd);
}

// ---- runs ----

export interface Step {
  text: string;
  done: boolean;
  /** Harness task id, when the step mirrors a task tool (plan source "tasks"). */
  id?: string;
}

export type PlanSource = "explicit" | "tasks" | "phase";

export interface Run {
  issueId: string;
  identifier: string;
  commentId: string;
  commentUrl: string;
  agent: string;
  runBy: string;
  startedAt: string;
  plan: Step[];
  active: number | null;
  notes: { at: string; text: string }[];
  /** Not on Linear yet: hooks post the comment on the first file edit. Absent = posted. */
  local?: boolean;
  /** Hooks started the run from this branch; `identifier` stays empty until Linear says which issue it is. */
  branch?: string;
  /** Set while one process looks the branch up, so parallel hooks don't all ask. */
  resolvingSince?: number;
  /** Set while one process creates the comment, so parallel hooks don't race to create it. */
  postingSince?: number;
  status?: "working" | "waiting" | "paused";
  /** When the status last changed to waiting or paused (ISO). */
  since?: string;
  /** Highest priority wins: explicit (`lin agent plan`) > tasks (harness task tools) > phase. */
  planSource?: PlanSource;
  pr?: string;
  harness?: string;
  sessionId?: string;
  /** Epoch ms of the last comment edit (throttle). */
  lastPushAt?: number;
  /** Hash of the last rendered body Linear has, so unchanged state never costs a request. */
  pushedHash?: string;
  /** A detached flusher is waiting until this epoch ms; don't start another. */
  flushUntil?: number;
}

const RUNS = "runs.json";

export function getRun(key = worktreeKey()): Run | undefined {
  return readJson<Record<string, Run>>(RUNS, {})[key];
}

export function saveRun(run: Run, key = worktreeKey()) {
  withLock(() => {
    const all = readJson<Record<string, Run>>(RUNS, {});
    all[key] = run;
    writeJson(RUNS, all);
  });
}

export function clearRun(key = worktreeKey()) {
  withLock(() => {
    const all = readJson<Record<string, Run>>(RUNS, {});
    delete all[key];
    writeJson(RUNS, all);
  });
}

/**
 * Read-modify-write one worktree's run under the lock. `fn` returns the new run, `null` to delete it,
 * or `undefined` to leave the file untouched. Returns the run as stored afterwards.
 */
export function updateRun(key: string, fn: (run: Run | undefined) => Run | null | undefined): Run | undefined {
  return withLock(() => {
    const all = readJson<Record<string, Run>>(RUNS, {});
    const next = fn(all[key] ? structuredClone(all[key]) : undefined);
    if (next === undefined) return all[key];
    if (next === null) delete all[key];
    else all[key] = next;
    writeJson(RUNS, all);
    return next ?? undefined;
  });
}

// ---- per-worktree hook memory (what not to do again) ----

export interface WorktreeMeta {
  /** The last run that `lin agent end` finished here: hooks must not autostart it again right away. */
  ended?: { identifier: string; sessionId?: string; at: number };
  /** A branch whose issue-like name turned out not to be an issue: no more lookups for it. */
  miss?: { branch: string; at: number };
}

const META = "worktrees.json";

export function getMeta(key: string): WorktreeMeta {
  return readJson<Record<string, WorktreeMeta>>(META, {})[key] ?? {};
}

export function updateMeta(key: string, fn: (m: WorktreeMeta) => WorktreeMeta) {
  withLock(() => {
    const all = readJson<Record<string, WorktreeMeta>>(META, {});
    all[key] = fn(all[key] ?? {});
    writeJson(META, all);
  });
}

// ---- enabled repos: hooks do nothing in a repo until a human enables it there ----

const ENABLED = "enabled-repos";

export function enabledRepos(): string[] {
  try {
    return readFileSync(join(stateDir(), ENABLED), "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
  } catch {
    return [];
  }
}

export function setRepoEnabled(repo: string, on: boolean): boolean {
  return withLock(() => {
    const list = enabledRepos();
    const has = list.includes(repo);
    if (has === on) return false;
    const next = on ? [...list, repo] : list.filter((r) => r !== repo);
    const file = join(stateDir(), ENABLED);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, next.map((r) => r + "\n").join(""), { mode: 0o600 });
    renameSync(tmp, file);
    return true;
  });
}

export function clearEnabledRepos() {
  withLock(() => {
    try {
      unlinkSync(join(stateDir(), ENABLED));
    } catch {
      // nothing enabled
    }
  });
}
