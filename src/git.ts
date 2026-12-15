import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EXIT, LinError } from "./errors.ts";

/**
 * Every git call lin makes. Always an argv array, never a shell, so branch names can't inject anything.
 * `git` throws when git is missing (commands that need it); `gitInfo` returns null (hooks, which must
 * never fail).
 */
export function git(args: string[], cwd?: string) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (r.error) throw new LinError("git_unavailable", EXIT.usage, "git is not installed or not on PATH");
  return r;
}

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

/** The current branch, or null (detached HEAD, not a repo, or no git). */
export function branchName(cwd?: string): string | null {
  const r = spawnSync("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

export function gitInfo(cwd = process.cwd()): GitInfo | null {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (r.status !== 0) return null;
  const [toplevel, common] = r.stdout.trim().split("\n");
  if (!toplevel || !common) return null;
  const repo = basename(common) === ".git" ? dirname(common) : common;
  return { toplevel: real(toplevel), repo: real(repo), branch: branchName(cwd) };
}

/** A run is bound to the worktree it happens in, so parallel agents in different worktrees don't collide. */
export function worktreeKey(cwd = process.cwd()): string {
  return gitInfo(cwd)?.toplevel ?? real(cwd);
}
