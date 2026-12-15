import { loadCredentials, refreshAfter401, type Credentials } from "../auth/credentials.ts";
import { EXIT, LinError } from "../errors.ts";
import { redact } from "../redact.ts";
import type { Stats } from "../trace.ts";
import { VERSION } from "../version.ts";

interface GraphQLError {
  message: string;
  extensions?: { code?: string; type?: string; userPresentableMessage?: string; userError?: boolean };
}

/** A thin GraphQL client: one fetch per call, every request measured into Stats. */
export class LinearClient {
  private creds: Credentials | null = null;

  private readonly timeoutMs: number;
  private readonly debug: boolean;

  constructor(
    private readonly stats: Stats,
    opts: { timeoutMs?: number; debug?: boolean } = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.debug = opts.debug ?? false;
  }

  /** Use these credentials instead of resolving them (login probes a token before storing it). */
  useCredentials(c: Credentials): void {
    this.creds = c;
  }

  get credentials(): Credentials | null {
    return this.creds;
  }

  get endpoint(): string {
    return this.creds?.endpoint ?? process.env.LIN_API_URL ?? "https://api.linear.app/graphql";
  }

  /**
   * Retry policy (never blocks an agent for long):
   * - network errors, timeouts and 5xx: retried twice with jittered backoff, but only for queries,
   *   so a write is never sent twice by accident;
   * - rate limits: waited out once if Linear says it resets within LIN_MAX_WAIT seconds (default 5),
   *   otherwise exit 5 with retry_after_s so the agent can decide;
   * - a 401 with a stored OAuth login: one refresh (under the cross-process lock) and one retry.
   *   Safe for writes too, since Linear rejected the request before running it.
   */
  async request<T>(
    query: string,
    variables: Record<string, unknown> = {},
    opts: { operationName?: string; mutation?: boolean } = {},
  ): Promise<T> {
    const isQuery = !(opts.mutation ?? /^\s*(?:#[^\n]*\n\s*)*mutation\b/.test(query));
    const maxWait = Number(process.env.LIN_MAX_WAIT ?? 5) * 1000;
    let waitedForRate = false;
    let refreshedFor401 = false;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once<T>(query, variables, opts.operationName);
      } catch (e) {
        if (!(e instanceof LinError)) throw e;
        if (e.code === "auth_expired" && !refreshedFor401 && this.creds?.blob) {
          refreshedFor401 = true;
          const next = await refreshAfter401(this.creds);
          if (next) {
            this.creds = next;
            this.stats.retries++;
            continue;
          }
        }
        if (e.exit === EXIT.rateLimited) {
          this.stats.rateLimited++;
          const after = Number(e.extra.retry_after_s ?? NaN) * 1000;
          if (!waitedForRate && Number.isFinite(after) && after <= maxWait) {
            waitedForRate = true;
            this.stats.retries++;
            await Bun.sleep(after + 50);
            continue;
          }
          throw e;
        }
        if (e.exit === EXIT.network && isQuery && attempt < 2) {
          this.stats.retries++;
          await Bun.sleep((attempt + 1) * 300 + Math.random() * 200);
          continue;
        }
        throw e;
      }
    }
  }

  private async once<T>(query: string, variables: Record<string, unknown>, operationName?: string): Promise<T> {
    this.creds ??= await loadCredentials();
    const { token, endpoint, scheme } = this.creds;
    // Personal API keys go bare; OAuth access tokens use Bearer. Decided by source, never by token format.
    const authorization = scheme === "bearer" ? `Bearer ${token}` : token;
    const body = JSON.stringify(operationName ? { query, variables, operationName } : { query, variables });
    this.stats.requests++;
    this.stats.bytesSent += Buffer.byteLength(body);

    const started = performance.now();
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization, "user-agent": `lin/${VERSION}` },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      const timeout = e instanceof Error && e.name === "TimeoutError";
      throw new LinError(timeout ? "timeout" : "network", EXIT.network, timeout ? "request timed out" : "network error");
    }
    const text = await res.text();
    this.stats.networkMs += performance.now() - started;
    this.stats.bytesReceived += Buffer.byteLength(text);
    this.readHeaders(res.headers);
    if (this.debug) {
      const op = operationName ?? query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? "anonymous";
      process.stderr.write(
        redact(`debug: ${op} → HTTP ${res.status} in ${Math.round(performance.now() - started)} ms, ` +
          `${Buffer.byteLength(text)} bytes, complexity ${res.headers.get("x-complexity") ?? "?"}\n`),
      );
    }
    this.lastRetryAfter = retryAfter(res.headers);

    let payload: { data?: T; errors?: GraphQLError[] };
    try {
      payload = JSON.parse(text);
    } catch {
      throw this.httpError(res.status, text.slice(0, 200));
    }
    if (payload.errors?.length) throw this.graphqlError(res.status, payload.errors);
    if (!res.ok) throw this.httpError(res.status, text.slice(0, 200));
    if (payload.data === undefined) throw new LinError("internal", EXIT.internal, "empty response from Linear");
    return payload.data;
  }

  private readHeaders(h: Headers) {
    const num = (k: string) => {
      const v = h.get(k);
      return v === null ? undefined : Number(v);
    };
    this.stats.complexity += num("x-complexity") ?? 0;
    this.stats.rateRemaining = num("x-ratelimit-requests-remaining") ?? this.stats.rateRemaining;
    this.stats.complexityRemaining = num("x-ratelimit-complexity-remaining") ?? this.stats.complexityRemaining;
    const id = h.get("x-request-id");
    if (id) this.stats.requestIds.push(id);
  }

  private lastRetryAfter: number | undefined;

  private rateLimited(msg: string): LinError {
    const s = this.lastRetryAfter;
    return new LinError("rate_limited", EXIT.rateLimited, msg, s !== undefined ? `retry in ${s}s` : undefined, {
      retry_after_s: s,
    });
  }

  private httpError(status: number, snippet: string): LinError {
    if (status === 401) return new LinError("auth_expired", EXIT.auth, "Linear rejected the credentials");
    if (status === 403) return new LinError("forbidden", EXIT.auth, "not allowed");
    if (status === 429) return this.rateLimited("rate limited by Linear");
    if (status >= 500) return new LinError("server_error", EXIT.network, `Linear returned ${status}`);
    return new LinError("invalid_input", EXIT.rejected, `HTTP ${status}: ${snippet}`);
  }

  private graphqlError(status: number, errors: GraphQLError[]): LinError {
    const e = errors[0]!;
    const code = (e.extensions?.code ?? "").toUpperCase();
    const type = (e.extensions?.type ?? "").toLowerCase();
    const msg = e.extensions?.userPresentableMessage ?? e.message;
    if (code === "RATELIMITED" || status === 429) return this.rateLimited(msg);
    if (code === "AUTHENTICATION_ERROR" || type.includes("authentication") || status === 401)
      return new LinError("auth_expired", EXIT.auth, msg, "check LINEAR_API_KEY or run: lin auth login");
    if (code === "FORBIDDEN" || type.includes("forbidden")) return new LinError("forbidden", EXIT.auth, msg);
    if (/not found|could not find/i.test(e.message)) return new LinError("not_found", EXIT.notFound, msg);
    return new LinError("invalid_input", EXIT.rejected, msg);
  }
}

/** Seconds until the limit resets: Retry-After, else the earliest X-RateLimit-*-Reset (epoch ms). */
function retryAfter(h: Headers): number | undefined {
  const ra = h.get("retry-after");
  if (ra !== null && Number.isFinite(Number(ra))) return Math.max(0, Math.ceil(Number(ra)));
  const resets = ["x-ratelimit-requests-reset", "x-ratelimit-complexity-reset"]
    .map((k) => Number(h.get(k)))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!resets.length) return undefined;
  return Math.max(0, Math.ceil((Math.min(...resets) - Date.now()) / 1000));
}
