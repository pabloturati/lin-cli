import { VIEWER } from "../api/queries.ts";
import { profileName, resolveEndpoint, type Credentials } from "../auth/credentials.ts";
import { isProduction, oauthEndpoints } from "../auth/endpoint.ts";
import { withLock } from "../auth/lock.ts";
import {
  authorizeUrl,
  clientId,
  consumePending,
  exchangeCode,
  listen,
  listPending,
  loopbackPorts,
  newPkce,
  openBrowser,
  parseScopes,
  redirectFor,
  revokeToken,
  sameSecret,
  savePending,
  toBlob,
  type PendingLogin,
} from "../auth/oauth.ts";
import { lockName } from "../auth/refresh.ts";
import { readStdin, stdinIsTTY } from "../stdin.ts";
import {
  clearRecovery,
  readBlob,
  readRecovery,
  recordProfile,
  REFRESH_TOKEN_DAYS,
  secretStore,
  writeBlob,
  type Blob,
} from "../auth/store.ts";
import { isTestBuild } from "../auth/testhooks.ts";
import { originOf, transportState } from "../auth/transport.ts";
import { str, type Context, type Parsed } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { addSecret } from "../redact.ts";

interface Viewer {
  viewer: { id: string; name: string; email: string; organization: { id: string; name: string; urlKey: string } };
}

const REVOKE_BY_HAND = "revoke it in Linear: Settings > Account > Security & access > Authorized applications";

/** Login stores into the keychain, so it refuses a test endpoint outside test builds, and checks the store works. */
function prepareStore(profile: string) {
  if (!isProduction() && !isTestBuild()) {
    throw usage("a test endpoint is set (LIN_API_URL), so nothing is stored", "unset LIN_API_URL to log in to Linear");
  }
  const store = secretStore();
  store.get(profile); // throws keychain_unavailable before the human goes through the browser
  return store;
}

async function probe(ctx: Context, c: Credentials): Promise<Viewer["viewer"]> {
  ctx.client.useCredentials(c);
  return (await ctx.client.request<Viewer>(VIEWER)).viewer;
}

async function finishOAuth(
  ctx: Context,
  p: { code: string; verifier: string; redirectUri: string; clientId: string; scopes: string[]; profile: string },
) {
  const store = secretStore();
  const tr = await exchangeCode({ code: p.code, verifier: p.verifier, redirectUri: p.redirectUri, clientId: p.clientId });
  const v = await probe(ctx, { token: tr.access_token, scheme: "bearer", kind: "oauth", source: "login", endpoint: resolveEndpoint() });
  const blob = toBlob(tr, { org_id: v.organization.id, user_id: v.id, client_id: p.clientId, scopes: p.scopes });
  try {
    writeBlob(p.profile, blob, store);
  } catch (e) {
    // Do not leave a live grant behind that nothing knows about.
    await revokeToken(blob.refresh_token, "refresh_token", blob.client_id);
    await revokeToken(blob.access_token, "access_token", blob.client_id);
    throw e;
  }
  recordProfile(p.profile, { org_id: v.organization.id, user_id: v.id, workspace: v.organization.urlKey, type: "oauth" });
  clearRecovery(p.profile);
  ctx.cache.clear();
  const out = {
    loggedIn: true,
    type: "oauth",
    user: v.name,
    workspace: v.organization.urlKey,
    profile: p.profile,
    scopes: blob.scopes,
    expiresAt: blob.expires_at,
  };
  if (ctx.json) ctx.out.json(out);
  else {
    ctx.out.line(`Logged in as ${v.name} in ${v.organization.name} (${v.organization.urlKey}) with OAuth.`);
    ctx.out.line(`scopes: ${blob.scopes.join(", ")}; the token refreshes itself; stored in the keychain (profile ${p.profile}).`);
  }
}

async function loginWithToken(ctx: Context) {
  if (stdinIsTTY()) throw usage("pipe the key on stdin", "pbpaste | lin auth login --with-token");
  const profile = profileName();
  const store = prepareStore(profile);
  const token = (await readStdin()).trim();
  if (!token) throw usage("no key on stdin");
  if (/\s/.test(token)) throw usage("the key contains whitespace");
  addSecret(token);
  // Verify before storing, so a typo never lands in the keychain.
  const v = await probe(ctx, { token, scheme: "key", kind: "api_key", source: "login", endpoint: resolveEndpoint() });
  writeBlob(profile, { v: 1, type: "api_key", org_id: v.organization.id, user_id: v.id, token }, store);
  recordProfile(profile, { org_id: v.organization.id, user_id: v.id, workspace: v.organization.urlKey, type: "api_key" });
  clearRecovery(profile);
  ctx.cache.clear();
  if (ctx.json) ctx.out.json({ loggedIn: true, type: "api_key", user: v.name, workspace: v.organization.urlKey, profile });
  else ctx.out.line(`Logged in as ${v.name} in ${v.organization.name}. Key stored in the keychain (profile ${profile}).`);
}

async function loginBrowser(ctx: Context, scopes: string[], noBrowser: boolean) {
  const id = clientId();
  oauthEndpoints();
  const profile = profileName();
  prepareStore(profile);
  const { verifier, challenge, state } = newPkce();
  const listener = listen(state);
  const url = authorizeUrl({ clientId: id, redirectUri: listener.redirectUri, scopes, state, challenge });
  const opening = !noBrowser && (stdinIsTTY() || process.stderr.isTTY);
  // The URL always goes out, so a caller can show it whatever happens to the browser. JSON mode: stderr is JSON lines
  // only, so it is a warning: `login_url` when lin opens the browser itself, `browser_unavailable` when it does not.
  ctx.warn(
    opening ? "login_url" : "browser_unavailable",
    opening
      ? `lin is opening a browser: if it does not open, log in by visiting ${url} (waiting up to 5 minutes)`
      : `lin did not open a browser: log in by visiting ${url} (waiting up to 5 minutes)`,
    { url },
    `Log in to Linear in the browser. If it does not open, visit:\n${url}\nWaiting up to 5 minutes...`,
  );
  if (opening) openBrowser(url);
  const code = await listener.code;
  await finishOAuth(ctx, { code, verifier, redirectUri: listener.redirectUri, clientId: id, scopes, profile });
}

async function loginStart(ctx: Context, scopes: string[]) {
  const id = clientId();
  const endpoints = oauthEndpoints();
  const profile = profileName();
  prepareStore(profile);
  const { verifier, challenge, state } = newPkce();
  // Nothing listens on this port: the browser shows a connection error, and its address bar holds the URL to paste back.
  const redirectUri = redirectFor(loopbackPorts()[0]!);
  const p = savePending({ verifier, state, redirect_uri: redirectUri, client_id: id, scopes, profile });
  const url = authorizeUrl({ clientId: id, redirectUri, scopes, state, challenge });
  const out = {
    url,
    session: p.id,
    expiresAt: p.expires_at,
    expectedHost: new URL(endpoints.authorize).host,
    next: "lin auth login --complete -   (paste the URL the browser ends on)",
  };
  if (ctx.json) ctx.out.json(out);
  else {
    ctx.out.line(`Open this URL and approve (session ${p.id}, valid 10 minutes):`);
    ctx.out.line(url);
    ctx.out.line("The browser then fails to load a 127.0.0.1 page. Copy that page's full address and run:");
    ctx.out.line("  lin auth login --complete -     (and paste it), or: lin auth login --complete '<url>'");
  }
}

const noSession = () =>
  new LinError("oauth_no_session", EXIT.auth, "no pending login (expired after 10 minutes, or already used)", "run: lin auth login --start");

async function loginComplete(ctx: Context, value: string, sessionId: string | undefined) {
  oauthEndpoints();
  const input = (value === "-" ? await readStdin() : value).trim();
  if (!input) throw usage("--complete needs the redirect URL or the code");
  let code: string | null = null;
  let state: string | null = null;
  let error: string | null = null;
  let redirect: string | null = null;
  if (/^https?:\/\//i.test(input)) {
    let u: URL;
    try {
      u = new URL(input);
    } catch {
      throw usage("--complete: not a URL");
    }
    code = u.searchParams.get("code");
    state = u.searchParams.get("state");
    error = u.searchParams.get("error");
    redirect = `${u.origin}${u.pathname}`;
    // Login CSRF (security review v1 M5): a pasted URL must carry the state of a login lin started.
    if (!state) {
      throw new LinError(
        "oauth_state_mismatch",
        EXIT.auth,
        "the redirect URL has no state, so lin can't tell it belongs to a login it started",
        "paste the full address the browser ended on, or run lin auth login --start again",
      );
    }
  } else if (/^[A-Za-z0-9._~-]{8,512}$/.test(input)) {
    code = input;
    // A bare code has no state to check: a person must name the login it belongs to.
    if (!sessionId) throw usage("a bare code needs --session <id> (from lin auth login --start)", "or paste the full redirect URL instead");
  } else {
    throw usage("--complete takes the URL from the browser's address bar, or the code from it");
  }
  addSecret(code);

  const pending = listPending();
  if (!pending.length) throw noSession();
  let p: PendingLogin | undefined;
  if (sessionId) {
    p = pending.find((x) => x.id === sessionId);
    if (!p) throw noSession();
  } else if (state) {
    p = pending.find((x) => sameSecret(x.state, state!));
  } else if (pending.length === 1) {
    p = pending[0];
  } else {
    throw usage("several logins are pending", `add --session <id> (one of: ${pending.map((x) => x.id).join(", ")})`);
  }
  if (!p || (state !== null && !sameSecret(p.state, state)) || (redirect !== null && redirect !== p.redirect_uri)) {
    throw new LinError(
      "oauth_state_mismatch",
      EXIT.auth,
      "the redirect URL does not belong to a login lin started (state or address mismatch)",
      "run lin auth login --start again and use the URL it prints",
    );
  }
  consumePending(p.id); // single use, whatever happens next
  if (error) throw new LinError("oauth_denied", EXIT.auth, `the login was not approved (${error.replace(/[^a-z_]/g, "").slice(0, 40)})`);
  if (!code) throw usage("the redirect URL has no code");
  if (p.token_url !== oauthEndpoints().token) throw usage("this login was started against another endpoint");
  await finishOAuth(ctx, { code, verifier: p.verifier, redirectUri: p.redirect_uri, clientId: p.client_id, scopes: p.scopes, profile: p.profile });
}

/** `lin auth login`: flags and help are in src/commands/index.ts (authLogin). */
export async function runLogin(ctx: Context, args: Parsed): Promise<void> {
  const withToken = Boolean(args.values["with-token"]);
  const start = Boolean(args.values.start);
  const complete = str(args.values.complete);
  if ([withToken, start, complete !== undefined].filter(Boolean).length > 1) {
    throw usage("use one of --with-token, --start, --complete");
  }
  if (args.positionals.length) throw usage(`unexpected argument: ${args.positionals[0]}`);
  if (args.values.session !== undefined && complete === undefined) throw usage("--session goes with --complete");
  if (withToken) {
    if (args.values.scopes !== undefined) throw usage("an API key's permissions are set in Linear, not with --scopes");
    return loginWithToken(ctx);
  }
  if (complete !== undefined) return loginComplete(ctx, complete, str(args.values.session));
  const scopes = parseScopes(str(args.values.scopes));
  if (start) return loginStart(ctx, scopes);
  return loginBrowser(ctx, scopes, Boolean(args.values["no-browser"]));
}

/** `lin auth status`: flags and help are in src/commands/index.ts (authStatus). */
export async function runStatus(ctx: Context): Promise<void> {
  const endpoint = resolveEndpoint();
  let v: Viewer["viewer"];
  try {
    v = (await ctx.client.request<Viewer>(VIEWER)).viewer;
  } catch (e) {
    if (e instanceof LinError && e.code === "auth_required") {
      if (ctx.json) ctx.out.json({ loggedIn: false, endpoint, reason: e.message });
      else ctx.out.line(`Not logged in (${e.message}). A human runs: lin auth login`);
      throw new LinError("auth_required", EXIT.auth, e.message, undefined, { quiet: true });
    }
    throw e;
  }
  const c = ctx.client.credentials!;
  const b = c.blob;
  const refresh = b
    ? {
        mode: "automatic",
        after: new Date(Date.parse(b.expires_at) - 5 * 60_000).toISOString(),
        loginExpiresAt: new Date(Date.parse(b.issued_at) + REFRESH_TOKEN_DAYS * 86_400_000).toISOString(),
        recoveryPending: c.profile ? readRecovery(c.profile) !== null : false,
      }
    : c.kind === "oauth"
      ? { mode: "none" }
      : null;
  const out = {
    loggedIn: true,
    user: v.name,
    workspace: v.organization.urlKey,
    type: c.kind,
    source: c.source === "keychain" ? `keychain (profile ${c.profile})` : c.source,
    scopes: b?.scopes ?? null,
    expiresAt: b?.expires_at ?? null,
    refresh,
    endpoint,
    transport: transportState(originOf(c.source)),
    requestsRemaining: ctx.stats.rateRemaining ?? null,
    complexityRemaining: ctx.stats.complexityRemaining ?? null,
  };
  if (ctx.json) return ctx.out.json(out);
  ctx.out.line(`Logged in as ${out.user} in ${v.organization.name} (${out.workspace})`);
  const kind = c.kind === "api_key" ? "API key" : "OAuth token";
  ctx.out.line(`credential: ${kind} from ${out.source}${b ? `; scopes ${b.scopes.join(", ")}` : ""}`);
  if (b) {
    ctx.out.line(`expires: ${b.expires_at}; refreshes automatically; log in again by ${refresh!.loginExpiresAt?.slice(0, 10)}`);
  } else if (c.kind === "oauth") {
    ctx.out.line("expires: unknown; LINEAR_ACCESS_TOKEN is never refreshed (Linear tokens last 24 h)");
  }
  ctx.out.line(`endpoint: ${endpoint}`);
  const t = out.transport;
  const notes = [
    t.proxy.ignored.length ? `${t.proxy.ignored.join(", ")} ignored` : "no proxy",
    "certificate checked",
    ...(t.customTrust.length ? [`custom trust store from ${t.customTrust.join(", ")}`] : []),
  ];
  ctx.out.line(`transport: ${notes.join("; ")}`);
  if (out.requestsRemaining !== null) {
    ctx.out.line(`quota left this hour: ${out.requestsRemaining} requests, ${out.complexityRemaining} points`);
  }
}

/** `lin auth logout`: flags and help are in src/commands/index.ts (authLogout). */
export async function runLogout(ctx: Context, args: Parsed): Promise<void> {
  const localOnly = Boolean(args.values["local-only"]);
  const profile = profileName();
  const store = secretStore();
  const read = (): Blob | null => {
    try {
      return readBlob(profile, store);
    } catch {
      return null; // unreadable or from another workspace: delete it anyway
    }
  };
  const result = await withLock(lockName(profile), async () => {
    const cur = read();
    const raw = store.get(profile);
    // A failed persist leaves the newest pair only in the recovery file: revoke that one too (security L2).
    const rec = readRecovery(profile);
    if (!cur && raw === null && !rec) return { removed: false, type: null, revoked: null };
    let revoked: boolean | null = null;
    if (rec && !localOnly && (cur?.type !== "oauth" || rec.refresh_token !== cur.refresh_token)) {
      const r = await revokeToken(rec.refresh_token, "refresh_token", rec.client_id);
      const a = await revokeToken(rec.access_token, "access_token", rec.client_id);
      revoked = r && a;
    }
    if (cur && cur.type !== "api_key") {
      // Tombstone first: a refresh racing this logout must never write the pair back.
      const tomb: Blob = {
        v: 1,
        type: "tombstone",
        at: new Date().toISOString(),
        org_id: cur.org_id,
        user_id: cur.user_id,
        access_token: cur.access_token,
        refresh_token: cur.refresh_token,
        client_id: cur.client_id,
      };
      try {
        writeBlob(profile, tomb, store);
      } catch {
        // deletion below still happens
      }
      if (!localOnly) {
        const r = cur.refresh_token ? await revokeToken(cur.refresh_token, "refresh_token", cur.client_id) : true;
        const a = cur.access_token ? await revokeToken(cur.access_token, "access_token", cur.client_id) : true;
        revoked = (revoked ?? true) && r && a;
      }
    }
    store.delete(profile);
    return { removed: true, type: cur?.type === "api_key" ? "api_key" : "oauth", revoked };
  });
  clearRecovery(profile);
  recordProfile(profile, null);
  ctx.cache.clear();

  if (ctx.json) ctx.out.json({ ...result, localOnly });
  else if (!result.removed) ctx.out.line("No stored login.");
  else if (result.type === "api_key") ctx.out.line("Key removed from the keychain. To revoke it, delete it in Linear: Settings > Account > Security & access.");
  else if (localOnly) ctx.out.line(`Login removed from the keychain (not revoked; ${REVOKE_BY_HAND}).`);
  else if (result.revoked) ctx.out.line("Logged out: tokens revoked at Linear and removed from the keychain.");
  if (result.revoked === false) {
    throw new LinError("revoke_failed", EXIT.partial, "removed the login here, but Linear did not confirm the revocation", REVOKE_BY_HAND, {
      revoked: false,
    });
  }
}
