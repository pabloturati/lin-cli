import { EXIT, LinError, usage } from "./errors.ts";

/** The one shape of an issue identifier (ENG-123), anchored and unanchored. All modules use these. */
export const ISSUE_IN_TEXT = /[A-Za-z][A-Za-z0-9]{0,6}-\d+/;
const IDENTIFIER = new RegExp(`^${ISSUE_IN_TEXT.source}$`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const URL_REF = new RegExp(`linear\\.app/[^/]+/issue/(${ISSUE_IN_TEXT.source})`);

/** Accepts ENG-123 (any case), a UUID, or an issue URL; returns what `issue(id:)` takes. */
export function issueRef(raw: string): string {
  const s = raw.trim();
  if (IDENTIFIER.test(s)) return s.toUpperCase();
  if (UUID.test(s)) return s.toLowerCase();
  const m = s.match(URL_REF);
  if (m) return m[1]!.toUpperCase();
  throw new LinError(
    "invalid_ref",
    EXIT.usage,
    `not an issue reference: ${raw}`,
    "use ENG-123, a UUID, an issue URL, @branch or @branch:<name>",
  );
}

export const isUuid = (s: string) => UUID.test(s);
export const isIdentifier = (s: string) => IDENTIFIER.test(s);

/** The team key in an identifier: ENG-123 → ENG; undefined for a UUID. */
export const teamKeyOf = (ref: string) => (/^[A-Z][A-Z0-9]*-\d+$/.test(ref) ? ref.split("-")[0]! : undefined);

/** Linear priority: names or 0-4. */
export function priority(raw: string): number {
  const names: Record<string, number> = { none: 0, urgent: 1, high: 2, medium: 3, normal: 3, low: 4 };
  const v = raw.trim().toLowerCase();
  if (v in names) return names[v]!;
  const n = Number(v);
  if (v !== "" && Number.isInteger(n) && n >= 0 && n <= 4) return n;
  throw new LinError("usage", EXIT.usage, `unknown priority: ${raw}`, "use urgent, high, medium, low, none or 0-4");
}

/** `--priority urgent,high` or `1,2`: a list for the `in` filter. */
export function priorities(raw: string): number[] {
  const list = raw.split(",").map((p) => p.trim()).filter(Boolean);
  if (!list.length) throw usage("--priority is empty", "use urgent, high, medium, low, none or 0-4, comma-separated");
  return [...new Set(list.map(priority))];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RELATIVE = /^([+-]?)(\d{1,4})([hdw])$/i;

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * A calendar date for due dates: YYYY-MM-DD, today, tomorrow, or an offset from today like 7d, 2w, -3d.
 * Offsets become a date here (local time), so nothing depends on Linear's duration parsing.
 */
export function calendarDate(raw: string, flag: string): string {
  const v = raw.trim().toLowerCase();
  // Round-trip: Date.parse rolls 2026-02-30 over to March, so check the date is the one written.
  if (ISO_DATE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v) return v;
  const d = new Date();
  if (v === "today") return localDate(d);
  if (v === "tomorrow") return localDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
  const m = v.match(RELATIVE);
  if (m && m[3] !== "h") {
    const n = Number(m[2]) * (m[3] === "w" ? 7 : 1) * (m[1] === "-" ? -1 : 1);
    return localDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
  }
  throw usage(`${flag}: not a date: ${raw}`, "use YYYY-MM-DD, today, tomorrow, or an offset like 7d, 2w or -3d");
}

/** `--updated-since 7d` → `-P7D` (Linear's relative duration, verified live); ISO dates and timestamps pass through. */
export function since(raw: string, flag: string): string {
  const v = raw.trim();
  const m = v.match(RELATIVE);
  if (m && m[1] !== "+") {
    const unit = m[3]!.toUpperCase();
    return unit === "H" ? `-PT${m[2]}H` : `-P${m[2]}${unit}`;
  }
  if (/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v) && !Number.isNaN(Date.parse(v))) return v;
  throw usage(`${flag}: not a time: ${raw}`, "use 24h, 7d, 2w, YYYY-MM-DD or an ISO timestamp");
}
