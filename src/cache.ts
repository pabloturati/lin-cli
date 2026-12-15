import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Small JSON cache for slow-changing metadata (team states, viewer id), so warm writes take one request.
 * Bypassed with --fresh or LIN_NO_CACHE=1. Keyed per endpoint and credential source so a test server
 * and production never share entries.
 */
export class Cache {
  constructor(
    private readonly enabled: boolean,
    private readonly scope: string,
  ) {}

  hits = 0;
  misses = 0;

  private dir(): string {
    const d =
      process.env.LIN_CACHE_DIR || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "lin");
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return d;
  }

  private file(key: string) {
    const safe = `${this.scope}:${key}`.replace(/[^A-Za-z0-9._-]/g, "_");
    return join(this.dir(), `${safe}.json`);
  }

  get<T>(key: string, ttlMs: number): T | undefined {
    if (!this.enabled) return undefined;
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

  /** Reads regardless of age and without counting a hit or miss (for merging into an entry). */
  peek<T>(key: string): T | undefined {
    if (!this.enabled) return undefined;
    try {
      return (JSON.parse(readFileSync(this.file(key), "utf8")) as { value: T }).value;
    } catch {
      return undefined;
    }
  }

  set(key: string, value: unknown) {
    if (!this.enabled) return;
    try {
      const f = this.file(key);
      const tmp = `${f}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ at: Date.now(), value }), { mode: 0o600 });
      renameSync(tmp, f);
    } catch {
      // A cache that can't be written is just a slower CLI.
    }
  }

  /** Drops every entry of this scope (login and logout: the workspace may change). */
  clear() {
    const prefix = `${this.scope}:`.replace(/[^A-Za-z0-9._-]/g, "_");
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
