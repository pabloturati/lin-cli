import { EXIT, LinError } from "../errors.ts";
import { addSecret } from "../redact.ts";
import { DEFAULT_ENDPOINT, resolveEndpoint } from "./endpoint.ts";
import { importRecovery, needsRefresh, refreshed } from "./refresh.ts";
import { profileName, readBlob, secretStore, type OAuthBlob } from "./store.ts";
import { isTestBuild } from "./testhooks.ts";

export { DEFAULT_ENDPOINT, resolveEndpoint } from "./endpoint.ts";
export { profileName } from "./store.ts";

export interface Credentials {
  token: string;
  /** Header form, chosen by where the credential came from, never by its format. */
  scheme: "key" | "bearer";
  kind: "api_key" | "oauth";
  source: "LINEAR_API_KEY" | "LINEAR_ACCESS_TOKEN" | "keychain" | "login";
  endpoint: string;
  profile?: string;
  /** Present for a stored OAuth login: what a 401 refresh starts from. */
  blob?: OAuthBlob;
}

export const notLoggedIn = () =>
  new LinError(
    "auth_required",
    EXIT.auth,
    "not logged in",
    "a human runs: lin auth login   (or: lin auth login --with-token < key.txt, or set LINEAR_API_KEY)",
  );

/**
 * Resolution order: LINEAR_API_KEY, then LINEAR_ACCESS_TOKEN (Bearer), then the stored login for the
 * profile (API key or OAuth, refreshed if fewer than 5 minutes remain). A non-production endpoint only ever
 * gets LINEAR_API_KEY, except in test builds (see testhooks.ts).
 */
export async function loadCredentials(): Promise<Credentials> {
  const endpoint = resolveEndpoint();
  const key = process.env.LINEAR_API_KEY;
  if (key) {
    addSecret(key);
    return { token: key, scheme: "key", kind: "api_key", source: "LINEAR_API_KEY", endpoint };
  }
  const bearer = process.env.LINEAR_ACCESS_TOKEN;
  if (bearer) {
    if (endpoint !== DEFAULT_ENDPOINT && !isTestBuild()) {
      throw new LinError("auth_required", EXIT.auth, "a test endpoint is set (LIN_API_URL), so only LINEAR_API_KEY is used");
    }
    addSecret(bearer);
    return { token: bearer, scheme: "bearer", kind: "oauth", source: "LINEAR_ACCESS_TOKEN", endpoint };
  }
  const profile = profileName();
  const store = secretStore();
  const blob = (await importRecovery(profile, store)) ?? readBlob(profile, store);
  if (!blob) throw notLoggedIn();
  if (blob.type === "tombstone") {
    throw new LinError("auth_required", EXIT.auth, "a logout did not finish", "a human runs: lin auth logout");
  }
  if (blob.type === "api_key") {
    return { token: blob.token, scheme: "key", kind: "api_key", source: "keychain", endpoint, profile };
  }
  const fresh = needsRefresh(blob) ? await refreshed(profile, blob, store, false) : blob;
  return { token: fresh.access_token, scheme: "bearer", kind: "oauth", source: "keychain", endpoint, profile, blob: fresh };
}

/** After a 401 with a stored OAuth login: one refresh (or adopt a newer pair). Null if not refreshable. */
export async function refreshAfter401(c: Credentials): Promise<Credentials | null> {
  if (!c.blob || !c.profile) return null;
  const next = await refreshed(c.profile, c.blob, secretStore(), true);
  return { ...c, token: next.access_token, blob: next };
}
