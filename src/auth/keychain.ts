import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, LinError } from "../errors.ts";
import { testEnv } from "./testhooks.ts";

/**
 * OS secret storage. One string per account under the service `dev.trackside.lin`:
 * - macOS: /usr/bin/security, the value passed as hex (-X), so no quoting can break it.
 *   Known limit (documented in the proposal): the hex value is briefly visible to same-user `ps`.
 * - Linux: secret-tool (libsecret). The value goes on stdin with no trailing newline, never in argv.
 * - Tests: a directory of 0600 files, only reachable in a test build (see store.ts).
 * There is no plaintext fallback: without a keychain, use LINEAR_API_KEY.
 */
export const SERVICE = "dev.trackside.lin";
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

const SECURITY = "/usr/bin/security";

export const macKeychain: SecretBackend = {
  name: "macOS keychain",
  get(account) {
    checkName(account);
    const r = spawnSync(SECURITY, ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], { encoding: "utf8" });
    if (r.error) throw unavailable("cannot run /usr/bin/security");
    if (r.status !== 0) return null;
    return decode(r.stdout.replace(/\n$/, ""));
  },
  set(account, secret) {
    checkName(account);
    const hex = Buffer.from(encode(secret), "utf8").toString("hex");
    const args = ["add-generic-password", "-U", "-s", SERVICE, "-a", account, "-X", hex];
    const r = spawnSync(SECURITY, args, { encoding: "utf8" });
    if (r.status !== 0) throw new LinError("persist_failed", EXIT.auth, "could not write to the macOS keychain");
  },
  delete(account) {
    checkName(account);
    const r = spawnSync(SECURITY, ["delete-generic-password", "-s", SERVICE, "-a", account], { encoding: "utf8" });
    return r.status === 0;
  },
};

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
