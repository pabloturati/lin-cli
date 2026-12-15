import { EXIT, LinError } from "../errors.ts";

/**
 * Transport policy for requests that carry a credential (proposal §5.4 point 4, security review v1 H1).
 *
 * - Proxy variables are ignored: they are deleted from process.env before the fetch (Bun reads them per
 *   request), so a prefixed `HTTPS_PROXY=… lin …` cannot route the token through someone else's proxy.
 * - Certificate checks are pinned on (`tls.rejectUnauthorized: true` overrides NODE_TLS_REJECT_UNAUTHORIZED=0).
 * - A changed trust store (NODE_EXTRA_CA_CERTS, SSL_CERT_FILE, SSL_CERT_DIR) cannot be undone from inside the
 *   process, so a stored login (keychain, OAuth) refuses to run with one, and also with
 *   NODE_TLS_REJECT_UNAUTHORIZED=0, which only an attempt to intercept would set. Only a key the caller supplied
 *   in the environment (LINEAR_API_KEY, LINEAR_ACCESS_TOKEN) may go through a modified trust store: the same
 *   rule as the endpoint policy.
 */
export const PROXY_VARS = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] as const;
export const CA_VARS = ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR"] as const;

/** Where the credential of a request came from: the environment, or lin's own store (keychain, OAuth flow). */
export type CredentialOrigin = "env" | "stored";

export function originOf(source: string): CredentialOrigin {
  return source === "LINEAR_API_KEY" || source === "LINEAR_ACCESS_TOKEN" ? "env" : "stored";
}

const set = (name: string) => {
  const v = process.env[name];
  return v !== undefined && v !== "";
};

/** The variables that change certificate checking, as set in this process. */
export function trustOverrides(): string[] {
  const out: string[] = CA_VARS.filter(set);
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") out.push("NODE_TLS_REJECT_UNAUTHORIZED=0");
  return out;
}

/** Throws exit 4 `untrusted_transport` when a stored credential would go through a changed trust store. */
export function checkTransport(origin: CredentialOrigin): void {
  if (origin !== "stored") return;
  const vars = trustOverrides();
  if (!vars.length) return;
  throw new LinError(
    "untrusted_transport",
    EXIT.auth,
    `refusing to send the stored login: ${vars.join(", ")} changes how Linear's certificate is checked`,
    `unset ${vars.map((v) => v.split("=")[0]).join(" and ")}, or pass a key in LINEAR_API_KEY for this run`,
    { vars: vars.map((v) => v.split("=")[0]) },
  );
}

/** Proxy variables this process had and dropped (auth status reports them after its request). */
const dropped = new Set<string>();

/** What auth status reports about the transport. Never the variables' values. */
export function transportState(origin: CredentialOrigin | null) {
  const trust = trustOverrides().map((v) => v.split("=")[0]!);
  return {
    proxy: { ignored: PROXY_VARS.filter((v) => set(v) || dropped.has(v)) },
    tls: "verified" as const,
    customTrust: trust,
    stored: origin === "stored" ? (trust.length ? "refused" : "allowed") : null,
  };
}

/** fetch for a request that carries a credential: no proxy, certificate checks on, trust store checked. */
export function credentialedFetch(url: string, init: RequestInit, origin: CredentialOrigin): Promise<Response> {
  checkTransport(origin);
  for (const v of PROXY_VARS) {
    if (set(v)) dropped.add(v);
    delete process.env[v];
  }
  return fetch(url, { ...init, tls: { rejectUnauthorized: true } } as RequestInit);
}
