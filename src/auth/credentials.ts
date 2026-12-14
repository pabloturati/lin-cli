import { EXIT, LinError } from "../errors.ts";
import { keychainGet } from "./keychain.ts";

export const DEFAULT_ENDPOINT = "https://api.linear.app/graphql";

export interface Credentials {
  token: string;
  source: "env" | "keychain";
  endpoint: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Endpoint policy (§5.4): credentials only go to Linear; LIN_API_URL may be plain http on loopback only. */
export function resolveEndpoint(): string {
  const raw = process.env.LIN_API_URL;
  if (!raw) return DEFAULT_ENDPOINT;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new LinError("usage", EXIT.usage, `LIN_API_URL is not a URL: ${raw}`);
  }
  if (raw === DEFAULT_ENDPOINT) return raw;
  if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) {
    throw new LinError("usage", EXIT.usage, "LIN_API_URL must be http:// on 127.0.0.1, ::1 or localhost");
  }
  return raw;
}

export function profileName(): string {
  return process.env.LIN_PROFILE || "default";
}

/** LINEAR_API_KEY beats the keychain. A non-production endpoint only ever gets the env key. */
export function loadCredentials(): Credentials {
  const endpoint = resolveEndpoint();
  const envKey = process.env.LINEAR_API_KEY;
  if (envKey) return { token: envKey, source: "env", endpoint };
  if (endpoint !== DEFAULT_ENDPOINT) {
    throw new LinError("auth_required", EXIT.auth, "a test endpoint is set, so only LINEAR_API_KEY is used");
  }
  const stored = keychainGet(profileName());
  if (stored) return { token: stored, source: "keychain", endpoint };
  throw new LinError(
    "auth_required",
    EXIT.auth,
    "not logged in",
    "a human runs: lin auth login --with-token < key.txt   (or set LINEAR_API_KEY)",
  );
}
