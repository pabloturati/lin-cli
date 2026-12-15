/**
 * Redaction by value (proposal §5.4): every token, key, authorization code and PKCE verifier the process
 * touches is registered here, and anything printed to stderr, debug lines or the trace passes through
 * redact() first. Patterns are a second line of defence for values we never saw.
 */
const secrets = new Set<string>();

export function addSecret(value: string | undefined | null): void {
  if (value && value.length >= 8) secrets.add(value);
}

/**
 * The one list of secret patterns (proposal §2.5, §5.4): used for stderr, debug lines, the trace,
 * hook.log, and the run comment lin posts to Linear. High-entropy detection is not done: too many
 * false positives in plan text and summaries.
 */
export const SECRET_PATTERNS: [RegExp, string][] = [
  [/lin_(?:api|oauth)_[A-Za-z0-9]{8,}/g, "[redacted]"],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "[redacted]"], // OpenAI, Anthropic (sk-ant-...)
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[redacted]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[redacted]"],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g, "[redacted]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, "[redacted]"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[redacted private key]"],
  [/\b(password|passwd|pwd|secret|token|api[_-]?key)(\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1$2[redacted]"],
];

/** Pattern-only scrubbing: anything shaped like a credential (security review v1 L10, code review v1 M14). */
export function scrubSecrets(text: string): string {
  let out = text;
  for (const [p, to] of SECRET_PATTERNS) out = out.replace(p, to);
  return out;
}

/** Values this process registered with addSecret, then every pattern. */
export function redact(text: string): string {
  let out = text;
  for (const s of secrets) if (out.includes(s)) out = out.split(s).join("[redacted]");
  return scrubSecrets(out);
}

/** --debug lines go to stderr, redacted. Set once per run by makeContext. */
export const debugState = { on: false };

export function debugLine(text: string): void {
  if (debugState.on) process.stderr.write(redact(`debug: ${text}`) + "\n");
}
