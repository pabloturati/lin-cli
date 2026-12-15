import type { DocumentTypeDecoration } from "@graphql-typed-document-node/core";
import { loadCredentials, type Credentials } from "../auth/credentials.ts";
import { EXIT, LinError } from "../errors.ts";
import type { Stats } from "../trace.ts";
import { VERSION } from "../version.ts";

export interface GraphQLError {
  message: string;
  path?: (string | number)[];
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

  get endpoint(): string {
    return this.creds?.endpoint ?? process.env.LIN_API_URL ?? "https://api.linear.app/graphql";
  }

  /**
   * Retry policy (never blocks an agent for long):
   * - network errors, timeouts and 5xx: retried twice with jittered backoff, but only for queries,
   *   so a write is never sent twice by accident;
   * - rate limits: waited out once if Linear says it resets within LIN_MAX_WAIT seconds (default 5),
   *   otherwise exit 5 with retry_after_s so the agent can decide.
   */
  request<R, V>(doc: DocumentTypeDecoration<R, V>, variables?: V): Promise<R>;
  /** Plain strings (and typed documents with an explicit result type) still work. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request<T = unknown>(query: string | DocumentTypeDecoration<any, any>, variables?: Record<string, unknown>): Promise<T>;
  async request<T>(doc: string | DocumentTypeDecoration<T, unknown>, variables: unknown = {}): Promise<T> {
    return (await this.send<T>(String(doc), variables as Record<string, unknown>, false)).data as T;
  }

  /**
   * For aliased mutations: when Linear answers with errors tied to fields (`path`), returns them with
   * whatever data came back instead of throwing, so the caller can report per-item results.
   */
  async requestPartial<T>(
    doc: string | DocumentTypeDecoration<T, unknown>,
    variables: Record<string, unknown> = {},
  ): Promise<{ data: T | null; errors: GraphQLError[] }> {
    return this.send<T>(String(doc), variables, true);
  }

  private async send<T>(
    query: string,
    variables: Record<string, unknown>,
    partial: boolean,
  ): Promise<{ data: T | null; errors: GraphQLError[] }> {
    const isQuery = !/^\s*(?:#[^\n]*\n\s*)*mutation\b/.test(query);
    const maxWait = Number(process.env.LIN_MAX_WAIT ?? 5) * 1000;
    let waitedForRate = false;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once<T>(query, variables, partial);
      } catch (e) {
        if (!(e instanceof LinError)) throw e;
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

  private async once<T>(
    query: string,
    variables: Record<string, unknown>,
    partial: boolean,
  ): Promise<{ data: T | null; errors: GraphQLError[] }> {
    this.creds ??= loadCredentials();
    const { token, endpoint } = this.creds;
    // Personal API keys go bare; OAuth access tokens use Bearer.
    const authorization = token.startsWith("lin_oauth_") ? `Bearer ${token}` : token;
    const body = JSON.stringify({ query, variables });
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
      const op = query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? "anonymous";
      process.stderr.write(
        `debug: ${op} → HTTP ${res.status} in ${Math.round(performance.now() - started)} ms, ` +
          `${Buffer.byteLength(text)} bytes, complexity ${res.headers.get("x-complexity") ?? "?"}\n`,
      );
    }
    this.lastRetryAfter = retryAfter(res.headers);

    let payload: { data?: T; errors?: GraphQLError[] };
    try {
      payload = JSON.parse(text);
    } catch {
      throw this.httpError(res.status, text.slice(0, 200));
    }
    const errors = payload.errors ?? [];
    const fieldErrors = partial && res.ok && errors.length > 0 && errors.every((e) => e.path?.length);
    if (errors.length && !fieldErrors) throw this.graphqlError(res.status, errors);
    if (!res.ok) throw this.httpError(res.status, text.slice(0, 200));
    if (payload.data === undefined && !fieldErrors) throw new LinError("internal", EXIT.internal, "empty response from Linear");
    return { data: payload.data ?? null, errors };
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

  graphqlError(status: number, errors: GraphQLError[]): LinError {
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
