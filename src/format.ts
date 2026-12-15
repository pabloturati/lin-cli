import type { IssueNode } from "./api/queries.ts";

const date = (iso: string) => iso.slice(0, 10);

export interface Relations {
  blocks: string[];
  blockedBy: string[];
  related: string[];
  duplicateOf: string | null;
  duplicatedBy: string[];
}

/**
 * Both directions, from Linear's two lists: `relations` (this issue is the source) and `inverseRelations`
 * (this issue is the target). There is no blocked-by type: "A blocked by B" is B --blocks--> A.
 */
export function relationsOf(i: IssueNode): Relations | undefined {
  if (!i.relations && !i.inverseRelations) return undefined;
  const r: Relations = { blocks: [], blockedBy: [], related: [], duplicateOf: null, duplicatedBy: [] };
  for (const n of i.relations?.nodes ?? []) {
    const other = n.relatedIssue.identifier;
    if (n.type === "blocks") r.blocks.push(other);
    else if (n.type === "related") r.related.push(other);
    else if (n.type === "duplicate") r.duplicateOf = other;
  }
  for (const n of i.inverseRelations?.nodes ?? []) {
    const other = n.issue.identifier;
    if (n.type === "blocks") r.blockedBy.push(other);
    else if (n.type === "related" && !r.related.includes(other)) r.related.push(other);
    else if (n.type === "duplicate") r.duplicatedBy.push(other);
  }
  return r;
}

const cycleText = (c: { number: number; name: string | null }) => (c.name ? `${c.number} (${c.name})` : String(c.number));

/** Compact, identifier-first, one line per issue: what an agent reads cheaply (§3.5). */
export function issueLine(i: IssueNode): string {
  const who = i.assignee ? i.assignee.displayName : "unassigned";
  return [i.identifier, i.state?.name, i.priorityLabel, i.assignee !== undefined ? who : undefined, i.title, `updated ${date(i.updatedAt)}`]
    .filter((x) => x !== undefined)
    .join("  ");
}

export function issueBlock(i: IssueNode): string {
  const parts = (xs: (string | false | undefined | null)[]) => xs.filter(Boolean).join("   ");
  const lines = [
    `${i.identifier}  ${i.title}`,
    parts([
      i.state && `state: ${i.state.name} (${i.state.type})`,
      `priority: ${i.priorityLabel}`,
      i.assignee !== undefined && `assignee: ${i.assignee?.displayName ?? "unassigned"}`,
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
  const r = relationsOf(i);
  if (r) {
    lines.push(
      parts([
        r.blocks.length > 0 && `blocks: ${r.blocks.join(", ")}`,
        r.blockedBy.length > 0 && `blocked by: ${r.blockedBy.join(", ")}`,
        r.related.length > 0 && `related: ${r.related.join(", ")}`,
        r.duplicateOf && `duplicate of: ${r.duplicateOf}`,
        r.duplicatedBy.length > 0 && `duplicated by: ${r.duplicatedBy.join(", ")}`,
      ]),
    );
  }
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
 * JSON shape: Linear's own field names, flattened where it helps (§3.5). A field appears when it was
 * fetched, so the default sets differ per command and `--fields` narrows further (see fields.ts).
 */
export function issueJson(i: IssueNode): Record<string, unknown> {
  const o: Record<string, unknown> = { identifier: i.identifier, id: i.id, title: i.title };
  if (i.state) {
    o.state = i.state.name;
    o.stateType = i.state.type;
  }
  o.priority = i.priority;
  o.priorityLabel = i.priorityLabel;
  if (i.assignee !== undefined) o.assignee = i.assignee?.displayName ?? null;
  if (i.team) o.team = i.team.key;
  if (i.labels) o.labels = i.labels.nodes.map((l) => l.name);
  if (i.project !== undefined) o.project = i.project?.name ?? null;
  if (i.projectMilestone !== undefined) o.milestone = i.projectMilestone?.name ?? null;
  if (i.cycle !== undefined) o.cycle = i.cycle ? { number: i.cycle.number, name: i.cycle.name } : null;
  o.estimate = i.estimate;
  o.dueDate = i.dueDate;
  if (i.parent !== undefined) o.parent = i.parent?.identifier ?? null;
  const r = relationsOf(i);
  if (r) o.relations = r;
  o.url = i.url;
  o.branchName = i.branchName;
  o.createdAt = i.createdAt;
  o.updatedAt = i.updatedAt;
  if (i.description !== undefined) o.description = i.description;
  if (i.comments) {
    o.comments = i.comments.nodes.map((c) => ({
      id: c.id,
      author: c.user?.displayName ?? null,
      createdAt: c.createdAt,
      body: c.body,
    }));
  }
  return o;
}
