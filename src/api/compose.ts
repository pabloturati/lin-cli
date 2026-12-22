/**
 * Aliased mutations built at run time: several issueBatchUpdate groups, or an issue write plus its
 * relations, in ONE request. The field selections match ISSUE_BATCH_TEMPLATE / ISSUE_CREATE / ISSUE_UPDATE
 * (codegen-validated); the composed text is validated against the schema in test/codegen.test.ts.
 *
 * Linear behaviour [live, 2026-12-14]: if any aliased mutation fails (bad id, argument validation), the
 * response is `data: null` with the error's `path` naming the alias, and NONE of the request is applied,
 * including aliases that ran before it. A payload with `success: false` is the only partial outcome.
 */
import type {
  IssueBatchTemplateMutation,
  IssueCreateInput,
  IssueCreateMutation,
  IssueRelationCreateInput,
  IssueUpdateInput,
  IssueUpdateMutation,
} from "../gql/graphql.ts";
import type { GraphQLError, LinearClient, RequestOptions } from "./client.ts";
import { INCLUDE_VARS, ISSUE_FIELDS, type IncludeVar } from "./queries.ts";

export type BatchPayload = IssueBatchTemplateMutation["issueBatchUpdate"];
export type RelationPayload = IssueBatchTemplateMutation["issueRelationCreate"];
export type IssuePayload = IssueUpdateMutation["issueUpdate"] | IssueCreateMutation["issueCreate"];

/** Same defaults as the single-issue mutations: everything but description and relations. */
const DEFAULTS: Record<IncludeVar, boolean> = {
  withDescription: false,
  withState: true,
  withAssignee: true,
  withTeam: true,
  withLabels: true,
  withProject: true,
  withMilestone: true,
  withCycle: true,
  withParent: true,
  withRelations: false,
  withDelegate: false,
  withCreator: false,
};

const ISSUE_SELECTION = "{ success issue { ...IssueFields } }";
const BATCH_SELECTION = "{ success issues { ...IssueFields } }";
const RELATION_SELECTION = "{ success issueRelation { id type issue { id identifier } relatedIssue { id identifier } } }";

export type StepKind = "create" | "update" | "batch" | "relation";

export class Composer {
  private readonly defs: string[] = [];
  private readonly fields: string[] = [];
  private usesFragment = false;
  readonly steps: { alias: string; kind: StepKind }[] = [];
  readonly variables: Record<string, unknown> = {};

  constructor(private readonly name: string) {}

  create(alias: string, input: IssueCreateInput) {
    this.add(alias, "create", [`$${alias}: IssueCreateInput!`], `issueCreate(input: $${alias}) ${ISSUE_SELECTION}`);
    this.variables[alias] = input;
  }

  update(alias: string, id: string, input: IssueUpdateInput) {
    this.add(
      alias,
      "update",
      [`$${alias}Id: String!`, `$${alias}: IssueUpdateInput!`],
      `issueUpdate(id: $${alias}Id, input: $${alias}) ${ISSUE_SELECTION}`,
    );
    this.variables[`${alias}Id`] = id;
    this.variables[alias] = input;
  }

  batch(alias: string, ids: string[], input: IssueUpdateInput) {
    this.add(
      alias,
      "batch",
      [`$${alias}Ids: [UUID!]!`, `$${alias}: IssueUpdateInput!`],
      `issueBatchUpdate(ids: $${alias}Ids, input: $${alias}) ${BATCH_SELECTION}`,
    );
    this.variables[`${alias}Ids`] = ids;
    this.variables[alias] = input;
  }

  relation(alias: string, input: IssueRelationCreateInput) {
    this.add(alias, "relation", [`$${alias}: IssueRelationCreateInput!`], `issueRelationCreate(input: $${alias}) ${RELATION_SELECTION}`);
    this.variables[alias] = input;
  }

  private add(alias: string, kind: StepKind, defs: string[], field: string) {
    this.steps.push({ alias, kind });
    this.defs.push(...defs);
    this.fields.push(`${alias}: ${field}`);
    if (kind !== "relation") this.usesFragment = true;
  }

  /** The document text. Include variables get the mutation defaults; `--fields` overrides go in variables. */
  build(include: Partial<Record<IncludeVar, boolean>> = {}): { query: string; variables: Record<string, unknown> } {
    const defs = [...this.defs];
    const variables = { ...this.variables };
    if (this.usesFragment) {
      defs.push("$includeArchived: Boolean");
      for (const v of INCLUDE_VARS) defs.push(`$${v}: Boolean! = ${DEFAULTS[v]}`);
      for (const [k, v] of Object.entries(include)) variables[k] = v;
    }
    const query =
      `mutation ${this.name}(${defs.join(", ")}) {\n  ${this.fields.join("\n  ")}\n}` +
      (this.usesFragment ? `\n${String(ISSUE_FIELDS).trim()}\n` : "\n");
    return { query, variables };
  }
}

/** `unknown`: Linear answered, but neither a payload nor an error for this step, so lin cannot tell if it landed. */
export type StepStatus = "ok" | "failed" | "not_applied" | "unknown";

export interface StepResult {
  alias: string;
  kind: StepKind;
  status: StepStatus;
  /** Linear's message for the failed step. */
  error?: string;
  error_code?: string;
  /** The exit code Linear's error maps to. */
  exit?: number;
}

/** Runs the composed mutation and sorts the answer into per-step results. */
export async function runComposed(
  client: LinearClient,
  c: Composer,
  include: Partial<Record<IncludeVar, boolean>>,
  opts: RequestOptions = {},
): Promise<{ data: Record<string, unknown> | null; results: StepResult[]; errors: GraphQLError[] }> {
  const { query, variables } = c.build(include);
  const { data, errors } = await client.requestPartial<Record<string, unknown>>(query, variables, opts);
  const failedAt = new Map<string, GraphQLError>();
  for (const e of errors) if (typeof e.path?.[0] === "string") failedAt.set(e.path[0], e);
  const results = c.steps.map(({ alias, kind }): StepResult => {
    const err = failedAt.get(alias);
    const payload = data?.[alias] as { success?: boolean } | null | undefined;
    // An error inside a payload that says success (a nested read failed): the write itself landed.
    if (err && payload?.success === true) return { alias, kind, status: "ok" };
    if (err) {
      const mapped = client.graphqlError(200, [err]);
      return { alias, kind, status: "failed", error: mapped.message, error_code: mapped.code, exit: mapped.exit };
    }
    // data: null means Linear applied none of the request (see the note at the top).
    if (!data) return { alias, kind, status: "not_applied" };
    if (payload === null || payload === undefined) return { alias, kind, status: "unknown" };
    if (!payload.success) return { alias, kind, status: "failed", error: "Linear did not accept the change" };
    return { alias, kind, status: "ok" };
  });
  return { data, results, errors };
}
