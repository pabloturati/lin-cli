import { parseArgs, type ParseArgsConfig } from "node:util";
import { LinearClient } from "./api/client.ts";
import { profileOrg } from "./auth/store.ts";
import { Cache, cacheScope } from "./cache.ts";
import { usage } from "./errors.ts";
import { debugState, redact } from "./redact.ts";
import { readPiped, readTextFile } from "./stdin.ts";
import { escapeJsonControls, stripControls } from "./sanitize.ts";
import type { Stats } from "./trace.ts";

export type Options = NonNullable<ParseArgsConfig["options"]>;

export interface Context {
  client: LinearClient;
  cache: Cache;
  /** JSON mode: `--json`, or a flag that implies it (`--fields`, `--ndjson`). stderr then carries JSON lines only. */
  json: boolean;
  stats: Stats;
  out: Output;
  /**
   * Something a program may want to know that did not stop the command. JSON mode: one
   * `{"warning": {code, message, ...extra}}` line on stderr. Text mode: `human` (default: the message).
   */
  warn(code: string, message: string, extra?: Record<string, unknown>, human?: string): void;
  /** Reads `-` as stdin; returns undefined for an absent flag. */
  text(value: string | undefined, flag?: string): Promise<string | undefined>;
  /** `--body-file PATH` / `--description-file PATH`: a file, or stdin for `-`; returns undefined for an absent flag. */
  textFile(path: string | undefined, flag: string): Promise<string | undefined>;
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
  /** The command takes no positional arguments: any is exit 2 instead of being ignored. */
  noPositionals?: boolean;
  run(ctx: Context, args: Parsed): Promise<void>;
}

/** Valid on every command, before or after the command path and its own flags. */
export const GLOBAL_OPTIONS: Options = {
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  fresh: { type: "boolean" },
  timeout: { type: "string" },
  debug: { type: "boolean" },
};

/** `--fields a,b` (implies --json): only on the commands that print issues (list/view/create/update/start). */
export const FIELDS_OPTION: Options = { fields: { type: "string" } };

/** `--json`, or a flag that implies it. One rule for the context, for errors (src/cli.ts) and for warnings. */
export function jsonMode(argv: string[]): boolean {
  return argv.some((a) => a === "--json" || a === "--fields" || a.startsWith("--fields=") || a === "--ndjson");
}

/** One stderr line for a warning, in the shape docs/CONTRACT.md §3 promises. */
export function warningLine(code: string, message: string, extra: Record<string, unknown> = {}): string {
  return escapeJsonControls(redact(JSON.stringify({ warning: { code, message, ...extra } })));
}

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
  /** A list command's output (docs/CONTRACT.md §2): `items` and `pageInfo`, plus documented extra keys. */
  list(items: unknown[], pageInfo: { hasNextPage: boolean; endCursor: string | null } = { hasNextPage: false, endCursor: null }, extra: Record<string, unknown> = {}) {
    this.json({ items, pageInfo, ...extra });
  }
  write(s: string) {
    this.bytes += Buffer.byteLength(s);
    process.stdout.write(s);
  }
}

export function makeContext(stats: Stats, args: Parsed, out: Output): Context {
  const json = Boolean(args.values.json || args.values.fields !== undefined || args.values.ndjson);
  const t = str(args.values.timeout);
  const timeoutS = t === undefined ? 30 : Number(t);
  if (!Number.isFinite(timeoutS) || timeoutS <= 0 || timeoutS > 300) throw usage("--timeout must be 1-300 seconds");
  debugState.on = Boolean(args.values.debug);
  // --fresh: don't read the cache, but do write it, so a fresh run repairs stale entries.
  const cacheOn = process.env.LIN_NO_CACHE !== "1";
  const client = new LinearClient(stats, { timeoutMs: timeoutS * 1000, debug: Boolean(args.values.debug) });
  return {
    client,
    cache: new Cache({ read: cacheOn && !args.values.fresh, write: cacheOn }, () => cacheScope(profileOrg)),
    json,
    stats,
    out,
    warn(code, message, extra = {}, human = message) {
      process.stderr.write(json ? warningLine(code, message, extra) + "\n" : stripControls(redact(human)) + "\n");
    },
    async text(value, flag = "the argument") {
      if (value !== "-") return value;
      return readPiped(flag);
    },
    async textFile(path, flag) {
      return path === undefined ? undefined : readTextFile(flag, path);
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
