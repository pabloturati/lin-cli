/**
 * Follow-up measurements to compare-mcp.ts: the `lin` CLI against Linear's official MCP server
 * (https://mcp.linear.app/mcp). No model in the loop; it records what an agent would read and write.
 *
 *   TOKENIZER_DIR=/path/to/npm-prefix npx bun bench/experiments.ts [--only anatomy,spectrum,...] [--out bench/results]
 *
 * Experiments (all on by default):
 *   anatomy   per-tool size of MCP's 66 definitions, the read-only endpoint, and lin's own docs (primer, skill, --help)
 *   spectrum  each read task in every output mode: lin, lin --json, lin --json --fields, MCP default, MCP fields
 *   scaling   list 1/2/5/10/all issues per mode, and the per-issue cost
 *   errors    what an agent sees for the same mistakes (bad state, missing issue, bad key, ...)
 *   session   a scripted 20-step issue workflow, run once per arm (writes on MYP-13 only, undone by the script)
 *   latency   repeated reads: p50/p95, lin warm vs cold cache, MCP session start
 *
 * Writes touch MYP-13 only (bench/lib/harness.ts assertSafe*); the comments this run posts are deleted
 * again, and MYP-13 is put back to its starting state and checked at the end. Everything written is
 * anonymised (workspace, titles, descriptions, comments, people) and checked for leaks and for the key.
 * Tokens: bytes/4, plus offline tokenizers as a cross-check when TOKENIZER_DIR points at an npm prefix
 * with gpt-tokenizer and @anthropic-ai/tokenizer installed. No paid API is used.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  Anonymiser,
  assertSafeLin,
  assertSafeMcp,
  budget,
  bytes,
  commandLine,
  fail,
  KEY,
  LIN,
  loadTokenizers,
  log,
  Mcp,
  MCP_READONLY_URL,
  MCP_URL,
  mcpRequestText,
  ROOT,
  round,
  runLin,
  scrub,
  summary,
  TEAM,
  tok,
  tokSum,
  TOOL_PREFIX,
  WRITE_ISSUE,
  type LinRun,
  type McpRun,
  type McpTool,
  type TokenCounts,
} from "./lib/harness.ts";

const ALL = ["anatomy", "spectrum", "scaling", "errors", "session", "latency"] as const;
type Exp = (typeof ALL)[number];

const { values: opts } = parseArgs({
  args: process.argv.slice(2),
  options: {
    only: { type: "string" },
    out: { type: "string", default: join(ROOT, "bench", "results") },
    "latency-reps": { type: "string", default: "20" },
  },
});
const ONLY = new Set<Exp>((opts.only ? opts.only.split(",") : ALL) as Exp[]);
for (const e of ONLY) if (!ALL.includes(e)) fail(`unknown experiment: ${e}`);
const LAT_REPS = Number(opts["latency-reps"]);
if (!KEY) fail("LINEAR_API_KEY is not set");

/** The fields lin's one-line list prints, in MCP's and lin's vocabularies. */
const MCP_LIST_FIELDS = ["id", "title", "status", "priority", "assignee", "updatedAt"];
const LIN_LIST_FIELDS = "identifier,title,state,priorityLabel,assignee,updatedAt";
/** The fields lin's issue view block prints. */
const MCP_VIEW_FIELDS = ["id", "title", "description", "status", "statusType", "priority", "assignee", "team", "labels", "parentId", "gitBranchName", "url", "createdAt", "updatedAt"];
const LIN_VIEW_FIELDS = "identifier,title,description,state,stateType,priorityLabel,assignee,team,labels,parent,branchName,url,createdAt,updatedAt";

/** The state MYP-13 must be in before and after every writing experiment. The assignee is the key's own user, read at start-up. */
const BASE = { state: "In Progress", assignee: "", labels: [] as string[], dueDate: null as string | null, priorityLabel: "Medium" };

const stamp = new Date().toISOString().replace(/[:.]/g, "-").replace(/-\d{3}Z$/, "Z");
const ownComments = new Set<string>();

// ---------- counting helpers ----------

const linLines = (s: string) => s.split("\n").filter((l) => /^[A-Z][A-Z0-9]*-\d+ /.test(l)).length;
/** The items of a `lin ... --json` list: one document {"items":[...],"pageInfo":{...}} (JSON contract 2). */
const jsonItems = (s: string): unknown[] => {
  try {
    return (JSON.parse(s) as { items?: unknown[] }).items ?? [];
  } catch {
    return [];
  }
};
const jsonLines = (s: string) => jsonItems(s).length;
function mcpIssues(texts: string[]): number {
  return texts.reduce((n, t) => {
    try {
      const j = JSON.parse(t) as { issues?: unknown[] };
      return n + (j.issues?.length ?? 0);
    } catch {
      return n;
    }
  }, 0);
}
function mcpIds(texts: string[]): string[] {
  return texts.flatMap((t) => {
    try {
      return ((JSON.parse(t) as { issues?: { id: string }[] }).issues ?? []).map((i) => i.id);
    } catch {
      return [];
    }
  });
}
/** Identifiers from `lin issue list` text output (one issue per line); the scaling run only passes plain-text output. */
const linIds = (s: string) => s.split("\n").map((l) => /^([A-Z][A-Z0-9]*-\d+) /.exec(l)?.[1] ?? "").filter(Boolean);

// ---------- a "call" in either arm ----------

type LinCall = { kind: "lin"; argv: string[]; cache?: string | "cold" };
type McpCall = { kind: "mcp"; tool: string; args: Record<string, unknown> };
type Call = LinCall | McpCall;

interface CallResult {
  kind: "lin" | "mcp";
  request: string;
  ok: boolean;
  exit?: number;
  isError?: boolean;
  stdout: string;
  stderr?: string;
  wallMs: number;
  trace?: LinRun["trace"];
  thrown?: string;
}

let mcp: Mcp;

async function run(c: Call): Promise<CallResult> {
  if (c.kind === "lin") {
    assertSafeLin(c.argv);
    const r = await runLin(c.argv, c.cache ? { cache: c.cache } : {});
    return { kind: "lin", request: commandLine(c.argv), ok: r.exit === 0, exit: r.exit, stdout: r.stdout, stderr: r.stderr, wallMs: r.wallMs, trace: r.trace };
  }
  assertSafeMcp(c.tool, c.args, ownComments);
  const r: McpRun = await mcp.call(c.tool, c.args);
  return { kind: "mcp", request: mcpRequestText(c.tool, c.args), ok: !r.isError, isError: r.isError, stdout: r.text, wallMs: r.wallMs, thrown: r.thrown };
}

/** Runs a sequence of calls (one agent "step") and sums what the agent reads and writes. */
async function runSeq(calls: Call[]) {
  const rs: CallResult[] = [];
  for (const c of calls) rs.push(await run(c));
  const texts = rs.map((r) => r.stdout);
  const reqs = rs.map((r) => r.request);
  return {
    calls: rs.length,
    ok: rs.every((r) => r.ok),
    reqBytes: reqs.reduce((n, s) => n + bytes(s), 0),
    reqTokens: tokSum(reqs),
    respBytes: texts.reduce((n, s) => n + bytes(s), 0),
    respTokens: tokSum(texts),
    wallMs: round(rs.reduce((n, r) => n + r.wallMs, 0)),
    linRequests: rs.reduce((n, r) => n + Number(r.trace?.requests ?? 0), 0),
    linComplexity: rs.reduce((n, r) => n + Number(r.trace?.complexity ?? 0), 0),
    linBytesReceived: rs.reduce((n, r) => n + Number(r.trace?.bytes_received ?? 0), 0),
    requests: reqs,
    texts,
    results: rs,
  };
}

const lin = (...argv: string[]): LinCall => ({ kind: "lin", argv });
const call = (tool: string, args: Record<string, unknown>): McpCall => ({ kind: "mcp", tool, args });

// ---------- MYP-13 state ----------

/** The API key's own user, as lin's --json prints an assignee. */
async function viewerName(): Promise<string> {
  const r = await runLin(["api", "{ viewer { displayName } }"]);
  if (r.exit !== 0) fail(`can't read the viewer (exit ${r.exit})`);
  const j = JSON.parse(r.stdout) as { data?: { viewer: { displayName: string } }; viewer?: { displayName: string } };
  const v = j.data?.viewer ?? j.viewer;
  if (!v?.displayName) fail("can't read the viewer's display name");
  return v.displayName;
}

async function issueState() {
  const r = await runLin(["issue", "view", WRITE_ISSUE, "--json", "--fields", "state,assignee,labels,dueDate,priorityLabel"]);
  if (r.exit !== 0) fail(`can't read ${WRITE_ISSUE} (exit ${r.exit})`);
  return JSON.parse(r.stdout) as typeof BASE;
}

const sameAsBase = (s: typeof BASE) =>
  s.state === BASE.state && s.assignee === BASE.assignee && s.labels.length === 0 && s.dueDate === null && s.priorityLabel === BASE.priorityLabel;

/** Puts MYP-13 back to BASE with one lin update, and checks it. */
async function restore(where: string) {
  const s = await issueState();
  if (sameAsBase(s)) return s;
  log(`${WRITE_ISSUE} after ${where}: ${JSON.stringify(s)}; restoring`);
  const argv = ["issue", "update", WRITE_ISSUE, "--state", BASE.state, "--assignee", "me", "--priority", "medium", "--due", "none"];
  for (const l of s.labels) argv.push("--remove-label", l);
  assertSafeLin(argv);
  const r = await runLin(argv);
  if (r.exit !== 0) fail(`restore failed (exit ${r.exit}): ${r.stderr.slice(0, 300)}`);
  const after = await issueState();
  if (!sameAsBase(after)) fail(`${WRITE_ISSUE} still differs from its starting state: ${JSON.stringify(after)}`);
  return after;
}

/** Deletes the comments this run posted on MYP-13 (bodies carry the run stamp). */
async function deleteOwnComments(): Promise<number> {
  const r = await mcp.call("list_comments", { issueId: WRITE_ISSUE, limit: 100 });
  const list = (JSON.parse(r.text) as { comments?: { id: string; body: string }[] }).comments ?? [];
  const mine = list.filter((c) => c.body.includes(`bench ${stamp}`));
  for (const c of mine) {
    ownComments.add(c.id);
    assertSafeMcp("delete_comment", { id: c.id }, ownComments);
    const d = await mcp.call("delete_comment", { id: c.id });
    if (d.isError) fail(`could not delete own comment: ${d.text.slice(0, 200)}`);
  }
  return mine.length;
}

// ---------- anatomy ----------

async function anatomy() {
  const asTool = (t: McpTool) => ({ name: TOOL_PREFIX + t.name, description: t.description ?? "", input_schema: t.inputSchema });
  const perTool = mcp.tools.map((t) => {
    const json = JSON.stringify(asTool(t));
    const schema = JSON.stringify(t.inputSchema);
    const props = Object.keys((t.inputSchema.properties as Record<string, unknown>) ?? {}).length;
    return {
      name: t.name,
      readOnly: Boolean(t.annotations?.readOnlyHint),
      destructive: Boolean(t.annotations?.destructiveHint),
      deprecated: /deprecated/i.test(`${t.title ?? ""} ${t.description ?? ""}`.slice(0, 300)),
      params: props,
      bytes: bytes(json),
      descriptionBytes: bytes(t.description ?? ""),
      schemaBytes: bytes(schema),
      tokens: tok(json),
    };
  });
  perTool.sort((a, b) => b.bytes - a.bytes);
  const allJson = JSON.stringify(mcp.tools.map(asTool));
  const names = mcp.tools.map((t) => TOOL_PREFIX + t.name).join("\n");

  const ro = await Mcp.connect(MCP_READONLY_URL);
  const roJson = JSON.stringify(ro.tools.map(asTool));
  const readonly = {
    toolCount: ro.tools.length,
    bytes: bytes(roJson),
    tokens: tok(roJson),
    instructionsBytes: bytes(ro.instructions),
    instructionsTokens: tok(ro.instructions),
    connectMs: round(ro.connectMs),
    listMs: round(ro.listMs),
  };
  await ro.close();

  // lin's own documentation: what an agent may load, and when.
  const primer = (await runLin(["skill"], { offline: true })).stdout;
  const { skillMd } = (await import(join(ROOT, "src/install/content.ts"))) as { skillMd: () => string };
  const skill = skillMd();
  const fm = /^---\n([\s\S]*?)\n---/.exec(skill)?.[1] ?? "";
  const meta = fm.split("\n").filter((l) => l.startsWith("name:") || l.startsWith("description:")).join("\n");
  const top = await runLin(["--help"], { offline: true });
  const cmds = [...top.stdout.matchAll(/^\s+lin ([a-z]+(?: [a-z]+)?)\s{2,}/gm)].map((m) => m[1]!.split(" "));
  const help: { cmd: string; bytes: number; tokens: TokenCounts }[] = [{ cmd: "lin --help", bytes: bytes(top.stdout), tokens: tok(top.stdout) }];
  for (const c of cmds) {
    const r = await runLin([...c, "--help"], { offline: true });
    help.push({ cmd: `lin ${c.join(" ")} --help`, bytes: bytes(r.stdout), tokens: tok(r.stdout) });
  }
  const helpBytes = help.reduce((n, h) => n + h.bytes, 0);

  return {
    mcp: {
      server: mcp.server,
      toolCount: mcp.tools.length,
      allToolsBytes: bytes(allJson),
      allToolsTokens: tok(allJson),
      instructionsBytes: bytes(mcp.instructions),
      instructionsTokens: tok(mcp.instructions),
      namesOnlyBytes: bytes(names),
      namesOnlyTokens: tok(names),
      readOnlyAnnotated: perTool.filter((t) => t.readOnly).length,
      destructiveAnnotated: perTool.filter((t) => t.destructive).length,
      perTool,
      readonlyEndpoint: readonly,
      connectMs: round(mcp.connectMs),
      listMs: round(mcp.listMs),
    },
    lin: {
      primerBytes: bytes(primer),
      primerTokens: tok(primer),
      skillMetadataBytes: bytes(meta),
      skillMetadataTokens: tok(meta),
      skillMdBytes: bytes(skill),
      skillMdTokens: tok(skill),
      helpPages: help.length,
      helpBytes,
      helpTokens: help.reduce((n, h) => n + h.tokens.approx, 0),
      help,
    },
    definitions: { tools: mcp.tools, instructions: mcp.instructions },
  };
}

// ---------- spectrum ----------

interface Variant {
  name: string;
  calls: Call[];
  items?: (texts: string[]) => number;
}
interface SpectrumTask {
  id: string;
  description: string;
  variants: Variant[];
  note: string;
}

function spectrumTasks(): SpectrumTask[] {
  const L = (s: string[]) => linLines(s.join("\n"));
  const J = (s: string[]) => jsonLines(s.join("\n"));
  const openTypes = ["triage", "backlog", "unstarted", "started"];
  return [
    {
      id: "my-open-issues",
      description: "List my open issues",
      note: "MCP has no 'open' filter: the 1-call version returns every issue assigned to me (closed too); exact parity is one call per open state type (4).",
      variants: [
        { name: "lin", calls: [lin("issue", "list", "--assignee", "me", "--state", "open")], items: L },
        { name: "lin --json", calls: [lin("issue", "list", "--assignee", "me", "--state", "open", "--json")], items: J },
        { name: "lin --json --fields", calls: [lin("issue", "list", "--assignee", "me", "--state", "open", "--json", "--fields", LIN_LIST_FIELDS)], items: J },
        { name: "mcp", calls: [call("list_issues", { assignee: "me" })], items: mcpIssues },
        { name: "mcp fields", calls: [call("list_issues", { assignee: "me", fields: MCP_LIST_FIELDS })], items: mcpIssues },
        { name: "mcp exact (4 calls)", calls: openTypes.map((s) => call("list_issues", { assignee: "me", state: s })), items: mcpIssues },
        { name: "mcp exact fields (4 calls)", calls: openTypes.map((s) => call("list_issues", { assignee: "me", state: s, fields: MCP_LIST_FIELDS })), items: mcpIssues },
      ],
    },
    {
      id: "view-issue",
      description: `View ${WRITE_ISSUE} (no comments)`,
      note: "MCP get_issue also returns stateHistory, attachments, documents, SLA fields; lin prints the core fields and the description.",
      variants: [
        { name: "lin", calls: [lin("issue", "view", WRITE_ISSUE)] },
        { name: "lin --json", calls: [lin("issue", "view", WRITE_ISSUE, "--json")] },
        { name: "lin --json --fields", calls: [lin("issue", "view", WRITE_ISSUE, "--json", "--fields", LIN_VIEW_FIELDS)] },
        { name: "mcp", calls: [call("get_issue", { id: WRITE_ISSUE })] },
        { name: "mcp fields", calls: [call("get_issue", { id: WRITE_ISSUE, fields: MCP_VIEW_FIELDS })] },
      ],
    },
    {
      id: "view-issue-comments",
      description: `View ${WRITE_ISSUE} with its comments`,
      note: "MCP needs get_issue + list_comments (get_issue has no comments); list_comments has no fields option.",
      variants: [
        { name: "lin", calls: [lin("issue", "view", WRITE_ISSUE, "--comments")] },
        { name: "lin --json", calls: [lin("issue", "view", WRITE_ISSUE, "--comments", "--json")] },
        { name: "lin --json --fields", calls: [lin("issue", "view", WRITE_ISSUE, "--comments", "--json", "--fields", `${LIN_VIEW_FIELDS},comments`)] },
        { name: "mcp", calls: [call("get_issue", { id: WRITE_ISSUE }), call("list_comments", { issueId: WRITE_ISSUE })] },
        { name: "mcp fields", calls: [call("get_issue", { id: WRITE_ISSUE, fields: MCP_VIEW_FIELDS }), call("list_comments", { issueId: WRITE_ISSUE })] },
      ],
    },
    {
      id: "team-states",
      description: `Show team ${TEAM}'s workflow states`,
      note: "lin team also prints labels and members; MCP returns state UUIDs. No fields option on either side.",
      variants: [
        { name: "lin", calls: [lin("team", TEAM)] },
        { name: "lin --json", calls: [lin("team", TEAM, "--json")] },
        { name: "mcp", calls: [call("list_issue_statuses", { team: TEAM })] },
      ],
    },
    {
      id: "filter-team-done",
      description: `Issues in team ${TEAM} in state Done`,
      note: "Same filter, same issues.",
      variants: [
        { name: "lin", calls: [lin("issue", "list", "--team", TEAM, "--state", "Done")], items: L },
        { name: "lin --json", calls: [lin("issue", "list", "--team", TEAM, "--state", "Done", "--json")], items: J },
        { name: "lin --json --fields", calls: [lin("issue", "list", "--team", TEAM, "--state", "Done", "--json", "--fields", LIN_LIST_FIELDS)], items: J },
        { name: "mcp", calls: [call("list_issues", { team: TEAM, state: "Done" })], items: mcpIssues },
        { name: "mcp fields", calls: [call("list_issues", { team: TEAM, state: "Done", fields: MCP_LIST_FIELDS })], items: mcpIssues },
      ],
    },
  ];
}

async function spectrum(anon: Anonymiser) {
  const out = [];
  for (const t of spectrumTasks()) {
    const variants = [];
    for (const v of t.variants) {
      const r = await runSeq(v.calls);
      variants.push({
        name: v.name,
        calls: r.calls,
        ok: r.ok,
        reqBytes: r.reqBytes,
        reqTokens: r.reqTokens,
        respBytes: r.respBytes,
        respTokens: r.respTokens,
        items: v.items ? v.items(r.texts) : undefined,
        wallMs: r.wallMs,
        linRequests: r.linRequests || undefined,
        linComplexity: r.linComplexity || undefined,
        linBytesReceived: r.linBytesReceived || undefined,
        requests: r.requests,
        sample: r.texts.map((s) => anon.apply(s).slice(0, 2500)),
      });
    }
    out.push({ id: t.id, description: t.description, note: t.note, variants });
    log(`spectrum: ${t.id}`);
  }
  return out;
}

// ---------- scaling ----------

async function scaling(total: number) {
  const ns = [...new Set([1, 2, 5, 10, total])].filter((n) => n <= total).sort((a, b) => a - b);
  const rows = [];
  let perIssue: unknown[] = [];
  for (const n of ns) {
    const N = String(n);
    const v: Record<string, Awaited<ReturnType<typeof runSeq>>> = {
      lin: await runSeq([lin("issue", "list", "--team", TEAM, "--limit", N)]),
      "lin --json": await runSeq([lin("issue", "list", "--team", TEAM, "--limit", N, "--json")]),
      "lin --json --fields": await runSeq([lin("issue", "list", "--team", TEAM, "--limit", N, "--json", "--fields", LIN_LIST_FIELDS)]),
      mcp: await runSeq([call("list_issues", { team: TEAM, limit: n })]),
      "mcp fields": await runSeq([call("list_issues", { team: TEAM, limit: n, fields: MCP_LIST_FIELDS })]),
    };
    const ids = { lin: linIds(v.lin!.texts[0]!), mcp: mcpIds(v.mcp!.texts) };
    rows.push({
      n,
      sameIssues: ids.lin.join() === ids.mcp.join(),
      variants: Object.fromEntries(
        Object.entries(v).map(([k, r]) => [
          k,
          {
            ok: r.ok,
            items: k.startsWith("mcp") ? mcpIssues(r.texts) : k === "lin" ? linLines(r.texts[0]!) : jsonLines(r.texts[0]!),
            respBytes: r.respBytes,
            respTokens: r.respTokens,
            wallMs: r.wallMs,
            linRequests: r.linRequests || undefined,
            linComplexity: r.linComplexity || undefined,
          },
        ]),
      ),
    });
    if (n === total) {
      // Per-issue cost: split each response into its issues (lin: one line each; lin --json: one envelope item each; MCP: one array element each).
      const lines = v.lin!.texts[0]!.split("\n").filter((l) => /^[A-Z][A-Z0-9]*-\d+ /.test(l));
      // --json is one envelope document; each issue is re-serialised compactly (lin prints compact JSON, keys in order).
      const jl = jsonItems(v["lin --json"]!.texts[0]!).map((i) => JSON.stringify(i));
      const jf = jsonItems(v["lin --json --fields"]!.texts[0]!).map((i) => JSON.stringify(i));
      const md = (JSON.parse(v.mcp!.texts[0]!) as { issues: Record<string, unknown>[] }).issues;
      const mf = (JSON.parse(v["mcp fields"]!.texts[0]!) as { issues: Record<string, unknown>[] }).issues;
      perIssue = md.map((iss, i) => ({
        identifier: iss.id,
        descriptionBytes: bytes(String(iss.description ?? "")),
        lin: { bytes: bytes(lines[i] ?? ""), tokens: tok(lines[i] ?? "") },
        linJson: { bytes: bytes(jl[i] ?? ""), tokens: tok(jl[i] ?? "") },
        linJsonFields: { bytes: bytes(jf[i] ?? ""), tokens: tok(jf[i] ?? "") },
        mcp: { bytes: bytes(JSON.stringify(iss)), tokens: tok(JSON.stringify(iss)) },
        mcpFields: { bytes: bytes(JSON.stringify(mf[i] ?? {})), tokens: tok(JSON.stringify(mf[i] ?? {})) },
      }));
      // MCP's wrapper ({"issues":[...],"hasNextPage":...}) is what is left over.
      const mcpWrapper = bytes(v.mcp!.texts[0]!) - md.reduce((n2, iss) => n2 + bytes(JSON.stringify(iss)), 0);
      rows[rows.length - 1] = { ...rows[rows.length - 1]!, mcpWrapperBytes: mcpWrapper, mcpTextIsCompactJson: v.mcp!.texts[0] === JSON.stringify(JSON.parse(v.mcp!.texts[0]!)) };
    }
    log(`scaling: n=${n}`);
  }
  return { ns, rows, perIssue };
}

// ---------- errors ----------

interface ErrorCase {
  id: string;
  mistake: string;
  lin: string[];
  mcp: { tool: string; args: Record<string, unknown> };
  linKey?: string;
  mcpKey?: string;
}

function errorCases(): ErrorCase[] {
  const badKey = "lin_api_" + "0".repeat(40);
  return [
    { id: "missing-issue", mistake: "View an issue that does not exist", lin: ["issue", "view", "MYP-9999"], mcp: { tool: "get_issue", args: { id: "MYP-9999" } } },
    { id: "malformed-ref", mistake: "View an issue with a malformed reference", lin: ["issue", "view", "MYP13"], mcp: { tool: "get_issue", args: { id: "MYP13" } } },
    { id: "bad-state-write", mistake: "Move an issue to a state the team does not have", lin: ["issue", "update", WRITE_ISSUE, "--state", "Shipped"], mcp: { tool: "save_issue", args: { id: WRITE_ISSUE, state: "Shipped" } } },
    { id: "bad-state-filter", mistake: "Filter a list by a state the team does not have", lin: ["issue", "list", "--team", TEAM, "--state", "Shipped"], mcp: { tool: "list_issues", args: { team: TEAM, state: "Shipped" } } },
    { id: "open-filter", mistake: "Ask for 'open' issues", lin: ["issue", "list", "--assignee", "me", "--state", "open"], mcp: { tool: "list_issues", args: { assignee: "me", state: "open" } } },
    { id: "state-prefix", mistake: "Use a lowercase prefix of a state name ('in prog')", lin: ["issue", "list", "--team", TEAM, "--state", "in prog"], mcp: { tool: "list_issues", args: { team: TEAM, state: "in prog" } } },
    { id: "bad-team", mistake: "Filter by a team key that does not exist", lin: ["issue", "list", "--team", "NOPE"], mcp: { tool: "list_issues", args: { team: "NOPE" } } },
    { id: "bad-label-filter", mistake: "Filter by a label that does not exist", lin: ["issue", "list", "--team", TEAM, "--label", "Nonexistent"], mcp: { tool: "list_issues", args: { team: TEAM, label: "Nonexistent" } } },
    { id: "bad-assignee-write", mistake: "Assign an issue to a user who does not exist", lin: ["issue", "update", WRITE_ISSUE, "--assignee", "nobody-xyz"], mcp: { tool: "save_issue", args: { id: WRITE_ISSUE, assignee: "nobody-xyz" } } },
    { id: "unknown-field", mistake: "Ask for a field that does not exist", lin: ["issue", "list", "--team", TEAM, "--json", "--fields", "identifier,colour"], mcp: { tool: "list_issues", args: { team: TEAM, fields: ["id", "colour"] } } },
    { id: "missing-argument", mistake: "Leave out the required issue reference", lin: ["issue", "view"], mcp: { tool: "get_issue", args: {} } },
    { id: "invalid-key", mistake: "Use an invalid API key", lin: ["issue", "view", WRITE_ISSUE], mcp: { tool: "get_issue", args: { id: WRITE_ISSUE } }, linKey: badKey, mcpKey: badKey },
  ];
}

async function errors(anon: Anonymiser) {
  const out = [];
  for (const c of errorCases()) {
    assertSafeLin(c.lin);
    const lr = await runLin(c.lin, c.linKey ? { key: c.linKey } : {});
    let mr: McpRun;
    if (c.mcpKey) {
      // A new session with the bad key: the failure surfaces at connect, before any tool call.
      try {
        const bad = await Mcp.connect(MCP_URL, c.mcpKey, false);
        mr = await bad.call(c.mcp.tool, c.mcp.args);
        await bad.close();
      } catch (e) {
        mr = { tool: c.mcp.tool, args: c.mcp.args, isError: true, text: "", wallMs: 0, thrown: scrub(String((e as Error).message ?? e)) };
      }
    } else {
      assertSafeMcp(c.mcp.tool, c.mcp.args, ownComments);
      mr = await mcp.call(c.mcp.tool, c.mcp.args);
    }
    const mcpText = mr.thrown ? `(thrown by the MCP client) ${mr.thrown}` : mr.text;
    let mcpItems: number | undefined;
    try {
      mcpItems = (JSON.parse(mr.text) as { issues?: unknown[] }).issues?.length;
    } catch {
      mcpItems = undefined;
    }
    out.push({
      id: c.id,
      mistake: c.mistake,
      lin: {
        command: commandLine(c.lin),
        exit: lr.exit,
        errorCode: lr.trace?.error_code ?? null,
        stdout: anon.apply(lr.stdout),
        stderr: anon.apply(lr.stderr),
        bytes: bytes(lr.stdout) + bytes(lr.stderr),
        tokens: tok(lr.stdout + lr.stderr),
        items: linLines(lr.stdout) || jsonLines(lr.stdout) || 0,
        requests: lr.trace?.requests ?? 0,
      },
      mcp: {
        call: mcpRequestText(c.mcp.tool, c.mcp.args).replace(/lin_api_0+/g, "<invalid key>"),
        isError: mr.isError,
        thrown: Boolean(mr.thrown),
        text: anon.apply(mcpText).slice(0, 3000),
        bytes: bytes(mcpText),
        tokens: tok(mcpText),
        items: mcpItems,
      },
    });
    log(`errors: ${c.id}`);
  }
  const after = await restore("errors");
  return { cases: out, issueAfter: after };
}

// ---------- session ----------

interface SessionStep {
  id: string;
  what: string;
  write: boolean;
  lin: string[][];
  mcp: McpCall[];
  /** MCP with `fields` where the tool has it (list_issues, get_issue); same calls otherwise. */
  mcpFields?: McpCall[];
}

function sessionSteps(arm: string): SessionStep[] {
  const body = (n: number) => `bench ${stamp} ${arm}: step ${n} note`;
  const U = WRITE_ISSUE;
  const view13c = (f: boolean): McpCall[] => [call("get_issue", f ? { id: U, fields: MCP_VIEW_FIELDS } : { id: U }), call("list_comments", { issueId: U })];
  return [
    { id: "my-open-issues", what: "List my open issues", write: false, lin: [["issue", "list", "--assignee", "me", "--state", "open"]], mcp: [call("list_issues", { assignee: "me" })], mcpFields: [call("list_issues", { assignee: "me", fields: MCP_LIST_FIELDS })] },
    { id: "view-with-comments", what: `Read ${U} and its comments`, write: false, lin: [["issue", "view", U, "--comments"]], mcp: view13c(false), mcpFields: view13c(true) },
    { id: "team-states", what: "Check the team's states", write: false, lin: [["team", TEAM]], mcp: [call("list_issue_statuses", { team: TEAM })] },
    { id: "move-to-review", what: "Move it to In Review", write: true, lin: [["issue", "update", U, "--state", "In Review"]], mcp: [call("save_issue", { id: U, state: "In Review" })] },
    { id: "comment-1", what: "Comment that work started", write: true, lin: [["issue", "comment", U, "--body", body(5)]], mcp: [call("save_comment", { issueId: U, body: body(5) })] },
    { id: "search", what: "Search issues for a keyword", write: false, lin: [["issue", "list", "--search", "test"]], mcp: [call("list_issues", { query: "test" })], mcpFields: [call("list_issues", { query: "test", fields: MCP_LIST_FIELDS })] },
    { id: "list-done", what: "List the team's Done issues", write: false, lin: [["issue", "list", "--team", TEAM, "--state", "Done"]], mcp: [call("list_issues", { team: TEAM, state: "Done" })], mcpFields: [call("list_issues", { team: TEAM, state: "Done", fields: MCP_LIST_FIELDS })] },
    { id: "view-related-1", what: "Read a related issue", write: false, lin: [["issue", "view", "MYP-11"]], mcp: [call("get_issue", { id: "MYP-11" })], mcpFields: [call("get_issue", { id: "MYP-11", fields: MCP_VIEW_FIELDS })] },
    { id: "view-related-2", what: "Read another related issue", write: false, lin: [["issue", "view", "MYP-10"]], mcp: [call("get_issue", { id: "MYP-10" })], mcpFields: [call("get_issue", { id: "MYP-10", fields: MCP_VIEW_FIELDS })] },
    { id: "add-label", what: "Add the Bug label", write: true, lin: [["issue", "update", U, "--add-label", "Bug"]], mcp: [call("save_issue", { id: U, addLabels: ["Bug"] })] },
    { id: "set-due", what: "Set a due date", write: true, lin: [["issue", "update", U, "--due", "2026-12-22"]], mcp: [call("save_issue", { id: U, dueDate: "2026-12-22" })] },
    { id: "list-label", what: "List the team's Bug issues", write: false, lin: [["issue", "list", "--team", TEAM, "--label", "Bug"]], mcp: [call("list_issues", { team: TEAM, label: "Bug" })], mcpFields: [call("list_issues", { team: TEAM, label: "Bug", fields: MCP_LIST_FIELDS })] },
    { id: "list-recent", what: "List issues updated in the last 7 days", write: false, lin: [["issue", "list", "--team", TEAM, "--updated-since", "7d"]], mcp: [call("list_issues", { team: TEAM, updatedAt: "-P7D" })], mcpFields: [call("list_issues", { team: TEAM, updatedAt: "-P7D", fields: MCP_LIST_FIELDS })] },
    { id: "view-again", what: `Re-read ${U}`, write: false, lin: [["issue", "view", U]], mcp: [call("get_issue", { id: U })], mcpFields: [call("get_issue", { id: U, fields: MCP_VIEW_FIELDS })] },
    { id: "comment-2", what: "Comment on progress", write: true, lin: [["issue", "comment", U, "--body", body(15)]], mcp: [call("save_comment", { issueId: U, body: body(15) })] },
    { id: "remove-label", what: "Remove the Bug label", write: true, lin: [["issue", "update", U, "--remove-label", "Bug"]], mcp: [call("save_issue", { id: U, removeLabels: ["Bug"] })] },
    { id: "clear-due", what: "Clear the due date", write: true, lin: [["issue", "update", U, "--due", "none"]], mcp: [call("save_issue", { id: U, dueDate: null })] },
    { id: "my-open-again", what: "List my open issues again", write: false, lin: [["issue", "list", "--assignee", "me", "--state", "open"]], mcp: [call("list_issues", { assignee: "me" })], mcpFields: [call("list_issues", { assignee: "me", fields: MCP_LIST_FIELDS })] },
    { id: "move-back", what: "Move it back to In Progress", write: true, lin: [["issue", "update", U, "--state", "In Progress"]], mcp: [call("save_issue", { id: U, state: "In Progress" })] },
    { id: "final-check", what: `Read ${U} and its comments again`, write: false, lin: [["issue", "view", U, "--comments"]], mcp: view13c(false), mcpFields: view13c(true) },
  ];
}

const ARMS = ["lin", "mcp", "lin --json", "mcp fields"] as const;

async function session() {
  const arms: Record<string, unknown[]> = {};
  const deleted: Record<string, number> = {};
  for (const arm of ARMS) {
    const steps = sessionSteps(arm);
    const rows = [];
    for (const [i, s] of steps.entries()) {
      const calls: Call[] = arm.startsWith("lin")
        ? s.lin.map((argv) => lin(...argv, ...(arm === "lin --json" ? ["--json"] : [])))
        : arm === "mcp fields"
          ? (s.mcpFields ?? s.mcp)
          : s.mcp;
      const r = await runSeq(calls);
      if (!r.ok) log(`session ${arm} step ${i + 1} (${s.id}) failed: ${r.results.map((x) => (x.stderr || x.stdout).slice(0, 200)).join(" | ")}`);
      rows.push({
        step: i + 1,
        id: s.id,
        what: s.what,
        write: s.write,
        calls: r.calls,
        tools: r.results.map((x) => (x.kind === "mcp" ? x.request.split(" ")[0]!.slice(TOOL_PREFIX.length) : "shell")),
        ok: r.ok,
        reqBytes: r.reqBytes,
        reqTokens: r.reqTokens,
        respBytes: r.respBytes,
        respTokens: r.respTokens,
        wallMs: r.wallMs,
        linRequests: r.linRequests || undefined,
        linComplexity: r.linComplexity || undefined,
      });
    }
    arms[arm] = rows;
    deleted[arm] = await deleteOwnComments();
    await restore(`session arm ${arm}`);
    log(`session: ${arm} done (${deleted[arm]} own comments deleted)`);
  }
  return { arms, ownCommentsDeleted: deleted, steps: sessionSteps("<arm>").map((s) => ({ id: s.id, what: s.what, write: s.write, lin: s.lin.map(commandLine), mcp: s.mcp.map((c) => mcpRequestText(c.tool, c.args)) })) };
}

// ---------- latency ----------

async function latency() {
  const series: Record<string, number[]> = {};
  const extra: Record<string, number[]> = {};
  const push = (k: string, v: number, into = series) => (into[k] ??= []).push(round(v));
  // Warm both: one discarded call each.
  await runLin(["issue", "view", WRITE_ISSUE]);
  await runLin(["issue", "list", "--team", TEAM, "--state", "Done"]);
  await mcp.call("get_issue", { id: WRITE_ISSUE });
  await mcp.call("list_issues", { team: TEAM, state: "Done" });

  for (let i = 0; i < LAT_REPS; i++) {
    // Alternate the order to spread drift over both arms.
    const pair: (() => Promise<void>)[] = [
      async () => {
        const r = await runLin(["issue", "view", WRITE_ISSUE]);
        push("lin view", r.wallMs);
        push("lin view: startup", r.trace?.startup_ms ?? NaN, extra);
        push("lin view: network", r.trace?.network_ms ?? NaN, extra);
      },
      async () => {
        push("mcp get_issue", (await mcp.call("get_issue", { id: WRITE_ISSUE })).wallMs);
      },
    ];
    for (const f of i % 2 ? pair.reverse() : pair) await f();
  }
  const listReps = Math.max(5, Math.round(LAT_REPS * 0.75));
  for (let i = 0; i < listReps; i++) {
    const trio: (() => Promise<void>)[] = [
      async () => {
        const r = await runLin(["issue", "list", "--team", TEAM, "--state", "Done"]);
        push("lin list (warm cache)", r.wallMs);
        push("lin list warm: requests", r.trace?.requests ?? NaN, extra);
      },
      async () => {
        push("mcp list_issues", (await mcp.call("list_issues", { team: TEAM, state: "Done" })).wallMs);
      },
    ];
    if (i < Math.round(listReps * 0.67)) {
      trio.push(async () => {
        const r = await runLin(["issue", "list", "--team", TEAM, "--state", "Done"], { cache: "cold" });
        push("lin list (cold cache)", r.wallMs);
        push("lin list cold: requests", r.trace?.requests ?? NaN, extra);
      });
    }
    for (const f of i % 2 ? trio.reverse() : trio) await f();
  }
  // MCP session start: connect + initialize, tools/list, then the first call.
  for (let i = 0; i < 6; i++) {
    const s = await Mcp.connect();
    const r = await s.call("get_issue", { id: WRITE_ISSUE });
    push("mcp connect+initialize", s.connectMs);
    push("mcp tools/list", s.listMs);
    push("mcp first call on a new session", r.wallMs);
    push("mcp cold total (connect, list, first call)", s.connectMs + s.listMs + r.wallMs);
    await s.close();
  }
  // lin process start with no network at all.
  for (let i = 0; i < 10; i++) push("lin --version (no network)", (await runLin(["--version"], { offline: true })).wallMs);
  return {
    series: Object.fromEntries(Object.entries(series).map(([k, v]) => [k, { ...summary(v), samples: v }])),
    breakdown: Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, summary(v.filter((x) => !Number.isNaN(x)))])),
  };
}

// ---------- main ----------

async function main() {
  const startedAt = new Date();
  mkdirSync(opts.out!, { recursive: true });
  const tokenizers = await loadTokenizers();
  log(`tokenizers: bytes/4${tokenizers.length ? ` + ${tokenizers.join(", ")}` : ""}`);
  const version = (await runLin(["--version"], { offline: true })).stdout.trim();

  BASE.assignee = await viewerName();
  const start = await issueState();
  if (!sameAsBase(start)) fail(`${WRITE_ISSUE} is not in its expected starting state: ${JSON.stringify(start)}`);
  const anon = await Anonymiser.build();
  mcp = await Mcp.connect();
  log(`MCP: ${mcp.tools.length} tools; lin ${version}`);

  // Why MYP-13's view grew between earlier runs: count its comments by kind (no text kept).
  const comments = await mcp.call("list_comments", { issueId: WRITE_ISSUE, limit: 100 });
  const cl = (JSON.parse(comments.text) as { comments?: { body: string; createdAt: string }[] }).comments ?? [];
  const myp13Comments = {
    total: cl.length,
    benchComments: cl.filter((c) => c.body.startsWith("compare-mcp run")).length,
    byHour: Object.entries(cl.reduce<Record<string, number>>((m, c) => ((m[c.createdAt.slice(0, 13)] = (m[c.createdAt.slice(0, 13)] ?? 0) + 1), m), {})),
    bodyBytes: cl.reduce((n, c) => n + bytes(c.body), 0),
  };

  const out: Record<string, unknown> = {
    tool: "bench/experiments.ts",
    startedAt: startedAt.toISOString(),
    lin: { version, binary: LIN.replace(ROOT + "/", "") },
    tokenizers: ["bytes/4 (approx)", ...tokenizers],
    environment: { platform: process.platform, arch: process.arch, bun: Bun.version },
    mcp: { url: MCP_URL, server: mcp.server, toolCount: mcp.tools.length, auth: "personal API key as Authorization: Bearer" },
    issueStart: start,
    myp13Comments,
    anonymised: true,
    anonymisation:
      "Workspace name and slug, issue titles, descriptions, comment bodies, branch names, attachment titles/URLs, project names and people's names/emails were replaced with placeholders (Issue A, Example Workspace, Pablo, user@example.com). Sizes were measured on the raw responses before anonymising.",
  };
  const exps: Record<string, unknown> = {};
  if (ONLY.has("anatomy")) exps.anatomy = await anatomy();
  log("anatomy done");
  if (ONLY.has("spectrum")) exps.spectrum = await spectrum(anon);
  if (ONLY.has("scaling")) {
    const all = await runLin(["issue", "list", "--team", TEAM, "--limit", "250", "--json", "--fields", "identifier"]);
    exps.scaling = await scaling(jsonLines(all.stdout));
  }
  if (ONLY.has("errors")) exps.errors = await errors(anon);
  if (ONLY.has("session")) exps.session = await session();
  if (ONLY.has("latency")) exps.latency = await latency();
  out.experiments = exps;

  // ----- leave MYP-13 as it was -----
  const leftover = await deleteOwnComments();
  const end = await restore("the run");
  await mcp.close();
  out.issueEnd = end;
  out.issueRestored = sameAsBase(end);
  out.ownCommentsLeftOverDeleted = leftover;
  out.apiCalls = { ...budget };
  out.finishedAt = new Date().toISOString();

  const json = anon.apply(JSON.stringify(out, null, 1));
  const leaks = anon.leaks(json);
  if (leaks.length) {
    // Local stderr only, so the leak can be fixed; nothing is written to disk.
    log(`leaks: ${leaks.map((l) => JSON.stringify(l.slice(0, 40))).join(", ")}`);
    fail(`anonymisation left ${leaks.length} private strings; nothing written`);
  }
  if (json.includes(KEY)) fail("the key survived scrubbing; nothing written");
  const file = join(opts.out!, `${stamp}-experiments.json`);
  writeFileSync(file, json + "\n");
  log(`wrote ${file}`);
  log(`API use: ${JSON.stringify(budget)}; ${WRITE_ISSUE} back to its starting state: ${out.issueRestored}`);
}

main().catch(async (e) => {
  log(String((e as Error)?.stack ?? e));
  try {
    if (mcp) await deleteOwnComments();
    await restore("a failure");
  } catch (e2) {
    log(`restore after failure also failed: ${String(e2)}`);
  }
  process.exit(1);
});
