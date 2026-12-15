import { EXIT, LinError } from "../errors.ts";
import { debugLine } from "../redact.ts";
import type { SecretBackend } from "./keychain.ts";
import { withLock } from "./lock.ts";
import { refreshTokens, toBlob } from "./oauth.ts";
import { clearRecovery, readBlob, readRecovery, writeBlob, writeRecovery, type OAuthBlob } from "./store.ts";

/** Refresh when fewer than 5 minutes remain (§5.3). Above that, no lock is taken at all. */
const SKEW_MS = 5 * 60_000;

export const needsRefresh = (b: OAuthBlob, now = Date.now()) => Date.parse(b.expires_at) - now < SKEW_MS;

export const lockName = (profile: string) => `auth-${profile}`;

const loggedOut = () =>
  new LinError("auth_required", EXIT.auth, "logged out while this command ran", "a human runs: lin auth login");

/**
 * Returns a usable token pair, refreshing at most once across all lin processes:
 * under the lock, re-read the store; if another process already rotated the pair, adopt it;
 * otherwise refresh, check we still hold the lock, never write over a logout tombstone, and persist.
 * `force` is for a 401: the stored access token is known bad even if it has not expired.
 */
export async function refreshed(profile: string, stale: OAuthBlob, store: SecretBackend, force: boolean): Promise<OAuthBlob> {
  return withLock(lockName(profile), async (lease) => {
    const cur = readBlob(profile, store);
    if (!cur || cur.type === "tombstone") throw loggedOut();
    if (cur.type !== "oauth") throw new LinError("auth_required", EXIT.auth, "the stored login changed while this command ran; retry");
    if (cur.access_token !== stale.access_token && !needsRefresh(cur)) {
      debugLine("adopted a token pair another lin process refreshed");
      return cur;
    }
    if (!force && !needsRefresh(cur)) return cur;

    const next = toBlob(await refreshTokens(cur), cur);
    debugLine("refreshed the login");
    if (!lease.stillHeld()) {
      // The lock was stolen while we waited on Linear. If the thief stored a newer pair, use that.
      const now = readBlob(profile, store);
      if (now?.type === "oauth" && now.access_token !== cur.access_token) return now;
    }
    const latest = readBlob(profile, store);
    if (!latest || latest.type === "tombstone") throw loggedOut();
    await persist(profile, next, store);
    return next;
  });
}

/** Three retries, then a 0600 recovery file that the next run imports, and exit 4 persist_failed. */
async function persist(profile: string, blob: OAuthBlob, store: SecretBackend): Promise<void> {
  for (let attempt = 0; attempt <= 3; attempt++) {
    try {
      writeBlob(profile, blob, store);
      return;
    } catch {
      if (attempt < 3) await Bun.sleep(100 * (attempt + 1));
    }
  }
  const path = writeRecovery(profile, blob);
  throw new LinError(
    "persist_failed",
    EXIT.auth,
    "the login was refreshed but could not be saved to the keychain",
    `the new tokens are in ${path} (mode 0600); the next lin command imports them`,
  );
}

/**
 * Imports a recovery file left by a failed persist. Returns the recovered pair if it could not be written
 * to the store either (then it is used for this run and the file stays), else null.
 */
export async function importRecovery(profile: string, store: SecretBackend): Promise<OAuthBlob | null> {
  if (!readRecovery(profile)) return null;
  return withLock(lockName(profile), async () => {
    const rec = readRecovery(profile);
    if (!rec) return null;
    const cur = readBlob(profile, store);
    const stale =
      !cur ||
      cur.type === "tombstone" ||
      (cur.org_id !== null && cur.org_id !== rec.org_id) ||
      (cur.type === "oauth" && Date.parse(cur.issued_at) >= Date.parse(rec.issued_at));
    if (stale) {
      clearRecovery(profile);
      return null;
    }
    try {
      writeBlob(profile, rec, store);
      clearRecovery(profile);
      debugLine("imported the login from the recovery file");
      return null;
    } catch {
      return rec;
    }
  });
}
