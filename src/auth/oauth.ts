import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, LinError, usage } from "../errors.ts";
import { addSecret, debugLine, redact } from "../redact.ts";
import { stateDir } from "../state.ts";
import { VERSION } from "../version.ts";
import { oauthEndpoints } from "./endpoint.ts";
import type { OAuthBlob } from "./store.ts";
import { isTestBuild, testEnv, testNumber } from "./testhooks.ts";
import { checkTransport, credentialedFetch } from "./transport.ts";

/**
 * Linear OAuth 2.0 for a public client: authorization code + PKCE S256, no client secret
 * (research 04 §2, research 13 §1). Bodies of /oauth/* requests are never logged.
 */

// Set at build time by scripts/build.ts when LIN_OAUTH_CLIENT_ID is in its environment.
declare const LIN_OAUTH_CLIENT_ID: string | undefined;

/** Registered redirect URIs are exact, port included (research 04 §2.5), so we try a fixed list. */
export const LOOPBACK_PORTS = [47823, 47824, 47825];
const CALLBACK_PATH = "/callback";
const LOGIN_WAIT_MS = 5 * 60_000;
const SESSION_TTL_MS = 10 * 60_000;

export function clientId(): string {
  const built = typeof LIN_OAUTH_CLIENT_ID === "string" ? LIN_OAUTH_CLIENT_ID : "";
  // A release build with a built-in id ignores the variable, so the environment can't put another app on the
  // consent screen (security L9). Builds without one (and test builds) still read it.
  const id = built && !isTestBuild() ? built : process.env.LIN_OAUTH_CLIENT_ID || built;
  if (!id) {
    throw new LinError(
      "oauth_not_configured",
      EXIT.auth,
      "browser login needs a registered Linear OAuth app, and this build has no client id",
      "register one (docs/research/13-implementation-notes.md §1, \"Registering the app\") and set LIN_OAUTH_CLIENT_ID; " +
        "meanwhile a human runs: pbpaste | lin auth login --with-token",
    );
  }
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw usage("LIN_OAUTH_CLIENT_ID does not look like a Linear client id");
  return id;
}

// ---- scopes ----

export const DEFAULT_SCOPES = ["read", "issues:create", "comments:create"];
const KNOWN_SCOPES = ["read", "write", "issues:create", "comments:create", "timeSchedule:write"];

export function parseScopes(raw: string | undefined): string[] {
  if (raw === undefined) return DEFAULT_SCOPES;
  const list = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
  if (list.includes("admin")) throw usage("lin never asks for the admin scope");
  const bad = list.filter((s) => !KNOWN_SCOPES.includes(s));
  if (bad.length) throw usage(`unknown scope: ${bad.join(", ")}`, `valid: ${KNOWN_SCOPES.join(", ")}`);
  if (!list.includes("read")) list.unshift("read"); // Linear always grants read
  return list;
}

// ---- PKCE and state ----

const b64url = (b: Buffer) => b.toString("base64url");

export function newPkce() {
  const verifier = b64url(randomBytes(32)); // 43 characters, RFC 7636 §4.1
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  addSecret(verifier);
  return { verifier, challenge, state: b64url(randomBytes(32)) };
}

/** Constant-time comparison of two strings of any length. */
export function sameSecret(a: string, b: string): boolean {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b)) && a.length === b.length;
}

export function authorizeUrl(p: { clientId: string; redirectUri: string; scopes: string[]; state: string; challenge: string }) {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: "code",
    scope: p.scopes.join(","),
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    prompt: "consent", // shows the workspace picker
    actor: "user",
  });
  return `${oauthEndpoints().authorize}?${q}`;
}

// ---- token endpoint ----

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string | string[];
}

async function post(url: string, form: Record<string, string>, label: string): Promise<Response> {
  // Codes, verifiers and refresh tokens are stored credentials: no proxy, no changed trust store (security H1).
  checkTransport("stored");
  const started = performance.now();
  try {
    const res = await credentialedFetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": `lin/${VERSION}`, accept: "application/json" },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(15_000),
    }, "stored");
    debugLine(`oauth ${label} → HTTP ${res.status} in ${Math.round(performance.now() - started)} ms`);
    return res;
  } catch (e) {
    debugLine(`oauth ${label} → network error`);
    const timeout = e instanceof Error && e.name === "TimeoutError";
    throw new LinError(timeout ? "timeout" : "network", EXIT.network, `could not reach Linear's OAuth endpoint (${label})`);
  }
}

async function tokenRequest(form: Record<string, string>, label: "exchange" | "refresh"): Promise<TokenResponse> {
  const res = await post(oauthEndpoints().token, form, label);
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    // handled below
  }
  if (res.ok && typeof body?.access_token === "string") {
    addSecret(body.access_token);
    addSecret(body.refresh_token);
    return body as TokenResponse;
  }
  const error = typeof body?.error === "string" ? body.error.replace(/[^a-z_]/g, "").slice(0, 40) : "";
  const detail = typeof body?.error_description === "string" ? redact(body.error_description).slice(0, 160) : "";
  if (res.status === 429) throw new LinError("rate_limited", EXIT.rateLimited, "Linear is rate-limiting token requests");
  if (res.status >= 500) throw new LinError("server_error", EXIT.network, `Linear's OAuth endpoint returned ${res.status}`);
  if (error === "invalid_grant") {
    throw label === "refresh"
      ? new LinError("auth_expired", EXIT.auth, "the stored login has expired or was revoked", "a human runs: lin auth login")
      : new LinError("oauth_error", EXIT.auth, "Linear rejected the authorization code (expired or already used)", "run lin auth login again");
  }
  throw new LinError(
    "oauth_error",
    EXIT.auth,
    `Linear refused the token ${label}${error ? ` (${error}${detail ? `: ${detail}` : ""})` : ` (HTTP ${res.status})`}`,
  );
}

export function exchangeCode(p: { code: string; verifier: string; redirectUri: string; clientId: string }) {
  addSecret(p.code);
  return tokenRequest(
    { grant_type: "authorization_code", code: p.code, redirect_uri: p.redirectUri, client_id: p.clientId, code_verifier: p.verifier },
    "exchange",
  );
}

/**
 * One refresh, with Linear's lost-response rule: a network failure is retried once with the same
 * refresh token (allowed within 30 minutes of a successful refresh). Called only under the lock.
 */
export async function refreshTokens(blob: OAuthBlob): Promise<TokenResponse> {
  const form = { grant_type: "refresh_token", refresh_token: blob.refresh_token, client_id: blob.client_id };
  try {
    return await tokenRequest(form, "refresh");
  } catch (e) {
    if (e instanceof LinError && e.exit === EXIT.network) {
      await Bun.sleep(300);
      return await tokenRequest(form, "refresh");
    }
    throw e;
  }
}

/** Builds the stored blob from a token response. Refresh tokens rotate, so the new one always wins. */
export function toBlob(
  tr: TokenResponse,
  base: { org_id: string; user_id: string; client_id: string; scopes: string[]; refresh_token?: string },
): OAuthBlob {
  const refresh = tr.refresh_token ?? base.refresh_token;
  if (!refresh) {
    throw new LinError("oauth_error", EXIT.auth, "Linear issued no refresh token", "check that refresh tokens are on for the OAuth app");
  }
  const now = Date.now();
  const granted = Array.isArray(tr.scope) ? tr.scope : typeof tr.scope === "string" ? tr.scope.split(/[\s,]+/).filter(Boolean) : [];
  return {
    v: 1,
    type: "oauth",
    org_id: base.org_id,
    user_id: base.user_id,
    access_token: tr.access_token,
    refresh_token: refresh,
    expires_at: new Date(now + (Number(tr.expires_in) > 0 ? Number(tr.expires_in) : 86_399) * 1000).toISOString(),
    issued_at: new Date(now).toISOString(),
    client_id: base.client_id,
    scopes: granted.length ? granted : base.scopes,
  };
}

/** RFC 7009 revoke. True only on HTTP 200 (Linear: 400 could not revoke, 401 could not authenticate). */
export async function revokeToken(token: string, hint: "refresh_token" | "access_token", clientIdValue?: string) {
  const form: Record<string, string> = { token, token_type_hint: hint };
  if (clientIdValue) form.client_id = clientIdValue;
  try {
    const res = await post(oauthEndpoints().revoke, form, `revoke ${hint}`);
    await res.arrayBuffer();
    return res.status === 200;
  } catch {
    return false;
  }
}

// ---- loopback listener (lin auth login) ----

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'",
};
const page = (status: number, title: string, text: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>lin: ${title}</title><h1>${title}</h1><p>${text}</p>`, {
    status,
    headers: PAGE_HEADERS,
  });

export function loopbackPorts(): number[] {
  const raw = testEnv("LIN_TEST_OAUTH_PORTS");
  return raw ? raw.split(",").map(Number) : LOOPBACK_PORTS;
}

export const redirectFor = (port: number) => `http://127.0.0.1:${port}${CALLBACK_PATH}`;

export interface Listener {
  redirectUri: string;
  /** Resolves with the code once a callback with the right state arrives. */
  code: Promise<string>;
  stop(): void;
}

/**
 * Binds 127.0.0.1 only (asserted after bind) on the first free port of the list. Waits until /callback
 * brings the expected state, or 5 minutes pass. Other requests and wrong states get a static page and do
 * not end the flow; nothing from the request is reflected in the page.
 */
export function listen(state: string): Listener {
  let resolve!: (code: string) => void;
  let reject!: (e: LinError) => void;
  const code = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  let done = false;
  const finish = () => {
    done = true;
    clearTimeout(timer);
    // Let the response that finished the flow go out first.
    setTimeout(() => server?.stop(), 50);
  };

  const fetchHandler = (req: Request) => {
    const url = new URL(req.url);
    if (req.method !== "GET" || url.pathname !== CALLBACK_PATH || done) {
      return page(404, "Not found", "Nothing here.");
    }
    const got = url.searchParams.get("state") ?? "";
    if (!sameSecret(got, state)) {
      debugLine("login callback with a mismatched state ignored");
      return page(400, "Login not recognised", "This response does not match the login lin started. lin is still waiting.");
    }
    const error = url.searchParams.get("error");
    if (error) {
      finish();
      reject(new LinError("oauth_denied", EXIT.auth, `the login was not approved (${error.replace(/[^a-z_]/g, "").slice(0, 40)})`));
      return page(200, "Login cancelled", "You can close this tab.");
    }
    const c = url.searchParams.get("code");
    if (!c) return page(400, "Login incomplete", "The response has no code. lin is still waiting.");
    addSecret(c);
    finish();
    resolve(c);
    return page(200, "Login received", "You can close this tab; lin finishes the login in the terminal.");
  };

  let server: ReturnType<typeof Bun.serve> | undefined;
  for (const port of loopbackPorts()) {
    try {
      server = Bun.serve({ hostname: "127.0.0.1", port, fetch: fetchHandler });
      break;
    } catch {
      debugLine(`port ${port} is busy`);
    }
  }
  if (!server) {
    throw new LinError(
      "oauth_ports_busy",
      EXIT.auth,
      `ports ${loopbackPorts().join(", ")} are all in use, so the browser cannot hand the login back`,
      "close what uses them, or use: lin auth login --start, then --complete",
    );
  }
  if (server.hostname !== "127.0.0.1" || server.url.hostname !== "127.0.0.1") {
    server.stop(true);
    throw new LinError("internal", EXIT.internal, "the login listener did not bind to 127.0.0.1 only");
  }
  const timer = setTimeout(() => {
    if (done) return;
    finish();
    reject(new LinError("oauth_timeout", EXIT.auth, "no login came back from the browser in time", "run lin auth login again"));
  }, testNumber("LIN_TEST_OAUTH_WAIT_MS", LOGIN_WAIT_MS));
  return { redirectUri: redirectFor(server.port!), code, stop: () => server!.stop(true) };
}

export function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "linux" ? "xdg-open" : null;
  if (!cmd) return;
  try {
    const child = spawn(cmd, [url], { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // The URL is printed too.
  }
}

// ---- pending logins (--start / --complete) ----

export interface PendingLogin {
  id: string;
  verifier: string;
  state: string;
  redirect_uri: string;
  client_id: string;
  scopes: string[];
  profile: string;
  token_url: string;
  created_at: string;
  expires_at: string;
}

function sessionsDir(): string {
  const d = join(stateDir(), "oauth");
  mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

export function savePending(p: Omit<PendingLogin, "id" | "created_at" | "expires_at" | "token_url">): PendingLogin {
  const now = Date.now();
  const full: PendingLogin = {
    ...p,
    id: randomBytes(6).toString("hex"),
    token_url: oauthEndpoints().token,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + SESSION_TTL_MS).toISOString(),
  };
  writeFileSync(join(sessionsDir(), `${full.id}.json`), JSON.stringify(full), { mode: 0o600, flag: "wx" });
  return full;
}

/** Live pending logins; expired ones are deleted on the way. */
export function listPending(): PendingLogin[] {
  const dir = sessionsDir();
  const out: PendingLogin[] = [];
  for (const f of readdirSync(dir)) {
    if (!/^[0-9a-f]{12}\.json$/.test(f)) continue;
    try {
      const p = JSON.parse(readFileSync(join(dir, f), "utf8")) as PendingLogin;
      if (Date.parse(p.expires_at) > Date.now()) {
        addSecret(p.verifier);
        out.push(p);
        continue;
      }
    } catch {
      // unreadable: drop it
    }
    rmSync(join(dir, f), { force: true });
  }
  return out;
}

/** Single use: the file is gone before the code is exchanged. */
export function consumePending(id: string): void {
  rmSync(join(sessionsDir(), `${id}.json`), { force: true });
}
