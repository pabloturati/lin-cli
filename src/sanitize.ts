/**
 * Terminal safety for everything lin prints (security review v1, M2). Issue titles, descriptions, comments,
 * names and server error messages are written by other people; an escape sequence in them could set the
 * clipboard (OSC 52), hide or rewrite lines (CSI), or disguise a link (OSC 8).
 *
 * - Text: every C0 control except tab and newline, DEL and every C1 control is removed. Each escape sequence
 *   starts with ESC or a C1 introducer, so what is left of one is inert, visible text.
 * - JSON: JSON.stringify already escapes C0; DEL and C1 are escaped as \u00XX, so the value is unchanged.
 */
const TEXT_CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
const JSON_CONTROLS = /[\u007f-\u009f]/g;

export const stripControls = (s: string): string => s.replace(TEXT_CONTROLS, "");

/** Credential shapes live in one place, redact.ts (SECRET_PATTERNS); re-exported for existing callers. */
export { scrubSecrets } from "./redact.ts";

export const escapeJsonControls = (json: string): string =>
  json.replace(JSON_CONTROLS, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
