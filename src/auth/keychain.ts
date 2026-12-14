import { spawnSync } from "node:child_process";
import { EXIT, LinError } from "../errors.ts";

/**
 * macOS keychain through /usr/bin/security. The secret is passed as hex (-X), so no quoting can break it.
 * Known limit (documented in the proposal): the hex value is briefly visible to same-user `ps`.
 */
const SECURITY = "/usr/bin/security";
export const SERVICE = "dev.trackside.lin";
const NAME = /^[A-Za-z0-9._:-]{1,128}$/;

function check(account: string) {
  if (!NAME.test(account)) throw new LinError("usage", EXIT.usage, `invalid profile name: ${account}`);
  if (process.platform !== "darwin") {
    throw new LinError(
      "keychain_unavailable",
      EXIT.auth,
      "keychain storage is only implemented on macOS in this proof of concept",
      "set LINEAR_API_KEY instead",
    );
  }
}

export function keychainGet(account: string): string | null {
  if (process.platform !== "darwin") return null;
  check(account);
  const r = spawnSync(SECURITY, ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], { encoding: "utf8" });
  if (r.status !== 0) return null;
  return decode(r.stdout.replace(/\n$/, ""));
}

export function keychainSet(account: string, secret: string): void {
  check(account);
  const hex = Buffer.from(encode(secret), "utf8").toString("hex");
  const r = spawnSync(SECURITY, ["add-generic-password", "-U", "-s", SERVICE, "-a", account, "-X", hex], {
    encoding: "utf8",
  });
  if (r.status !== 0) throw new LinError("persist_failed", EXIT.auth, "could not write to the macOS keychain");
}

export function keychainDelete(account: string): boolean {
  check(account);
  const r = spawnSync(SECURITY, ["delete-generic-password", "-s", SERVICE, "-a", account], { encoding: "utf8" });
  return r.status === 0;
}

/**
 * `security -w` prints non-ASCII values as hex, so the stored value is always ASCII:
 * "v1:" + hex(utf8(secret)). Reading is then unambiguous.
 */
const PREFIX = "v1:";
const encode = (secret: string) => PREFIX + Buffer.from(secret, "utf8").toString("hex");
function decode(stored: string): string | null {
  if (!stored.startsWith(PREFIX)) return null;
  const v = Buffer.from(stored.slice(PREFIX.length), "hex").toString("utf8");
  return v.length ? v : null;
}
