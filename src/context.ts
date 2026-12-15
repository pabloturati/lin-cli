import { parseArgs, type ParseArgsConfig } from "node:util";
import { LinearClient } from "./api/client.ts";
import { Cache } from "./cache.ts";
import { usage } from "./errors.ts";
import { debugState } from "./redact.ts";
import { escapeJsonControls, stripControls } from "./sanitize.ts";
import type { Stats } from "./trace.ts";

export type Options = NonNullable<ParseArgsConfig["options"]>;

export interface Context {
  client: LinearClient;
  cache: Cache;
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

/** Valid on every command, before or after its own flags. */
export const GLOBAL_OPTIONS: Options = {
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  fresh: { type: "boolean" },
  timeout: { type: "string" },
  debug: { type: "boolean" },
  /** JSON fields to print (issue list/view/create/update/start); implies --json. */
  fields: { type: "string" },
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

/**
 * Counts stdout bytes so the trace can report what the agent actually had to read. Text loses terminal
 * control characters and JSON has them escaped (src/sanitize.ts), so Linear content can't drive the terminal.
 */
export class Output {
  bytes = 0;
  line(s = "") {
    this.write(stripControls(s) + "\n");
  }
  json(v: unknown, indent?: number) {
    this.write(escapeJsonControls(JSON.stringify(v, null, indent)) + "\n");
  }
  write(s: string) {
    this.bytes += Buffer.byteLength(s);
    process.stdout.write(s);
  }
}

export function makeContext(stats: Stats, args: Parsed, out: Output): Context {
  const t = str(args.values.timeout);
  const timeoutS = t === undefined ? 30 : Number(t);
  if (!Number.isFinite(timeoutS) || timeoutS <= 0 || timeoutS > 300) throw usage("--timeout must be 1-300 seconds");
  debugState.on = Boolean(args.values.debug);
  const cacheOn = !args.values.fresh && process.env.LIN_NO_CACHE !== "1";
  const client = new LinearClient(stats, { timeoutMs: timeoutS * 1000, debug: Boolean(args.values.debug) });
  return {
    client,
    cache: new Cache(cacheOn, cacheScope()),
    json: Boolean(args.values.json),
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

/** Cache entries are separated by endpoint and by key source (env key vs keychain profile). */
function cacheScope(): string {
  const endpoint = process.env.LIN_API_URL ? "test" : "prod";
  const who = process.env.LINEAR_API_KEY || process.env.LINEAR_ACCESS_TOKEN ? "env" : process.env.LIN_PROFILE || "default";
  return `${endpoint}-${who}`;
}
