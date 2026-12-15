import { createHash } from "node:crypto";
import type { LinearClient } from "./api/client.ts";
import { AGENT_START, COMMENT_CREATE, COMMENT_UPDATE } from "./api/queries.ts";
import { resolveRef } from "./branch.ts";
import type { Context } from "./context.ts";
import { LinError } from "./errors.ts";
import { now as clock } from "./clock.ts";
import { redact } from "./redact.ts";
import { getRun, updateMeta, updateRun, type Run, type Step } from "./state.ts";

/**
 * A run in comment mode (proposal §2.2, mode D): ONE comment on the issue, edited in place.
 * Shared by the explicit commands (`lin agent start|plan|end`) and the harness hooks (`lin agent hook`).
 */

/** The phase plan (proposal §2.4, priority 3): always on, advanced by what the hooks observe. */
export const PHASES = ["Understand the issue", "Make changes", "Verify", "Open PR"];
export const phasePlan = (): Step[] => PHASES.map((text) => ({ text, done: false }));

export type Final = { kind: "done"; summary: string } | { kind: "failed"; error: string };

const hhmm = (iso: string) => iso.slice(11, 16) + " UTC";

export function render(run: Run, final?: Final, now: Date | null = new Date()): string {
  const status = run.status ?? "working";
  const label = final
    ? final.kind === "done"
      ? "✅ Done"
      : "🔴 Stopped"
    : status === "waiting"
      ? `💬 Waiting on the developer since ${hhmm(run.since ?? new Date().toISOString())}`
      : status === "paused"
        ? "⏸ Paused, session ended"
        : "🟡 Working";
  const stamp = now ? ` · updated ${now.toISOString().slice(0, 16).replace("T", " ")} UTC` : "";
  const showNow = !final && status !== "paused";
  const lines = [
    `🤖 **${run.agent}** is working on this issue through \`lin\`, run by ${run.runBy}.`,
    "",
    `**Status:** ${label}${stamp}`,
    "",
    "**Plan**",
    ...run.plan.map((s, i) => `- [${s.done ? "x" : " "}] ${s.text}${showNow && run.active === i && !s.done ? " ← now" : ""}`),
  ];
  const notes = run.notes.slice(-3);
  if (notes.length) lines.push("", "**Latest notes**", ...notes.map((n) => `- ${n.at.slice(11, 16)} ${n.text}`));
  if (final?.kind === "done") lines.push("", "**Summary**", final.summary);
  if (final?.kind === "failed") lines.push("", "**Why it stopped**", final.error);
  if (run.pr) lines.push("", `**Pull request:** ${run.pr}`);
  // Plan text, notes, the summary and the error are the agent's words: keys pasted there never reach Linear.
  return redact(lines.join("\n"));
}

/** What Linear would show, minus the timestamp: equal hashes mean an edit would change nothing. */
export const bodyHash = (run: Run, final?: Final) =>
  createHash("sha256").update(render(run, final, null)).digest("hex").slice(0, 16);

// ---- phase plan transitions ----

/** Tick every step before `index` and make `index` the active one. Never moves backwards. */
export function advanceTo(run: Run, index: number): boolean {
  if (run.planSource && run.planSource !== "phase") return false;
  if (index >= run.plan.length) return false;
  if (run.active !== null && run.active >= index) return false;
  if (run.active === null && run.plan.every((s) => s.done)) return false;
  for (let i = 0; i < index; i++) run.plan[i]!.done = true;
  run.active = index;
  return true;
}

// ---- pushing to Linear ----

/**
 * - `explicit`: an agent ran `lin agent start|plan|end`. Always sends; creates the comment if needed.
 * - `start`: a hook saw the first file edit. Creates the comment; otherwise behaves like `hook`.
 * - `hook`: throttled (one edit per LIN_HOOK_THROTTLE_MS, default 60 s) and only if something changed.
 * - `flush`: session end or a deferred flush. Not throttled; only if something changed.
 */
export type SyncMode = "explicit" | "start" | "hook" | "flush";

export type SyncResult = "created" | "updated" | "clean" | "throttled" | "busy" | "none" | "missing_issue";

export const throttleMs = () => {
  const v = Number(process.env.LIN_HOOK_THROTTLE_MS);
  return Number.isFinite(v) && v >= 0 ? v : 60_000;
};

const POSTING_TIMEOUT_MS = 30_000;

export async function syncRun(
  key: string,
  client: LinearClient,
  mode: SyncMode,
  final?: Final,
): Promise<{ result: SyncResult; run?: Run }> {
  const now = clock(); // the throttle clock (tests move it instead of sleeping)
  let result: SyncResult = "none";
  let snap: Run | undefined;

  updateRun(key, (run) => {
    if (!run) return undefined;
    if (run.local) {
      if (mode !== "explicit" && mode !== "start") return undefined;
      if (run.postingSince && now - run.postingSince < POSTING_TIMEOUT_MS) {
        result = "busy";
        return undefined;
      }
      // A hook retrying a failed create waits out the throttle, so an offline sandbox doesn't retry per edit.
      if (mode === "start" && run.lastPushAt && now - run.lastPushAt < throttleMs()) {
        result = "throttled";
        return undefined;
      }
      run.postingSince = now;
      run.lastPushAt = now;
      snap = structuredClone(run);
      return run;
    }
    const dirty = bodyHash(run, final) !== run.pushedHash;
    if (mode !== "explicit" && !dirty) {
      result = "clean";
      return undefined;
    }
    if ((mode === "hook" || mode === "start") && now - (run.lastPushAt ?? 0) < throttleMs()) {
      result = "throttled";
      return undefined;
    }
    run.lastPushAt = now;
    snap = structuredClone(run);
    return run;
  });
  if (!snap) return { result };
  const s: Run = snap;

  if (s.local) {
    try {
      if (!s.issueId) {
        const c = await client.request(AGENT_START, { id: s.identifier });
        if (!c.issue) {
          updateRun(key, (r) => (r && r.commentId === s.commentId ? null : undefined));
          return { result: "missing_issue" };
        }
        s.issueId = c.issue.id;
        s.identifier = c.issue.identifier;
        s.runBy = c.viewer.name;
      }
      const body = render(s, final);
      let url: string;
      try {
        // Idempotent at this level: the id is stored in the run, and a repeat falls back to an update.
        const d = await client.request(COMMENT_CREATE, { input: { id: s.commentId, issueId: s.issueId, body } }, { idempotent: true });
        url = d.commentCreate.comment.url;
      } catch (e) {
        // The comment id is ours: if an earlier attempt did create it, an update finishes the job.
        try {
          const d = await client.request(COMMENT_UPDATE, { id: s.commentId, input: { body } }, { idempotent: true });
          url = d.commentUpdate.comment.url;
        } catch {
          throw e;
        }
      }
      s.commentUrl = url;
      result = "created";
    } catch (e) {
      updateRun(key, (r) => {
        if (!r || r.commentId !== s.commentId) return undefined;
        delete r.postingSince;
        return r;
      });
      throw e;
    }
  } else {
    await client.request(COMMENT_UPDATE, { id: s.commentId, input: { body: render(s, final) } }, { idempotent: true });
    result = "updated";
  }

  const stored = updateRun(key, (r) => {
    if (!r || r.commentId !== s.commentId) return undefined;
    delete r.local;
    delete r.postingSince;
    r.issueId = s.issueId;
    r.identifier = s.identifier;
    r.runBy = s.runBy;
    r.commentUrl = s.commentUrl;
    r.pushedHash = bodyHash(s, final);
    return r;
  });
  return { result, run: stored ?? s };
}

/**
 * A run hooks started from a branch whose issue isn't known yet (no cached team key matched): ask
 * Linear once, with the same rules as `@branch` (src/branch.ts). "missing" drops the run and
 * remembers the branch, so it isn't looked up again.
 */
export async function resolvePending(key: string, ctx: Context): Promise<"ok" | "missing" | "busy"> {
  const now = Date.now();
  let branch: string | undefined;
  updateRun(key, (r) => {
    if (!r || !r.local || r.identifier || !r.branch) return undefined;
    if (r.resolvingSince && now - r.resolvingSince < 30_000) return undefined;
    r.resolvingSince = now;
    branch = r.branch;
    return r;
  });
  if (!branch) {
    const r = getRun(key);
    return !r || r.identifier ? "ok" : "busy";
  }
  const b: string = branch;
  let id: string;
  try {
    id = await resolveRef(ctx, `@branch:${b}`);
  } catch (e) {
    if (e instanceof LinError && e.code === "not_found") {
      updateRun(key, (r) => (r && !r.identifier ? null : undefined));
      updateMeta(key, (m) => ({ ...m, miss: { branch: b, at: Date.now() } }));
      return "missing";
    }
    updateRun(key, (r) => {
      if (!r) return undefined;
      delete r.resolvingSince;
      return r;
    });
    throw e;
  }
  updateRun(key, (r) => {
    if (!r) return undefined;
    r.identifier = id;
    delete r.resolvingSince;
    return r;
  });
  return "ok";
}

/** Remember a finished run so hooks don't autostart it again in the same session. */
export function markEnded(key: string, run: Run) {
  updateMeta(key, (m) => ({ ...m, ended: { identifier: run.identifier, sessionId: run.sessionId, at: Date.now() } }));
}

/** The label shown in the comment: --agent, then $LIN_AGENT_NAME, then what the environment says. */
export function detectAgent(): string {
  if (process.env.LIN_AGENT_NAME) return process.env.LIN_AGENT_NAME;
  if (process.env.CLAUDECODE === "1") return "Claude Code";
  if (Object.keys(process.env).some((k) => k.startsWith("CODEX_"))) return "Codex";
  if (process.env.OPENCODE) return "OpenCode";
  return "Coding agent";
}

export function newRun(identifier: string, agent: string): Run {
  return {
    issueId: "",
    identifier,
    commentId: crypto.randomUUID(), // client-chosen id: a retried create cannot make a second comment
    commentUrl: "",
    agent,
    runBy: "",
    startedAt: new Date().toISOString(),
    plan: phasePlan(),
    active: 0,
    notes: [],
    local: true,
    status: "working",
    planSource: "phase",
  };
}
