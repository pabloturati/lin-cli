import { createInterface } from "node:readline";
import { classify, confirmationWord, type Classified } from "../api/policy.ts";
import { str, type Command, type Parsed } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";

/** --var k=v (repeatable; JSON when it parses, else a string) over --vars-json. */
export function variables(args: Parsed): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const raw = str(args.values["vars-json"]);
  if (raw !== undefined) {
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      throw usage("--vars-json is not valid JSON");
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) throw usage("--vars-json must be a JSON object");
    Object.assign(out, v);
  }
  const vars = args.values.var;
  for (const kv of Array.isArray(vars) ? vars : []) {
    const eq = kv.indexOf("=");
    if (eq < 1) throw usage(`--var must be key=value: ${kv}`);
    const value = kv.slice(eq + 1);
    let parsed: unknown = value;
    try {
      parsed = JSON.parse(value);
    } catch {
      // not JSON: keep the string
    }
    out[kv.slice(0, eq)] = parsed;
  }
  return out;
}

export interface Prompter {
  isTTY: boolean;
  ask(question: string): Promise<string>;
}

const stdinPrompter: Prompter = {
  get isTTY() {
    return Boolean(process.stdin.isTTY);
  },
  ask(question) {
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    return new Promise((resolve) =>
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      }),
    );
  },
};

/**
 * Destructive mutations run only after a person types the operation name at an interactive terminal.
 * No flag or variable skips this (proposal §5.4 point 3), so an agent's shell always gets exit 4.
 */
export async function confirmDestructive(c: Classified, io: Prompter = stdinPrompter): Promise<void> {
  const word = confirmationWord(c);
  const list = c.destructive.join(", ");
  if (!io.isTTY) {
    throw new LinError(
      "confirmation_required",
      EXIT.auth,
      `destructive mutation (${list}) needs a person to confirm at an interactive terminal`,
      "a person must run it in a terminal; no flag skips this",
      { destructive: c.destructive },
    );
  }
  const answer = (await io.ask(`This mutation is destructive: ${list}\nType ${word} to run it: `)).trim();
  if (answer !== word) throw new LinError("confirmation_required", EXIT.auth, "not confirmed; nothing was sent");
}

export const api: Command = {
  id: "api",
  path: ["api"],
  summary: "Send raw GraphQL (read-only unless --allow-mutation)",
  options: {
    var: { type: "string", multiple: true },
    "vars-json": { type: "string" },
    operation: { type: "string" },
    "allow-mutation": { type: "boolean" },
    "dry-run": { type: "boolean" },
  },
  help: `Examples:
  lin api '{ viewer { name email } }'
  lin api 'query($id: String!) { issue(id: $id) { title } }' --var id=ENG-123
  lin api - --vars-json '{"first": 5}' < query.graphql
  lin api 'mutation { commentCreate(input: {issueId: "…", body: "hi"}) { success } }' --allow-mutation
  lin api "$DOC" --operation Mine --dry-run     classify only, send nothing

Prints the response's data object as JSON (indented on a terminal).

Flags:
  --var k=v          repeatable; the value is JSON if it parses (5, true, ["a"]), else a string
  --vars-json JSON   an object of variables; --var wins on the same key
  --operation NAME   which operation to run when the document has several
  --allow-mutation   needed for any mutation
  --dry-run          print the classification and send nothing

Policy (from a real GraphQL parse; aliases and fragments don't hide anything):
  queries run; subscriptions are refused; mutations need --allow-mutation (else exit 2).
  Destructive mutations (delete, archive, anything not on the reviewed allowlist) also need a
  person to type the operation name at an interactive terminal. Without one: exit 4
  confirmation_required. No flag skips this.
This is a guard against accidents, not a security boundary: your API key's scopes are.`,
  async run(ctx, args) {
    // TODO(agent identity, proposal §5.4 point 2): with an agent-app token, refuse lin api entirely
    // with exit 4 app_profile_restricted, before parsing anything.
    const [arg, ...rest] = args.positionals;
    if (!arg) throw usage("missing query (a GraphQL document, or - for stdin)");
    if (rest.length) throw usage(`unexpected argument: ${rest[0]}`, "quote the query");
    const source = (await ctx.text(arg))!;
    const operationName = str(args.values.operation);
    const vars = variables(args);
    const c = classify(source, operationName);

    if (args.values["dry-run"]) {
      ctx.out.json({ dryRun: true, operation: c.name ?? null, kind: c.kind, fields: c.fields, destructive: c.destructive });
      return;
    }
    if (c.kind === "mutation") {
      if (!args.values["allow-mutation"]) {
        throw new LinError(
          "mutation_not_allowed",
          EXIT.usage,
          `this is a mutation (${c.fields.join(", ")}); lin api is read-only by default`,
          "add --allow-mutation if you mean to change data",
        );
      }
      if (c.destructive.length) await confirmDestructive(c);
    }

    const data = await ctx.client.request<unknown>(source, vars, { operationName, mutation: c.kind === "mutation" });
    ctx.out.line(process.stdout.isTTY ? JSON.stringify(data, null, 2) : JSON.stringify(data));
  },
};
