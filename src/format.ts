import type { IssueNode } from "./api/queries.ts";

const date = (iso: string) => iso.slice(0, 10);

/** Compact, identifier-first, one line per issue: what an agent reads cheaply (§3.5). */
export function issueLine(i: IssueNode): string {
  const who = i.assignee ? i.assignee.displayName : "unassigned";
  return [i.identifier, i.state.name, i.priorityLabel, who, i.title, `updated ${date(i.updatedAt)}`].join("  ");
}

export function issueBlock(i: IssueNode): string {
  const lines = [
    `${i.identifier}  ${i.title}`,
    `state: ${i.state.name} (${i.state.type})   priority: ${i.priorityLabel}   assignee: ${i.assignee?.displayName ?? "unassigned"}`,
    `team: ${i.team.key}   labels: ${i.labels.nodes.map((l) => l.name).join(", ") || "none"}${i.parent ? `   parent: ${i.parent.identifier}` : ""}`,
    `branch: ${i.branchName}`,
    `url: ${i.url}`,
    `created ${date(i.createdAt)}   updated ${date(i.updatedAt)}`,
  ];
  if (i.description) lines.push("", "--- description ---", i.description.trimEnd());
  for (const c of i.comments?.nodes ?? []) {
    lines.push("", `--- comment ${c.id} by ${c.user?.displayName ?? "unknown"} on ${date(c.createdAt)} ---`, c.body.trimEnd());
  }
  return lines.join("\n");
}

/** JSON shape: Linear's own field names, flattened where it helps (§3.5). */
export function issueJson(i: IssueNode) {
  return {
    identifier: i.identifier,
    id: i.id,
    title: i.title,
    state: i.state.name,
    stateType: i.state.type,
    priority: i.priority,
    priorityLabel: i.priorityLabel,
    assignee: i.assignee?.displayName ?? null,
    team: i.team.key,
    labels: i.labels.nodes.map((l) => l.name),
    url: i.url,
    branchName: i.branchName,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
    ...(i.description !== undefined ? { description: i.description } : {}),
    ...(i.parent !== undefined ? { parent: i.parent?.identifier ?? null } : {}),
    ...(i.comments
      ? {
          comments: i.comments.nodes.map((c) => ({
            id: c.id,
            author: c.user?.displayName ?? null,
            createdAt: c.createdAt,
            body: c.body,
          })),
        }
      : {}),
  };
}
