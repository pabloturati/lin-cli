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
