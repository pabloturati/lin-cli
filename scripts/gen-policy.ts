// Generates src/api/safe-mutations.gen.ts: what `lin api` may run without a person confirming at a terminal.
//
// - SAFE_MUTATIONS: a short, reviewed allowlist of mutation root fields that agents need for issue work. Every
//   argument of each one (input fields included, at any depth) is classified here as ok or destructive. A
//   destructive argument (`trashed`, `teamId` on an update, `subscriberIds`, `createAsUser`, …) makes the call
//   destructive, and so does any argument this file does not know. Every other mutation is destructive.
// - SENSITIVE_FIELDS: output fields that carry secrets (`Webhook.secret`, …). Selecting one needs a person too.
//
// The generator fails when the schema and this review disagree: a listed mutation or argument that is gone, or
// an argument Linear added to a listed mutation. So `--check` (CI) fails until a person reviews the new field.
// Usage: npm run gen:policy                    (rewrites the file from schema/linear.graphql)
//        npx bun scripts/gen-policy.ts --check   (exit 1 if the committed file is stale or the review is incomplete)
import {
  buildSchema,
  getNamedType,
  isInputObjectType,
  isInterfaceType,
  isObjectType,
  isScalarType,
  type GraphQLArgument,
  type GraphQLSchema,
} from "graphql";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SCHEMA = join(ROOT, "schema", "linear.graphql");
const OUT = join(ROOT, "src", "api", "safe-mutations.gen.ts");

interface Review {
  why: string;
  /** Argument paths (`input.title`) that are fine for an agent. */
  ok: string[];
  /** Argument paths that make the call destructive, with the reason. */
  destructive: Record<string, string>;
}

const IMPERSONATE = "shows another name or avatar as the author (app actors)";

/** Reviewed by hand (security review v1, H2). Keep it short: agents use `lin issue …` for everyday work. */
export const ALLOW: Record<string, Review> = {
  issueCreate: {
    why: "creates an issue",
    ok: [
      "input", "input.id", "input.title", "input.description", "input.assigneeId", "input.parentId", "input.priority",
      "input.estimate", "input.labelIds", "input.teamId", "input.cycleId", "input.projectId", "input.projectMilestoneId",
      "input.lastAppliedTemplateId", "input.stateId", "input.referenceCommentId", "input.sourceCommentId", "input.sortOrder",
      "input.prioritySortOrder", "input.subIssueSortOrder", "input.dueDate", "input.preserveSortOrderOnCreate",
      "input.createdAt", "input.slaBreachesAt", "input.slaStartedAt", "input.templateId", "input.completedAt",
      "input.slaType", "input.useDefaultTemplate", "input.releaseIds",
    ],
    destructive: {
      "input.subscriberIds": "subscribes other people",
      "input.delegateId": "hands the issue to an agent app, which then acts on it",
      "input.createAsUser": IMPERSONATE,
      "input.displayIconUrl": IMPERSONATE,
    },
  },
  issueUpdate: {
    why: "edits one issue",
    ok: [
      "id", "input", "input.title", "input.description", "input.assigneeId", "input.parentId", "input.priority",
      "input.estimate", "input.labelIds", "input.addedLabelIds", "input.removedLabelIds", "input.releaseIds",
      "input.addedReleaseIds", "input.removedReleaseIds", "input.cycleId", "input.projectId", "input.projectMilestoneId",
      "input.lastAppliedTemplateId", "input.stateId", "input.sortOrder", "input.prioritySortOrder",
      "input.subIssueSortOrder", "input.dueDate", "input.slaBreachesAt", "input.slaStartedAt", "input.slaType",
      "input.autoClosedByParentClosing",
    ],
    destructive: {
      "input.trashed": "deletes the issue (moves it to the trash)",
      "input.teamId": "moves the issue to another team",
      "input.subscriberIds": "replaces the subscribers",
      "input.delegateId": "hands the issue to an agent app, which then acts on it",
      "input.inheritsSharedAccess": "changes who can see the issue",
      "input.snoozedUntilAt": "hides the issue from triage and inboxes",
      "input.snoozedById": "hides the issue from triage and inboxes",
    },
  },
  issueAddLabel: { why: "adds one label", ok: ["id", "labelId"], destructive: {} },
  issueRelationCreate: {
    why: "adds a relation",
    ok: ["overrideCreatedAt", "input", "input.id", "input.type", "input.issueId", "input.relatedIssueId"],
    destructive: {},
  },
  issueSubscribe: {
    why: "subscribes the caller",
    ok: ["id"],
    destructive: { userId: "subscribes someone else", userEmail: "subscribes someone else" },
  },
  commentCreate: {
    why: "adds a comment",
    ok: [
      "input", "input.id", "input.body", "input.issueId", "input.projectUpdateId", "input.initiativeUpdateId", "input.postId",
      "input.documentContentId", "input.projectId", "input.initiativeId", "input.parentId", "input.createdAt",
      "input.doNotSubscribeToIssue", "input.quotedText",
    ],
    destructive: {
      "input.createAsUser": IMPERSONATE,
      "input.displayIconUrl": IMPERSONATE,
      "input.createOnSyncedSlackThread": "also posts to a synced Slack thread, outside Linear",
    },
  },
  commentResolve: { why: "reversible with commentUnresolve", ok: ["id", "resolvingCommentId"], destructive: {} },
  commentUnresolve: { why: "reversible with commentResolve", ok: ["id"], destructive: {} },
  reactionCreate: {
    why: "adds an emoji reaction",
    ok: ["input", "input.id", "input.emoji", "input.commentId", "input.projectUpdateId", "input.initiativeUpdateId", "input.issueId"],
    destructive: {},
  },
  // Status updates: posts a new update as the caller; editing, deleting and archiving updates stay guarded.
  // Publishing refreshes the project's (or initiative's) health even when `health` is omitted, so `health` adds
  // nothing to guard; the post can be edited or deleted afterwards.
  projectUpdateCreate: {
    why: "posts a status update on a project",
    ok: ["input", "input.id", "input.body", "input.projectId", "input.health"],
    destructive: { "input.isDiffHidden": "hides the progress changes Linear shows readers with the update" },
  },
  initiativeUpdateCreate: {
    why: "posts a status update on an initiative",
    ok: ["input", "input.id", "input.body", "input.initiativeId", "input.health"],
    destructive: { "input.isDiffHidden": "hides the progress changes Linear shows readers with the update" },
  },
  attachmentLinkURL: {
    why: "adds a link attachment",
    ok: ["id", "title", "skipLinkback", "url", "issueId"],
    destructive: { createAsUser: IMPERSONATE, displayIconUrl: IMPERSONATE },
  },
  attachmentLinkGitHubPR: {
    why: "adds a pull request link",
    ok: ["id", "title", "skipLinkback", "issueId", "url", "linkKind"],
    destructive: { createAsUser: IMPERSONATE, displayIconUrl: IMPERSONATE },
  },
};

/** String output fields whose name says they hold a secret. */
const SENSITIVE_NAME = /secret|token|api_?key|password|private_?key/i;

/** Every argument path of a mutation field: `input`, `input.title`, … (lists add no segment). */
export function argPaths(args: readonly GraphQLArgument[]): string[] {
  const out: string[] = [];
  const walk = (type: Parameters<typeof getNamedType>[0], path: string, seen: Set<string>) => {
    out.push(path);
    const named = getNamedType(type);
    if (!isInputObjectType(named) || seen.has(named.name)) return;
    const next = new Set(seen).add(named.name);
    for (const f of Object.values(named.getFields())) walk(f.type, `${path}.${f.name}`, next);
  };
  for (const a of args) walk(a.type, a.name, new Set());
  return out.sort();
}

export function sensitiveFields(schema: GraphQLSchema): string[] {
  const out = new Set<string>();
  for (const t of Object.values(schema.getTypeMap())) {
    if (t.name.startsWith("__") || !(isObjectType(t) || isInterfaceType(t))) continue;
    for (const f of Object.values(t.getFields())) {
      const named = getNamedType(f.type);
      if (isScalarType(named) && named.name === "String" && SENSITIVE_NAME.test(f.name)) out.add(f.name);
    }
  }
  return [...out].sort();
}

export interface Policy {
  safe: Record<string, { known: string[]; destructive: string[] }>;
  sensitive: string[];
  total: number;
}

export function policy(sdl: string): Policy {
  const schema = buildSchema(sdl);
  const fields = schema.getMutationType()?.getFields() ?? {};
  const problems: string[] = [];
  const safe: Policy["safe"] = {};
  for (const [name, review] of Object.entries(ALLOW).sort(([a], [b]) => a.localeCompare(b))) {
    const field = fields[name];
    if (!field) {
      problems.push(`${name} is not a mutation in schema/linear.graphql`);
      continue;
    }
    const paths = argPaths(field.args);
    const reviewed = [...review.ok, ...Object.keys(review.destructive)];
    for (const p of paths) if (!reviewed.includes(p)) problems.push(`${name}: argument ${p} is new; classify it as ok or destructive`);
    for (const p of reviewed) if (!paths.includes(p)) problems.push(`${name}: argument ${p} is gone; remove it from the review`);
    safe[name] = { known: paths, destructive: Object.keys(review.destructive).sort() };
  }
  // A stale review is a bug: fail loudly instead of silently allowing or skipping.
  if (problems.length) throw new Error(`gen-policy: update ALLOW in scripts/gen-policy.ts:\n  ${problems.join("\n  ")}`);
  return { safe, sensitive: sensitiveFields(schema), total: Object.keys(fields).length };
}

export function render(sdl: string): string {
  const p = policy(sdl);
  const hash = new Bun.CryptoHasher("sha256").update(sdl).digest("hex").slice(0, 16);
  const list = (xs: string[]) => `[${xs.map((x) => JSON.stringify(x)).join(", ")}]`;
  return [
    "// GENERATED by scripts/gen-policy.ts from schema/linear.graphql. Do not edit; run `npm run gen:policy`.",
    `// schema sha256 ${hash}: ${Object.keys(p.safe).length} of ${p.total} mutation root fields are on the reviewed allowlist.`,
    "// Any other mutation field, and any destructive or unknown argument of a listed one, is destructive for `lin api`.",
    "",
    "export interface SafeMutation {",
    "  /** Every argument path the review knows (`input`, `input.title`); anything else counts as destructive. */",
    "  known: ReadonlySet<string>;",
    "  /** Argument paths that make the call destructive when present. */",
    "  destructive: ReadonlySet<string>;",
    "}",
    "",
    "export const SAFE_MUTATIONS: ReadonlyMap<string, SafeMutation> = new Map([",
    ...Object.entries(p.safe).map(
      ([name, s]) => `  [${JSON.stringify(name)}, { known: new Set(${list(s.known)}), destructive: new Set(${list(s.destructive)}) }],`,
    ),
    "]);",
    "",
    "/** Names of String output fields that hold secrets, on any type: selecting one needs a person at a terminal. */",
    `export const SENSITIVE_FIELDS: ReadonlySet<string> = new Set(${list(p.sensitive)});`,
    "",
  ].join("\n");
}

if (import.meta.main) {
  let text: string;
  try {
    text = render(readFileSync(SCHEMA, "utf8"));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
  if (process.argv.includes("--check")) {
    const current = readFileSync(OUT, "utf8");
    if (current !== text) {
      console.error("src/api/safe-mutations.gen.ts is stale: run npm run gen:policy");
      process.exit(1);
    }
    console.log("safe-mutations.gen.ts is up to date");
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT.slice(ROOT.length + 1)}`);
  }
}
