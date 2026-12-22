import { readFileSync } from "node:fs";
import { usage } from "./errors.ts";

/** Every stdin read in lin goes through here (flags given as `-`, auth, hooks). */

/** Reads all of stdin. With `limit`, keeps at most that many bytes but still drains the rest (no EPIPE for the writer). */
export async function readStdin(limit = Infinity): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (size < limit) chunks.push(buf.subarray(0, Math.min(buf.length, limit - size)));
    size += buf.length;
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const stdinIsTTY = () => Boolean(process.stdin.isTTY);

/** A terminal on stdin means nothing was piped: waiting would hang an agent forever. */
export function requirePipe(flag: string, isTTY = stdinIsTTY()) {
  if (isTTY) throw usage(`${flag} - reads stdin, but nothing is piped in`, `pipe the text, e.g. echo "..." | lin ... ${flag} -`);
}

/**
 * Text piped in for `--flag -`: one trailing newline (from echo or a heredoc) is dropped, and empty or
 * blank input is exit 2, so an empty pipe can never erase a description.
 */
export function pipedText(flag: string, raw: string): string {
  const text = raw.replace(/\r?\n$/, "");
  if (!text.trim()) throw usage(`${flag} -: stdin is empty`, "pipe the text in; lin never sends empty text from stdin");
  return text;
}

/** `--flag -` end to end: refuses a terminal, reads, checks. */
export async function readPiped(flag: string): Promise<string> {
  requirePipe(flag);
  return pipedText(flag, await readStdin());
}

/** Bytes of stdin, undecoded: `--body-file -` must tell valid UTF-8 from anything else. */
async function readStdinBytes(): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/** Strict UTF-8: a file that is not text is exit 2, never sent with replacement characters in it. */
function utf8(label: string, bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw usage(`${label}: the content is not valid UTF-8`, "lin sends text only; convert the file to UTF-8");
  }
}

/**
 * `--body-file PATH` and `--description-file PATH`. `PATH` `-` is stdin, with the same rules as `--flag -`: a
 * terminal is exit 2 (no hang), one trailing newline is dropped, empty or blank text is exit 2. A missing,
 * unreadable or directory path is exit 2 and names the path; the message never holds the file's content.
 * Whatever is read must be valid UTF-8.
 */
export async function readTextFile(flag: string, path: string): Promise<string> {
  if (!path.trim()) throw usage(`${flag} is empty`, `pass a path, or - for stdin`);
  if (path === "-") {
    requirePipe(flag);
    return pipedText(`${flag}`, utf8(`${flag} -`, await readStdinBytes()));
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (e) {
    const code = (e as { code?: string }).code;
    const why =
      code === "ENOENT" ? "no such file" : code === "EISDIR" ? "it is a directory" : code === "EACCES" || code === "EPERM" ? "permission denied" : "it cannot be read";
    throw usage(`${flag} ${path}: ${why}`, "pass the path of a readable text file, or - for stdin");
  }
  const text = utf8(`${flag} ${path}`, bytes).replace(/\r?\n$/, "");
  if (!text.trim()) throw usage(`${flag} ${path}: the file is empty`, "lin never sends empty text from a file");
  return text;
}
