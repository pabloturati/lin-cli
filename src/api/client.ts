import { loadCredentials, type Credentials } from "../auth/credentials.ts";
import { EXIT, LinError } from "../errors.ts";
import type { Stats } from "../trace.ts";
import { VERSION } from "../version.ts";

interface GraphQLError {
  message: string;
  extensions?: { code?: string; type?: string; userPresentableMessage?: string; userError?: boolean };
}

/** A thin GraphQL client: one fetch per call, every request measured into Stats. */
export class LinearClient {
  private creds: Credentials | null = null;

  constructor(
    private readonly stats: Stats,
    private readonly timeoutMs = 30_000,
  ) {}

  get endpoint(): string {
    return this.creds?.endpoint ?? process.env.LIN_API_URL ?? "https://api.linear.app/graphql";
  }

  async request<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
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

  private httpError(status: number, snippet: string): LinError {
    if (status === 401) return new LinError("auth_expired", EXIT.auth, "Linear rejected the credentials");
    if (status === 403) return new LinError("forbidden", EXIT.auth, "not allowed");
    if (status === 429) return new LinError("rate_limited", EXIT.rateLimited, "rate limited by Linear");
    if (status >= 500) return new LinError("server_error", EXIT.network, `Linear returned ${status}`);
    return new LinError("invalid_input", EXIT.rejected, `HTTP ${status}: ${snippet}`);
  }

  private graphqlError(status: number, errors: GraphQLError[]): LinError {
    const e = errors[0]!;
    const code = (e.extensions?.code ?? "").toUpperCase();
    const type = (e.extensions?.type ?? "").toLowerCase();
    const msg = e.extensions?.userPresentableMessage ?? e.message;
    if (code === "RATELIMITED" || status === 429) return new LinError("rate_limited", EXIT.rateLimited, msg);
    if (code === "AUTHENTICATION_ERROR" || type.includes("authentication") || status === 401)
      return new LinError("auth_expired", EXIT.auth, msg, "check LINEAR_API_KEY or run: lin auth login");
    if (code === "FORBIDDEN" || type.includes("forbidden")) return new LinError("forbidden", EXIT.auth, msg);
    if (/not found|could not find/i.test(e.message)) return new LinError("not_found", EXIT.notFound, msg);
    return new LinError("invalid_input", EXIT.rejected, msg);
  }
}
