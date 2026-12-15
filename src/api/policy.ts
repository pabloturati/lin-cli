import {
  GraphQLError,
  Kind,
  parse,
  type DocumentNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from "graphql";
import { EXIT, LinError, usage } from "../errors.ts";
import { SAFE_MUTATIONS } from "./safe-mutations.gen.ts";

/**
 * What `lin api` is about to send, read from a real parse (research 13 §4). Only the operation the
 * server will run is classified, by root field *name* (aliases ignored), following fragments.
 * This is a speed bump for agents, not the security boundary: the credential's scopes are.
 */
export interface Classified {
  kind: "query" | "mutation";
  /** The operation's own name, if it has one. */
  name?: string;
  /** Root fields by real name, in document order, deduplicated. */
  fields: string[];
  /** Mutation root fields not on the generated allowlist. */
  destructive: string[];
}

const invalid = (message: string, hint?: string) => new LinError("invalid_query", EXIT.usage, message, hint);

export function classify(source: string, operationName?: string): Classified {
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

  const fields = rootFields(op.selectionSet, fragments);
  const kind = op.operation === "mutation" ? "mutation" : "query";
  const destructive = kind === "mutation" ? fields.filter((f) => !f.startsWith("__") && !SAFE_MUTATIONS.has(f)) : [];
  return { kind, name: op.name?.value, fields, destructive };
}

/** Root-level field names; @skip/@include are ignored on purpose (classify as if every field runs). */
function rootFields(set: SelectionSetNode, fragments: Map<string, FragmentDefinitionNode>): string[] {
  const out = new Set<string>();
  const visited = new Set<string>();
  const walk = (s: SelectionSetNode) => {
    for (const sel of s.selections) {
      if (sel.kind === Kind.FIELD) out.add(sel.name.value);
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
  return [...out];
}

/** What the user must type to run a destructive mutation: the operation name, else the first destructive field. */
export function confirmationWord(c: Classified): string {
  return c.name ?? c.destructive[0]!;
}
