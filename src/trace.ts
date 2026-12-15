import { appendFileSync } from "node:fs";
import { redact } from "./redact.ts";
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

/** Flags whose values are user text or secrets: the trace keeps only their size. */
const REDACT = new Set(["--body", "--description", "--summary", "--note", "--title", "--var", "--vars-json", "--complete"]);

export function redactArgv(argv: string[]): string[] {
  // `lin api` takes the GraphQL document (which may carry user text) as a positional.
  if (argv[0] === "api") {
    return ["api", ...redactArgv(argv.slice(1)).map((a) => (a.startsWith("-") || /^<\d+ bytes>$/.test(a) ? a : `<${Buffer.byteLength(a)} bytes>`))];
  }
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = a.indexOf("=");
    const flag = eq > 0 ? a.slice(0, eq) : a;
    if (REDACT.has(flag)) {
      if (eq > 0) out.push(`${flag}=<${Buffer.byteLength(a.slice(eq + 1))} bytes>`);
      else {
        out.push(flag);
        const v = argv[++i];
        if (v !== undefined) out.push(`<${Buffer.byteLength(v)} bytes>`);
      }
    } else out.push(redact(a));
  }
  return out;
}

export interface TraceRecord {
  cmd: string;
  argv: string[];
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
    argv: redactArgv(r.argv),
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
