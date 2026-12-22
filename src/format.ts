import type { IssueNode } from "./api/queries.ts";

const date = (iso: string) => iso.slice(0, 10);

/** The other issue of a relation, with its current state type (a scheduler needs it to tell open from done). */
export interface RelatedIssue {
  relationId: string;
  issueId: string;
  identifier: string;
  stateType: string;
}

export interface Relations {
  blocks: RelatedIssue[];
  blockedBy: RelatedIssue[];
  related: RelatedIssue[];
  duplicateOf: RelatedIssue[];
  duplicatedBy: RelatedIssue[];
  /** Only with `--include-similar`: Linear marks the type deprecated (CONTRACT §6). It never affects `blocked`. */
  similar?: RelatedIssue[];
}

/** What a read asked for, beyond the fields: it decides which relation lists and evidence keys are printed. */
export interface ViewOptions {
  /** `--include-similar` (issue view, issue list). */
  includeSimilar?: boolean;
  /** `--include-archived`: lin asked Linear for archived relations in this read (main request and follow-ups). */
  includeArchived?: boolean;
}

/**
 * Both directions, from Linear's two lists: `relations` (this issue is the source) and `inverseRelations`
 * (this issue is the target). There is no blocked-by type: "A blocked by B" is B --blocks--> A.
 */
export function relationsOf(i: IssueNode, opts: ViewOptions = {}): Relations | undefined {
  if (!i.relations && !i.inverseRelations) return undefined;
  const r: Relations = { blocks: [], blockedBy: [], related: [], duplicateOf: [], duplicatedBy: [] };
  // Only entries of the type `similar` are ever left out, and only when it was not asked for.
  const similar: RelatedIssue[] | undefined = opts.includeSimilar ? (r.similar = []) : undefined;
  const entry = (relationId: string, o: { id: string; identifier: string; state?: { type: string } | null }): RelatedIssue => ({
    relationId,
    issueId: o.id,
    identifier: o.identifier,
    stateType: o.state?.type ?? "unknown",
  });
  for (const n of i.relations?.nodes ?? []) {
    const e = entry(n.id, n.relatedIssue);
    if (n.type === "blocks") r.blocks.push(e);
    else if (n.type === "related") r.related.push(e);
    else if (n.type === "similar") similar?.push(e);
    else if (n.type === "duplicate") r.duplicateOf.push(e);
  }
  for (const n of i.inverseRelations?.nodes ?? []) {
    const e = entry(n.id, n.issue);
    if (n.type === "blocks") r.blockedBy.push(e);
    else if (n.type === "related" && !r.related.some((x) => x.issueId === e.issueId)) r.related.push(e);
    else if (n.type === "similar" && similar && !similar.some((x) => x.issueId === e.issueId)) similar.push(e);
    else if (n.type === "duplicate") r.duplicatedBy.push(e);
  }
  return r;
}

/**
 * A blocker that is completed, canceled or a duplicate no longer blocks. PROVISIONAL for `duplicate`: Linear's
 * semantics for duplicate-type states are not verified (CONTRACT §6). Anything else, including a missing state
 * ("unknown") and a type lin does not know, counts as open: unknown evidence is never "not blocked".
 */
const CLOSED_TYPES = new Set(["completed", "canceled", "duplicate"]);
export const isOpen = (stateType: string) => !CLOSED_TYPES.has(stateType);

/**
 * Whether an open issue blocks this one. null when the relations could not be read in full: the caller
 * must not guess (CONTRACT §6). Only defined when relations were fetched.
 */
export function blockedOf(i: IssueNode): boolean | null | undefined {
  const r = relationsOf(i);
  if (!r) return undefined;
  if (i.incomplete?.includes("relations")) return null;
  return r.blockedBy.some((b) => isOpen(b.stateType));
}

const cycleText = (c: { number: number; name: string | null }) => (c.name ? `${c.number} (${c.name})` : String(c.number));

/** Compact, identifier-first, one line per issue: what an agent reads cheaply (§3.5). */
export function issueLine(i: IssueNode): string {
  const who = i.assignee ? i.assignee.displayName : "unassigned";
  return [i.identifier, i.state?.name, i.priorityLabel, i.assignee !== undefined ? who : undefined, i.title, `updated ${date(i.updatedAt)}`]
    .filter((x) => x !== undefined)
    .join("  ");
}

export function issueBlock(i: IssueNode, opts: ViewOptions = {}): string {
  const parts = (xs: (string | false | undefined | null)[]) => xs.filter(Boolean).join("   ");
  const lines = [
    `${i.identifier}  ${i.title}`,
    parts([
      i.state && `state: ${i.state.name} (${i.state.type})`,
      `priority: ${i.priorityLabel}`,
      i.assignee !== undefined && `assignee: ${i.assignee?.displayName ?? "unassigned"}`,
      i.delegate && `delegate: ${i.delegate.displayName}`,
    ]),
    parts([
      i.team && `team: ${i.team.key}`,
      i.labels && `labels: ${i.labels.nodes.map((l) => l.name).join(", ") || "none"}`,
      i.parent && `parent: ${i.parent.identifier}`,
    ]),
    parts([
      i.project && `project: ${i.project.name}`,
      i.projectMilestone && `milestone: ${i.projectMilestone.name}`,
      i.cycle && `cycle: ${cycleText(i.cycle)}`,
      i.estimate !== null && `estimate: ${i.estimate}`,
      i.dueDate && `due: ${i.dueDate}`,
    ]),
  ];
  const r = relationsOf(i, opts);
  if (r) {
    const names = (xs: RelatedIssue[]) => xs.map((x) => `${x.identifier} (${x.stateType})`).join(", ");
    lines.push(
      parts([
        r.blocks.length > 0 && `blocks: ${names(r.blocks)}`,
        r.blockedBy.length > 0 && `blocked by: ${names(r.blockedBy)}`,
        r.related.length > 0 && `related: ${names(r.related)}`,
        (r.similar?.length ?? 0) > 0 && `similar: ${names(r.similar!)}`,
        r.duplicateOf.length > 0 && `duplicate of: ${names(r.duplicateOf)}`,
        r.duplicatedBy.length > 0 && `duplicated by: ${names(r.duplicatedBy)}`,
      ]),
    );
  }
  if (i.incomplete?.length) lines.push(`incomplete: ${i.incomplete.join(", ")} (not all were read; do not act on them)`);
  lines.push(`branch: ${i.branchName}`, `url: ${i.url}`, `created ${date(i.createdAt)}   updated ${date(i.updatedAt)}`);
  const out = lines.filter(Boolean);
  // Bodies are indented, so text in them can never pass for a `--- comment … ---` delimiter (security L6).
  const body = (s: string) => s.trimEnd().replace(/^/gm, "  ");
  if (i.description) out.push("", "--- description ---", body(i.description));
  for (const c of i.comments?.nodes ?? []) {
    out.push("", `--- comment ${c.id} by ${c.user?.displayName ?? "unknown"} on ${date(c.createdAt)} ---`, body(c.body));
  }
  return out.join("\n");
}

/**
 * JSON shape: Linear's own field names, flattened where it helps (CONTRACT §6). Every key that could be
 * built from what was fetched is here, opt-in ones included; `pick` (src/fields.ts) then keeps the default
 * set or the asked fields, so the default output of each command stays the same.
 */
export function issueJson(i: IssueNode, opts: ViewOptions = {}): Record<string, unknown> {
  const o: Record<string, unknown> = { identifier: i.identifier, id: i.id, title: i.title };
  o.number = i.number;
  o.previousIdentifiers = i.previousIdentifiers;
  if (i.state) {
    o.state = i.state.name;
    o.stateType = i.state.type;
    o.stateId = i.state.id;
  }
  o.priority = i.priority;
  o.priorityLabel = i.priorityLabel;
  if (i.assignee !== undefined) {
    o.assignee = i.assignee?.displayName ?? null;
    o.assigneeId = i.assignee?.id ?? null;
  }
  if (i.delegate !== undefined) {
    o.delegate = i.delegate?.displayName ?? null;
    o.delegateId = i.delegate?.id ?? null;
  }
  if (i.creator !== undefined) {
    o.creator = i.creator?.displayName ?? null;
    o.creatorId = i.creator?.id ?? null;
  }
  if (i.team) {
    o.team = i.team.key;
    o.teamId = i.team.id;
  }
  if (i.labels) o.labels = i.labels.nodes.map((l) => l.name);
  o.labelIds = i.labelIds;
  if (i.project !== undefined) {
    o.project = i.project?.name ?? null;
    o.projectId = i.project?.id ?? null;
  }
  if (i.projectMilestone !== undefined) {
    o.milestone = i.projectMilestone?.name ?? null;
    o.milestoneId = i.projectMilestone?.id ?? null;
  }
  if (i.cycle !== undefined) {
    o.cycle = i.cycle ? { number: i.cycle.number, name: i.cycle.name } : null;
    o.cycleId = i.cycle?.id ?? null;
  }
  o.estimate = i.estimate;
  o.dueDate = i.dueDate;
  if (i.parent !== undefined) {
    o.parent = i.parent?.identifier ?? null;
    o.parentId = i.parent?.id ?? null;
  }
  const r = relationsOf(i, opts);
  if (r) {
    o.relations = r;
    o.blocked = blockedOf(i);
    // Evidence for `blocked` and `relations` (CONTRACT §5): whether lin asked Linear for archived relations in this read.
    o.relationsIncludeArchived = opts.includeArchived === true;
  }
  o.url = i.url;
  o.branchName = i.branchName;
  o.createdAt = i.createdAt;
  o.updatedAt = i.updatedAt;
  o.startedAt = i.startedAt;
  o.completedAt = i.completedAt;
  o.canceledAt = i.canceledAt;
  o.archivedAt = i.archivedAt;
  o.triagedAt = i.triagedAt;
  if (i.description !== undefined) o.description = i.description;
  if (i.comments) {
    o.comments = i.comments.nodes.map((c) => ({
      id: c.id,
      author: c.user?.displayName ?? null,
      createdAt: c.createdAt,
      body: c.body,
    }));
  }
  if (i.incomplete?.length) o.incomplete = i.incomplete;
  return o;
}
