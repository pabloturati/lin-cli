import { INCLUDE_VARS, type IncludeVar } from "./api/queries.ts";
import { EXIT, LinError } from "./errors.ts";

/**
 * The JSON field vocabulary (proposal §3.5), Linear's own names. Each maps to the @include variable that
 * makes Linear resolve it, or null for scalars that are always selected (they cost nothing).
 */
export const FIELDS: Record<string, IncludeVar | null> = {
  identifier: null,
  id: null,
  title: null,
  state: "withState",
  stateType: "withState",
  priority: null,
  priorityLabel: null,
  assignee: "withAssignee",
  team: "withTeam",
  labels: "withLabels",
  project: "withProject",
  milestone: "withMilestone",
  cycle: "withCycle",
  estimate: null,
  dueDate: null,
  parent: "withParent",
  relations: "withRelations",
  blocked: "withRelations",
  delegate: "withDelegate",
  creator: "withCreator",
  // Stable ids (docs/CONTRACT.md §6): opt-in, each resolved by the same include variable as its name.
  teamId: "withTeam",
  stateId: "withState",
  assigneeId: "withAssignee",
  delegateId: "withDelegate",
  creatorId: "withCreator",
  projectId: "withProject",
  milestoneId: "withMilestone",
  cycleId: "withCycle",
  parentId: "withParent",
  labelIds: null,
  // Identity and lifecycle scalars: opt-in, always selected, so they cost nothing.
  number: null,
  previousIdentifiers: null,
  startedAt: null,
  completedAt: null,
  canceledAt: null,
  archivedAt: null,
  triagedAt: null,
  url: null,
  branchName: null,
  description: "withDescription",
  createdAt: null,
  updatedAt: null,
};

/** Keys that appear only when `--fields` names them: the default sets stay as they were in contract 1. */
export const OPT_IN = new Set([
  "teamId", "stateId", "assigneeId", "delegateId", "creatorId", "projectId", "milestoneId", "cycleId", "parentId", "labelIds",
  "number", "previousIdentifiers", "startedAt", "completedAt", "canceledAt", "archivedAt", "triagedAt",
]);

/** `--fields ids`: every stable id, plus the issue's own. */
export const ID_FIELDS = ["id", "teamId", "stateId", "assigneeId", "delegateId", "projectId", "milestoneId", "cycleId", "parentId", "labelIds", "creatorId"];

export interface FieldSelection {
  /** The fields to print, in the order asked; undefined = the command's default set. */
  fields?: string[];
  /** @include variables to send; empty = use the document's defaults. */
  vars: Partial<Record<IncludeVar, boolean>>;
}

/** Parses `--fields a,b,c`. Unknown names are exit 2 `unknown_field` with the valid list. */
export function selectFields(raw: string | undefined, extra: string[] = []): FieldSelection {
  if (raw === undefined) return { vars: {} };
  const valid = [...Object.keys(FIELDS), "ids", ...extra];
  const fields = [...new Set(raw.split(",").map((f) => f.trim()).filter(Boolean).flatMap((f) => (f === "ids" ? ID_FIELDS : [f])))];
  if (!fields.length) throw new LinError("unknown_field", EXIT.usage, "--fields is empty", `valid: ${valid.join(", ")}`, { candidates: valid });
  const bad = fields.filter((f) => !valid.includes(f) && !ID_FIELDS.includes(f));
  if (bad.length) {
    throw new LinError("unknown_field", EXIT.usage, `unknown field${bad.length > 1 ? "s" : ""}: ${bad.join(", ")}`, `valid: ${valid.join(", ")}`, {
      candidates: valid,
    });
  }
  const vars = Object.fromEntries(INCLUDE_VARS.map((v) => [v, false])) as Record<IncludeVar, boolean>;
  for (const f of fields) {
    const v = FIELDS[f];
    if (v) vars[v] = true;
  }
  return { fields, vars };
}

/**
 * Keeps only the asked fields, in the asked order (without `--fields`: the default set, so no opt-in
 * keys). `incomplete` is added whenever it is non-empty: a caller must always see it (CONTRACT §5).
 * `relationsIncludeArchived` is added whenever `relations` or `blocked` is printed: it says what they were read with.
 */
export function pick(obj: Record<string, unknown>, fields: string[] | undefined): Record<string, unknown> {
  const incomplete = Array.isArray(obj.incomplete) && obj.incomplete.length ? { incomplete: obj.incomplete } : {};
  if (!fields) return { ...Object.fromEntries(Object.entries(obj).filter(([k]) => !OPT_IN.has(k) && k !== "incomplete")), ...incomplete };
  const evidence = (fields.includes("relations") || fields.includes("blocked")) && typeof obj.relationsIncludeArchived === "boolean"
    ? { relationsIncludeArchived: obj.relationsIncludeArchived }
    : {};
  return { ...Object.fromEntries(fields.map((f) => [f, obj[f] ?? null])), ...evidence, ...incomplete };
}
