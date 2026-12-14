import type { StateNode } from "./api/queries.ts";
import { EXIT, LinError } from "./errors.ts";

const OPEN = new Set(["triage", "backlog", "unstarted", "started"]);
const CLOSED = new Set(["completed", "canceled"]);
const TYPES = new Set([...OPEN, ...CLOSED]);

/** Exact name, then state type, then unique prefix. Ambiguity is an error, never a guess. */
export function resolveState(states: StateNode[], raw: string): StateNode {
  const v = raw.toLowerCase();
  const exact = states.filter((s) => s.name.toLowerCase() === v);
  if (exact.length === 1) return exact[0]!;
  if (TYPES.has(v)) {
    const ofType = states.filter((s) => s.type === v).sort((a, b) => a.position - b.position);
    if (ofType[0]) return ofType[0];
  }
  const prefix = states.filter((s) => s.name.toLowerCase().startsWith(v));
  if (prefix.length === 1) return prefix[0]!;
  const candidates = states.map((s) => s.name);
  throw new LinError(
    prefix.length > 1 ? "ambiguous" : "unknown_state",
    EXIT.usage,
    `${prefix.length > 1 ? "ambiguous" : "unknown"} state: ${raw}`,
    `valid: ${candidates.join(", ")}`,
    { candidates },
  );
}

/** Filter values for `issue list --state`: a state type, a name, or open/closed. */
export function stateFilter(raw: string): Record<string, unknown> {
  const v = raw.toLowerCase();
  if (v === "open") return { type: { in: [...OPEN] } };
  if (v === "closed") return { type: { in: [...CLOSED] } };
  if (TYPES.has(v)) return { type: { eq: v } };
  return { name: { eqIgnoreCase: raw } };
}
