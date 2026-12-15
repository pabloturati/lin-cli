import { appendFileSync } from "node:fs";
import { redact } from "./redact.ts";
import { isUuid } from "./refs.ts";
import { VERSION } from "./version.ts";

/** Per-invocation measurements. Written as one NDJSON line to LIN_TRACE_FILE, never to stdout/stderr. */
export interface Stats {
  requests: number;
  bytesSent: number;
  bytesReceived: number;
  networkMs: number;
  complexity: number;
  rateRemaining?: number;
  complexityRemaining?: number;
  requestIds: string[];
  retries: number;
  rateLimited: number;
  cache?: { hits: number; misses: number };
}

export const newStats = (): Stats => ({
  requests: 0,
  bytesSent: 0,
  bytesReceived: 0,
  networkMs: 0,
  complexity: 0,
  requestIds: [],
  retries: 0,
  rateLimited: 0,
});

/**
 * The trace keeps the command path, flag names, enum-like values and issue refs. Everything else (titles,
 * bodies, search text, notes, plan steps, errors, PR URLs, names of projects and labels, GraphQL documents,
 * any positional that isn't a ref) becomes a byte count. Unknown means sized, so a new flag can't leak.
 */
const KEEP_VALUE = new Set([
  "--state", "--priority", "--limit", "--team", "--cycle", "--timeout", "--fields", "--topic", "--harness",
  "--scopes", "--estimate", "--due", "--due-before", "--due-after", "--updated-since", "--done", "--active",
  "--comments-limit", "--operation", "--after", "--id",
]);
/** Words lin itself defines (harnesses, hook events and actions): not user text. */
const KEEP_WORD = new Set([
  "claude-code", "codex", "opencode", "enable", "disable", "status", "session-start", "prompt", "post-tool",
  "task-created", "task-completed", "stop", "session-end", "flush",
]);
const GLOBAL_BOOLEANS = ["--json", "--help", "-h", "--fresh", "--debug"];

const sized = (v: string) => `<${Buffer.byteLength(v)} bytes>`;
const isRef = (v: string) =>
  /^[A-Za-z][A-Za-z0-9]{0,6}-\d+$/.test(v) || isUuid(v) || v === "@branch" || v === "-" || v.toLowerCase() === "none" || /^[A-Z][A-Z0-9]{0,6}$/.test(v);

function keepValue(flag: string, v: string): string {
  if (KEEP_VALUE.has(flag)) return redact(v);
  if (flag === "--assignee" && (v === "me" || v === "none")) return v;
  return word(v);
}

function word(v: string): string {
  if (isRef(v) || KEEP_WORD.has(v)) return v;
  if (v.startsWith("@branch:")) return `@branch:${sized(v.slice(8))}`;
  return sized(v);
}

export interface ArgvShape {
  /** How many leading words are the command path (default: up to two leading words). */
  path?: number;
  /** Flags that take no value (default: the global ones). */
  booleans?: Set<string>;
}

export function redactArgv(argv: string[], shape: ArgvShape = {}): string[] {
  const booleans = shape.booleans ?? new Set(GLOBAL_BOOLEANS);
  let path = shape.path ?? argv.slice(0, 2).findIndex((a) => a.startsWith("-"));
  if (path === -1) path = Math.min(argv.length, 2);
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (/^--?[A-Za-z][\w-]*(=|$)/.test(a)) {
      const eq = a.indexOf("=");
      const flag = eq > 0 ? a.slice(0, eq) : a;
      if (eq > 0) out.push(`${flag}=${keepValue(flag, a.slice(eq + 1))}`);
      else {
        out.push(flag);
        const next = argv[i + 1];
        if (!booleans.has(flag) && next !== undefined && !/^--?[A-Za-z]/.test(next)) out.push(keepValue(flag, argv[++i]!));
      }
    } else if (path > 0) {
      path--;
      out.push(redact(a));
    } else out.push(word(a));
  }
  return out;
}

export interface TraceRecord {
  cmd: string;
  argv: string[];
  /** How to tell the command path and boolean flags apart from values (from the COMMANDS registry). */
  shape?: ArgvShape;
  exit: number;
  errorCode: string | null;
  startupMs: number;
  wallMs: number;
  stdoutBytes: number;
  endpoint: string;
  stats: Stats;
}

export function writeTrace(r: TraceRecord): void {
  const file = process.env.LIN_TRACE_FILE;
  if (!file) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    version: VERSION,
    cmd: r.cmd,
    argv: redactArgv(r.argv, r.shape),
    exit: r.exit,
    error_code: r.errorCode,
    startup_ms: round(r.startupMs),
    network_ms: round(r.stats.networkMs),
    wall_ms: round(r.wallMs),
    requests: r.stats.requests,
    bytes_sent: r.stats.bytesSent,
    bytes_received: r.stats.bytesReceived,
    stdout_bytes: r.stdoutBytes,
    complexity: r.stats.complexity,
    rate_remaining: r.stats.rateRemaining ?? null,
    complexity_remaining: r.stats.complexityRemaining ?? null,
    request_ids: r.stats.requestIds,
    retries: r.stats.retries,
    rate_limited: r.stats.rateLimited,
    cache_hits: r.stats.cache?.hits ?? 0,
    cache_misses: r.stats.cache?.misses ?? 0,
    endpoint: r.endpoint,
  });
  try {
    appendFileSync(file, line + "\n", { mode: 0o600 });
  } catch {
    // Tracing must never break a command.
  }
}

const round = (n: number) => Math.round(n * 10) / 10;
