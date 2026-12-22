// Fixture lint: real-looking personal data, secrets or private hosts must not be committed into test fixtures,
// docs, prompts or the skill text. Use synthetic values: user@example.com, the `acme` workspace, 127.0.0.1, …
//
// Usage: bun scripts/lint-fixtures.ts [root]
//   root defaults to the repo root. Exit 0 when clean (prints `ok: N files`), exit 1 otherwise with one line per
//   finding on stdout:  file:line: rule: excerpt
//
// There is no per-line escape hatch. Fix the sample instead (or build the string at runtime, as the lint's own test does).
//
// Rules: email, workspace-url, token, hostname.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Rule = "email" | "workspace-url" | "token" | "hostname";
export interface Finding {
  file: string;
  line: number;
  rule: Rule;
  excerpt: string;
}

// ---- What is scanned (relative to the root) ----
const SCAN_DIRS = ["test", "skills"]; // every text file below these
const SCAN_FILES = [
  "src/install/content.ts",
  "README.md",
  "docs/USAGE.md",
  "docs/CONTRACT.md",
  "docs/MIGRATING-TO-CONTRACT-2.md", // may not exist yet: missing files are skipped silently
  "bench/tasks.ts",
];
const SKIP_DIRS = new Set(["__snapshots__", "node_modules", ".git"]);

// ---- email ----
// Allowed domains: the reserved example domains (RFC 2606/6761) and GitHub's no-reply address form.
const EMAIL_OK_DOMAINS = ["example.com", "example.org", "example.net", "users.noreply.github.com"]; // each also as a parent of a subdomain
const EMAIL_OK_TLDS = ["example", "invalid"]; // `*.example`, `*.invalid`
// File names like `icon@2x.png` look like an address. These extensions are never a real mail TLD we care about.
const EMAIL_FILE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp"]);
// A dotted domain whose last label is alphabetic (so `foo@1.2.3`, `user@host`, `@types/node`, `@v4` do not match).
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,})(?![A-Za-z0-9-])/g;

// ---- workspace-url ----
// `linear.app/<slug>/…` where `linear.app` is the whole host (api.linear.app/graphql is a host, not a workspace).
const WORKSPACE_RE = /(?<![A-Za-z0-9_.-])linear\.app\/([A-Za-z0-9_-]+)\//g;
// Placeholder workspaces for tests and docs.
const WORKSPACE_PLACEHOLDERS = new Set([
  "test", // the mock server's workspace in the tests
  "acme", // the example workspace in docs and tests
  "your-workspace", // a "fill this in" slot in docs
  "example", // generic placeholder
  "team", // generic placeholder
]);
// Linear's own site sections (not a workspace). `oauth` and `settings` are the endpoints/pages `lin auth` points at;
// the others are Linear's public marketing/docs sections.
const LINEAR_SITE_PATHS = new Set(["oauth", "settings", "docs", "developers", "changelog", "integrations", "method", "terms", "privacy", "api"]);

// ---- token ----
// `lin_api_` / `lin_oauth_` + 20 or more alphanumerics; GitHub tokens; `sk-` keys; private key headers.
const TOKEN_RES: { re: RegExp; label: string }[] = [
  { re: /(?<![A-Za-z0-9_-])(lin_(?:api|oauth)_)([A-Za-z0-9]{20,})/g, label: "lin" },
  { re: /(?<![A-Za-z0-9_-])(gh[pousr]_)([A-Za-z0-9]{30,})/g, label: "github" },
  { re: /(?<![A-Za-z0-9_-])(github_pat_)([A-Za-z0-9_]{20,})/g, label: "github" },
  { re: /(?<![A-Za-z0-9_-])(sk-)([A-Za-z0-9_-]{20,})/g, label: "sk" },
];
const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g;
// A token body is an obvious placeholder when it holds a fake word, or is one character repeated.
// Everything else with the right shape is treated as a real-looking secret.
const FAKE_WORDS = /placeholder|example|test|fake|dummy|sample|xxxx/i;
export function isPlaceholderBody(body: string): boolean {
  const flat = body.replace(/[_-]/g, "");
  return FAKE_WORDS.test(body) || /^(.)\1*$/.test(flat);
}

// ---- hostname ----
// The host of every http(s)/ws(s) URL must be one of these (or a subdomain, where noted).
const URL_RE = /\b(?:https?|wss?):\/\/([^\s/?#"'`\\<>)]*)/gi;
const HOST_EXACT = new Set([
  "localhost", // the local mock servers
  "127.0.0.1", // same, by address
  "[::1]", // IPv6 loopback
  "github.com", // the project's repository, releases and issues (README, install script text)
]);
const HOST_SUFFIX = [
  "example.com", // reserved example domains (RFC 2606) and their subdomains
  "example.org",
  "example.net",
  "example", // `*.example`
  "invalid", // `*.invalid`
  "linear.app", // Linear's site, `api.linear.app`, `mcp.linear.app`
];
function hostAllowed(host: string): boolean {
  if (HOST_EXACT.has(host)) return true;
  return HOST_SUFFIX.some((s) => host === s || host.endsWith("." + s));
}

function clip(s: string, n = 80): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "…" : one;
}
/** Shows a token's prefix and four characters, never the whole secret (CI logs are public). */
function maskToken(prefix: string, body: string): string {
  return `${prefix}${body.slice(0, 4)}…(${body.length} chars)`;
}

/** Finds problems in one file's text. Pure: no file access. `file` is only used for the result. */
export function lintText(file: string, text: string): Finding[] {
  const out: Finding[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const add = (rule: Rule, excerpt: string) => out.push({ file, line: i + 1, rule, excerpt });

    for (const m of line.matchAll(EMAIL_RE)) {
      const domain = (m[1] ?? "").toLowerCase();
      const tld = domain.slice(domain.lastIndexOf(".") + 1);
      if (EMAIL_FILE_EXTENSIONS.has(tld) || EMAIL_OK_TLDS.includes(tld)) continue;
      if (EMAIL_OK_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))) continue;
      add("email", clip(m[0]));
    }

    for (const m of line.matchAll(WORKSPACE_RE)) {
      const slug = (m[1] ?? "").toLowerCase();
      if (WORKSPACE_PLACEHOLDERS.has(slug) || LINEAR_SITE_PATHS.has(slug)) continue;
      add("workspace-url", clip(m[0]));
    }

    for (const { re } of TOKEN_RES) {
      for (const m of line.matchAll(re)) {
        const prefix = m[1] ?? "", body = m[2] ?? "";
        if (isPlaceholderBody(body)) continue;
        add("token", maskToken(prefix, body));
      }
    }
    for (const m of line.matchAll(PRIVATE_KEY_RE)) add("token", clip(m[0]));

    for (const m of line.matchAll(URL_RE)) {
      const authority = m[1] ?? "";
      if (authority === "" || authority.startsWith("${") || authority.startsWith("{") || authority.startsWith("$")) continue; // a template
      const hostPart = authority.slice(authority.lastIndexOf("@") + 1); // drop `user:pass@`
      const h = /^(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+)/.exec(hostPart);
      if (!h) continue;
      const rest = hostPart.slice(h[0].length);
      if (/^[A-Za-z0-9-]*[.-]$/.test(h[0]) && /^[${<]/.test(rest)) continue; // `api.${domain}`: a template, not a literal host
      const host = h[0].toLowerCase().replace(/\.+$/, "");
      if (host && !hostAllowed(host)) add("hostname", clip(m[0].slice(0, m[0].length - authority.length) + h[0]));
    }
  });
  return out;
}

function isBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8000).includes(0);
}

function walk(root: string, rel: string, into: string[]): void {
  const abs = join(root, rel);
  let entries;
  try {
    entries = readdirSync(abs, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    const r = rel + "/" + e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(root, r, into);
    } else if (e.isFile()) into.push(r); // symlinks are not followed
  }
}

/** The files the lint reads, relative to `root` with `/` separators, text files only. */
export function scannedFiles(root: string): string[] {
  const all: string[] = [];
  for (const d of SCAN_DIRS) if (existsSync(join(root, d)) && lstatSync(join(root, d)).isDirectory()) walk(root, d, all);
  for (const f of SCAN_FILES) if (existsSync(join(root, f)) && lstatSync(join(root, f)).isFile()) all.push(f);
  return all.filter((f) => !isBinary(readFileSync(join(root, f)))).sort();
}

/** Lints every scanned file under `root`. Empty array = clean. */
export function lintTree(root: string): Finding[] {
  const out: Finding[] = [];
  for (const f of scannedFiles(root)) out.push(...lintText(f, readFileSync(join(root, f), "utf8")));
  return out;
}

export function formatFinding(f: Finding): string {
  return `${f.file}:${f.line}: ${f.rule}: ${f.excerpt}`;
}

if (import.meta.main) {
  const arg = process.argv.slice(2).find((a) => !a.startsWith("-"));
  const root = arg ?? join(import.meta.dir, "..");
  const findings = lintTree(root);
  if (findings.length > 0) {
    for (const f of findings) console.log(formatFinding(f));
    process.exit(1);
  }
  console.log(`ok: ${scannedFiles(root).length} files`);
}
