import type { DocumentTypeDecoration } from "@graphql-typed-document-node/core";
import { loadCredentials, refreshAfter401, type Credentials } from "../auth/credentials.ts";
import { checkTransport, credentialedFetch, originOf } from "../auth/transport.ts";
import { EXIT, LinError } from "../errors.ts";
import { redact } from "../redact.ts";
import type { Stats } from "../trace.ts";
import { VERSION } from "../version.ts";

export interface RequestOptions {
  /** Sent as GraphQL operationName (for documents with several operations). */
  operationName?: string;
  /** Overrides the mutation check; mutations are never retried on network errors. */
  mutation?: boolean;
  /**
   * A mutation that is safe to send again (it sets values, or it carries a client-chosen id that makes a
   * repeat harmless). Only then does a write that failed in flight stay `retryable: true`.
   */
  idempotent?: boolean;
  /** For a non-idempotent write that failed in flight: how to retry safely, and ids to report. */
  uncertain?: { hint?: string; extra?: Record<string, unknown> };
}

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
   * - network errors and 5xx: retried twice with jittered backoff, a timeout once, but only for queries,
   *   so a write is never sent twice by accident. A write that fails in flight may have been applied:
   *   unless it is idempotent, the error says `retryable: false` and how to check;
   * - rate limits: waited out once if Linear says it resets within LIN_MAX_WAIT seconds (default 5),
   *   otherwise exit 5 with retry_after_s so the agent can decide;
   * - a 401 with a stored OAuth login: one refresh (under the cross-process lock) and one retry.
   *   Safe for writes too, since Linear rejected the request before running it.
   */
  request<R, V>(doc: DocumentTypeDecoration<R, V>, variables?: V, opts?: RequestOptions): Promise<R>;
  /** Plain strings (and typed documents with an explicit result type) still work. */
  request<T = unknown>(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    query: string | DocumentTypeDecoration<any, any>,
    variables?: Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<T>;
  async request<T>(
    doc: string | DocumentTypeDecoration<T, unknown>,
    variables: unknown = {},
    opts: RequestOptions = {},
  ): Promise<T> {
    return (await this.send<T>(String(doc), (variables ?? {}) as Record<string, unknown>, false, opts)).data as T;
  }

  /**
   * For aliased mutations: when Linear answers with errors tied to fields (`path`), returns them with
   * whatever data came back instead of throwing, so the caller can report per-item results.
   */
  async requestPartial<T>(
    doc: string | DocumentTypeDecoration<T, unknown>,
    variables: Record<string, unknown> = {},
    opts: RequestOptions = {},
  ): Promise<{ data: T | null; errors: GraphQLError[] }> {
    return this.send<T>(String(doc), variables, true, opts);
  }

  private async send<T>(
    query: string,
    variables: Record<string, unknown>,
    partial: boolean,
    opts: RequestOptions,
  ): Promise<{ data: T | null; errors: GraphQLError[] }> {
    // Codex's default sandbox has no network: say so at once instead of waiting out a TCP timeout.
    if (process.env.CODEX_SANDBOX_NETWORK_DISABLED === "1") {
      throw new LinError(
        "network",
        EXIT.network,
        "no network: Codex's sandbox blocks it",
        "let lin run outside the sandbox: lin skill install codex --global (writes ~/.codex/rules/lin.rules), then restart Codex",
      );
    }
    const isQuery = !(opts.mutation ?? /^\s*(?:#[^\n]*\n\s*)*mutation\b/.test(query));
    const maxWait = Number(process.env.LIN_MAX_WAIT ?? 5) * 1000;
    let waitedForRate = false;
    let refreshedFor401 = false;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once<T>(query, variables, partial, opts.operationName);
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
        if (e.exit === EXIT.network && isQuery && attempt < (e.code === "timeout" ? 1 : 2)) {
          this.stats.retries++;
          await Bun.sleep((attempt + 1) * 300 + Math.random() * 200);
          continue;
        }
        if (e.exit === EXIT.network && !isQuery && !opts.idempotent) throw inFlightWrite(e, opts.uncertain);
        throw e;
      }
    }
  }

  private async once<T>(
    query: string,
    variables: Record<string, unknown>,
    partial: boolean,
    operationName?: string,
  ): Promise<{ data: T | null; errors: GraphQLError[] }> {
    this.creds ??= await loadCredentials();
    const { token, endpoint, scheme } = this.creds;
    // Personal API keys go bare; OAuth access tokens use Bearer. Decided by source, never by token format.
    const authorization = scheme === "bearer" ? `Bearer ${token}` : token;
    const body = JSON.stringify(operationName ? { query, variables, operationName } : { query, variables });
    this.stats.requests++;
    this.stats.bytesSent += Buffer.byteLength(body);

    // No proxy, certificate checks pinned on; a stored login refuses a changed trust store (security H1).
    const origin = originOf(this.creds.source);
    checkTransport(origin);
    const started = performance.now();
    let res: Response;
    try {
      res = await credentialedFetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization, "user-agent": `lin/${VERSION}` },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      }, origin);
    } catch (e) {
      throw networkError(e, this.timeoutMs);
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

    const requestId = res.headers.get("x-request-id");
    const withId = (err: LinError) => {
      if (requestId && err.extra.requestId === undefined) err.extra.requestId = requestId;
      return err;
    };
    let payload: { data?: T; errors?: GraphQLError[] };
    try {
      payload = JSON.parse(text);
    } catch {
      throw withId(this.httpError(res.status, text.slice(0, 200)));
    }
    const errors = payload.errors ?? [];
    const fieldErrors = partial && res.ok && errors.length > 0 && errors.every((e) => e.path?.length);
    if (errors.length && !fieldErrors) throw withId(this.graphqlError(res.status, errors));
    if (!res.ok) throw withId(this.httpError(res.status, text.slice(0, 200)));
    if (payload.data === undefined && !fieldErrors) throw withId(new LinError("internal", EXIT.internal, "empty response from Linear"));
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
    if (type.includes("usage limit")) return new LinError("usage_limited", EXIT.rateLimited, msg, "the workspace hit a Linear usage limit");
    if (code === "AUTHENTICATION_ERROR" || type.includes("authentication") || status === 401)
      return new LinError("auth_expired", EXIT.auth, msg, "check LINEAR_API_KEY or run: lin auth login");
    if (code === "FORBIDDEN" || type.includes("forbidden")) return new LinError("forbidden", EXIT.auth, msg);
    // Before the not-found and invalid checks: a 5xx is Linear's problem, and transient.
    if (status >= 500 || code === "INTERNAL_SERVER_ERROR" || type.includes("lock timeout")) {
      return new LinError("server_error", EXIT.network, status >= 500 ? `Linear returned ${status}: ${msg}` : msg);
    }
    // An id lin sent (often from cached team metadata) that Linear no longer knows: not "the issue doesn't exist".
    const field = e.message.match(/validateAccess:\s*(\w+)/)?.[1];
    if (field) {
      return new LinError("stale_reference", EXIT.rejected, msg, "Linear does not know an id lin sent; if it came from cached team metadata, --fresh reloads it", {
        field,
      });
    }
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

/** fetch failed before any response: a timeout, or a connection problem with its cause (ECONNREFUSED, DNS, TLS). */
function networkError(e: unknown, timeoutMs: number): LinError {
  if (e instanceof Error && e.name === "TimeoutError") {
    return new LinError("timeout", EXIT.network, `request timed out after ${Math.round(timeoutMs / 1000)}s`, "retry; --timeout raises the limit");
  }
  const cause = e instanceof Error ? ((e as { code?: string }).code ?? e.message) : String(e);
  return new LinError("network", EXIT.network, `network error${cause ? `: ${cause}` : ""}`, "check the connection to Linear, then retry");
}

/** A write that failed in flight (timeout, lost connection, 5xx): Linear may have applied it. */
function inFlightWrite(e: LinError, u: RequestOptions["uncertain"]): LinError {
  const err = new LinError(
    e.code,
    e.exit,
    `${e.message}; the write may have been applied`,
    u?.hint ?? "Linear may have applied it: check (e.g. lin issue view) before retrying",
    { ...e.extra, ...u?.extra },
  );
  err.retry = false;
  return err;
}
