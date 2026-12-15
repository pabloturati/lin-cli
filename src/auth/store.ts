import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, LinError } from "../errors.ts";
import { addSecret } from "../redact.ts";
import { stateDir } from "../state.ts";
import { isProduction } from "./endpoint.ts";
import { fileStore, platformBackend, type SecretBackend } from "./keychain.ts";
import { isTestBuild, testEnv } from "./testhooks.ts";

/**
 * What one keychain item holds: a versioned JSON blob. Older entries (a bare API key) still read.
 * Field names follow proposal §5.2.
 */
export interface OAuthBlob {
  v: 1;
  type: "oauth";
  org_id: string;
  user_id: string;
  access_token: string;
  refresh_token: string;
  /** ISO time the access token expires. */
  expires_at: string;
  /** ISO time this pair was issued; the refresh token lasts 30 days from here. */
  issued_at: string;
  client_id: string;
  scopes: string[];
}

export interface KeyBlob {
  v: 1;
  type: "api_key";
  org_id: string | null;
  user_id: string | null;
  token: string;
}

/** Written at the start of logout. Keeps the tokens so an interrupted logout can still revoke them. */
export interface Tombstone {
  v: 1;
  type: "tombstone";
  at: string;
  org_id: string | null;
  user_id: string | null;
  access_token?: string;
  refresh_token?: string;
  client_id?: string;
}

export type Blob = OAuthBlob | KeyBlob | Tombstone;

export const REFRESH_TOKEN_DAYS = 30;

/** LIN_PROFILE names files and locks too, so it is checked before any of them is touched (security L1). */
export function profileName(): string {
  const p = process.env.LIN_PROFILE || "default";
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/.test(p)) {
    throw new LinError("usage", EXIT.usage, "LIN_PROFILE must be letters, digits, '.', '_' or '-' (at most 64, no leading dot)");
  }
  return p;
}

/**
 * Which secret store this run may use. The endpoint policy decides: production gets the OS keychain;
 * a loopback test endpoint gets nothing, except in a test build, where it gets a throwaway file store.
 * So a keychain credential can never reach a non-production endpoint.
 */
export function secretStore(): SecretBackend {
  if (isProduction()) return platformBackend();
  if (!isTestBuild()) {
    throw new LinError("auth_required", EXIT.auth, "a test endpoint is set (LIN_API_URL), so only LINEAR_API_KEY is used");
  }
  const dir = testEnv("LIN_TEST_STORE_DIR");
  if (!dir) throw new LinError("usage", EXIT.usage, "test build with a loopback endpoint: set LIN_TEST_STORE_DIR");
  return fileStore(dir);
}

const corrupt = (profile: string) =>
  new LinError("auth_required", EXIT.auth, `the stored login for profile ${profile} is unreadable`, "a human runs: lin auth login");

function parse(profile: string, raw: string): Blob {
  if (!raw.startsWith("{")) {
    // A bare API key from lin 0.1.
    addSecret(raw);
    return { v: 1, type: "api_key", org_id: null, user_id: null, token: raw };
  }
  let b: any;
  try {
    b = JSON.parse(raw);
  } catch {
    throw corrupt(profile);
  }
  if (b?.v !== 1) {
    throw new LinError("auth_required", EXIT.auth, `the stored login for profile ${profile} is from another lin version`, "a human runs: lin auth login");
  }
  const s = (x: unknown) => typeof x === "string" && x.length > 0;
  if (b.type === "oauth") {
    const ok =
      s(b.org_id) && s(b.user_id) && s(b.access_token) && s(b.refresh_token) && s(b.client_id) &&
      Number.isFinite(Date.parse(b.expires_at)) && Array.isArray(b.scopes);
    if (!ok) throw corrupt(profile);
  } else if (b.type === "api_key") {
    if (!s(b.token)) throw corrupt(profile);
  } else if (b.type !== "tombstone") {
    throw corrupt(profile);
  }
  for (const k of ["access_token", "refresh_token", "token"]) addSecret(b[k]);
  return b as Blob;
}

/** Reads the profile's blob and checks its workspace against the one recorded at login. */
export function readBlob(profile: string, store = secretStore()): Blob | null {
  const raw = store.get(profile);
  if (raw === null) return null;
  const blob = parse(profile, raw);
  const known = readIndex()[profile];
  if (known?.org_id && blob.org_id && known.org_id !== blob.org_id) {
    throw new LinError(
      "auth_required",
      EXIT.auth,
      `the stored login for profile ${profile} belongs to a different workspace than the one it was saved for`,
      "a human runs: lin auth logout --local-only && lin auth login",
    );
  }
  return blob;
}

export function writeBlob(profile: string, blob: Blob, store = secretStore()): void {
  store.set(profile, JSON.stringify(blob));
}

// ---- profile index: non-secret facts recorded at login, used for the workspace check ----

interface IndexEntry {
  org_id: string;
  user_id: string;
  workspace?: string;
  type: "oauth" | "api_key";
}

const indexFile = () => join(stateDir(), isProduction() ? "profiles.json" : "profiles.test.json");

function readIndex(): Record<string, IndexEntry> {
  try {
    return JSON.parse(readFileSync(indexFile(), "utf8"));
  } catch {
    return {};
  }
}

/** The workspace recorded at login for a profile (not secret): what the cache is scoped by. */
export function profileOrg(profile: string): string | null {
  return readIndex()[profile]?.org_id ?? null;
}

export function recordProfile(profile: string, entry: IndexEntry | null): void {
  const all = readIndex();
  if (entry) all[profile] = entry;
  else delete all[profile];
  const tmp = `${indexFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
  renameSync(tmp, indexFile());
}

// ---- recovery file: tokens a refresh could not persist (§5.3) ----

function recoveryDir(): string {
  const d = join(stateDir(), isProduction() ? "recovery" : "recovery-test");
  mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

export const recoveryPath = (profile: string) => join(recoveryDir(), `${profile}.json`);

export function writeRecovery(profile: string, blob: OAuthBlob): string {
  const path = recoveryPath(profile);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(blob), { mode: 0o600 });
  renameSync(tmp, path);
  return path;
}

export function readRecovery(profile: string): OAuthBlob | null {
  let raw: string;
  try {
    raw = readFileSync(recoveryPath(profile), "utf8");
  } catch {
    return null;
  }
  try {
    const b = parse(profile, raw);
    return b.type === "oauth" ? b : null;
  } catch {
    return null;
  }
}

export function clearRecovery(profile: string): void {
  rmSync(recoveryPath(profile), { force: true });
}
