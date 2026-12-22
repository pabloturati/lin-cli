import type { DocumentTypeDecoration } from "@graphql-typed-document-node/core";
import type { RequestOptions } from "../api/client.ts";
import { Composer, runComposed, type BatchPayload, type IssuePayload, type RelationPayload, type StepResult } from "../api/compose.ts";
import {
  COMMENT_BY_ID,
  COMMENT_CREATE,
  ISSUE_CREATE,
  ISSUE_LIST,
  ISSUE_REFS,
  ISSUE_SEARCH,
  ISSUE_UPDATE,
  ISSUE_VIEW,
  type IssueNode,
} from "../api/queries.ts";
import { agentsOf } from "../agents.ts";
import { checkout, checkoutPreflight, resolveRef } from "../branch.ts";
import { completeIssues, type Requester } from "../collections.ts";
import { one, required, str, type Context, type Parsed } from "../context.ts";
import { EXIT, LinError, usage, type ExitCode } from "../errors.ts";
import { pick, selectFields, type FieldSelection } from "../fields.ts";
import { issueBlock, issueJson, issueLine, type ViewOptions } from "../format.ts";
import type { IssueCreateInput, IssueFilter, IssueRelationCreateInput, IssueUpdateInput } from "../gql/graphql.ts";
import { calendarDate, isUuid, priorities, priority, since, teamKeyOf } from "../refs.ts";
import { ListNames } from "../list-names.ts";
import { isAssigneeKeyword, STATE_KEYWORDS } from "../resolve.ts";
import { stripControls } from "../sanitize.ts";
import { Teams } from "../team-info.ts";
import { MAX_LIMIT } from "./index.ts";

/** issueBatchUpdate takes at most 50 ids; bigger groups are split into several aliased batches. */
const BATCH_SIZE = 50;
const MAX_REFS = 250;

const list = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : typeof v === "string" ? [v] : []);
const isNone = (v: string | undefined) => v?.trim().toLowerCase() === "none";

/** `--fields` (implies JSON). View also takes `comments`. */
function fieldsOf(ctx: Context, args: Parsed, extra: string[] = []): FieldSelection & { json: boolean } {
  const sel = selectFields(str(args.values.fields), extra);
  return { ...sel, json: ctx.json || sel.fields !== undefined };
}

/** Reads the rest of any label or relation page that was cut (CONTRACT §5). After a write a failed read is not an error. */
const complete = (ctx: Context, nodes: IssueNode[], soft = false, includeArchived = false) =>
  completeIssues(ctx.client as unknown as Requester, nodes, { warn: (c, m, e) => ctx.warn(c, m, e), soft, includeArchived });

/** What the output functions need: the fields, the mode, and what the read asked for (src/format.ts ViewOptions). */
type OutSel = { json: boolean; fields?: string[] } & ViewOptions;

/**
 * `--NAME TEXT`, `--NAME -` (stdin) or `--NAME-file PATH` (a file, or `-` for stdin): CONTRACT "Text input".
 * The inline and the file form together are exit 2, checked before anything is read.
 */
async function textArg(ctx: Context, args: Parsed, name: "body" | "description"): Promise<string | undefined> {
  const inline = str(args.values[name]);
  const file = str(args.values[`${name}-file`]);
  if (inline !== undefined && file !== undefined) {
    throw usage(`--${name} and --${name}-file can't be combined`, `pass one: --${name} TEXT, --${name} - (stdin) or --${name}-file PATH`);
  }
  return file !== undefined ? ctx.textFile(file, `--${name}-file`) : ctx.text(inline, `--${name}`);
}

const issueOut = (issue: IssueNode, sel: { fields?: string[] } & ViewOptions) =>
  pick(issueJson(issue, { includeSimilar: sel.includeSimilar, includeArchived: sel.includeArchived }), sel.fields);

function printIssue(ctx: Context, issue: IssueNode, sel: OutSel) {
  if (sel.json) ctx.out.json(issueOut(issue, sel));
  else ctx.out.line(issueBlock(issue, sel));
}

/**
 * What `issue update` prints, for one ref or many (review v1 L14): the list envelope in JSON, one compact
 * line per issue as text, the same shape whatever the number of refs. `issue view` has the block.
 */
function printUpdated(ctx: Context, issues: IssueNode[], sel: OutSel, extra: Record<string, unknown> = {}) {
  if (sel.json) ctx.out.list(issues.map((i) => issueOut(i, sel)), undefined, extra);
  else for (const i of issues) ctx.out.line(issueLine(i));
}

// ---------------------------------------------------------------------------------------------------------
// issue list

/** `lin issue list`: flags and help are in src/commands/index.ts (issueList). */
export async function runList(ctx: Context, args: Parsed): Promise<void> {
  const base = fieldsOf(ctx, args);
  const sel = { ...base, includeSimilar: Boolean(args.values["include-similar"]), includeArchived: Boolean(args.values["include-archived"]) };
  const v = (k: string) => str(args.values[k]);
  const filter: IssueFilter = {};
  const and: IssueFilter[] = [];
  const team = v("team")?.trim().toUpperCase();
  const state = v("state");
  const labels = list(args.values.label);
  const p = v("project");
  const m = v("milestone");
  const assignee = v("assignee");
  const delegate = v("delegate");
  const ndjson = Boolean(args.values.ndjson);
  if (ndjson && args.values.json) throw usage("--ndjson and --json can't be combined", "--ndjson prints one issue per line; --json prints one document");
  if (args.values.blocked && args.values["not-blocked"]) throw usage("--blocked and --not-blocked can't be combined");
  // Names resolve like they do for writes (exact, then unique prefix), from one cached source.
  const names = new ListNames(ctx, team);
  const named = (x: string | undefined) => x !== undefined && !isNone(x);
  await names.prepare([
    ...(state !== undefined && !STATE_KEYWORDS.has(state.trim().toLowerCase()) ? (["states"] as const) : []),
    ...(labels.some((l) => !isNone(l)) ? (["labels"] as const) : []),
    ...(named(p) ? (["projects"] as const) : []),
    ...(named(m) ? (["milestones"] as const) : []),
    ...(assignee !== undefined && !isAssigneeKeyword(assignee) ? (["users"] as const) : []),
  ]);
  // An unknown team key would otherwise be an empty list, not an error.
  await names.checkTeam();
  if (assignee !== undefined) filter.assignee = await assigneeFilter(names, assignee, "--assignee");
  if (delegate !== undefined) filter.delegate = await delegateFilter(ctx, delegate);
  if (args.values.blocked) filter.hasBlockedByRelations = { eq: true };
  if (args.values["not-blocked"]) filter.hasBlockedByRelations = { eq: false };
  if (args.values.blocking) filter.hasBlockingRelations = { eq: true };
  if (state !== undefined) filter.state = await names.state(state);
  if (team) filter.team = { key: { eqIgnoreCase: team } };
  for (const l of labels) and.push(isNone(l) ? { labels: { length: { eq: 0 } } } : await names.label(l));
  const project = named(p) ? await names.project(p!) : undefined;
  if (p) filter.project = project === undefined ? { null: true } : { name: { eqIgnoreCase: project } };
  if (m) filter.projectMilestone = isNone(m) ? { null: true } : { name: { eqIgnoreCase: await names.milestone(m, project) } };
  const c = v("cycle");
  if (c) filter.cycle = cycleFilter(c, team);
  if (names.unresolved.length) {
    ctx.warn(
      "name_unresolved",
      `${names.unresolved.join(", ")}: more than lin loads, so matched by exact name on Linear`,
      { names: names.unresolved },
      `note: ${names.unresolved.join(", ")}: more than lin loads, so matched by exact name on Linear`,
    );
  }
  if (v("priority")) filter.priority = { in: priorities(v("priority")!) };
  const parent = v("parent");
  if (parent) filter.parent = isNone(parent) ? { null: true } : { id: { eq: await resolveRef(ctx, parent) } };
  const due: Record<string, string> = {};
  if (v("due-before")) due.lt = calendarDate(v("due-before")!, "--due-before");
  if (v("due-after")) due.gt = calendarDate(v("due-after")!, "--due-after");
  if (Object.keys(due).length) filter.dueDate = due;
  if (v("updated-since")) filter.updatedAt = { gte: since(v("updated-since")!, "--updated-since") };
  if (and.length === 1) Object.assign(filter, and[0]);
  else if (and.length) filter.and = and;

  const limit = Number(v("limit") ?? 25);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw usage(`--limit must be 1-${MAX_LIMIT}`);
  const page = {
    filter,
    first: limit,
    after: v("after") ?? null,
    ...(args.values["include-archived"] ? { includeArchived: true } : {}),
    ...sel.vars,
  };

  const term = v("search");
  let result: { nodes: IssueNode[]; pageInfo: { hasNextPage: boolean; endCursor?: string | null } };
  if (term !== undefined) {
    if (!term.trim() || term.length > 1024) throw usage("--search needs 1-1024 characters");
    try {
      result = (await ctx.client.request(ISSUE_SEARCH, { ...page, term })).searchIssues;
    } catch (e) {
      if (e instanceof LinError && e.exit === EXIT.rateLimited) {
        throw new LinError(
          "search_rate_limited",
          EXIT.rateLimited,
          "Linear allows 30 searches per minute",
          e.hint ?? "retry in a minute, or filter without --search",
          e.extra,
        );
      }
      throw e;
    }
  } else {
    result = (await ctx.client.request(ISSUE_LIST, page)).issues;
  }
  const { nodes, pageInfo } = result;
  await complete(ctx, nodes, false, Boolean(args.values["include-archived"]));
  const endCursor = pageInfo.endCursor ?? null;
  if (ndjson) {
    for (const i of nodes) ctx.out.json(issueOut(i, sel));
    if (pageInfo.hasNextPage) {
      ctx.warn("has_next_page", `more issues match than were printed: run again with --after ${endCursor}`, { endCursor });
    }
  } else if (sel.json) {
    ctx.out.list(nodes.map((i) => issueOut(i, sel)), { hasNextPage: pageInfo.hasNextPage, endCursor });
  } else {
    for (const i of nodes) ctx.out.line(issueLine(i));
    ctx.out.line(`(${nodes.length}${pageInfo.hasNextPage ? `, more: --after ${pageInfo.endCursor}` : ""})`);
  }
}

/** `--assignee`: me, none, or a user (display name, name or email). */
async function assigneeFilter(names: ListNames, raw: string, flag: string): Promise<IssueFilter["assignee"]> {
  if (!raw.trim()) throw usage(`${flag} is empty`, "pass me, none or a user");
  const v = raw.trim().toLowerCase();
  if (v === "me") return { isMe: { eq: true } };
  if (v === "none") return { null: true };
  return names.assignee(raw);
}

/** `--delegate`: me, none, an agent's UUID, or the name of an agent (an app user; see src/agents.ts). */
async function delegateFilter(ctx: Context, raw: string): Promise<IssueFilter["delegate"]> {
  if (!raw.trim()) throw usage("--delegate is empty", "pass me, none, an agent or its UUID");
  const v = raw.trim().toLowerCase();
  if (v === "me") return { isMe: { eq: true } };
  if (v === "none") return { null: true };
  if (isUuid(raw.trim())) return { id: { eq: v } };
  return { id: { eq: (await agentsOf(ctx).resolve(raw)).id } };
}

function cycleFilter(raw: string, team: string | undefined): IssueFilter["cycle"] {
  const v = raw.trim().toLowerCase();
  // An issue's cycle belongs to its own team, so "current" means "in its team's active cycle" without a team key.
  if (v === "current") return { isActive: { eq: true } };
  if (v === "next") return { isNext: { eq: true } };
  if (v === "none") return { null: true };
  const n = Number(v);
  if (Number.isInteger(n) && n > 0) {
    // Cycle numbers repeat across teams: a number alone would match cycle n of every team.
    if (!team) throw usage(`--cycle ${n} needs --team`, "cycle numbers are per team; or use --cycle current|next");
    return { number: { eq: n } };
  }
  throw new LinError("unknown_cycle", EXIT.usage, `not a cycle: ${raw}`, "valid: current, next, none or a cycle number", {
    candidates: ["current", "next", "none"],
  });
}

// ---------------------------------------------------------------------------------------------------------
// issue view

/** `lin issue view`: flags and help are in src/commands/index.ts (issueView). */
export async function runView(ctx: Context, args: Parsed): Promise<void> {
  const base = fieldsOf(ctx, args, ["comments"]);
  const includeArchived = Boolean(args.values["include-archived"]);
  const sel = { ...base, includeSimilar: Boolean(args.values["include-similar"]), includeArchived };
  const id = await resolveRef(ctx, one(args, "issue reference, e.g. ENG-123"));
  const limit = Number(str(args.values["comments-limit"]) ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw usage(`--comments-limit must be 1-${MAX_LIMIT}`);
  let fields = sel.fields;
  const withComments = Boolean(args.values.comments || args.values["comments-limit"] || fields?.includes("comments"));
  if (withComments && fields && !fields.includes("comments")) fields = [...fields, "comments"];
  // Like `issue list --include-archived`: Linear gets it on the main request and on every follow-up page.
  const data = await ctx.client.request(ISSUE_VIEW, {
    id,
    withComments,
    commentsFirst: limit,
    ...(includeArchived ? { includeArchived: true } : {}),
    ...sel.vars,
  });
  if (!data.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${id}`);
  await complete(ctx, [data.issue], false, includeArchived);
  printIssue(ctx, data.issue, { ...sel, fields });
}

// ---------------------------------------------------------------------------------------------------------
// Field flags shared by create and update (FIELD_OPTIONS in src/commands/index.ts)

interface FieldArgs {
  state?: string;
  assignee?: string;
  delegate?: string;
  priority?: string;
  labels: string[];
  addLabels: string[];
  removeLabels: string[];
  project?: string;
  milestone?: string;
  cycle?: string;
  estimate?: string;
  due?: string;
  parent?: string;
}

function readFields(args: Parsed): FieldArgs {
  // An empty value (often an unset $VAR) is never "leave it" or "clear it": it's a mistake.
  for (const [k, x] of Object.entries(args.values)) {
    if (typeof x === "string" && !x.trim()) throw usage(`--${k} is empty`, `pass a value, or leave --${k} out`);
    if (Array.isArray(x) && x.some((y) => !y.trim())) throw usage(`--${k} has an empty value`);
  }
  const v = (k: string) => str(args.values[k]);
  if (isNone(v("state"))) throw usage("--state can't be cleared: an issue always has a state", "pass a state name or type, e.g. --state backlog");
  return {
    state: v("state"),
    assignee: v("assignee"),
    delegate: v("delegate"),
    priority: v("priority"),
    labels: list(args.values.label),
    addLabels: list(args.values["add-label"]),
    removeLabels: list(args.values["remove-label"]),
    project: v("project"),
    milestone: v("milestone"),
    cycle: v("cycle"),
    estimate: v("estimate"),
    due: v("due"),
    parent: v("parent"),
  };
}

const hasFields = (f: FieldArgs) =>
  Object.entries(f).some(([, x]) => (Array.isArray(x) ? x.length > 0 : x !== undefined));

/** Whether resolving the flags needs the team's metadata (state, label, project, cycle names or the viewer id). */
function needsTeam(f: FieldArgs): boolean {
  const named = (x?: string) => x !== undefined && !isNone(x);
  return (
    named(f.state) ||
    named(f.assignee) ||
    f.labels.some((l) => !isNone(l)) ||
    f.addLabels.length > 0 ||
    f.removeLabels.length > 0 ||
    named(f.project) ||
    named(f.cycle)
  );
}

type Mode = "create" | "update";

/**
 * Turns the field flags into input for one team. Every name is resolved before anything is written;
 * `none` clears a field on update (assignee, project, milestone, cycle, estimate, due, parent, labels).
 */
async function resolveFields(
  ctx: Context,
  teams: Teams,
  key: string | undefined,
  f: FieldArgs,
  mode: Mode,
  issueRef?: string,
): Promise<IssueUpdateInput> {
  const input: IssueUpdateInput = {};
  const clear = (flag: string) => {
    if (mode === "create") throw usage(`--${flag} none only makes sense on update`);
    return null;
  };
  const team = () => {
    if (!key) throw new LinError("internal", EXIT.internal, "team metadata missing");
    return key;
  };
  if (needsTeam(f)) await teams.get(team());

  if (f.state) input.stateId = await teams.state(team(), f.state);
  if (f.assignee !== undefined) input.assigneeId = isNone(f.assignee) ? null : await teams.assignee(team(), f.assignee);
  if (f.delegate !== undefined) {
    // A UUID goes through as is; a name is matched against the workspace's agents (app users) only, not the team's members.
    input.delegateId = isNone(f.delegate) ? clear("delegate") : isUuid(f.delegate.trim()) ? f.delegate.trim().toLowerCase() : (await agentsOf(ctx).resolve(f.delegate)).id;
  }
  if (f.priority !== undefined) input.priority = priority(f.priority);

  if (f.labels.length && (f.addLabels.length || f.removeLabels.length)) {
    throw usage("--label replaces all labels; use it alone, or use --add-label/--remove-label");
  }
  if (f.labels.length) {
    if (f.labels.some(isNone)) {
      if (f.labels.length > 1) throw usage("--label none can't be combined with other labels");
      if (mode === "create") throw usage("--label none only makes sense on update");
      input.labelIds = [];
    } else {
      input.labelIds = await Promise.all(f.labels.map((l) => teams.label(team(), l)));
    }
  }
  if (f.addLabels.length) input.addedLabelIds = await Promise.all(f.addLabels.map((l) => teams.label(team(), l)));
  if (f.removeLabels.length) input.removedLabelIds = await Promise.all(f.removeLabels.map((l) => teams.label(team(), l)));

  if (f.project !== undefined) input.projectId = isNone(f.project) ? clear("project") : await teams.project(team(), f.project);
  if (f.milestone !== undefined) {
    if (isNone(f.milestone)) input.projectMilestoneId = clear("milestone");
    else if (input.projectId) input.projectMilestoneId = await teams.milestone(input.projectId, f.milestone);
    else if (mode === "update" && issueRef && f.project === undefined) {
      input.projectMilestoneId = await teams.milestoneOfIssueProject(issueRef, f.milestone);
    } else throw usage("--milestone needs --project", "milestones belong to a project");
  }
  if (f.cycle !== undefined) input.cycleId = isNone(f.cycle) ? clear("cycle") : await teams.cycle(team(), f.cycle);
  if (f.estimate !== undefined) {
    if (isNone(f.estimate)) input.estimate = clear("estimate");
    else {
      const n = Number(f.estimate);
      if (!Number.isInteger(n) || n < 0 || n > 64) throw usage(`--estimate must be a whole number 0-64: ${f.estimate}`);
      input.estimate = n;
    }
  }
  if (f.due !== undefined) input.dueDate = isNone(f.due) ? clear("due") : calendarDate(f.due, "--due");
  // parentId accepts ENG-123 as well as a UUID, so no lookup.
  if (f.parent !== undefined) input.parentId = isNone(f.parent) ? clear("parent") : await resolveRef(ctx, f.parent);
  return input;
}

/** `--blocks/--blocked-by/--related-to`: relation inputs from `self`. There is no blocked-by type in Linear. */
async function relationInputs(ctx: Context, args: Parsed, self: string): Promise<IssueRelationCreateInput[]> {
  const out: IssueRelationCreateInput[] = [];
  // Client-chosen ids, like every create lin sends.
  const id = () => crypto.randomUUID();
  for (const r of list(args.values.blocks)) out.push({ id: id(), type: "blocks", issueId: self, relatedIssueId: await resolveRef(ctx, r) });
  for (const r of list(args.values["blocked-by"])) out.push({ id: id(), type: "blocks", issueId: await resolveRef(ctx, r), relatedIssueId: self });
  for (const r of list(args.values["related-to"])) out.push({ id: id(), type: "related", issueId: self, relatedIssueId: await resolveRef(ctx, r) });
  return out;
}

const hasRelationFlags = (args: Parsed) =>
  list(args.values.blocks).length + list(args.values["blocked-by"]).length + list(args.values["related-to"]).length > 0;

function dryRun(ctx: Context, operation: string, variables: Record<string, unknown>) {
  ctx.out.json({ dryRun: true, operation, variables });
}

async function write<R, V>(
  ctx: Context,
  args: Parsed,
  doc: DocumentTypeDecoration<R, V>,
  variables: V,
  opts: RequestOptions = {},
): Promise<R | null> {
  if (args.values["dry-run"]) {
    dryRun(ctx, String(doc).match(/mutation (\w+)/)?.[1] ?? "mutation", variables as Record<string, unknown>);
    return null;
  }
  return ctx.client.request(doc, variables as Record<string, unknown>, opts) as Promise<R>;
}

/** What a create that failed in flight tells the agent: the same --id makes the retry safe. */
const retryWithId = (command: string, id: string): RequestOptions["uncertain"] => ({
  hint: `it may have been created; retrying with the same id is safe: ${command} --id ${id}`,
  extra: { id },
});

/** `--id`: a client-chosen UUID, so a retried create can tell that an earlier attempt already landed. */
function clientId(args: Parsed): { id: string; given: boolean } {
  const given = str(args.values.id);
  if (given === undefined) return { id: crypto.randomUUID(), given: false };
  if (!isUuid(given.trim())) throw usage(`--id must be a UUID: ${given}`, "pass the id from the failed attempt's error (error.id)");
  return { id: given.trim().toLowerCase(), given: true };
}

function accepted(p: { success: boolean; issue?: IssueNode | null }): IssueNode {
  if (!p.success || !p.issue) throw new LinError("invalid_input", EXIT.rejected, "Linear did not accept the change");
  return p.issue;
}

/**
 * An issue write plus its relations in one request (the composer aliases them). Linear applies all of it
 * or none; a `success: false` payload next to a successful one is exit 8 (CONTRACT §4.1): the normal
 * output with only what landed, then the error with one result per step.
 */
async function writeWithRelations(
  ctx: Context,
  args: Parsed,
  sel: FieldSelection & { json: boolean },
  issueStep: ((c: Composer) => void) | null,
  relations: IssueRelationCreateInput[],
  name: string,
  kind: "create" | "update",
  ref: string,
  opts: RequestOptions = {},
) {
  const c = new Composer(name);
  issueStep?.(c);
  relations.forEach((r, i) => c.relation(`r${i}`, r));
  if (args.values["dry-run"]) return dryRun(ctx, name, c.build(sel.vars).variables);
  const { data, results } = await runComposed(ctx.client, c, sel.vars, opts);
  const okAlias = new Set(results.filter((r) => r.status === "ok").map((r) => r.alias));
  const allOk = okAlias.size === results.length;
  // Nothing landed: the failing step's own error and an empty stdout.
  if (!okAlias.size) throw failure(results, stepResults(results, ref, relations));
  // Only what landed is printed.
  const created = relations.flatMap((_, i) => (okAlias.has(`r${i}`) ? [data?.[`r${i}`] as RelationPayload] : []));
  const issue = issueStep && okAlias.has("issue") ? accepted(data!.issue as IssuePayload) : undefined;
  if (issue) await complete(ctx, [issue], true);
  if (sel.json) {
    const rel = created.map(relationJson);
    // `issue update` is a list (a relations-only update has no issue to show); `issue create` is one object.
    if (kind === "update") printUpdated(ctx, issue ? [issue] : [], sel, { relationsCreated: rel });
    else if (issue) ctx.out.json({ ...issueOut(issue, sel), relationsCreated: rel });
  } else {
    if (issue) {
      if (kind === "update") printUpdated(ctx, [issue], sel);
      else printIssue(ctx, issue, sel);
    }
    for (const r of created) ctx.out.line(relationText(r));
  }
  if (!allOk) throw failure(results, stepResults(results, ref, relations));
}

/** One entry per step of a write with relations, in request order (CONTRACT §4.1). */
function stepResults(results: StepResult[], ref: string, relations: IssueRelationCreateInput[]) {
  return results.map((r) => {
    const base =
      r.kind === "relation"
        ? (() => {
            const input = relations[Number(r.alias.slice(1))]!;
            return { step: "relation_create", type: input.type, issue: input.issueId, relatedIssue: input.relatedIssueId };
          })()
        : { step: r.kind === "create" ? "issue_create" : "issue_update", issue: ref };
    return { ...base, ...stepOutcome(r) };
  });
}

const stepOutcome = (r: StepResult) => ({
  status: r.status,
  ...(r.error !== undefined ? { error: r.error } : {}),
  ...(r.error_code !== undefined ? { error_code: r.error_code } : {}),
});

const relationJson = (r: RelationPayload | undefined) =>
  r?.issueRelation
    ? {
        id: r.issueRelation.id,
        type: r.issueRelation.type,
        issue: { id: r.issueRelation.issue.id, identifier: r.issueRelation.issue.identifier },
        relatedIssue: { id: r.issueRelation.relatedIssue.id, identifier: r.issueRelation.relatedIssue.identifier },
      }
    : null;

const relationText = (r: RelationPayload) => {
  const j = relationJson(r);
  return j ? `relation: ${j.issue.identifier} ${j.type === "blocks" ? "blocks" : "related to"} ${j.relatedIssue.identifier}` : "relation: not created";
};

/**
 * Exit 8 when something landed and something did not (or its outcome is unknown); otherwise the failing
 * step's own error. lin never undoes a step that landed, and never says it did.
 */
export function failure(results: StepResult[], detail: unknown[]): LinError {
  const ok = results.filter((r) => r.status === "ok").length;
  const failed = results.filter((r) => r.status === "failed");
  const unknown = results.filter((r) => r.status === "unknown").length;
  const first = failed[0];
  if (ok > 0) {
    const parts = [`${failed.length} failed`, ...(unknown ? [`${unknown} unknown`] : [])].join(", ");
    return partial(
      `${ok} of ${results.length} changes applied; ${parts}: ${first?.error ?? "Linear did not say whether it landed"}`,
      `what landed stays applied (nothing is undone); retry only the failed part${unknown ? ", and read the issue before retrying an unknown one" : ""}`,
      detail,
    );
  }
  if (unknown > 0 || !first) {
    // Nothing is known to have landed, but some of it may have: like a write that failed in flight.
    const why = first ? `${failed.length} failed (${first.error ?? "unknown error"}), ` : "";
    const e = new LinError(
      "network",
      EXIT.network,
      `${why}${unknown} of ${results.length} changes have an unknown outcome: Linear's answer did not say whether they landed`,
      "read the issue before retrying; the unknown steps may have landed",
      { results: detail },
    );
    e.retry = false;
    return e;
  }
  const exit = (first.exit ?? EXIT.rejected) as ExitCode;
  return new LinError(first.error_code ?? "invalid_input", exit, first.error ?? "Linear rejected the change", "nothing was applied", {
    results: detail,
  });
}

/** Exit 8 (CONTRACT §4.1). Never retryable as is: part of it landed. */
function partial(message: string, hint: string, results: unknown[]): LinError {
  const e = new LinError("partial_failure", EXIT.partial, message, hint, { results });
  e.retry = false;
  return e;
}

// ---------------------------------------------------------------------------------------------------------
// issue create

/** `lin issue create`: flags and help are in src/commands/index.ts (issueCreate). */
export async function runCreate(ctx: Context, args: Parsed): Promise<void> {
  const sel = fieldsOf(ctx, args);
  const teamKey = required(args, "team").toUpperCase();
  const title = required(args, "title");
  const description = await textArg(ctx, args, "description");
  const f = readFields(args);
  // A client-chosen id: relations ride in the same request, and a retry with --id can't create a twin.
  const { id, given } = clientId(args);
  if (given && !args.values["dry-run"]) {
    const existing = await existingIssue(ctx, id, sel);
    if (existing) {
      ctx.warn(
        "already_exists",
        `${existing.identifier} already exists (an earlier attempt created it); nothing sent`,
        { id },
      );
      await complete(ctx, [existing]);
      return printIssue(ctx, existing, sel);
    }
  }
  const opts = { uncertain: retryWithId("lin issue create <same flags>", id) };
  const relations = hasRelationFlags(args) ? await relationInputs(ctx, args, id) : [];
  const teams = new Teams(ctx);
  await retryStale(teams, async () => {
    const info = await teams.get(teamKey);
    const fields = await resolveFields(ctx, teams, teamKey, f, "create");
    const input: IssueCreateInput = { id, teamId: info.team.id, title, ...(fields as Partial<IssueCreateInput>) };
    if (description !== undefined) input.description = description;
    if (!relations.length) {
      const d = await write(ctx, args, ISSUE_CREATE, { input, ...sel.vars }, opts);
      if (d) {
        const issue = accepted(d.issueCreate);
        await complete(ctx, [issue], true);
        printIssue(ctx, issue, sel);
      }
      return;
    }
    await writeWithRelations(ctx, args, sel, (c) => c.create("issue", input), relations, "IssueCreateWithRelations", "create", id, opts);
  });
}

/**
 * Runs a write whose ids came from team metadata. If Linear rejects one of them as unknown
 * (`stale_reference`) and any metadata came from the disk cache, drops it, reloads, resolves the names
 * again and retries once. Safe: Linear applies nothing of a request it rejects (D4).
 */
async function retryStale<T>(teams: Teams, attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt();
  } catch (e) {
    if (!(e instanceof LinError) || e.code !== "stale_reference" || !teams.invalidate()) throw e;
  }
  try {
    return await attempt();
  } catch (e) {
    if (!(e instanceof LinError) || e.code !== "stale_reference") throw e;
    throw new LinError(e.code, e.exit, e.message, "Linear rejected an id even after lin reloaded the team's metadata", e.extra);
  }
}

/** The issue with this client-chosen id, if an earlier attempt created it. */
async function existingIssue(ctx: Context, id: string, sel: FieldSelection): Promise<IssueNode | null> {
  try {
    const d = await ctx.client.request(ISSUE_VIEW, { id, withDescription: false, withRelations: false, withDelegate: false, ...sel.vars });
    return d.issue ?? null;
  } catch (e) {
    if (e instanceof LinError && e.exit === EXIT.notFound) return null;
    throw e;
  }
}

// ---------------------------------------------------------------------------------------------------------
// issue update

/** `lin issue update`: flags and help are in src/commands/index.ts (issueUpdate). */
export async function runUpdate(ctx: Context, args: Parsed): Promise<void> {
  if (!args.positionals.length) throw usage("missing issue reference, e.g. ENG-123");
  const sel = fieldsOf(ctx, args);
  const f = readFields(args);
  const title = str(args.values.title);
  // Refused before any text is read: a pipe would be drained for nothing.
  if (args.positionals.length > 1 && (args.values.description !== undefined || args.values["description-file"] !== undefined)) {
    throw usage("--description and --description-file take one issue at a time");
  }
  const description = await textArg(ctx, args, "description");
  if (!hasFields(f) && title === undefined && description === undefined && !hasRelationFlags(args)) {
    throw usage("nothing to update", "pass a field flag such as --state, --assignee, --label, --due, --blocks");
  }
  if (args.positionals.length > 1) return updateMany(ctx, args, sel, f, title, description);

  const ref = await resolveRef(ctx, args.positionals[0]!);
  const teams = new Teams(ctx);
  let key = teamKeyOf(ref);
  // A UUID ref: one read returns the issue's team and its metadata.
  if (!key && needsTeam(f)) key = (await teams.forIssueUuid(ref)).info.team.key;
  // Relations are creates: a lost answer means "check before retrying" (the default hint).
  const relations = hasRelationFlags(args) ? await relationInputs(ctx, args, ref) : [];
  await retryStale(teams, async () => {
    const input = await resolveFields(ctx, teams, key, f, "update", ref);
    if (title !== undefined) input.title = title;
    if (description !== undefined) input.description = description;
    const changes = Object.keys(input).length > 0;
    if (!relations.length) {
      // Sets values only: sending it twice gives the same issue, so a failed attempt stays retryable.
      const d = await write(ctx, args, ISSUE_UPDATE, { id: ref, input, ...sel.vars }, { idempotent: true });
      if (d) {
        const issue = accepted(d.issueUpdate);
        await complete(ctx, [issue], true);
        printUpdated(ctx, [issue], sel);
      }
      return;
    }
    await writeWithRelations(ctx, args, sel, changes ? (c) => c.update("issue", ref, input) : null, relations, "IssueUpdateWithRelations", "update", ref);
  });
}

/**
 * `lin issue update A B C`: one read for UUIDs and teams, team metadata from cache, then one
 * issueBatchUpdate per team (chunks of 50), aliased into one request.
 */
async function updateMany(
  ctx: Context,
  args: Parsed,
  sel: FieldSelection & { json: boolean },
  f: FieldArgs,
  title: string | undefined,
  description: string | undefined,
) {
  if (title !== undefined || description !== undefined) throw usage("--title, --description and --description-file take one issue at a time");
  if (hasRelationFlags(args)) throw usage("--blocks/--blocked-by/--related-to take one issue at a time");
  if (f.milestone !== undefined && !isNone(f.milestone) && f.project === undefined) {
    throw usage("--milestone with several issues needs --project");
  }
  const refs: string[] = [];
  for (const raw of args.positionals) refs.push(await resolveRef(ctx, raw));
  const unique = [...new Set(refs)];
  if (unique.length > MAX_REFS) throw usage(`at most ${MAX_REFS} issues per update`);

  const d = await ctx.client.request(ISSUE_REFS, { refs: unique, n: unique.length });
  // A moved issue (ENG-5 → OPS-9) comes back under its new identifier: match old ones too.
  const found = (r: string) =>
    d.issues.nodes.find((n) => n.identifier === r || n.previousIdentifiers.includes(r) || n.id.toLowerCase() === r.toLowerCase());
  const missing = unique.filter((r) => !found(r));
  if (missing.length) {
    throw new LinError("not_found", EXIT.notFound, `issue${missing.length > 1 ? "s" : ""} not found: ${missing.join(", ")}`, "nothing was changed", {
      missing,
    });
  }
  const groups = new Map<string, { id: string; identifier: string }[]>();
  for (const r of unique) {
    const n = found(r)!;
    const k = n.team.key.toUpperCase();
    if (!groups.has(k)) groups.set(k, []);
    if (!groups.get(k)!.some((x) => x.id === n.id)) groups.get(k)!.push({ id: n.id, identifier: n.identifier });
  }

  const teams = new Teams(ctx);
  await retryStale(teams, () => writeGroups(ctx, args, sel, f, teams, groups));
}

async function writeGroups(
  ctx: Context,
  args: Parsed,
  sel: FieldSelection & { json: boolean },
  f: FieldArgs,
  teams: Teams,
  groups: Map<string, { id: string; identifier: string }[]>,
) {
  if (needsTeam(f)) await teams.getMany([...groups.keys()]);
  // Resolve every group's names before writing anything: one bad name rejects the whole command.
  const inputs = new Map<string, IssueUpdateInput>();
  for (const k of groups.keys()) {
    try {
      inputs.set(k, await resolveFields(ctx, teams, k, f, "update"));
    } catch (e) {
      if (e instanceof LinError && groups.size > 1) {
        throw new LinError(e.code, e.exit, `${e.message} (team ${k})`, e.hint ? `${e.hint}; nothing was changed` : "nothing was changed", {
          ...e.extra,
          team: k,
        });
      }
      throw e;
    }
  }
  // A prefix is resolved per team: "ja" may be Jane in one team and Jamal in another. One person or none.
  const who = f.assignee;
  if (who !== undefined && !isAssigneeKeyword(who) && !isUuid(who.trim())) {
    const people = new Map<string, { name: string; teams: string[] }>();
    for (const k of groups.keys()) {
      const u = await teams.user(k, who);
      const p = people.get(u.id) ?? { name: u.displayName, teams: [] };
      people.set(u.id, { ...p, teams: [...p.teams, k] });
    }
    if (people.size > 1) {
      const candidates = [...people.values()].map((p) => p.name);
      const where = [...people.values()].map((p) => `${p.name} in ${p.teams.join(", ")}`).join("; ");
      throw new LinError("ambiguous", EXIT.usage, `ambiguous user: ${who} matches different people per team (${where})`, `candidates: ${candidates.join(", ")}; nothing was changed`, {
        candidates,
      });
    }
  }

  const c = new Composer("IssueBatchUpdate");
  const meta = new Map<string, { team: string; issues: string[] }>();
  let n = 0;
  for (const [k, issues] of groups) {
    for (let i = 0; i < issues.length; i += BATCH_SIZE) {
      const chunk = issues.slice(i, i + BATCH_SIZE);
      const alias = `g${n++}`;
      c.batch(alias, chunk.map((x) => x.id), inputs.get(k)!);
      meta.set(alias, { team: k, issues: chunk.map((x) => x.identifier) });
    }
  }
  if (args.values["dry-run"]) return dryRun(ctx, "IssueBatchUpdate", c.build(sel.vars).variables);

  const { data, results } = await runComposed(ctx.client, c, sel.vars, { idempotent: true });
  const detail = () => results.map((r) => ({ step: "batch_update", ...meta.get(r.alias), ...stepOutcome(r) }));
  const landed = results.flatMap((r) => (r.status === "ok" ? (data?.[r.alias] as BatchPayload).issues : []));
  // Nothing landed: the error alone, stdout empty.
  if (!results.some((r) => r.status === "ok")) throw failure(results, detail());
  // What landed is printed even when the command then fails with exit 8 (CONTRACT §4.1).
  await complete(ctx, landed, true);
  printUpdated(ctx, landed, sel);
  if (results.every((r) => r.status === "ok")) return;
  throw failure(results, detail());
}

// ---------------------------------------------------------------------------------------------------------
// issue start

/** The branch name comes from Linear: suggest a command only when it is plainly safe to paste (security L5). */
export function switchHint(branchName: string): string {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/.test(branchName)
    ? `switch by hand: git switch -c ${branchName}`
    : "Linear's branch name for it is not usable as a git branch; create one by hand";
}

/** `lin issue start`: flags and help are in src/commands/index.ts (issueStart). */
export async function runStart(ctx: Context, args: Parsed): Promise<void> {
  const sel = fieldsOf(ctx, args);
  const ref = await resolveRef(ctx, one(args, "issue reference, e.g. ENG-123"));
  const teams = new Teams(ctx);
  const key = teamKeyOf(ref) ?? (await teams.forIssueUuid(ref)).info.team.key;
  if (args.values.checkout) checkoutPreflight();
  const d = await retryStale(teams, async () => {
    const info = await teams.get(key);
    const stateId = await teams.state(key, "started");
    const input = { stateId, assigneeId: info.viewerId };
    return write(ctx, args, ISSUE_UPDATE, { id: ref, input, ...sel.vars }, { idempotent: true });
  });
  if (!d) return;
  const issue = accepted(d.issueUpdate);
  await complete(ctx, [issue], true);
  let checkedOut: { created: boolean } | undefined;
  let checkoutError: LinError | undefined;
  if (args.values.checkout) {
    try {
      checkedOut = checkout(issue.branchName);
    } catch (e) {
      const err = e instanceof LinError ? e : new LinError("git_failed", EXIT.internal, (e as Error).message);
      checkoutError = partial(
        `${issue.identifier} was started (that stays applied), but the checkout failed: ${err.message}`,
        `nothing is undone; ${switchHint(issue.branchName)}`,
        [
          { step: "start", issue: issue.identifier, status: "ok" },
          { step: "checkout", branch: issue.branchName, status: "failed", error: err.message, error_code: err.code },
        ],
      );
    }
  }
  // Exit 8 prints the started issue too, without `checkout` (CONTRACT §4.1).
  if (sel.json) {
    ctx.out.json({
      ...issueOut(issue, sel),
      ...(checkedOut ? { checkout: { branch: issue.branchName, created: checkedOut.created } } : {}),
    });
  } else {
    process.stderr.write(stripControls(`${issue.identifier} → ${issue.state?.name ?? "started"}, assigned to you`) + "\n");
    ctx.out.line(issue.branchName);
  }
  if (checkoutError) throw checkoutError;
}

// ---------------------------------------------------------------------------------------------------------
// issue comment

/** `lin issue comment`: flags and help are in src/commands/index.ts (issueComment). */
export async function runComment(ctx: Context, args: Parsed): Promise<void> {
  const ref = await resolveRef(ctx, one(args, "issue reference, e.g. ENG-123"));
  if (args.values.body === undefined && args.values["body-file"] === undefined) throw usage("missing --body or --body-file", "pass the text, or --body-file PATH (- for stdin)");
  const body = await textArg(ctx, args, "body");
  if (!body?.trim()) throw usage("--body is empty");
  const { id, given } = clientId(args);
  if (given && !args.values["dry-run"]) {
    const existing = await existingComment(ctx, id, ref);
    if (existing) {
      ctx.warn("already_exists", "the comment already exists (an earlier attempt posted it); nothing sent", { id: existing.id });
      return ctx.json ? ctx.out.json({ id: existing.id, url: existing.url }) : ctx.out.line(existing.url);
    }
  }
  // commentCreate takes ENG-123 as issueId [live, research 11 §3.1]: one request.
  const data = await write(ctx, args, COMMENT_CREATE, { input: { id, issueId: ref, body } }, {
    uncertain: retryWithId(`lin issue comment ${ref} <same body>`, id),
  });
  if (!data) return;
  const c = data.commentCreate.comment;
  if (ctx.json) ctx.out.json({ id: c.id, url: c.url });
  else ctx.out.line(c.url);
}

/** The comment with this client-chosen id, if an earlier attempt posted it (on this issue). */
async function existingComment(ctx: Context, id: string, ref: string): Promise<{ id: string; url: string } | null> {
  try {
    const { comment } = await ctx.client.request(COMMENT_BY_ID, { id });
    const on = comment.issue;
    if (on && on.identifier !== ref && on.id !== ref) {
      throw usage(`comment ${id} belongs to ${on.identifier}, not ${ref}`, "use a new id, or leave --id out");
    }
    return comment;
  } catch (e) {
    if (e instanceof LinError && e.exit === EXIT.notFound) return null;
    throw e;
  }
}

