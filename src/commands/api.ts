import { closeSync, openSync, readSync, writeSync } from "node:fs";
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

/** Reads one line from the controlling terminal, not from stdin, so piped input can never answer. */
function readTtyLine(question: string): string {
  const fd = openSync("/dev/tty", "r+");
  try {
    writeSync(fd, question);
    const buf = Buffer.alloc(256);
    let line = "";
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) return line;
      line += buf.subarray(0, n).toString("utf8");
      const nl = line.indexOf("\n");
      if (nl >= 0) return line.slice(0, nl);
      if (line.length > 4096) return "";
    }
  } finally {
    closeSync(fd);
  }
}

function hasControllingTty(): boolean {
  try {
    closeSync(openSync("/dev/tty", "r+"));
    return true;
  } catch {
    return false;
  }
}

/** A person at a terminal: stdin and stdout are both terminals and there is a controlling terminal to ask on. */
export const ttyPrompter: Prompter = {
  get isTTY() {
    return Boolean(process.stdin.isTTY && process.stdout.isTTY) && hasControllingTty();
  },
  async ask(question) {
    return readTtyLine(question);
  },
};

/**
 * Destructive mutations, and queries that select secret-bearing fields, run only after a person types the
 * operation name at an interactive terminal (stdin and stdout terminals; the answer is read from /dev/tty).
 * No flag or variable skips this (proposal §5.4 point 3), so an agent's plain shell gets exit 4. A program
 * that fakes a terminal (script, expect, unbuffer, a pty library) can still answer: this is a speed bump,
 * and the credential's scopes are the real limit (security review v1 M1, DECISIONS D11).
 */
export async function confirmDestructive(c: Classified, io: Prompter = ttyPrompter): Promise<void> {
  const word = confirmationWord(c);
  const what = [
    ...(c.destructive.length ? [`destructive: ${[...c.destructive, ...c.destructiveArgs.map((a) => `(${a})`)].join(", ")}`] : []),
    ...(c.sensitive.length ? [`reads secrets: ${c.sensitive.join(", ")}`] : []),
  ].join("; ");
  if (!io.isTTY) {
    throw new LinError(
      "confirmation_required",
      EXIT.auth,
      `this ${c.kind} needs a person to confirm at an interactive terminal (${what})`,
      "a person must run it in a terminal, with stdin and stdout not redirected; no flag skips this",
      { destructive: c.destructive, destructiveArgs: c.destructiveArgs, sensitive: c.sensitive },
    );
  }
  const answer = (await io.ask(`This ${c.kind} needs confirmation. ${what}\nType ${word} to run it: `)).trim();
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

Policy (from a real GraphQL parse; aliases, fragments and variables don't hide anything):
  queries run; subscriptions are refused; mutations need --allow-mutation (else exit 2).
  Only a short reviewed list of mutations is non-destructive (issueCreate, issueUpdate,
  commentCreate, issueRelationCreate, attachmentLinkURL, …; see the README), and only without
  destructive arguments (trashed, teamId on an update, subscriberIds, createAsUser, …).
  Anything else, and selecting a secret field (Webhook.secret, …), needs a person to type the
  operation name at an interactive terminal. Without one: exit 4 confirmation_required.
This is a speed bump, not a security boundary (a fake terminal passes it): your key's scopes are.`,
  async run(ctx, args) {
    // TODO(agent identity, proposal §5.4 point 2): with an agent-app token, refuse lin api entirely
    // with exit 4 app_profile_restricted, before parsing anything.
    const [arg, ...rest] = args.positionals;
    if (!arg) throw usage("missing query (a GraphQL document, or - for stdin)");
    if (rest.length) throw usage(`unexpected argument: ${rest[0]}`, "quote the query");
    const source = (await ctx.text(arg))!;
    const operationName = str(args.values.operation);
    const vars = variables(args);
    const c = classify(source, operationName, vars);

    if (args.values["dry-run"]) {
      ctx.out.json({
        dryRun: true,
        operation: c.name ?? null,
        kind: c.kind,
        fields: c.fields,
        destructive: c.destructive,
        destructiveArgs: c.destructiveArgs,
        sensitive: c.sensitive,
      });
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
    }
    if (c.destructive.length || c.sensitive.length) await confirmDestructive(c);

    const data = await ctx.client.request<unknown>(source, vars, { operationName, mutation: c.kind === "mutation" });
    ctx.out.line(process.stdout.isTTY ? JSON.stringify(data, null, 2) : JSON.stringify(data));
  },
};
