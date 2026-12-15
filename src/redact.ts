/**
 * Redaction by value (proposal §5.4): every token, key, authorization code and PKCE verifier the process
 * touches is registered here, and anything printed to stderr, debug lines or the trace passes through
 * redact() first. Patterns are a second line of defence for values we never saw.
 */
const secrets = new Set<string>();

export function addSecret(value: string | undefined | null): void {
  if (value && value.length >= 8) secrets.add(value);
}

const PATTERNS = [/lin_(?:api|oauth)_[A-Za-z0-9]{8,}/g];

export function redact(text: string): string {
  let out = text;
  for (const s of secrets) if (out.includes(s)) out = out.split(s).join("[redacted]");
  for (const p of PATTERNS) out = out.replace(p, "[redacted]");
  return out;
}

/** --debug lines go to stderr, redacted. Set once per run by makeContext. */
export const debugState = { on: false };

export function debugLine(text: string): void {
  if (debugState.on) process.stderr.write(redact(`debug: ${text}`) + "\n");
}
