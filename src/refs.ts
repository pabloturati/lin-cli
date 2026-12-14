import { EXIT, LinError } from "./errors.ts";

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]{0,6}-\d+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const URL_REF = /linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]{0,6}-\d+)/;

/** Accepts ENG-123 (any case), a UUID, or an issue URL; returns what `issue(id:)` takes. */
export function issueRef(raw: string): string {
  const s = raw.trim();
  if (IDENTIFIER.test(s)) return s.toUpperCase();
  if (UUID.test(s)) return s.toLowerCase();
  const m = s.match(URL_REF);
  if (m) return m[1]!.toUpperCase();
  throw new LinError("invalid_ref", EXIT.usage, `not an issue reference: ${raw}`, "use ENG-123, a UUID or an issue URL");
}

/** Linear priority: names or 0-4. */
export function priority(raw: string): number {
  const names: Record<string, number> = { none: 0, urgent: 1, high: 2, medium: 3, normal: 3, low: 4 };
  const v = raw.toLowerCase();
  if (v in names) return names[v]!;
  const n = Number(v);
  if (Number.isInteger(n) && n >= 0 && n <= 4) return n;
  throw new LinError("usage", EXIT.usage, `unknown priority: ${raw}`, "use urgent, high, medium, low, none or 0-4");
}
