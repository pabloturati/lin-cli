import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { startMockLinear } from "./mock-linear.ts";
import { CLIENT_ID } from "./mock-oauth.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

/**
 * OAuth login, refresh, lock and logout against the mock Linear server. Every run here is a *test build*
 * (`bun --define LIN_TEST_BUILD:true`), which is what lets LIN_OAUTH_URL and the file store work; the last
 * block runs without the define to show a release build ignores them.
 */
const MAIN = join(import.meta.dir, "..", "src", "main.ts");
const SCOPES = ["read", "issues:create", "comments:create"];
let mock: ReturnType<typeof startMockLinear>;
let dir: string;

beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-auth-"));
  mock.requests.length = 0;
  mock.oauth.reset();
});

interface RunOpts {
  stdin?: string;
  env?: Record<string, string | undefined>;
  release?: boolean;
}

function spawnLin(args: string[], opts: RunOpts = {}) {
  const env: Record<string, string> = {
    PATH: process.env.PATH!,
    HOME: dir,
    LIN_API_URL: mock.url,
    LIN_OAUTH_URL: mock.origin,
    LIN_OAUTH_CLIENT_ID: CLIENT_ID,
    LIN_STATE_DIR: join(dir, "state"),
    LIN_TEST_STORE_DIR: join(dir, "store"),
    LIN_TEST_OAUTH_PORTS: "0",
    LIN_TRACE_FILE: join(dir, "trace.ndjson"),
  };
  for (const [k, v] of Object.entries(opts.env ?? {})) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  const define = opts.release ? [] : ["--define", "LIN_TEST_BUILD:true"];
  return Bun.spawn([process.execPath, ...define, MAIN, ...args], {
    cwd: dir,
    env,
    stdin: opts.stdin !== undefined ? new TextEncoder().encode(opts.stdin) : "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
}

async function lin(args: string[], opts: RunOpts = {}) {
  const proc = spawnLin(args, opts);
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

/** Starts `lin auth login` and returns the authorize URL it prints, while it keeps waiting. */
async function startBrowserLogin(args: string[] = [], opts: RunOpts = {}) {
  const proc = spawnLin(["auth", "login", "--json", ...args], opts);
  const reader = proc.stderr.getReader();
  const dec = new TextDecoder();
  let stderr = "";
  let url: string | undefined;
  while (!url) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`lin exited before printing a URL: ${stderr}`);
    stderr += dec.decode(value);
    url = stderr.match(/http:\/\/127\.0\.0\.1:\d+\/oauth\/authorize\?\S+/)?.[0];
  }
  const rest = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return stderr;
      stderr += dec.decode(value);
    }
  })();
  const finished = Promise.all([new Response(proc.stdout).text(), rest, proc.exited]).then(([stdout, err, exit]) => ({
    stdout,
    stderr: err,
    exit,
  }));
  return { url: new URL(url), finished, proc };
}

/** Plays the user approving in the browser: the mock authorize page redirects to the loopback callback. */
async function approve(authorizeUrl: URL | string): Promise<string> {
  const res = await fetch(authorizeUrl, { redirect: "manual" });
  expect(res.status).toBe(302);
  return res.headers.get("location")!;
}

const storeFile = () => join(dir, "store", "default.secret");
const stored = () => JSON.parse(readFileSync(storeFile(), "utf8"));
const traceText = () => (existsSync(join(dir, "trace.ndjson")) ? readFileSync(join(dir, "trace.ndjson"), "utf8") : "");
const gql = () => mock.requests;

/** Puts a logged-in OAuth blob in the test store, as if `lin auth login` had run. */
function seedLogin(expiresInS: number) {
  const pair = mock.oauth.seed(SCOPES.join(","), expiresInS);
  mkdirSync(join(dir, "store"), { recursive: true, mode: 0o700 });
  const blob = {
    v: 1,
    type: "oauth",
    org_id: "org-1",
    user_id: "user-1",
    access_token: pair.access,
    refresh_token: pair.refresh,
    expires_at: new Date(Date.now() + expiresInS * 1000).toISOString(),
    issued_at: new Date().toISOString(),
    client_id: CLIENT_ID,
    scopes: SCOPES,
  };
  writeFileSync(storeFile(), JSON.stringify(blob), { mode: 0o600 });
  return pair;
}

describe("auth login (browser, PKCE on loopback)", () => {
  test("happy path: authorize URL, callback, code exchange, stored blob, Bearer calls", async () => {
    const login = await startBrowserLogin(["--debug"]);
    const q = login.url.searchParams;
    expect(Object.fromEntries(q)).toMatchObject({
      client_id: CLIENT_ID,
      response_type: "code",
      scope: "read,issues:create,comments:create",
      code_challenge_method: "S256",
      prompt: "consent",
      actor: "user",
    });
    expect(q.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(q.get("state")!.length).toBeGreaterThanOrEqual(43);

    // Other paths get a 404 and do not end the flow.
    const port = new URL(q.get("redirect_uri")!).port;
    expect((await fetch(`http://127.0.0.1:${port}/favicon.ico`)).status).toBe(404);

    const callback = await approve(login.url);
    const page = await fetch(callback);
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    const code = new URL(callback).searchParams.get("code")!;
    expect(await page.text()).not.toContain(code);

    const r = await login.finished;
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ loggedIn: true, type: "oauth", workspace: "test", scopes: SCOPES });

    const exchange = mock.oauth.log.token[0]!;
    expect(exchange).toMatchObject({ grant_type: "authorization_code", client_id: CLIENT_ID, code });
    expect(exchange.client_secret).toBeUndefined();
    const blob = stored();
    expect(blob).toMatchObject({ v: 1, type: "oauth", org_id: "org-1", user_id: "user-1", client_id: CLIENT_ID, scopes: SCOPES });
    expect(Date.parse(blob.expires_at) - Date.now()).toBeGreaterThan(23 * 3600_000);
    expect(gql().at(-1)!.authorization).toBe(`Bearer ${blob.access_token}`);
    expect(statSync(storeFile()).mode & 0o777).toBe(0o600);

    // The stored login is then used with Bearer, without a refresh.
    const list = await lin(["issue", "list", "--debug"]);
    expect(list.exit).toBe(0);
    expect(gql().at(-1)!.authorization).toBe(`Bearer ${blob.access_token}`);
    expect(mock.oauth.refreshCount()).toBe(0);

    // Redaction: no token, code or verifier in any output, debug line or trace record.
    const everything = [r.stdout, r.stderr, list.stdout, list.stderr, traceText()].join("\n");
    expect(r.stderr).toContain("debug: oauth exchange");
    for (const secret of [blob.access_token, blob.refresh_token, code, exchange.code_verifier!]) {
      expect(everything).not.toContain(secret);
    }
  });

  test("a callback with the wrong state is refused and the flow keeps waiting", async () => {
    const login = await startBrowserLogin();
    const callback = new URL(await approve(login.url));
    const forged = new URL(callback);
    forged.searchParams.set("state", "not-the-state-lin-made-0000000000000000000000");
    const bad = await fetch(forged);
    expect(bad.status).toBe(400);
    expect(mock.oauth.log.token).toHaveLength(0); // nothing exchanged

    expect((await fetch(callback)).status).toBe(200);
    const r = await login.finished;
    expect(r.exit).toBe(0);
    expect(mock.oauth.log.token).toHaveLength(1);
  });

  test("JSON mode, no browser opened: the URL is a browser_unavailable warning on stderr", async () => {
    const login = await startBrowserLogin();
    await fetch(await approve(login.url));
    const r = await login.finished;
    expect(r.exit).toBe(0);
    const first = JSON.parse(r.stderr.split("\n").find(Boolean)!);
    expect(first.warning).toMatchObject({ code: "browser_unavailable", url: login.url.href });
  });

  // A pseudo-terminal makes lin open the browser itself. `open` and `xdg-open` are fakes on PATH that only write the
  // URL to a file, so no real browser starts. The login then times out (the wait is shortened), which is fine here.
  test.skipIf(Bun.which("script") === null)("JSON mode, lin opens the browser: the URL is still a login_url warning", async () => {
    const bin = join(dir, "fakebin");
    mkdirSync(bin);
    for (const name of ["open", "xdg-open"]) {
      writeFileSync(join(bin, name), `#!/bin/sh\nprintf "%s" "$1" > "$OPENED_FILE"\n`, { mode: 0o755 });
    }
    const opened = join(dir, "opened.txt");
    const wrap = process.platform === "darwin" ? `script -q /dev/null sh -c "$SNIPPET"` : `script -qec 'sh -c "$SNIPPET"' /dev/null`;
    const proc = Bun.spawn(["sh", "-c", `(sleep 4) | ${wrap}`], {
      cwd: dir,
      env: {
        PATH: `${bin}:${process.env.PATH!}`,
        HOME: dir,
        OPENED_FILE: opened,
        SNIPPET: `${process.execPath} --define LIN_TEST_BUILD:true ${MAIN} auth login --json; echo "exit=$?"`,
        LIN_API_URL: mock.url,
        LIN_OAUTH_URL: mock.origin,
        LIN_OAUTH_CLIENT_ID: CLIENT_ID,
        LIN_STATE_DIR: join(dir, "state"),
        LIN_TEST_STORE_DIR: join(dir, "store"),
        LIN_TEST_OAUTH_PORTS: "0",
        LIN_TEST_OAUTH_WAIT_MS: "1500",
      },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      ...SPAWN_LIMITS,
    });
    const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    const line = out.split(/\r?\n/).find((l) => l.includes("\"login_url\""));
    expect(line, out).toBeDefined();
    // The pseudo-terminal echoes the end of its input as "^D" plus backspaces. On a busy machine that can land
    // just before lin's line, so the JSON starts at its first brace. Everything checked below is unchanged.
    const warning = JSON.parse(line!.slice(line!.indexOf("{"))).warning;
    expect(warning.code).toBe("login_url");
    expect(new URL(warning.url).pathname).toBe("/oauth/authorize");
    expect(out).not.toContain("browser_unavailable");
    // lin starts `open` detached and does not wait for it, so on a busy machine the fake can write its file a
    // moment after lin has exited. Wait for the file (at most 10 s), then check the same thing.
    for (let i = 0; i < 100 && !existsSync(opened); i++) await Bun.sleep(100);
    expect(readFileSync(opened, "utf8")).toBe(warning.url); // the fake open got the same URL
  });

  test("the user denying consent is exit 4 oauth_denied", async () => {
    const login = await startBrowserLogin();
    const callback = new URL(await approve(login.url));
    callback.searchParams.delete("code");
    callback.searchParams.set("error", "access_denied");
    await fetch(callback);
    const r = await login.finished;
    expect(r.exit).toBe(4);
    expect(r.stderr).toContain('"code":"oauth_denied"');
    expect(existsSync(storeFile())).toBe(false);
  });

  test("falls back to the next port when the first is busy", async () => {
    const busy = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("busy") });
    try {
      // The fallback is port 0 (the OS picks a free one): no port is freed and hoped to stay free.
      const login = await startBrowserLogin([], { env: { LIN_TEST_OAUTH_PORTS: `${busy.port},0` } });
      const redirect = new URL(login.url.searchParams.get("redirect_uri")!);
      expect(redirect.hostname).toBe("127.0.0.1");
      expect(redirect.pathname).toBe("/callback");
      expect(Number(redirect.port)).not.toBe(busy.port);
      expect(Number(redirect.port)).toBeGreaterThan(0);
      await fetch(await approve(login.url));
      expect((await login.finished).exit).toBe(0);
    } finally {
      busy.stop(true);
    }
  });

  test("--scopes overrides the default; admin is refused", async () => {
    const r = await lin(["auth", "login", "--start", "--json", "--scopes", "read"]);
    expect(new URL(JSON.parse(r.stdout).url).searchParams.get("scope")).toBe("read");
    const admin = await lin(["auth", "login", "--start", "--scopes", "read,admin"]);
    expect(admin.exit).toBe(2);
  });

  test("no client id: exit 4 with a hint about registering an app and --with-token", async () => {
    const r = await lin(["auth", "login", "--json"], { env: { LIN_OAUTH_CLIENT_ID: undefined } });
    expect(r.exit).toBe(4);
    const err = JSON.parse(r.stderr).error;
    expect(err.code).toBe("oauth_not_configured");
    expect(err.hint).toContain("--with-token");
    expect(err.hint).toContain("research/13");
  });
});

describe("auth login --start / --complete (agents, SSH)", () => {
  test("start saves a 0600 pending login; complete with the redirect URL finishes it, once", async () => {
    const start = await lin(["auth", "login", "--start", "--json"]);
    expect(start.exit).toBe(0);
    const out = JSON.parse(start.stdout);
    expect(out.session).toMatch(/^[0-9a-f]{12}$/);
    const pendingFile = join(dir, "state", "oauth", `${out.session}.json`);
    expect(statSync(pendingFile).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, "state", "oauth")).mode & 0o777).toBe(0o700);

    const redirect = await approve(out.url); // the browser would now fail to load this 127.0.0.1 page
    const done = await lin(["auth", "login", "--complete", "-", "--json"], { stdin: redirect + "\n" });
    expect(done.exit).toBe(0);
    expect(JSON.parse(done.stdout)).toMatchObject({ loggedIn: true, type: "oauth" });
    expect(stored().type).toBe("oauth");
    expect(existsSync(pendingFile)).toBe(false);

    const again = await lin(["auth", "login", "--complete", redirect, "--json"]);
    expect(again.exit).toBe(4);
    expect(JSON.parse(again.stderr).error.code).toBe("oauth_no_session");
    expect(traceText()).not.toContain(new URL(redirect).searchParams.get("code")!);
  });

  test("complete with a bare code and --session", async () => {
    const out = JSON.parse((await lin(["auth", "login", "--start", "--json"])).stdout);
    const code = new URL(await approve(out.url)).searchParams.get("code")!;
    const done = await lin(["auth", "login", "--complete", code, "--session", out.session]);
    expect(done.exit).toBe(0);
    expect(done.stdout).toContain("Logged in as Test User");
    expect(done.stdout + done.stderr).not.toContain(code);
  });

  test("complete with a URL whose state does not match is exit 4, nothing exchanged", async () => {
    const out = JSON.parse((await lin(["auth", "login", "--start", "--json"])).stdout);
    const redirect = new URL(await approve(out.url));
    redirect.searchParams.set("state", "forged-state-forged-state-forged-state-00000");
    const r = await lin(["auth", "login", "--complete", redirect.href, "--json"]);
    expect(r.exit).toBe(4);
    expect(JSON.parse(r.stderr).error.code).toBe("oauth_state_mismatch");
    expect(mock.oauth.log.token).toHaveLength(0);
  });

  test("login CSRF: a URL without state, a bare code without --session, or another address are refused (security M5)", async () => {
    const out = JSON.parse((await lin(["auth", "login", "--start", "--json"])).stdout);
    const redirect = new URL(await approve(out.url));
    const noState = new URL(redirect.href);
    noState.searchParams.delete("state");
    const a = await lin(["auth", "login", "--complete", noState.href, "--json"]);
    expect(a.exit).toBe(4);
    expect(JSON.parse(a.stderr).error.code).toBe("oauth_state_mismatch");

    const b = await lin(["auth", "login", "--complete", redirect.searchParams.get("code")!, "--json"]);
    expect(b.exit).toBe(2);
    expect(JSON.parse(b.stderr).error.message).toContain("--session");

    const elsewhere = new URL(redirect.href);
    elsewhere.pathname = "/other";
    const c = await lin(["auth", "login", "--complete", elsewhere.href, "--json"]);
    expect(c.exit).toBe(4);
    expect(mock.oauth.log.token).toHaveLength(0);

    // The pending login survived all three, and the real URL still completes it.
    expect((await lin(["auth", "login", "--complete", redirect.href])).exit).toBe(0);
  });
});

describe("refresh", () => {
  test("an expired token is refreshed before the request, and the refresh token rotates", async () => {
    const old = seedLogin(-60);
    const r = await lin(["issue", "list"]);
    expect(r.exit).toBe(0);
    expect(mock.oauth.refreshCount()).toBe(1);
    expect(mock.oauth.log.token[0]).toMatchObject({ grant_type: "refresh_token", refresh_token: old.refresh, client_id: CLIENT_ID });
    const blob = stored();
    expect(blob.refresh_token).not.toBe(old.refresh);
    expect(blob.access_token).not.toBe(old.access);
    expect(gql()).toHaveLength(1);
    expect(gql()[0]!.authorization).toBe(`Bearer ${blob.access_token}`);

    // Fresh now: the next command takes no lock and makes no refresh.
    await lin(["issue", "list"]);
    expect(mock.oauth.refreshCount()).toBe(1);
  });

  test("fewer than 5 minutes left also refreshes", async () => {
    seedLogin(120);
    expect((await lin(["issue", "list"])).exit).toBe(0);
    expect(mock.oauth.refreshCount()).toBe(1);
  });

  test("a 401 with an OAuth token triggers one refresh and one retry", async () => {
    const pair = seedLogin(3600);
    mock.oauth.killAccess(pair.access);
    const r = await lin(["issue", "list"]);
    expect(r.exit).toBe(0);
    expect(mock.oauth.refreshCount()).toBe(1);
    expect(gql()).toHaveLength(2);
    expect(gql()[0]!.authorization).toBe(`Bearer ${pair.access}`);
    expect(gql()[1]!.authorization).toBe(`Bearer ${stored().access_token}`);
  });

  test("three concurrent processes produce exactly one refresh request", async () => {
    seedLogin(-60);
    mock.oauth.config.refreshDelayMs = 400; // keep the first refresh in flight while the others arrive
    const runs = await Promise.all([1, 2, 3].map(() => lin(["issue", "list"])));
    expect(runs.map((r) => r.exit)).toEqual([0, 0, 0]);
    expect(mock.oauth.refreshCount()).toBe(1);
    const token = `Bearer ${stored().access_token}`;
    expect(gql().map((q) => q.authorization)).toEqual([token, token, token]);
  });

  test("an expired or revoked refresh token is exit 4 auth_expired", async () => {
    const pair = seedLogin(-60);
    await fetch(`${mock.origin}/oauth/revoke`, { method: "POST", body: new URLSearchParams({ token: pair.refresh }) });
    const r = await lin(["issue", "list", "--json"]);
    expect(r.exit).toBe(4);
    expect(JSON.parse(r.stderr).error.code).toBe("auth_expired");
  });

  test("persist failure: retries, a 0600 recovery file, exit 4 persist_failed, imported next run", async () => {
    seedLogin(-60);
    const r = await lin(["issue", "list", "--json"], { env: { LIN_TEST_STORE_FAIL_WRITES: "1" } });
    expect(r.exit).toBe(4);
    expect(JSON.parse(r.stderr).error.code).toBe("persist_failed");
    const recovery = join(dir, "state", "recovery-test", "default.json");
    expect(statSync(recovery).mode & 0o777).toBe(0o600);
    const rescued = JSON.parse(readFileSync(recovery, "utf8"));

    const next = await lin(["issue", "list"]);
    expect(next.exit).toBe(0);
    expect(mock.oauth.refreshCount()).toBe(1); // imported, not refreshed again
    expect(stored().access_token).toBe(rescued.access_token);
    expect(existsSync(recovery)).toBe(false);
  });

  test("a stale lock (dead PID, old lease) is taken over", async () => {
    seedLogin(-60);
    const lock = join(dir, "state", "locks", "auth-default.lock");
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, "owner.json"), JSON.stringify({ pid: 999_999, start: 0, nonce: "x", host: hostname() }));
    const old = new Date(Date.now() - 120_000);
    utimesSync(lock, old, old);
    const r = await lin(["issue", "list"]);
    expect(r.exit).toBe(0);
    expect(mock.oauth.refreshCount()).toBe(1);
    expect(existsSync(lock)).toBe(false);
  });

  test("a live lock makes waiters give up with exit 7 auth_lock_timeout", async () => {
    seedLogin(-60);
    const lock = join(dir, "state", "locks", "auth-default.lock");
    mkdirSync(lock, { recursive: true });
    const me = { pid: process.pid, start: Math.round(performance.timeOrigin), nonce: "live", host: hostname() };
    writeFileSync(join(lock, "owner.json"), JSON.stringify(me));
    const r = await lin(["issue", "list", "--json"], { env: { LIN_TEST_LOCK_WAIT_MS: "400" } });
    expect(r.exit).toBe(7);
    expect(JSON.parse(r.stderr).error.code).toBe("auth_lock_timeout");
    expect(mock.oauth.refreshCount()).toBe(0);
  });
});

describe("auth status and logout", () => {
  test("status shows the token type, scopes, expiry and refresh state", async () => {
    seedLogin(3600);
    const r = await lin(["auth", "status", "--json"]);
    expect(r.exit).toBe(0);
    const s = JSON.parse(r.stdout);
    expect(s).toMatchObject({ loggedIn: true, type: "oauth", scopes: SCOPES, refresh: { mode: "automatic", recoveryPending: false } });
    expect(Date.parse(s.expiresAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(s.refresh.loginExpiresAt) - Date.now()).toBeGreaterThan(29 * 86_400_000);
    const text = await lin(["auth", "status"]);
    expect(text.stdout).toContain("credential: OAuth token from keychain (profile default); scopes read, issues:create, comments:create");
  });

  test("logout revokes the refresh token, then the access token, then deletes", async () => {
    const pair = seedLogin(3600);
    const r = await lin(["auth", "logout", "--json"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ removed: true, type: "oauth", revoked: true });
    expect(mock.oauth.log.revoke.map((x) => [x.token_type_hint, x.token])).toEqual([
      ["refresh_token", pair.refresh],
      ["access_token", pair.access],
    ]);
    expect(existsSync(storeFile())).toBe(false);
    expect((await lin(["issue", "list"])).exit).toBe(4);
  });

  test("revoke failure: deleted locally anyway, revoked:false, exit 8", async () => {
    seedLogin(3600);
    mock.oauth.config.revokeStatus = 400;
    const r = await lin(["auth", "logout", "--json"]);
    expect(r.exit).toBe(8);
    expect(JSON.parse(r.stdout)).toMatchObject({ removed: true, revoked: false });
    expect(JSON.parse(r.stderr).error).toMatchObject({ code: "revoke_failed", exit: 8, revoked: false });
    expect(existsSync(storeFile())).toBe(false);
  });

  test("logout also revokes a newer pair that only the recovery file holds (security L2)", async () => {
    const pair = seedLogin(3600);
    const newer = mock.oauth.seed(SCOPES.join(","), 3600);
    const recovery = join(dir, "state", "recovery-test");
    mkdirSync(recovery, { recursive: true, mode: 0o700 });
    writeFileSync(join(recovery, "default.json"), JSON.stringify({ ...stored(), access_token: newer.access, refresh_token: newer.refresh }), { mode: 0o600 });
    const r = await lin(["auth", "logout", "--json"]);
    expect(r.exit).toBe(0);
    expect(mock.oauth.log.revoke.map((x) => x.token)).toEqual([newer.refresh, newer.access, pair.refresh, pair.access]);
    expect(existsSync(join(recovery, "default.json"))).toBe(false);
  });

  test("a LIN_PROFILE that could name a path is refused before any file is touched (security L1)", async () => {
    for (const bad of ["../../../../tmp/x", ".hidden", "a/b"]) {
      const r = await lin(["issue", "list", "--json"], { env: { LIN_PROFILE: bad } });
      expect(r.exit).toBe(2);
      expect(JSON.parse(r.stderr).error.message).toContain("LIN_PROFILE");
    }
    expect(existsSync(join(dir, "state", "locks"))).toBe(false);
  });

  test("--local-only skips the revoke", async () => {
    seedLogin(3600);
    const r = await lin(["auth", "logout", "--local-only", "--json"]);
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ removed: true, revoked: null, localOnly: true });
    expect(mock.oauth.log.revoke).toHaveLength(0);
  });

  test("a refresh never writes over a logout tombstone", async () => {
    const pair = seedLogin(-60);
    const tomb = { v: 1, type: "tombstone", at: new Date().toISOString(), org_id: "org-1", user_id: "user-1", access_token: pair.access, refresh_token: pair.refresh, client_id: CLIENT_ID };
    writeFileSync(storeFile(), JSON.stringify(tomb));
    const r = await lin(["issue", "list", "--json"]);
    expect(r.exit).toBe(4);
    expect(mock.oauth.refreshCount()).toBe(0);
    expect(stored().type).toBe("tombstone");
  });

  test("LINEAR_API_KEY, then LINEAR_ACCESS_TOKEN (Bearer), then the stored login", async () => {
    const pair = seedLogin(3600);
    await lin(["issue", "list"], { env: { LINEAR_API_KEY: "lin_api_placeholder", LINEAR_ACCESS_TOKEN: pair.access } });
    expect(gql().at(-1)!.authorization).toBe("lin_api_placeholder");
    const other = mock.oauth.seed();
    await lin(["issue", "list"], { env: { LINEAR_ACCESS_TOKEN: other.access } });
    expect(gql().at(-1)!.authorization).toBe(`Bearer ${other.access}`);
    await lin(["issue", "list"]);
    expect(gql().at(-1)!.authorization).toBe(`Bearer ${pair.access}`);
  });
});

describe("release builds (no LIN_TEST_BUILD define)", () => {
  test("LIN_OAUTH_URL is refused, so token exchange cannot be redirected", async () => {
    const r = await lin(["auth", "login", "--start", "--json"], { release: true });
    expect(r.exit).toBe(2);
    expect(JSON.parse(r.stderr).error.message).toContain("only honoured by test builds");
    expect(mock.oauth.log.authorize).toHaveLength(0);
  });

  test("a loopback endpoint never gets a stored or OAuth credential", async () => {
    const pair = seedLogin(3600);
    const stored = await lin(["issue", "list", "--json"], { release: true });
    expect(stored.exit).toBe(4);
    const bearer = await lin(["issue", "list", "--json"], { release: true, env: { LINEAR_ACCESS_TOKEN: pair.access } });
    expect(bearer.exit).toBe(4);
    expect(gql()).toHaveLength(0);
  });
});
