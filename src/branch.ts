import { spawnSync } from "node:child_process";
import { ISSUE_BY_BRANCH } from "./api/queries.ts";
import type { Context } from "./context.ts";
import { EXIT, LinError, usage } from "./errors.ts";
import { issueRef } from "./refs.ts";
import { knownTeamKeys, rememberTeamKey } from "./team-info.ts";

/** git with an argv array: never through a shell, so branch names can't inject anything. */
function git(args: string[]) {
  const r = spawnSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (r.error) throw new LinError("git_unavailable", EXIT.usage, "git is not installed or not on PATH");
  return r;
}

export function inGitRepo(): boolean {
  return git(["rev-parse", "--is-inside-work-tree"]).stdout.trim() === "true";
}

export function currentBranch(): string {
  const r = git(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  if (!inGitRepo()) throw usage("@branch needs a git repository", "run it inside the repo, or name the branch: @branch:<name>");
  throw usage("HEAD is detached, so there is no current branch", "name the branch: @branch:<name>");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** ENG-123 inside a branch name such as `me/eng-123-fix-login`, for team keys we already know. */
export function identifierInBranch(branch: string, keys: string[]): string | undefined {
  if (!keys.length) return undefined;
  const re = new RegExp(`(?:^|[^A-Za-z0-9])(${keys.map(escape).join("|")})-(\\d+)(?![0-9])`, "i");
  const m = branch.match(re);
  return m ? `${m[1]!.toUpperCase()}-${m[2]}` : undefined;
}

/**
 * Any issue ref, including `@branch` (the current git branch) and `@branch:<name>`. A branch is matched
 * against cached team keys first (no request); otherwise Linear's issueVcsBranchSearch finds it (1 request).
 */
export async function resolveRef(ctx: Context, raw: string): Promise<string> {
  const s = raw.trim();
  if (s !== "@branch" && !s.startsWith("@branch:")) return issueRef(s);
  const name = s === "@branch" ? currentBranch() : s.slice("@branch:".length).trim();
  if (!name) throw usage("@branch: needs a branch name", "e.g. @branch:me/eng-123-fix-login");
  const hit = identifierInBranch(name, knownTeamKeys(ctx));
  if (hit) return hit;
  const d = await ctx.client.request(ISSUE_BY_BRANCH, { branchName: name });
  const i = d.issueVcsBranchSearch;
  if (!i) throw new LinError("not_found", EXIT.notFound, `no issue matches branch ${name}`, "pass the issue instead, e.g. ENG-123");
  rememberTeamKey(ctx, i.team.key);
  return i.identifier;
}

/** Checks before any write that `--checkout` can work at all. */
export function checkoutPreflight() {
  if (!inGitRepo()) throw usage("--checkout needs a git repository", "run it inside the repo, or drop --checkout");
}

/** Switches to the branch, creating it from HEAD when it doesn't exist. Returns whether it was created. */
export function checkout(branch: string): { created: boolean } {
  if (branch.startsWith("-") || git(["check-ref-format", "--branch", branch]).status !== 0) {
    throw new LinError("invalid_input", EXIT.rejected, `not a valid git branch name: ${branch}`);
  }
  const exists = git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).status === 0;
  const r = git(exists ? ["switch", branch] : ["switch", "-c", branch]);
  if (r.status !== 0) {
    throw new LinError("git_failed", EXIT.internal, `git switch failed: ${r.stderr.trim().split("\n")[0] ?? ""}`);
  }
  return { created: !exists };
}
