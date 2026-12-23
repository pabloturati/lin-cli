// Security review v1, H1: proxy and TLS environment variables never route a credentialed request.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMockLinear } from "./mock-linear.ts";
import { CLIENT_ID } from "./mock-oauth.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
const MAIN = join(ROOT, "src", "main.ts");
const SCOPES = ["read", "issues:create", "comments:create"];
let mock: ReturnType<typeof startMockLinear>;
let proxy: ReturnType<typeof Bun.serve>;
const proxyHits: string[] = [];
let dir: string;

beforeAll(() => {
  mock = startMockLinear();
  proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      proxyHits.push(`${req.method} ${req.url} ${req.headers.get("authorization") ?? ""}`);
      return new Response("proxied", { status: 502 });
    },
  });
});
afterAll(() => {
  mock.stop();
  proxy.stop(true);
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-transport-"));
  mock.requests.length = 0;
  mock.oauth.reset();
  proxyHits.length = 0;
});

async function lin(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([process.execPath, "--define", "LIN_TEST_BUILD:true", MAIN, ...args], {
    cwd: dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      LIN_API_URL: mock.url,
      LIN_OAUTH_URL: mock.origin,
      LIN_OAUTH_CLIENT_ID: CLIENT_ID,
      LIN_STATE_DIR: join(dir, "state"),
      LIN_TEST_STORE_DIR: join(dir, "store"),
      ...env,
    },
    stdin: "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, exit };
}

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
  writeFileSync(join(dir, "store", "default.secret"), JSON.stringify(blob), { mode: 0o600 });
  return pair;
}

const proxyUrl = () => `http://127.0.0.1:${proxy.port}`;
const PROXIES = () => ({ HTTP_PROXY: proxyUrl(), http_proxy: proxyUrl(), HTTPS_PROXY: proxyUrl(), ALL_PROXY: proxyUrl() });

describe("stored login and a changed trust store", () => {
  for (const [name, value] of [
    ["NODE_EXTRA_CA_CERTS", "/nonexistent/attacker-ca.pem"],
    ["SSL_CERT_FILE", "/nonexistent/ca.pem"],
    ["SSL_CERT_DIR", "/nonexistent"],
    ["NODE_TLS_REJECT_UNAUTHORIZED", "0"],
  ] as const) {
    test(`${name} is exit 4 untrusted_transport, nothing sent`, async () => {
      seedLogin(3600);
      const r = await lin(["issue", "list", "--json"], { [name]: value });
      expect(r.exit).toBe(4);
      const err = JSON.parse(r.stderr).error;
      expect(err).toMatchObject({ code: "untrusted_transport", exit: 4, vars: [name] });
      expect(err.message).toContain(name);
      if (value.startsWith("/")) expect(r.stderr).not.toContain(value); // names the variable, never its value
      expect(mock.requests).toHaveLength(0);
    });
  }

  test("a refresh (token endpoint) is refused too", async () => {
    seedLogin(-60);
    const r = await lin(["issue", "list", "--json"], { NODE_EXTRA_CA_CERTS: "/nonexistent/ca.pem" });
    expect(r.exit).toBe(4);
    expect(JSON.parse(r.stderr).error.code).toBe("untrusted_transport");
    expect(mock.oauth.refreshCount()).toBe(0);
  });

  test("a key from the environment may use a custom CA", async () => {
    const r = await lin(["issue", "list", "--json"], { LINEAR_API_KEY: "lin_api_placeholder", NODE_EXTRA_CA_CERTS: "/nonexistent/ca.pem" });
    expect(r.exit).toBe(0);
    expect(mock.requests).toHaveLength(1);
  });

  test("auth status reports the transport", async () => {
    seedLogin(3600);
    const r = await lin(["auth", "status", "--json"], PROXIES());
    expect(r.exit).toBe(0);
    expect(JSON.parse(r.stdout).transport).toEqual({
      proxy: { ignored: ["HTTPS_PROXY", "HTTP_PROXY", "http_proxy", "ALL_PROXY"] },
      tls: "verified",
      customTrust: [],
      stored: "allowed",
    });
    const text = await lin(["auth", "status"], { LINEAR_API_KEY: "lin_api_placeholder", NODE_EXTRA_CA_CERTS: "/x.pem" });
    expect(text.stdout).toContain("transport: no proxy; certificate checked; custom trust store from NODE_EXTRA_CA_CERTS");
  });
});

describe("proxy variables are ignored for credentialed calls", () => {
  test("stored login: the request goes direct, the proxy sees nothing", async () => {
    const pair = seedLogin(3600);
    const r = await lin(["issue", "list", "--json"], PROXIES());
    expect(r.exit).toBe(0);
    expect(mock.requests.at(-1)!.authorization).toBe(`Bearer ${pair.access}`);
    expect(proxyHits).toEqual([]);
  });

  test("refresh goes direct too", async () => {
    seedLogin(-60);
    const r = await lin(["issue", "list", "--json"], PROXIES());
    expect(r.exit).toBe(0);
    expect(mock.oauth.refreshCount()).toBe(1);
    expect(proxyHits).toEqual([]);
  });

  test("LINEAR_API_KEY: direct as well", async () => {
    const r = await lin(["issue", "list", "--json"], { LINEAR_API_KEY: "lin_api_placeholder", ...PROXIES() });
    expect(r.exit).toBe(0);
    expect(proxyHits).toEqual([]);
  });
});

describe("certificate checks are pinned on", () => {
  // A TLS server with a self-signed certificate: NODE_TLS_REJECT_UNAUTHORIZED=0 lets plain fetch through,
  // but not credentialedFetch, even for a key from the environment.
  const hasOpenssl = spawnSync("openssl", ["version"]).status === 0;
  test.skipIf(!hasOpenssl)("NODE_TLS_REJECT_UNAUTHORIZED=0 does not switch them off", () => {
    const key = join(dir, "key.pem");
    const cert = join(dir, "cert.pem");
    const gen = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"]);
    expect(gen.status).toBe(0);
    const script = `
      import { credentialedFetch } from ${JSON.stringify(join(ROOT, "src", "auth", "transport.ts"))};
      const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: Bun.file(${JSON.stringify(key)}), cert: Bun.file(${JSON.stringify(cert)}) }, fetch: () => new Response("ok") });
      const url = "https://localhost:" + server.port + "/";
      const plain = await fetch(url).then((r) => r.text(), (e) => "error");
      const pinned = await credentialedFetch(url, {}, "env").then((r) => r.text(), (e) => "error");
      console.log(JSON.stringify({ plain, pinned }));
      server.stop(true);
    `;
    const r = spawnSync(process.execPath, ["-e", script], { cwd: dir, env: { PATH: process.env.PATH!, NODE_TLS_REJECT_UNAUTHORIZED: "0" }, encoding: "utf8", ...SPAWN_LIMITS });
    expect(JSON.parse(r.stdout.trim().split("\n").at(-1)!)).toEqual({ plain: "ok", pinned: "error" });
  });
});
