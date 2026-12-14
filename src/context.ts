import { parseArgs, type ParseArgsConfig } from "node:util";
import { LinearClient } from "./api/client.ts";
import { usage } from "./errors.ts";
import type { Stats } from "./trace.ts";

export type Options = NonNullable<ParseArgsConfig["options"]>;

export interface Context {
  client: LinearClient;
  json: boolean;
  stats: Stats;
  out: Output;
  /** Reads `-` as stdin; returns undefined for an absent flag. */
  text(value: string | undefined): Promise<string | undefined>;
}

export interface Parsed {
  values: Record<string, string | boolean | string[] | undefined>;
  positionals: string[];
}

export interface Command {
  id: string;
  path: string[];
  summary: string;
  /** Help text: examples first, under 40 lines. */
  help: string;
  options: Options;
  run(ctx: Context, args: Parsed): Promise<void>;
}

export const GLOBAL_OPTIONS: Options = {
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
};

export function parse(cmd: Command, argv: string[]): Parsed {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: { ...GLOBAL_OPTIONS, ...cmd.options },
      allowPositionals: true,
      strict: true,
    });
    return { values: values as Parsed["values"], positionals };
  } catch (e) {
    throw usage((e as Error).message.replace(/^TypeError \[\w+\]: /, ""), `try: lin ${cmd.path.join(" ")} --help`);
  }
}

/** Counts stdout bytes so the trace can report what the agent actually had to read. */
export class Output {
  bytes = 0;
  line(s = "") {
    this.write(s + "\n");
  }
  json(v: unknown) {
    this.line(JSON.stringify(v));
  }
  write(s: string) {
    this.bytes += Buffer.byteLength(s);
    process.stdout.write(s);
  }
}

export function makeContext(stats: Stats, json: boolean, out: Output): Context {
  return {
    client: new LinearClient(stats),
    json,
    stats,
    out,
    async text(value) {
      if (value !== "-") return value;
      return await new Response(Bun.stdin.stream()).text();
    },
  };
}

// ---- small helpers shared by commands ----

export const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function required(args: Parsed, flag: string): string {
  const v = str(args.values[flag]);
  if (!v) throw usage(`missing --${flag}`);
  return v;
}

export function one(args: Parsed, what: string): string {
  const [ref, ...rest] = args.positionals;
  if (!ref) throw usage(`missing ${what}`);
  if (rest.length) throw usage(`unexpected argument: ${rest[0]}`);
  return ref;
}
