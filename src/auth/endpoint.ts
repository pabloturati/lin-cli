import { EXIT, LinError } from "../errors.ts";
import { isTestBuild } from "./testhooks.ts";

export const DEFAULT_ENDPOINT = "https://api.linear.app/graphql";

export const OAUTH_PRODUCTION = {
  authorize: "https://linear.app/oauth/authorize",
  token: "https://api.linear.app/oauth/token",
  revoke: "https://api.linear.app/oauth/revoke",
};

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function loopbackUrl(name: string, raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new LinError("usage", EXIT.usage, `${name} is not a URL: ${raw}`);
  }
  if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) {
    throw new LinError("usage", EXIT.usage, `${name} must be http:// on 127.0.0.1, ::1 or localhost`);
  }
  return url;
}

/** Endpoint policy (§5.4): credentials only go to Linear; LIN_API_URL may be plain http on loopback only. */
export function resolveEndpoint(): string {
  const raw = process.env.LIN_API_URL;
  if (!raw || raw === DEFAULT_ENDPOINT) return DEFAULT_ENDPOINT;
  loopbackUrl("LIN_API_URL", raw);
  return raw;
}

export const isProduction = () => resolveEndpoint() === DEFAULT_ENDPOINT;

/**
 * Where authorize, token and revoke requests go. Production unless this is a test build, LIN_API_URL is
 * loopback and LIN_OAUTH_URL (also loopback) is set. A release build never honours LIN_OAUTH_URL, so it
 * cannot be talked into sending a code, verifier or refresh token anywhere but Linear.
 */
export function oauthEndpoints(): typeof OAUTH_PRODUCTION {
  const raw = process.env.LIN_OAUTH_URL;
  const prod = isProduction();
  if (!raw) {
    if (prod) return OAUTH_PRODUCTION;
    throw new LinError(
      "usage",
      EXIT.usage,
      "a test endpoint is set (LIN_API_URL), so browser login and stored logins are off",
      "unset LIN_API_URL to log in to Linear",
    );
  }
  if (!isTestBuild()) {
    throw new LinError("usage", EXIT.usage, "LIN_OAUTH_URL is only honoured by test builds", "unset LIN_OAUTH_URL");
  }
  if (prod) throw new LinError("usage", EXIT.usage, "LIN_OAUTH_URL needs a loopback LIN_API_URL");
  const base = loopbackUrl("LIN_OAUTH_URL", raw).origin;
  return { authorize: `${base}/oauth/authorize`, token: `${base}/oauth/token`, revoke: `${base}/oauth/revoke` };
}
