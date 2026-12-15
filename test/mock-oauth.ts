import { createHash, randomBytes } from "node:crypto";

/**
 * A stand-in for Linear's OAuth endpoints (/oauth/authorize, /oauth/token, /oauth/revoke), mounted on the
 * mock Linear server. It enforces what Linear enforces as far as we know: PKCE S256, exact redirect_uri,
 * single-use codes, and refresh-token rotation (a used refresh token is dead, so a second concurrent
 * refresh would fail and show up in the tests).
 */
export const CLIENT_ID = "test-client-0001";

interface Pair {
  access: string;
  refresh: string;
}

export function createMockOAuth() {
  const codes = new Map<string, { challenge: string; redirectUri: string; scope: string; used: boolean }>();
  const access = new Map<string, { expiresAt: number; revoked: boolean }>();
  const refresh = new Map<string, { access: string; used: boolean; revoked: boolean; scope: string }>();
  const log = {
    authorize: [] as Record<string, string>[],
    token: [] as Record<string, string>[],
    revoke: [] as Record<string, string>[],
  };
  const config = { refreshDelayMs: 0, revokeStatus: 200, expiresIn: 86_399 };

  const id = (p: string) => `${p}_${randomBytes(12).toString("hex")}`;
  function issue(scope: string, expiresIn = config.expiresIn): Pair {
    const pair = { access: id("mock_access"), refresh: id("mock_refresh") };
    access.set(pair.access, { expiresAt: Date.now() + expiresIn * 1000, revoked: false });
    refresh.set(pair.refresh, { access: pair.access, used: false, revoked: false, scope });
    return pair;
  }
  const tokenBody = (pair: Pair, scope: string) => ({
    access_token: pair.access,
    token_type: "Bearer",
    expires_in: config.expiresIn,
    scope: scope.split(",").join(" "),
    refresh_token: pair.refresh,
  });
  const oauthError = (status: number, error: string, description: string) =>
    Response.json({ error, error_description: description }, { status });

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/oauth/authorize" && req.method === "GET") {
      const q = Object.fromEntries(url.searchParams);
      log.authorize.push(q);
      if (q.client_id !== CLIENT_ID || q.response_type !== "code" || q.code_challenge_method !== "S256" || !q.code_challenge) {
        return new Response("bad authorize request", { status: 400 });
      }
      const code = id("mock_code");
      codes.set(code, { challenge: q.code_challenge, redirectUri: q.redirect_uri!, scope: q.scope ?? "read", used: false });
      const to = new URL(q.redirect_uri!);
      to.searchParams.set("code", code);
      to.searchParams.set("state", q.state ?? "");
      return new Response(null, { status: 302, headers: { location: to.href } });
    }
    if (url.pathname === "/oauth/token" && req.method === "POST") {
      const f = Object.fromEntries(new URLSearchParams(await req.text()));
      log.token.push(f);
      if (f.client_id !== CLIENT_ID) return oauthError(400, "invalid_client", "unknown client");
      if (f.grant_type === "authorization_code") {
        const c = codes.get(f.code ?? "");
        if (!c || c.used) return oauthError(400, "invalid_grant", "invalid code");
        c.used = true;
        if (c.redirectUri !== f.redirect_uri) return oauthError(400, "invalid_grant", "redirect_uri mismatch");
        const s256 = createHash("sha256").update(f.code_verifier ?? "").digest("base64url");
        if (s256 !== c.challenge) return oauthError(400, "invalid_grant", "PKCE verification failed");
        return Response.json(tokenBody(issue(c.scope), c.scope));
      }
      if (f.grant_type === "refresh_token") {
        if (config.refreshDelayMs) await Bun.sleep(config.refreshDelayMs);
        const r = refresh.get(f.refresh_token ?? "");
        if (!r || r.used || r.revoked) return oauthError(400, "invalid_grant", "Invalid refresh token");
        r.used = true;
        access.delete(r.access);
        return Response.json(tokenBody(issue(r.scope), r.scope));
      }
      return oauthError(400, "unsupported_grant_type", "");
    }
    if (url.pathname === "/oauth/revoke" && req.method === "POST") {
      const f = Object.fromEntries(new URLSearchParams(await req.text()));
      log.revoke.push(f);
      if (config.revokeStatus !== 200) return new Response("no", { status: config.revokeStatus });
      const a = access.get(f.token ?? "");
      if (a) a.revoked = true;
      const r = refresh.get(f.token ?? "");
      if (r) r.revoked = true;
      return new Response(null, { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }

  return {
    handle,
    log,
    config,
    /** A pair as if a login had happened; expiresIn in seconds (may be negative). */
    seed: (scope = "read,issues:create,comments:create", expiresIn?: number) => issue(scope, expiresIn),
    validAccess(token: string): boolean {
      const a = access.get(token);
      return Boolean(a && !a.revoked && a.expiresAt > Date.now());
    },
    /** Server-side revocation of an access token, as when Linear rejects a token before it expires. */
    killAccess(token: string) {
      access.delete(token);
    },
    refreshCount: () => log.token.filter((t) => t.grant_type === "refresh_token").length,
    reset() {
      log.authorize.length = log.token.length = log.revoke.length = 0;
      Object.assign(config, { refreshDelayMs: 0, revokeStatus: 200, expiresIn: 86_399 });
    },
  };
}

export type MockOAuth = ReturnType<typeof createMockOAuth>;
