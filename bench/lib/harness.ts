/**
 * Shared plumbing for the bench scripts that go beyond compare-mcp.ts (bench/experiments.ts, bench/charts.ts):
 * running `lin` with a trace, an MCP session, token counts, percentiles, the write guard and the anonymiser.
 *
 * The Linear key is read from the environment, sent only to Linear (api.linear.app through lin,
 * mcp.linear.app through MCP), and scrubbed from everything this module returns or writes.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "..", "..");
export const LIN = process.env.LIN_BIN || join(ROOT, "bin", "lin");
export const MCP_URL = "https://mcp.linear.app/mcp";
export const MCP_READONLY_URL = "https://mcp.linear.app/mcp/readonly";
/** Claude Code shows MCP tools to the model as mcp__<server>__<tool>. */
export const TOOL_PREFIX = "mcp__linear__";

/** The only issue any bench write may touch. */
export const WRITE_ISSUE = "MYP-13";
export const TEAM = "MYP";

export const KEY = process.env.LINEAR_API_KEY ?? "";

export function scrub(s: string): string {
  let out = s;
  if (KEY) out = out.split(KEY).join("<redacted>");
  return out.replace(/lin_api_[A-Za-z0-9]{8,}/g, "<redacted>").replace(/lin_oauth_[A-Za-z0-9]{8,}/g, "<redacted>");
}

export function fail(msg: string): never {
  process.stderr.write(`bench: ${scrub(msg)}\n`);
  process.exit(1);
}

export const log = (msg: string) => process.stderr.write(scrub(msg) + "\n");
export const bytes = (s: string) => Buffer.byteLength(s, "utf8");
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

// ---------- API budget and pacing ----------

/** Counts everything sent to Linear, so a run can report (and cap) its footprint. */
export const budget = { linInvocations: 0, linGraphqlRequests: 0, mcpToolCalls: 0, mcpSessions: 0, mcpListTools: 0 };
export const MAX_REQUESTS = Number(process.env.BENCH_MAX_REQUESTS ?? 450);
const PACE_MS = Number(process.env.BENCH_PACE_MS ?? 150);

function spent() {
  return budget.linGraphqlRequests + budget.mcpToolCalls + budget.mcpSessions * 2 + budget.mcpListTools;
}

/** A short pause before every call to Linear, and a hard stop past the request cap. */
async function pace() {
  if (spent() >= MAX_REQUESTS) fail(`request cap reached (${MAX_REQUESTS}); stopping to stay gentle with the API`);
  await sleep(PACE_MS);
}

// ---------- lin ----------

export interface LinTrace {
  requests: number;
  complexity: number;
  network_ms: number;
  startup_ms: number;
  wall_ms: number;
  bytes_received: number;
  bytes_sent: number;
  stdout_bytes: number;
  cache_hits: number;
  cache_misses: number;
  retries: number;
  rate_limited: number;
  error_code: string | null;
}

export interface LinRun {
  argv: string[];
  exit: number;
  stdout: string;
  stderr: string;
  wallMs: number;
  trace: LinTrace | null;
}

const traceDir = mkdtempSync(join(tmpdir(), "lin-bench-"));
let traceSeq = 0;
/** One persistent cache dir for "warm" runs, so the user's own ~/.cache/lin is never read or changed. */
export const WARM_CACHE = mkdtempSync(join(tmpdir(), "lin-bench-cache-"));

export interface LinOpts {
  /** A cache dir; "cold" makes a fresh empty one for this call. Default: the shared warm dir. */
  cache?: string | "cold";
  /** Replaces the API key (for the invalid-credential probe). */
  key?: string;
  /** No network expected (--help, --version): skip pacing. */
  offline?: boolean;
}

export async function runLin(argv: string[], o: LinOpts = {}): Promise<LinRun> {
  if (!o.offline) await pace();
  const traceFile = join(traceDir, `${++traceSeq}.ndjson`);
  let cacheDir = o.cache ?? WARM_CACHE;
  let cold: string | undefined;
  if (cacheDir === "cold") cacheDir = cold = mkdtempSync(join(tmpdir(), "lin-bench-cold-"));
  const started = performance.now();
  const p = Bun.spawn([LIN, ...argv], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: process.env.HOME ?? ROOT,
      LINEAR_API_KEY: o.key ?? KEY,
      LIN_TRACE_FILE: traceFile,
      LIN_CACHE_DIR: cacheDir,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const exit = await p.exited;
  const wallMs = performance.now() - started;
  let trace: LinTrace | null = null;
  if (existsSync(traceFile)) {
    const line = readFileSync(traceFile, "utf8").trim().split("\n").pop();
    if (line) trace = JSON.parse(line) as LinTrace;
    rmSync(traceFile);
  }
  if (cold) rmSync(cold, { recursive: true, force: true });
  budget.linInvocations++;
  budget.linGraphqlRequests += Number(trace?.requests ?? 0);
  return { argv, exit, stdout: scrub(stdout), stderr: scrub(stderr), wallMs, trace };
}

/** The command line as an agent would type it into a shell tool. */
export function commandLine(argv: string[]): string {
  const q = (a: string) => (/^[A-Za-z0-9_./:=@,-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
  return ["lin", ...argv].map(q).join(" ");
}

// ---------- MCP ----------

export interface McpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export interface McpRun {
  tool: string;
  args: Record<string, unknown>;
  isError: boolean;
  /** What the agent reads: the text blocks, joined. */
  text: string;
  wallMs: number;
  /** A protocol-level failure (thrown), as opposed to a tool result with isError. */
  thrown?: string;
}

export class Mcp {
  private constructor(
    private client: Client,
    readonly tools: McpTool[],
    readonly instructions: string,
    readonly server: unknown,
    readonly connectMs: number,
    readonly listMs: number,
  ) {}

  static async connect(url = MCP_URL, key = KEY, listTools = true): Promise<Mcp> {
    await pace();
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    });
    const client = new Client({ name: "lin-bench", version: "0.2.0" });
    const t0 = performance.now();
    budget.mcpSessions++;
    await client.connect(transport);
    const connectMs = performance.now() - t0;
    const tools: McpTool[] = [];
    let listMs = 0;
    if (listTools) {
      const t1 = performance.now();
      let cursor: string | undefined;
      let pages = 0;
      do {
        budget.mcpListTools++;
        const r = await client.listTools(cursor ? { cursor } : {});
        tools.push(...(r.tools as McpTool[]));
        cursor = r.nextCursor;
        pages++;
      } while (cursor && pages < 20);
      listMs = performance.now() - t1;
    }
    return new Mcp(client, tools, client.getInstructions() ?? "", client.getServerVersion(), connectMs, listMs);
  }

  async call(tool: string, args: Record<string, unknown>): Promise<McpRun> {
    await pace();
    budget.mcpToolCalls++;
    const t0 = performance.now();
    try {
      const r = await this.client.callTool({ name: tool, arguments: args });
      const wallMs = performance.now() - t0;
      const blocks = (r.content ?? []) as { type: string; text?: string }[];
      const text = blocks.map((b) => (b.type === "text" ? (b.text ?? "") : `[${b.type} block]`)).join("\n");
      return { tool, args, isError: Boolean(r.isError), text: scrub(text), wallMs };
    } catch (e) {
      return { tool, args, isError: true, text: "", wallMs: performance.now() - t0, thrown: scrub(String((e as Error).message ?? e)) };
    }
  }

  async close() {
    await this.client.close().catch(() => {});
  }
}

/** What a tool call costs the agent to write: the tool name plus its arguments JSON. */
export const mcpRequestText = (tool: string, args: Record<string, unknown>) => `${TOOL_PREFIX}${tool} ${JSON.stringify(args)}`;

// ---------- write guard ----------

const MCP_READ_TOOLS = new Set(["list_issues", "get_issue", "list_comments", "list_issue_statuses", "list_teams", "list_users"]);

/**
 * Bench writes may touch WRITE_ISSUE only: its state, assignee, priority, labels, due date and comments.
 * Comment deletes are allowed only for ids this run created (`ownComments`).
 */
export function assertSafeLin(argv: string[]) {
  const [a, b, ref] = argv;
  if (a === "issue" && (b === "update" || b === "comment" || b === "start" || b === "create")) {
    if (b === "create" || ref !== WRITE_ISSUE || argv.slice(3).some((x) => /^MYP-\d+$/.test(x) && x !== WRITE_ISSUE)) {
      fail(`refusing lin write outside ${WRITE_ISSUE}: ${commandLine(argv)}`);
    }
    const allowed = new Set(["--state", "--assignee", "--priority", "--add-label", "--remove-label", "--due", "--body", "--json", "--dry-run"]);
    for (const x of argv.slice(3)) if (x.startsWith("--") && !allowed.has(x)) fail(`refusing lin write flag ${x}`);
  }
  if (a === "api" && argv.includes("--allow-mutation")) fail("refusing lin api mutations");
  if (a === "agent") fail("refusing lin agent commands");
}

export function assertSafeMcp(tool: string, args: Record<string, unknown>, ownComments: Set<string>) {
  if (MCP_READ_TOOLS.has(tool)) return;
  if (tool === "save_issue") {
    const allowed = new Set(["id", "state", "assignee", "priority", "addLabels", "removeLabels", "dueDate"]);
    const ok = args.id === WRITE_ISSUE && Object.keys(args).every((k) => allowed.has(k)) && Object.keys(args).length >= 2;
    if (!ok) fail(`refusing MCP write: ${tool} ${JSON.stringify(args)}`);
    return;
  }
  if (tool === "save_comment") {
    const ok = args.issueId === WRITE_ISSUE && Object.keys(args).sort().join(",") === "body,issueId";
    if (!ok) fail(`refusing MCP write: ${tool} ${JSON.stringify(args)}`);
    return;
  }
  if (tool === "delete_comment") {
    if (typeof args.id !== "string" || !ownComments.has(args.id)) fail(`refusing to delete a comment this run did not create: ${JSON.stringify(args)}`);
    return;
  }
  fail(`refusing MCP tool outside the allowed set: ${tool}`);
}

// ---------- tokens ----------

export interface TokenCounts {
  /** UTF-8 bytes / 4, rounded up: the method of the original runs. */
  approx: number;
  /** OpenAI o200k_base (gpt-tokenizer), when TOKENIZER_DIR is set. A cross-check, not Claude's tokenizer. */
  o200k?: number;
  /** Anthropic's legacy (pre-Claude 3) tokenizer, @anthropic-ai/tokenizer, when TOKENIZER_DIR is set. */
  claudeLegacy?: number;
}

let o200k: ((s: string) => number) | undefined;
let claudeLegacy: ((s: string) => number) | undefined;

/** Loads the offline tokenizers from TOKENIZER_DIR (an npm prefix outside the repo). Optional. */
export async function loadTokenizers(): Promise<string[]> {
  const dir = process.env.TOKENIZER_DIR;
  if (!dir) return [];
  const loaded: string[] = [];
  try {
    const g = (await import(join(dir, "node_modules/gpt-tokenizer/esm/encoding/o200k_base.js"))) as { countTokens: (s: string) => number };
    o200k = (s) => (s ? g.countTokens(s) : 0);
    loaded.push("o200k_base (gpt-tokenizer)");
  } catch (e) {
    log(`o200k tokenizer not loaded: ${(e as Error).message}`);
  }
  try {
    const m = (await import(join(dir, "node_modules/@anthropic-ai/tokenizer/dist/cjs/index.js"))) as {
      countTokens?: (s: string) => number;
      default?: { countTokens: (s: string) => number };
    };
    const f = m.countTokens ?? m.default?.countTokens;
    if (f) {
      claudeLegacy = (s) => (s ? f(s) : 0);
      loaded.push("@anthropic-ai/tokenizer (legacy Claude)");
    }
  } catch (e) {
    log(`legacy Claude tokenizer not loaded: ${(e as Error).message}`);
  }
  return loaded;
}

export function tok(s: string): TokenCounts {
  const t: TokenCounts = { approx: Math.ceil(bytes(s) / 4) };
  if (o200k) t.o200k = o200k(s);
  if (claudeLegacy) t.claudeLegacy = claudeLegacy(s);
  return t;
}

/** Sums token counts of several texts (each is a separate tool result in the agent's context). */
export function tokSum(texts: string[]): TokenCounts {
  const out: TokenCounts = { approx: 0 };
  for (const s of texts) {
    const t = tok(s);
    out.approx += t.approx;
    if (t.o200k !== undefined) out.o200k = (out.o200k ?? 0) + t.o200k;
    if (t.claudeLegacy !== undefined) out.claudeLegacy = (out.claudeLegacy ?? 0) + t.claudeLegacy;
  }
  return out;
}

// ---------- stats ----------

/** Nearest-rank percentile (p in 0..100). With n=20, p95 is the 19th value. */
export function percentile(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * s.length));
  return s[rank - 1]!;
}

export function summary(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  return {
    n: xs.length,
    min: round(s[0] ?? NaN),
    p50: round(percentile(xs, 50)),
    p90: round(percentile(xs, 90)),
    p95: round(percentile(xs, 95)),
    max: round(s[s.length - 1] ?? NaN),
    mean: round(mean),
  };
}

// ---------- anonymiser ----------

interface Sensitive {
  /** Replaced in this order (longest first). */
  pairs: [string, string][];
  /** Strings that must never appear in anything written (checked case-insensitively). */
  forbidden: string[];
}

const letters = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `${String.fromCharCode(65 + Math.floor(i / 26) - 1)}${String.fromCharCode(65 + (i % 26))}`);
const jsonEsc = (s: string) => JSON.stringify(s).slice(1, -1);

/**
 * Replaces the workspace's private strings (workspace name and slug, issue titles, descriptions, comment
 * bodies, branch names, people's names and emails, project names, attachment titles and URLs) with
 * neutral placeholders, in raw, JSON-escaped and line-by-line form. Sizes are always measured before this
 * runs; stored samples are anonymised and can differ in length from what was measured.
 */
export class Anonymiser {
  private constructor(private s: Sensitive) {}

  static async build(): Promise<Anonymiser> {
    const q = `{
      organization { name urlKey }
      users(includeDisabled: true) { nodes { name displayName email } }
      teams { nodes { name key } }
      projects(first: 100) { nodes { name slugId } }
      issues(first: 50, includeArchived: true) { nodes {
        identifier number title description branchName
        attachments(first: 20) { nodes { title subtitle url } }
        comments(first: 50) { nodes { body } }
      } }
    }`;
    const r = await runLin(["api", q]);
    if (r.exit !== 0) fail(`anonymiser query failed (exit ${r.exit}): ${r.stderr.slice(0, 300)}`);
    const parsed = JSON.parse(r.stdout) as { data?: unknown } & Record<string, unknown>;
    const d = (parsed.data ?? parsed) as {
      organization: { name: string; urlKey: string };
      users: { nodes: { name: string; displayName: string; email: string }[] };
      teams: { nodes: { name: string; key: string }[] };
      projects: { nodes: { name: string; slugId: string }[] };
      issues: {
        nodes: {
          identifier: string;
          number: number;
          title: string;
          description: string | null;
          branchName: string;
          attachments: { nodes: { title: string; subtitle: string | null; url: string }[] };
          comments: { nodes: { body: string }[] };
        }[];
      };
    };
    const pairs: [string, string][] = [];
    const forbidden: string[] = [];
    const add = (from: string | null | undefined, to: string, forbid = true) => {
      if (!from || from.length < 3 || from === to) return;
      pairs.push([from, to]);
      const esc = jsonEsc(from);
      if (esc !== from) pairs.push([esc, jsonEsc(to)]);
      if (forbid && from.length >= 6) forbidden.push(from);
    };
    const addLines = (text: string | null | undefined, to: string) => {
      if (!text) return;
      add(text, to);
      for (const line of text.split("\n")) {
        const t = line.trim();
        // Whole lines only, and long ones: a short line ("Done", "Plan") would also match field names and states.
        if (t.length >= 12) add(t, "[text]", t.length >= 16);
      }
    };

    const org = d.organization;
    // Linear URLs: workspace slug and the title slug after the identifier.
    pairs.push([`linear.app/${org.urlKey}/`, "linear.app/example-workspace/"]);
    forbidden.push(`linear.app/${org.urlKey}/`);
    add(org.name, "Example Workspace");
    for (const t of d.teams.nodes) add(t.name, `Team ${t.key}`);
    d.users.nodes.forEach((u, i) => {
      // Linear's own app user ("Linear") is not a person, and replacing its name would rewrite every mention of Linear.
      if (u.email?.endsWith(".linear.app") || u.name === "Linear") return;
      const isPablo = /pablo/i.test(`${u.name} ${u.displayName}`);
      add(u.email, isPablo ? "pablo@example.com" : `user${i}@example.com`);
      add(u.name, isPablo ? "Pablo" : `User ${letters(i)}`);
      add(u.displayName, isPablo ? "pablo" : `user.${letters(i).toLowerCase()}`);
      if (u.email) forbidden.push(u.email);
    });
    d.projects.nodes.forEach((p, i) => add(p.name, `Project ${i + 1}`));
    const issues = [...d.issues.nodes].sort((a, b) => a.number - b.number);
    issues.forEach((iss, i) => {
      const label = `Issue ${letters(i)}`;
      add(iss.title, label);
      add(iss.branchName, `pablo/${iss.identifier.toLowerCase()}-${label.toLowerCase().replace(" ", "-")}`);
      addLines(iss.description, `Description of ${label}.`);
      for (const a of iss.attachments.nodes) {
        add(a.url, "https://example.com/attachment");
        add(a.title, "Attachment title");
        add(a.subtitle, "Attachment subtitle");
      }
      for (const c of iss.comments.nodes) addLines(c.body, "Comment text.");
    });
    // The branch prefix (a git handle) also appears in branch names of issues created later.
    const prefix = issues.map((i) => i.branchName.split("/")[0]).find(Boolean);
    if (prefix && prefix !== "pablo") pairs.push([`${prefix}/`, "pablo/"]);
    pairs.sort((a, b) => b[0].length - a[0].length);
    return new Anonymiser({ pairs, forbidden: [...new Set(forbidden)] });
  }

  apply(text: string): string {
    let out = scrub(text);
    for (const [from, to] of this.s.pairs) if (out.includes(from)) out = out.split(from).join(to);
    // Title slugs in issue URLs.
    out = out.replace(/(linear\.app\/example-workspace\/issue\/[A-Z][A-Z0-9]*-\d+)\/[^\s"')\]\\]+/g, "$1/issue-title");
    return out;
  }

  /** Deep-anonymises every string in a JSON-able value. */
  deep<T>(v: T): T {
    return JSON.parse(this.apply(JSON.stringify(v))) as T;
  }

  /** Returns the forbidden strings found in `text` (case-insensitive). Empty = clean. */
  leaks(text: string): string[] {
    const low = text.toLowerCase();
    const found = this.s.forbidden.filter((f) => low.includes(f.toLowerCase()));
    if (KEY && text.includes(KEY)) found.push("<the API key>");
    return found;
  }

  get counts() {
    return { replacements: this.s.pairs.length, forbidden: this.s.forbidden.length };
  }
}
