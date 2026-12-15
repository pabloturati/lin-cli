import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { home } from "./paths.ts";

/**
 * Small JSON cache for slow-changing metadata (team states, viewer id), so warm writes take one request.
 * Entries are scoped per endpoint and per credential (see `cacheScope`), so two API keys for two
 * workspaces never share team ids, the viewer id or the workspace URL.
 *
 * `--fresh` skips reads but still writes, so it repairs a stale entry; LIN_NO_CACHE=1 turns both off.
 */
export class Cache {
  private scopeValue: string | undefined;

  constructor(
    private readonly mode: { read: boolean; write: boolean },
    /** Computed on first use: a stored login's workspace is only known from the profile index. */
    private readonly scopeOf: () => string,
  ) {}

  hits = 0;
  misses = 0;

  private get scope(): string {
    return (this.scopeValue ??= this.scopeOf());
  }

  private dir(): string {
    const d = process.env.LIN_CACHE_DIR || join(process.env.XDG_CACHE_HOME || join(home(), ".cache"), "lin");
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return d;
  }

  private file(key: string) {
    return join(this.dir(), `${this.scope}_${safe(key)}.json`);
  }

  get<T>(key: string, ttlMs: number): T | undefined {
    if (!this.mode.read) return undefined;
    try {
      const { at, value } = JSON.parse(readFileSync(this.file(key), "utf8")) as { at: number; value: T };
      if (Date.now() - at < ttlMs) {
        this.hits++;
        return value;
      }
    } catch {
      // missing or unreadable: a miss
    }
    this.misses++;
    return undefined;
  }

  /** Reads regardless of age and without counting a hit or miss (for merging into an entry, so also under --fresh). */
  peek<T>(key: string): T | undefined {
    if (!this.mode.write) return undefined;
    try {
      return (JSON.parse(readFileSync(this.file(key), "utf8")) as { value: T }).value;
    } catch {
      return undefined;
    }
  }

  set(key: string, value: unknown) {
    if (!this.mode.write) return;
    try {
      const f = this.file(key);
      const tmp = `${f}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ at: Date.now(), value }), { mode: 0o600 });
      renameSync(tmp, f);
    } catch {
      // A cache that can't be written is just a slower CLI.
    }
  }

  /** Drops one entry (a cached id Linear rejected). */
  delete(key: string) {
    try {
      rmSync(this.file(key), { force: true });
    } catch {
      // nothing cached
    }
  }

  /** Drops every entry of this scope (login and logout: the workspace may change). */
  clear() {
    const prefix = `${this.scope}_`;
    try {
      for (const f of readdirSync(this.dir())) if (f.startsWith(prefix)) rmSync(join(this.dir(), f), { force: true });
    } catch {
      // nothing cached
    }
  }

  /** Get from cache or load and store. */
  async through<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const hit = this.get<T>(key, ttlMs);
    if (hit !== undefined) return hit;
    const v = await load();
    this.set(key, v);
    return v;
  }
}

export const HOUR = 3_600_000;

/** File-name safe; distinct inputs stay distinct (`a:b` and `a_b` no longer collide). */
function safe(key: string): string {
  const readable = key.replace(/[^A-Za-z0-9.-]/g, "-").slice(0, 60);
  return `${readable}-${shortHash(key).slice(0, 8)}`;
}

export const shortHash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

/**
 * Which credential the cache belongs to, never the secret itself:
 * - an env key or token: a short hash of it (`env-<sha256[:12]>`);
 * - a stored login: the profile (hashed) and the workspace id recorded at login.
 * Endpoints never share entries either (`test` vs `prod`).
 */
export function cacheScope(org: (profile: string) => string | null): string {
  const endpoint = process.env.LIN_API_URL ? "test" : "prod";
  const token = process.env.LINEAR_API_KEY || process.env.LINEAR_ACCESS_TOKEN;
  if (token) return `${endpoint}-env-${shortHash(token)}`;
  const profile = process.env.LIN_PROFILE || "default";
  return `${endpoint}-profile-${shortHash(profile)}-${shortHash(org(profile) ?? "unknown")}`;
}
