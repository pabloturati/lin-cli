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
  url: null,
  branchName: null,
  description: "withDescription",
  createdAt: null,
  updatedAt: null,
};

export interface FieldSelection {
  /** The fields to print, in the order asked; undefined = the command's default set. */
  fields?: string[];
  /** @include variables to send; empty = use the document's defaults. */
  vars: Partial<Record<IncludeVar, boolean>>;
}

/** Parses `--fields a,b,c`. Unknown names are exit 2 `unknown_field` with the valid list. */
export function selectFields(raw: string | undefined, extra: string[] = []): FieldSelection {
  if (raw === undefined) return { vars: {} };
  const valid = [...Object.keys(FIELDS), ...extra];
  const fields = [...new Set(raw.split(",").map((f) => f.trim()).filter(Boolean))];
  if (!fields.length) throw new LinError("unknown_field", EXIT.usage, "--fields is empty", `valid: ${valid.join(", ")}`, { candidates: valid });
  const bad = fields.filter((f) => !valid.includes(f));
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

/** Keeps only the asked fields, in the asked order. */
export function pick(obj: Record<string, unknown>, fields: string[] | undefined): Record<string, unknown> {
  if (!fields) return obj;
  return Object.fromEntries(fields.map((f) => [f, obj[f] ?? null]));
}
