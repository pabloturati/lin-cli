import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, LinError } from "../errors.ts";
import { testEnv } from "./testhooks.ts";

/**
 * OS secret storage. One string per account under the service `io.github.pabloturati.lin`:
 * - macOS: /usr/bin/security. Writes go through `security -i` on stdin (never argv), the value as `v1:` + hex,
 *   so no quoting can break it and no local account can read it from `ps`.
 * - Linux: secret-tool (libsecret). The value goes on stdin with no trailing newline, never in argv.
 * - Tests: a directory of 0600 files, only reachable in a test build (see store.ts).
 * There is no plaintext fallback: without a keychain, use LINEAR_API_KEY.
 */
export const SERVICE = "io.github.pabloturati.lin";
const NAME = /^[A-Za-z0-9._:-]{1,128}$/;

export interface SecretBackend {
  name: string;
  get(account: string): string | null;
  set(account: string, secret: string): void;
  /** True if something was stored under the account. */
  delete(account: string): boolean;
}

function checkName(account: string) {
  if (!NAME.test(account)) throw new LinError("usage", EXIT.usage, `invalid profile name: ${account}`);
}

export const unavailable = (why: string) =>
  new LinError("keychain_unavailable", EXIT.auth, why, "set LINEAR_API_KEY instead (no plaintext fallback)");

// ---- macOS ----

/** `security -i` reads 4 KB lines and runs an overflow as a new command, so stay well below (review 03 B1). */
export const MAX_SECURITY_LINE = 3500;

/**
 * The write goes to `security -i` as a command on stdin, so the secret is never in argv, where `ps` shows it
 * to every local account on macOS (security review v1, M4). The stored value is `v1:` + hex: only
 * `[v1:0-9a-f]`, so `security`'s own tokenizer has nothing to unquote and no option to inject, and the item is
 * byte for byte what the earlier `-X <hex>` form stored. A line over MAX_SECURITY_LINE is an error, never
 * truncated. `security`'s stderr and stdout are never shown.
 */
export function macKeychainAt(bin: string): SecretBackend {
  return {
    name: "macOS keychain",
    get(account) {
      checkName(account);
      const r = spawnSync(bin, ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], { encoding: "utf8" });
      if (r.error) throw unavailable(`cannot run ${bin}`);
      if (r.status !== 0) return null;
      return decode(r.stdout.replace(/\n$/, ""));
    },
    set(account, secret) {
      checkName(account);
      const value = encode(secret);
      const line = `add-generic-password -U -s ${SERVICE} -a ${account} -w ${value}\n`;
      if (!/^v1:[0-9a-f]*$/.test(value) || Buffer.byteLength(line) > MAX_SECURITY_LINE) {
        throw new LinError("persist_failed", EXIT.auth, "the login is too large for the macOS keychain's command line");
      }
      const r = spawnSync(bin, ["-i"], { input: line, encoding: "utf8" });
      if (r.error) throw unavailable(`cannot run ${bin}`);
      if (r.status !== 0) throw new LinError("persist_failed", EXIT.auth, "could not write to the macOS keychain");
    },
    delete(account) {
      checkName(account);
      const r = spawnSync(bin, ["delete-generic-password", "-s", SERVICE, "-a", account], { encoding: "utf8" });
      return r.status === 0;
    },
  };
}

export const macKeychain: SecretBackend = macKeychainAt("/usr/bin/security");

// ---- Linux (libsecret) ----

export function secretTool(bin = "secret-tool"): SecretBackend {
  const attrs = (account: string) => ["service", SERVICE, "account", account];
  const backend: SecretBackend = {
    name: "Secret Service (secret-tool)",
    get(account) {
      checkName(account);
      const r = spawnSync(bin, ["lookup", ...attrs(account)], { encoding: "utf8" });
      if (r.error) throw unavailable("secret-tool is not installed (package libsecret-tools)");
      if (r.status === 0) return decode(r.stdout.replace(/\n$/, ""));
      // Not found: exit 1 and silence. A D-Bus or keyring error: exit 1 and a message (never shown).
      if (r.stderr.trim()) throw unavailable("the Secret Service (GNOME Keyring, KWallet) is not reachable");
      return null;
    },
    set(account, secret) {
      checkName(account);
      const r = spawnSync(bin, ["store", `--label=lin (${SERVICE})`, ...attrs(account)], {
        input: encode(secret), // no trailing newline: secret-tool reads stdin to EOF verbatim
        encoding: "utf8",
      });
      if (r.error) throw unavailable("secret-tool is not installed (package libsecret-tools)");
      if (r.status !== 0) throw new LinError("persist_failed", EXIT.auth, "could not write to the Secret Service");
    },
    delete(account) {
      const existed = backend.get(account) !== null;
      spawnSync(bin, ["clear", ...attrs(account)], { encoding: "utf8" });
      // A locked keyring can report success and keep the item, so check.
      if (backend.get(account) !== null) {
        throw new LinError("persist_failed", EXIT.auth, "the Secret Service kept the item (is the keyring locked?)");
      }
      return existed;
    },
  };
  return backend;
}

// ---- tests ----

/** A directory of 0600 files. Only store.ts picks it, and only in a test build with a loopback endpoint. */
export function fileStore(dir: string): SecretBackend {
  const path = (account: string) => join(dir, `${account}.secret`);
  return {
    name: "test file store",
    get(account) {
      checkName(account);
      try {
        return readFileSync(path(account), "utf8");
      } catch {
        return null;
      }
    },
    set(account, secret) {
      checkName(account);
      if (testEnv("LIN_TEST_STORE_FAIL_WRITES") === "1") {
        throw new LinError("persist_failed", EXIT.auth, "could not write to the test store");
      }
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = `${path(account)}.${process.pid}.tmp`;
      writeFileSync(tmp, secret, { mode: 0o600 });
      renameSync(tmp, path(account));
    },
    delete(account) {
      checkName(account);
      try {
        rmSync(path(account));
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function platformBackend(): SecretBackend {
  if (process.platform === "darwin") return macKeychain;
  if (process.platform === "linux") return secretTool();
  throw unavailable(`no keychain support on ${process.platform}`);
}

// The platform keychain, for callers that do not need the endpoint policy (unit tests).
export const keychainGet = (account: string) => platformBackend().get(account);
export const keychainSet = (account: string, secret: string) => platformBackend().set(account, secret);
export const keychainDelete = (account: string) => platformBackend().delete(account);

/**
 * `security -w` prints non-ASCII values as hex, so the stored value is always ASCII:
 * "v1:" + hex(utf8(secret)). Reading is then unambiguous. secret-tool uses the same encoding.
 */
const PREFIX = "v1:";
const encode = (secret: string) => PREFIX + Buffer.from(secret, "utf8").toString("hex");
function decode(stored: string): string | null {
  if (!stored.startsWith(PREFIX)) return null;
  const v = Buffer.from(stored.slice(PREFIX.length), "hex").toString("utf8");
  return v.length ? v : null;
}
