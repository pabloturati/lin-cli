import type { StateNode } from "./api/queries.ts";
import { EXIT, LinError } from "./errors.ts";
import { isUuid } from "./refs.ts";

const OPEN = new Set(["triage", "backlog", "unstarted", "started"]);
const CLOSED = new Set(["completed", "canceled", "duplicate"]);
const TYPES = new Set([...OPEN, ...CLOSED]);

/** What `issue list --state` takes besides names: open, closed and the state types. */
export const STATE_KEYWORDS = new Set(["open", "closed", ...TYPES]);

/** Exact name, then state type, then unique prefix. Ambiguity is an error, never a guess. */
export function resolveState(states: StateNode[], raw: string): StateNode {
  const v = raw.trim().toLowerCase();
  const exact = states.filter((s) => s.name.toLowerCase() === v);
  if (exact.length === 1) return exact[0]!;
  if (TYPES.has(v)) {
    const ofType = states.filter((s) => s.type === v).sort((a, b) => a.position - b.position);
    if (ofType[0]) return ofType[0];
  }
  const prefix = v ? states.filter((s) => s.name.toLowerCase().startsWith(v)) : [];
  if (prefix.length === 1) return prefix[0]!;
  const ambiguous = prefix.length > 1;
  // An ambiguous name lists only what it matched; an unknown one lists every state.
  const candidates = (ambiguous ? prefix : states).map((s) => s.name);
  throw new LinError(
    ambiguous ? "ambiguous" : "unknown_state",
    EXIT.usage,
    `${ambiguous ? "ambiguous" : "unknown"} state: ${raw}`,
    `${ambiguous ? "candidates" : "valid"}: ${candidates.join(", ")}`,
    { candidates },
  );
}

/**
 * Generic name → item: a UUID matching an id, then exact name, then unique prefix, all case-insensitive.
 * Unknown is `unknown_<kind>`, more than one match is `ambiguous`; both exit 2 and list the candidates.
 */
export function resolveName<T extends { id: string }>(
  items: T[],
  raw: string,
  kind: string,
  nameOf: (t: T) => string = (t) => (t as unknown as { name: string }).name,
): T {
  const v = raw.trim().toLowerCase();
  if (isUuid(v)) {
    const byId = items.find((i) => i.id.toLowerCase() === v);
    if (byId) return byId;
  }
  const exact = items.filter((i) => nameOf(i).toLowerCase() === v);
  if (exact.length === 1) return exact[0]!;
  const matches = exact.length > 1 ? exact : items.filter((i) => nameOf(i).toLowerCase().startsWith(v));
  if (matches.length === 1) return matches[0]!;
  const ambiguous = matches.length > 1;
  const candidates = (ambiguous ? matches : items).map(nameOf);
  throw new LinError(
    ambiguous ? "ambiguous" : `unknown_${kind}`,
    EXIT.usage,
    `${ambiguous ? "ambiguous" : "unknown"} ${kind}: ${raw}`,
    candidates.length ? `${ambiguous ? "candidates" : "valid"}: ${candidates.join(", ")}` : `this team has no ${kind}s`,
    { candidates },
  );
}

export interface UserLike {
  id: string;
  name: string;
  displayName: string;
  email: string;
}

/** `--assignee` values that are not user names. */
export const isAssigneeKeyword = (raw: string) => ["me", "none"].includes(raw.trim().toLowerCase());

/**
 * A user by display name, name or email: a UUID matching an id, then an exact match on any of the three,
 * then a unique prefix of any of them, all case-insensitive. Unknown is `unknown_user`, more than one
 * person is `ambiguous`; both exit 2 and list display names (what --assignee takes) as candidates.
 */
export function resolveUser<T extends UserLike>(users: T[], raw: string): T {
  const v = raw.trim().toLowerCase();
  if (isUuid(v)) {
    const byId = users.find((u) => u.id.toLowerCase() === v);
    if (byId) return byId;
  }
  const { exact, matches } = matchUsers(users, raw);
  if (exact.length === 1) return exact[0]!;
  if (matches.length === 1) return matches[0]!;
  const ambiguous = matches.length > 1;
  const candidates = (ambiguous ? matches : users).map((u) => u.displayName);
  throw new LinError(
    ambiguous ? "ambiguous" : "unknown_user",
    EXIT.usage,
    `${ambiguous ? "ambiguous" : "unknown"} user: ${raw}`,
    ambiguous ? `candidates: ${candidates.join(", ")}` : `valid: ${[...candidates, "me", "none"].join(", ")}`,
    { candidates },
  );
}

/**
 * The users a name matches: `exact` on display name, name or email; `matches` is the exact ones when there are
 * any (even several), else the unique-prefix candidates. All case-insensitive.
 */
export function matchUsers<T extends UserLike>(users: T[], raw: string): { exact: T[]; matches: T[] } {
  const v = raw.trim().toLowerCase();
  const keys = (u: T) => [u.displayName, u.name, u.email].filter(Boolean).map((s) => s.toLowerCase());
  const exact = v ? users.filter((u) => keys(u).includes(v)) : [];
  const matches = exact.length > 0 ? exact : v ? users.filter((u) => keys(u).some((k) => k.startsWith(v))) : [];
  return { exact, matches };
}

export interface LabelNode {
  id: string;
  name: string;
  isGroup: boolean;
  parent: { name: string } | null;
}

/** "Group/Child" for a label inside a group, so same-named children in two groups stay distinguishable. */
export const labelName = (l: Pick<LabelNode, "name" | "parent">) => (l.parent ? `${l.parent.name}/${l.name}` : l.name);

/**
 * Labels: groups are not assignable. "Child" or "Group/Child" both work; a bare group name is an error
 * that lists the group's labels.
 */
export function resolveLabel(labels: LabelNode[], raw: string): LabelNode {
  const assignable = labels.filter((l) => !l.isGroup);
  const v = raw.trim().toLowerCase();
  const one = (list: LabelNode[]) => (list.length === 1 ? list[0] : undefined);
  const byId = isUuid(v) ? assignable.find((l) => l.id.toLowerCase() === v) : undefined;
  if (byId) return byId;
  const exactFull = one(assignable.filter((l) => labelName(l).toLowerCase() === v));
  if (exactFull) return exactFull;
  const exactBare = assignable.filter((l) => l.name.toLowerCase() === v);
  if (exactBare.length === 1) return exactBare[0]!;
  const group = labels.find((l) => l.isGroup && l.name.toLowerCase() === v);
  if (group && !exactBare.length) {
    const children = assignable.filter((l) => l.parent?.name === group.name).map(labelName);
    throw new LinError("unknown_label", EXIT.usage, `${group.name} is a label group, not a label`, `pick one of: ${children.join(", ")}`, {
      candidates: children,
    });
  }
  const matches = exactBare.length
    ? exactBare
    : assignable.filter((l) => labelName(l).toLowerCase().startsWith(v) || l.name.toLowerCase().startsWith(v));
  if (matches.length === 1) return matches[0]!;
  const ambiguous = matches.length > 1;
  const candidates = (ambiguous ? matches : assignable).map(labelName);
  throw new LinError(
    ambiguous ? "ambiguous" : "unknown_label",
    EXIT.usage,
    `${ambiguous ? "ambiguous" : "unknown"} label: ${raw}`,
    `${ambiguous ? "candidates" : "valid"}: ${candidates.join(", ") || "none"}`,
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
