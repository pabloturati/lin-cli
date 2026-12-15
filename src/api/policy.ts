import {
  GraphQLError,
  Kind,
  parse,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionSetNode,
  type ValueNode,
} from "graphql";
import { EXIT, LinError, usage } from "../errors.ts";
import { SAFE_MUTATIONS, SENSITIVE_FIELDS } from "./safe-mutations.gen.ts";

/**
 * What `lin api` is about to send, read from a real parse (research 13 §4). Only the operation the
 * server will run is classified: root fields by real name (aliases ignored), following fragments, and for
 * allowlisted mutations every argument, from the literal document and from the variables that will be sent.
 * This is a speed bump for agents, not the security boundary: the credential's scopes are.
 */
export interface Classified {
  kind: "query" | "mutation";
  /** The operation's own name, if it has one. */
  name?: string;
  /** Root fields by real name, in document order, deduplicated. */
  fields: string[];
  /** Mutation root fields that are destructive: not on the reviewed allowlist, or called with a destructive argument. */
  destructive: string[];
  /** Why an allowlisted field counts as destructive: `issueUpdate: input.trashed`. */
  destructiveArgs: string[];
  /** Selected output fields that hold secrets (`secret`, `token`, …), anywhere in the operation. */
  sensitive: string[];
}

const invalid = (message: string, hint?: string) => new LinError("invalid_query", EXIT.usage, message, hint);

export function classify(source: string, operationName?: string, variables: Record<string, unknown> = {}): Classified {
  let doc: DocumentNode;
  try {
    doc = parse(source, { noLocation: true });
  } catch (e) {
    const msg = e instanceof GraphQLError ? e.message : String(e);
    throw invalid(`GraphQL syntax error: ${msg}`, "nothing was sent");
  }

  const ops: OperationDefinitionNode[] = [];
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const d of doc.definitions) {
    if (d.kind === Kind.OPERATION_DEFINITION) ops.push(d);
    else if (d.kind === Kind.FRAGMENT_DEFINITION) fragments.set(d.name.value, d);
    else throw invalid(`unsupported definition in a query document: ${d.kind}`);
  }
  if (!ops.length) throw invalid("the document has no operation");

  const names = ops.map((o) => o.name?.value).filter((n): n is string => Boolean(n));
  let op: OperationDefinitionNode;
  if (operationName !== undefined) {
    const found = ops.find((o) => o.name?.value === operationName);
    if (!found) throw usage(`no operation named ${operationName}`, `operations: ${names.join(", ") || "none named"}`);
    op = found;
  } else if (ops.length > 1) {
    throw usage("the document has several operations; pick one with --operation", `operations: ${names.join(", ")}`);
  } else {
    op = ops[0]!;
  }

  if (op.operation === "subscription") {
    throw new LinError("subscription_not_supported", EXIT.usage, "subscriptions are not supported by lin api", "use a query");
  }

  const roots = rootFields(op.selectionSet, fragments);
  const fields = [...new Set(roots.map((f) => f.name.value))];
  const kind = op.operation === "mutation" ? "mutation" : "query";
  const destructive = new Set<string>();
  const destructiveArgs = new Set<string>();
  if (kind === "mutation") {
    // The values the server will see for each variable: what is sent, else the declared default.
    const defaults = new Map<string, ValueNode>();
    for (const v of op.variableDefinitions ?? []) if (v.defaultValue) defaults.set(v.variable.name.value, v.defaultValue);
    for (const f of roots) {
      const name = f.name.value;
      if (name.startsWith("__")) continue;
      const safe = SAFE_MUTATIONS.get(name);
      if (!safe) {
        destructive.add(name);
        continue;
      }
      const flag = (path: string) => {
        if (!safe.known.has(path)) destructiveArgs.add(`${name}: ${path} (not on the reviewed list)`);
        else if (safe.destructive.has(path)) destructiveArgs.add(`${name}: ${path}`);
        else return;
        destructive.add(name);
      };
      // A value counts as present (presence alone decides, `trashed: false` too) unless it is a variable that
      // is neither sent nor defaulted. Lists add no path segment.
      const present = (v: ValueNode) =>
        v.kind !== Kind.VARIABLE || Object.hasOwn(variables, v.name.value) || defaults.has(v.name.value);
      const walkJs = (v: unknown, path: string) => {
        if (Array.isArray(v)) for (const x of v) walkJs(x, path);
        else if (v && typeof v === "object") {
          for (const [k, x] of Object.entries(v)) {
            if (x === undefined) continue;
            flag(`${path}.${k}`);
            walkJs(x, `${path}.${k}`);
          }
        }
      };
      const walkNode = (v: ValueNode, path: string) => {
        if (v.kind === Kind.VARIABLE) {
          if (Object.hasOwn(variables, v.name.value)) walkJs(variables[v.name.value], path);
          else if (defaults.has(v.name.value)) walkNode(defaults.get(v.name.value)!, path);
        } else if (v.kind === Kind.LIST) {
          for (const x of v.values) walkNode(x, path);
        } else if (v.kind === Kind.OBJECT) {
          for (const x of v.fields) {
            if (!present(x.value)) continue;
            flag(`${path}.${x.name.value}`);
            walkNode(x.value, `${path}.${x.name.value}`);
          }
        }
      };
      for (const a of f.arguments ?? []) {
        if (!present(a.value)) continue;
        flag(a.name.value);
        walkNode(a.value, a.name.value);
      }
    }
  }
  return {
    kind,
    name: op.name?.value,
    fields,
    destructive: fields.filter((f) => destructive.has(f)),
    destructiveArgs: [...destructiveArgs],
    sensitive: sensitiveSelections(op.selectionSet, fragments),
  };
}

/** Root-level fields; @skip/@include are ignored on purpose (classify as if every field runs). */
function rootFields(set: SelectionSetNode, fragments: Map<string, FragmentDefinitionNode>): FieldNode[] {
  const out: FieldNode[] = [];
  const visited = new Set<string>();
  const walk = (s: SelectionSetNode) => {
    for (const sel of s.selections) {
      if (sel.kind === Kind.FIELD) out.push(sel);
      else if (sel.kind === Kind.INLINE_FRAGMENT) walk(sel.selectionSet);
      else {
        const name = sel.name.value;
        const frag = fragments.get(name);
        if (!frag) throw invalid(`unknown fragment: ${name}`);
        if (visited.has(name)) continue;
        visited.add(name);
        walk(frag.selectionSet);
      }
    }
  };
  walk(set);
  return out;
}

/** Secret-bearing field names selected at any depth, following fragments (by name: fails closed). */
function sensitiveSelections(set: SelectionSetNode, fragments: Map<string, FragmentDefinitionNode>): string[] {
  const out = new Set<string>();
  const visited = new Set<string>();
  const walk = (s: SelectionSetNode) => {
    for (const sel of s.selections) {
      if (sel.kind === Kind.FIELD) {
        if (SENSITIVE_FIELDS.has(sel.name.value)) out.add(sel.name.value);
        if (sel.selectionSet) walk(sel.selectionSet);
      } else if (sel.kind === Kind.INLINE_FRAGMENT) walk(sel.selectionSet);
      else {
        const frag = fragments.get(sel.name.value);
        if (!frag || visited.has(sel.name.value)) continue;
        visited.add(sel.name.value);
        walk(frag.selectionSet);
      }
    }
  };
  walk(set);
  return [...out];
}

/** What the user must type to run a destructive mutation: the operation name, else the first destructive field. */
export function confirmationWord(c: Classified): string {
  return c.name ?? c.destructive[0] ?? c.sensitive[0]!;
}
