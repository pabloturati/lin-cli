import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { EXIT, LinError } from "../errors.ts";
import { stateDir } from "../state.ts";
import { testNumber } from "./testhooks.ts";

/**
 * A cross-process lock from mkdir (atomic on every local filesystem), per proposal §5.3:
 * - the holder writes owner.json {pid, start, nonce, host} and renews the lease (directory mtime) every 5 s;
 * - a lock is stale only if its mtime is over 60 s old AND its PID is dead or now belongs to another process;
 * - a stale lock is stolen by an atomic rename, so two stealers cannot both win;
 * - waiters poll every 50-100 ms for at most 20 s, then exit 7 auth_lock_timeout.
 */
const LEASE_MS = 5_000;
const STALE_MS = 60_000;

interface Owner {
  pid: number;
  start: number;
  nonce: string;
  host: string;
}

export interface Lease {
  path: string;
  /** False if another process stole the lock while we held it. */
  stillHeld(): boolean;
}

const processStart = () => Math.round(performance.timeOrigin);

function readOwner(path: string): Owner | null {
  try {
    return JSON.parse(readFileSync(join(path, "owner.json"), "utf8"));
  } catch {
    return null;
  }
}

/** Seconds since a process started, from `ps -o etime=` ([[dd-]hh:]mm:ss). Null if it is not running. */
function elapsedSeconds(pid: number): number | null {
  const r = spawnSync("ps", ["-o", "etime=", "-p", String(pid)], { encoding: "utf8" });
  const t = r.status === 0 ? r.stdout.trim() : "";
  const m = t.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!m) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

function ownerGone(o: Owner | null): boolean {
  if (!o) return true; // no owner file after 60 s: the creator died between mkdir and write
  if (o.host !== hostname()) return false; // cannot see another machine's processes: wait it out
  try {
    process.kill(o.pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ESRCH") return true;
  }
  // Alive, but is it the same process? Compare start times (1 s resolution).
  const elapsed = elapsedSeconds(o.pid);
  if (elapsed === null) return true;
  return Math.abs(Date.now() - elapsed * 1000 - o.start) > 5_000;
}

function tryAcquire(path: string, me: Owner): boolean {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return false;
  }
  writeFileSync(join(path, "owner.json"), JSON.stringify(me), { mode: 0o600 });
  return true;
}

function trySteal(path: string): void {
  let st;
  try {
    st = statSync(path);
  } catch {
    return; // released meanwhile
  }
  if (Date.now() - st.mtimeMs <= STALE_MS) return;
  const seen = readOwner(path);
  if (!ownerGone(seen)) return;
  const aside = `${path}.stale-${randomBytes(4).toString("hex")}`;
  try {
    renameSync(path, aside);
  } catch {
    return; // someone else stole it first
  }
  // If the lock was released and re-taken between our check and the rename, we moved a live lock: put it back.
  const moved = readOwner(aside);
  if (moved && moved.nonce !== seen?.nonce) {
    try {
      renameSync(aside, path);
      return;
    } catch {
      // a new lock exists already; the moved holder will see stillHeld() === false
    }
  }
  rmSync(aside, { recursive: true, force: true });
}

export async function withLock<T>(name: string, fn: (lease: Lease) => Promise<T>): Promise<T> {
  const dir = join(stateDir(), "locks");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${name}.lock`);
  const me: Owner = { pid: process.pid, start: processStart(), nonce: randomBytes(16).toString("hex"), host: hostname() };
  const deadline = Date.now() + testNumber("LIN_TEST_LOCK_WAIT_MS", 20_000);

  while (!tryAcquire(path, me)) {
    trySteal(path);
    if (Date.now() > deadline) {
      throw new LinError(
        "auth_lock_timeout",
        EXIT.network,
        "another lin process is refreshing the login; gave up after waiting",
        `retry the command; if this repeats, check for a stuck lin process (lock: ${path})`,
      );
    }
    await Bun.sleep(50 + Math.random() * 50);
  }

  const stillHeld = () => readOwner(path)?.nonce === me.nonce;
  const renew = setInterval(() => {
    try {
      if (stillHeld()) utimesSync(path, new Date(), new Date());
    } catch {
      // lost the lock; stillHeld() reports it
    }
  }, LEASE_MS);
  renew.unref();
  const onExit = () => {
    if (stillHeld()) rmSync(path, { recursive: true, force: true });
  };
  process.on("exit", onExit);
  try {
    return await fn({ path, stillHeld });
  } finally {
    clearInterval(renew);
    process.off("exit", onExit);
    onExit();
  }
}
