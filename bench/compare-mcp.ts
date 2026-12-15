/**
 * Deterministic comparison of two ways an agent can use Linear: the `lin` CLI and Linear's official
 * MCP server (https://mcp.linear.app/mcp, streamable HTTP). No model in the loop: it measures what an
 * agent would have to read (upfront context, tool results) and write (tool-call arguments, command lines).
 *
 *   npx bun bench/compare-mcp.ts [--repeats 3] [--out bench/results] [--no-writes]
 *
 * Needs LINEAR_API_KEY (Bun loads .env from the repo root). Tokens are exact only when ANTHROPIC_API_KEY
 * is set (free count_tokens endpoint); otherwise bytes/4, labelled approximate. The Linear key goes only
 * to Linear (api.linear.app via lin, mcp.linear.app via MCP) and is scrubbed from everything written.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FINAL_STATE, ISSUE, tasks, type McpStep, type Task } from "./tasks.ts";

const ROOT = resolve(import.meta.dir, "..");
const LIN = join(ROOT, "bin", "lin");
const MCP_URL = "https://mcp.linear.app/mcp";
/** Claude Code shows MCP tools to the model as mcp__<server>__<tool>. */
const TOOL_PREFIX = "mcp__linear__";
const TOKEN_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"];

const { values: opts } = parseArgs({
  args: process.argv.slice(2),
  options: {
    repeats: { type: "string", default: "3" },
    out: { type: "string", default: join(ROOT, "bench", "results") },
    "no-writes": { type: "boolean", default: false },
  },
});
const REPEATS = Number(opts.repeats);
if (!Number.isInteger(REPEATS) || REPEATS < 1 || REPEATS > 10) fail("--repeats must be 1-10");

const LINEAR_KEY = process.env.LINEAR_API_KEY ?? "";
if (!LINEAR_KEY) fail("LINEAR_API_KEY is not set (put it in .env at the repo root and run from there)");
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY ?? "";

/** Removes both keys from any text before it is printed or written. */
function scrub(s: string): string {
  let out = s;
  for (const k of [LINEAR_KEY, ANTHROPIC_KEY]) if (k) out = out.split(k).join("<redacted>");
  return out.replace(/lin_api_[A-Za-z0-9]{8,}/g, "<redacted>").replace(/sk-ant-[A-Za-z0-9_-]{8,}/g, "<redacted>");
}

function fail(msg: string): never {
  process.stderr.write(`compare-mcp: ${scrub(msg)}\n`);
  process.exit(1);
}

const log = (msg: string) => process.stderr.write(scrub(msg) + "\n");
const bytes = (s: string) => Buffer.byteLength(s, "utf8");
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const round = (n: number) => Math.round(n * 10) / 10;

/** The command line as an agent would type it into a shell tool. */
function commandLine(argv: string[]): string {
  const q = (a: string) => (/^[A-Za-z0-9_./:=@-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
  return ["lin", ...argv].map(q).join(" ");
}

// ---------- tokens ----------

type TokenMode = { exact: true; model: string } | { exact: false; method: string };
let tokenMode: TokenMode = { exact: false, method: "bytes/4" };
const tokenCache = new Map<string, number>();
let anthropicCalls = 0;

async function countTokensApi(body: Record<string, unknown>, model: string): Promise<number> {
  anthropicCalls++;
  const res = await fetch("https://api.anthropic.com/v1/messages/count_tokens", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": ANTHROPIC_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({ model, ...body }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`count_tokens ${res.status}: ${text.slice(0, 300)}`);
  return (JSON.parse(text) as { input_tokens: number }).input_tokens;
}

const BASE_MSG = [{ role: "user", content: "." }];
let baseline = 0;

async function initTokens() {
  if (!ANTHROPIC_KEY) return;
  for (const model of TOKEN_MODELS) {
    try {
      baseline = await countTokensApi({ messages: BASE_MSG }, model);
      tokenMode = { exact: true, model };
      return;
    } catch (e) {
      log(`count_tokens with ${model} failed: ${(e as Error).message}`);
    }
  }
  log("falling back to approximate tokens (bytes/4)");
}

/** Tokens of a piece of text the agent reads: count_tokens(message with text) minus a one-character baseline. */
async function tokens(text: string): Promise<number> {
  if (!tokenMode.exact) return Math.ceil(bytes(text) / 4);
  if (!text) return 0;
  const hit = tokenCache.get(text);
  if (hit !== undefined) return hit;
  const n = (await countTokensApi({ messages: [{ role: "user", content: text }] }, tokenMode.model)) - baseline;
  tokenCache.set(text, n);
  return n;
}

/** Tokens added by passing tool definitions as `tools` (includes the API's tool-use preamble). */
async function toolTokens(tools: AnthropicTool[], fallbackText: string): Promise<number> {
  if (!tokenMode.exact) return Math.ceil(bytes(fallbackText) / 4);
  return (await countTokensApi({ messages: BASE_MSG, tools }, tokenMode.model)) - baseline;
}

// ---------- lin ----------

interface LinRun {
  argv: string[];
  exit: number;
  stdout: string;
  stderr: string;
  wallMs: number;
  trace: Record<string, unknown> | null;
}

const traceDir = mkdtempSync(join(tmpdir(), "compare-mcp-"));
let traceSeq = 0;
let linRequests = 0;

async function runLin(argv: string[]): Promise<LinRun> {
  const traceFile = join(traceDir, `${++traceSeq}.ndjson`);
  const started = performance.now();
  const p = Bun.spawn([LIN, ...argv], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: process.env.HOME ?? ROOT,
      LINEAR_API_KEY: LINEAR_KEY,
      LIN_TRACE_FILE: traceFile,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const exit = await p.exited;
  const wallMs = performance.now() - started;
  let trace: Record<string, unknown> | null = null;
  if (existsSync(traceFile)) {
    const line = readFileSync(traceFile, "utf8").trim().split("\n").pop();
    if (line) trace = JSON.parse(line);
    rmSync(traceFile);
  }
  linRequests += Number(trace?.requests ?? 0);
  return { argv, exit, stdout, stderr: scrub(stderr), wallMs, trace };
}

// ---------- MCP ----------

interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

let mcp: Client;
let mcpCalls = 0;

async function connectMcp() {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${LINEAR_KEY}` } },
  });
  mcp = new Client({ name: "lin-compare-mcp", version: "0.1.0" });
  const t0 = performance.now();
  try {
    await mcp.connect(transport);
  } catch (e) {
    const err = e as Error & { code?: number };
    fail(
      `MCP connect to ${MCP_URL} failed${err.code ? ` (HTTP ${err.code})` : ""}: ${err.message}\n` +
        "The personal API key was sent as Authorization: Bearer. No OAuth flow was attempted.",
    );
  }
  const connectMs = performance.now() - t0;
  const t1 = performance.now();
  const tools: Awaited<ReturnType<Client["listTools"]>>["tools"] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    const r = await mcp.listTools(cursor ? { cursor } : {});
    tools.push(...r.tools);
    cursor = r.nextCursor;
    pages++;
  } while (cursor && pages < 20);
  const listMs = performance.now() - t1;
  return {
    server: mcp.getServerVersion(),
    instructions: mcp.getInstructions() ?? "",
    tools,
    connectMs,
    listMs,
    pages,
  };
}

interface McpRun {
  step: McpStep;
  isError: boolean;
  text: string;
  structured: boolean;
  wallMs: number;
}

async function runMcp(step: McpStep): Promise<McpRun> {
  mcpCalls++;
  const t0 = performance.now();
  const r = await mcp.callTool({ name: step.tool, arguments: step.args });
  const wallMs = performance.now() - t0;
  const blocks = (r.content ?? []) as { type: string; text?: string }[];
  // What the agent reads: the text content blocks. Non-text blocks are noted by type.
  const text = blocks.map((b) => (b.type === "text" ? (b.text ?? "") : `[${b.type} block]`)).join("\n");
  return { step, isError: Boolean(r.isError), text, structured: r.structuredContent !== undefined, wallMs };
}

// ---------- safety ----------

/** Writes may touch ISSUE only: comments, and state or priority changes. */
function assertSafeWrite(task: Task) {
  for (const argv of task.lin) {
    const [a, b, ref, ...rest] = argv;
    const ok =
      a === "issue" &&
      ref === ISSUE &&
      ((b === "comment" && rest[0] === "--body" && rest.length === 2) ||
        (b === "update" && rest.length === 2 && (rest[0] === "--state" || rest[0] === "--priority")));
    if (!ok) fail(`refusing lin write outside the allowed set: ${commandLine(argv)}`);
  }
  for (const s of task.mcp) {
    const keys = Object.keys(s.args).sort().join(",");
    const ok =
      (s.tool === "save_comment" && s.args.issueId === ISSUE && keys === "body,issueId") ||
      (s.tool === "save_issue" && s.args.id === ISSUE && (keys === "id,state" || keys === "id,priority"));
    if (!ok) fail(`refusing MCP write outside the allowed set: ${s.tool} ${JSON.stringify(s.args)}`);
  }
}

// ---------- run ----------

type Variant = "lin" | "lin --json" | "mcp" | "mcp fields";
const VARIANTS: Variant[] = ["lin", "lin --json", "mcp", "mcp fields"];

interface Rep {
  wallMs: number;
  calls: number;
  ok: boolean;
  respBytes: number;
  respTexts: string[];
  linRequests?: number;
  linWallMsTrace?: number;
  linNetworkMs?: number;
  errors: string[];
}

interface VariantResult {
  variant: Variant;
  calls: number;
  requestText: string[];
  reqBytes: number;
  reqTokens: number;
  reps: Rep[];
  medianWallMs: number;
  minWallMs: number;
  maxWallMs: number;
  respBytes: number;
  respBytesVaried: boolean;
  respTokens: number;
  items?: number;
  linGraphqlRequests?: number;
  ok: boolean;
  sample: string[];
}

function plan(task: Task): Partial<Record<Variant, { kind: "lin"; argvs: string[][] } | { kind: "mcp"; steps: McpStep[] }>> {
  const p: ReturnType<typeof plan> = {
    lin: { kind: "lin", argvs: task.lin },
    mcp: { kind: "mcp", steps: task.mcp },
  };
  if (task.linJson && !task.write) p["lin --json"] = { kind: "lin", argvs: task.lin.map((a) => [...a, "--json"]) };
  if (task.mcpFields && !task.write) p["mcp fields"] = { kind: "mcp", steps: task.mcpFields };
  return p;
}

async function runVariant(v: NonNullable<ReturnType<typeof plan>[Variant]>): Promise<Rep> {
  const rep: Rep = { wallMs: 0, calls: 0, ok: true, respBytes: 0, respTexts: [], errors: [] };
  if (v.kind === "lin") {
    rep.linRequests = 0;
    rep.linWallMsTrace = 0;
    rep.linNetworkMs = 0;
    for (const argv of v.argvs) {
      const r = await runLin(argv);
      rep.calls++;
      rep.wallMs += r.wallMs;
      rep.respTexts.push(r.stdout);
      rep.respBytes += bytes(r.stdout);
      rep.linRequests += Number(r.trace?.requests ?? 0);
      rep.linWallMsTrace += Number(r.trace?.wall_ms ?? 0);
      rep.linNetworkMs += Number(r.trace?.network_ms ?? 0);
      if (r.exit !== 0) {
        rep.ok = false;
        rep.errors.push(`exit ${r.exit}: ${r.stderr.trim().slice(0, 300)}`);
      }
    }
  } else {
    for (const step of v.steps) {
      let r: McpRun;
      try {
        r = await runMcp(step);
      } catch (e) {
        rep.calls++;
        rep.ok = false;
        rep.errors.push(scrub(String((e as Error).message ?? e)).slice(0, 300));
        continue;
      }
      rep.calls++;
      rep.wallMs += r.wallMs;
      rep.respTexts.push(r.text);
      rep.respBytes += bytes(r.text);
      if (r.isError) {
        rep.ok = false;
        rep.errors.push(`isError: ${scrub(r.text).slice(0, 300)}`);
      }
    }
  }
  return rep;
}

function requestText(v: NonNullable<ReturnType<typeof plan>[Variant]>): string[] {
  // What the agent writes: a shell command line, or a tool name plus its arguments JSON.
  return v.kind === "lin"
    ? v.argvs.map(commandLine)
    : v.steps.map((s) => `${TOOL_PREFIX}${s.tool} ${JSON.stringify(s.args)}`);
}

async function main() {
  const startedAt = new Date();
  const stamp = startedAt.toISOString().replace(/[:.]/g, "-").replace(/-\d{3}Z$/, "Z");
  mkdirSync(opts.out!, { recursive: true });

  if (!existsSync(LIN)) {
    log("bin/lin not found; building it (npm run build)");
    const b = Bun.spawnSync(["npm", "run", "build"], { cwd: ROOT, stdout: "inherit", stderr: "inherit" });
    if (b.exitCode !== 0) fail("build failed");
  }

  await initTokens();
  log(`tokens: ${tokenMode.exact ? `exact (count_tokens, ${tokenMode.model})` : `approximate, ${tokenMode.method}`}`);

  // ----- upfront -----
  log(`connecting to ${MCP_URL} ...`);
  const m = await connectMcp();
  log(`MCP: ${m.tools.length} tools, connect ${round(m.connectMs)} ms, tools/list ${round(m.listMs)} ms`);

  const primerRun = await runLin(["skill"]);
  if (primerRun.exit !== 0) fail(`lin skill failed: ${primerRun.stderr}`);
  const primer = primerRun.stdout;

  // As a model receives them through Claude Code: prefixed name, description, input schema.
  const anthropicTools: AnthropicTool[] = m.tools.map((t) => ({
    name: TOOL_PREFIX + t.name,
    description: t.description ?? "",
    input_schema: t.inputSchema as Record<string, unknown>,
  }));
  const toolsJson = JSON.stringify(anthropicTools);
  const allTasks = tasks(stamp);
  const usedNames = [...new Set(allTasks.flatMap((t) => [...t.mcp, ...(t.mcpFields ?? [])].map((s) => s.tool)))];
  for (const n of usedNames) if (!m.tools.some((t) => t.name === n)) fail(`MCP server has no tool named ${n}`);
  const usedTools = anthropicTools.filter((t) => usedNames.includes(t.name.slice(TOOL_PREFIX.length)));
  const usedJson = JSON.stringify(usedTools);
  const namesList = anthropicTools.map((t) => t.name).join("\n");

  const upfront = {
    lin: { what: "`lin skill` output (the primer)", bytes: bytes(primer), tokens: await tokens(primer) },
    mcpAll: {
      what: `all ${m.tools.length} tool definitions (name, description, input_schema) as JSON`,
      bytes: bytes(toolsJson),
      tokens: await toolTokens(anthropicTools, toolsJson),
    },
    mcpInstructions: {
      what: "server instructions from initialize (loaded with or without deferral)",
      bytes: bytes(m.instructions),
      tokens: await tokens(m.instructions),
    },
    mcpDeferredNames: {
      what: `the ${m.tools.length} tool names only (deferred listing)`,
      bytes: bytes(namesList),
      tokens: await tokens(namesList),
    },
    mcpDeferredUsed: {
      what: `full definitions of the ${usedTools.length} tools the tasks use (${usedNames.join(", ")})`,
      bytes: bytes(usedJson),
      tokens: await toolTokens(usedTools, usedJson),
    },
  };
  const mcpUpfrontAll = upfront.mcpAll.tokens + upfront.mcpInstructions.tokens;
  const mcpUpfrontDeferred = upfront.mcpDeferredNames.tokens + upfront.mcpDeferredUsed.tokens + upfront.mcpInstructions.tokens;

  // ----- tasks -----
  const writes = allTasks.filter((t) => t.write);
  for (const t of writes) assertSafeWrite(t);
  const results: Record<string, Partial<Record<Variant, Rep[]>>> = {};

  for (const task of allTasks.filter((t) => !t.write)) {
    const p = plan(task);
    const order = VARIANTS.filter((v) => p[v]);
    results[task.id] = {};
    for (let r = 0; r < REPEATS; r++) {
      // Alternate which arm goes first, to spread drift and warm-up over both arms.
      for (const v of r % 2 ? [...order].reverse() : order) {
        const rep = await runVariant(p[v]!);
        (results[task.id]![v] ??= []).push(rep);
      }
    }
    log(`done: ${task.id}`);
  }

  if (!opts["no-writes"]) {
    for (const task of writes) {
      const p = plan(task);
      results[task.id] = {};
      for (const v of ["lin", "mcp"] as const) results[task.id]![v] = [await runVariant(p[v]!)];
      log(`done: ${task.id}`);
    }
  } else log("skipping writes (--no-writes)");

  // ----- leave MYP-13 in the final state -----
  const check = await runLin(["issue", "view", ISSUE, "--json"]);
  let finalState = check.exit === 0 ? (JSON.parse(check.stdout) as { state: string }).state : `unknown (exit ${check.exit})`;
  if (finalState !== FINAL_STATE && !opts["no-writes"]) {
    log(`${ISSUE} is in "${finalState}"; restoring "${FINAL_STATE}"`);
    const fix = await runLin(["issue", "update", ISSUE, "--state", FINAL_STATE]);
    finalState = fix.exit === 0 ? FINAL_STATE : `restore failed (exit ${fix.exit})`;
  }
  await mcp.close().catch(() => {});

  // ----- summarise -----
  const taskOut: Out["tasks"] = [];
  for (const task of allTasks) {
    const p = plan(task);
    const variants: Partial<Record<Variant, VariantResult>> = {};
    for (const v of VARIANTS) {
      const reps = results[task.id]?.[v];
      const pv = p[v];
      if (!reps?.length || !pv) continue;
      const req = requestText(pv);
      const first = reps[0]!;
      const respText = first.respTexts.join("\n");
      const walls = reps.map((x) => x.wallMs);
      const vr: VariantResult = {
        variant: v,
        calls: first.calls,
        requestText: req,
        reqBytes: req.reduce((n, s) => n + bytes(s), 0),
        reqTokens: await tokens(req.join("\n")),
        // Response texts are kept once, in `sample` (first repeat), to keep the raw file small.
        reps: reps.map(({ respTexts: _, ...r }) => ({ ...r, respTexts: [] })),
        medianWallMs: round(median(walls)),
        minWallMs: round(Math.min(...walls)),
        maxWallMs: round(Math.max(...walls)),
        respBytes: first.respBytes,
        respBytesVaried: new Set(reps.map((x) => x.respBytes)).size > 1,
        // Per call, then summed: each tool result is a separate block in the agent's context.
        respTokens: (await Promise.all(first.respTexts.map(tokens))).reduce((a, b) => a + b, 0),
        ok: reps.every((x) => x.ok),
        sample: first.respTexts,
      };
      if (pv.kind === "lin") vr.linGraphqlRequests = first.linRequests;
      if (task.count) {
        vr.items =
          v === "lin" ? task.count.lin(respText) : v === "lin --json" ? task.count.linJson(respText) : task.count.mcp(first.respTexts);
      }
      variants[v] = vr;
    }
    taskOut.push({
      id: task.id,
      description: task.description,
      write: task.write,
      repeats: task.write ? 1 : REPEATS,
      equivalence: task.equivalence,
      variants,
    });
  }

  const sum = (v: Variant, f: (r: VariantResult) => number, fallback?: Variant) =>
    taskOut.reduce((n, t) => {
      const r = t.variants[v] ?? (fallback ? t.variants[fallback] : undefined);
      return n + (r ? f(r) : 0);
    }, 0);
  const totalsFor = (v: Variant, fallback?: Variant) => ({
    calls: sum(v, (r) => r.calls, fallback),
    reqBytes: sum(v, (r) => r.reqBytes, fallback),
    reqTokens: sum(v, (r) => r.reqTokens, fallback),
    respBytes: sum(v, (r) => r.respBytes, fallback),
    respTokens: sum(v, (r) => r.respTokens, fallback),
    medianWallMs: round(sum(v, (r) => r.medianWallMs, fallback)),
  });
  const totals = {
    lin: totalsFor("lin"),
    mcp: totalsFor("mcp"),
    "lin --json": totalsFor("lin --json", "lin"),
    "mcp fields": totalsFor("mcp fields", "mcp"),
  };
  const session = {
    lin: upfront.lin.tokens + totals.lin.respTokens + totals.lin.reqTokens,
    mcpAllUpfront: mcpUpfrontAll + totals.mcp.respTokens + totals.mcp.reqTokens,
    mcpDeferred: mcpUpfrontDeferred + totals.mcp.respTokens + totals.mcp.reqTokens,
  };

  const out = {
    tool: "bench/compare-mcp.ts",
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    repeats: REPEATS,
    writes: !opts["no-writes"],
    tokens: tokenMode.exact
      ? { exact: true, method: "Anthropic count_tokens", model: tokenMode.model, baselineTokens: baseline, calls: anthropicCalls }
      : { exact: false, method: tokenMode.method },
    environment: { platform: process.platform, bun: Bun.version, linBinary: "bin/lin" },
    mcp: {
      url: MCP_URL,
      auth: "personal API key as Authorization: Bearer (accepted)",
      server: m.server,
      toolCount: m.tools.length,
      listPages: m.pages,
      connectMs: round(m.connectMs),
      toolsListMs: round(m.listMs),
      toolPrefix: TOOL_PREFIX,
      usedTools: usedNames,
      instructions: m.instructions,
      tools: m.tools,
    },
    lin: { primer },
    upfront: { ...upfront, mcpAllUpfrontWithInstructions: mcpUpfrontAll, mcpDeferredWithInstructions: mcpUpfrontDeferred },
    tasks: taskOut,
    totals,
    session,
    apiCalls: { linGraphqlRequests: linRequests, mcpToolCalls: mcpCalls, mcpListAndInit: 1 + m.pages, anthropicCountTokens: anthropicCalls },
    finalState: { issue: ISSUE, state: finalState },
  };

  const json = scrub(JSON.stringify(out, null, 2));
  const md = scrub(markdown(out));
  for (const k of [LINEAR_KEY, ANTHROPIC_KEY]) {
    if (k && (json.includes(k) || md.includes(k))) fail("a secret survived scrubbing; nothing written");
  }
  const base = join(opts.out!, stamp);
  writeFileSync(`${base}.json`, json + "\n");
  writeFileSync(`${base}.md`, md);
  rmSync(traceDir, { recursive: true, force: true });
  log(`wrote ${base}.json and ${base}.md`);
  log(
    `upfront tokens: lin ${upfront.lin.tokens}, MCP all ${mcpUpfrontAll}, MCP deferred ${mcpUpfrontDeferred}; ` +
      `task response tokens: lin ${totals.lin.respTokens}, MCP ${totals.mcp.respTokens}; ${ISSUE} is "${finalState}"`,
  );
}

// ---------- markdown ----------

type Out = {
  startedAt: string;
  repeats: number;
  writes: boolean;
  tokens: { exact: boolean; method: string; model?: string };
  mcp: { toolCount: number; connectMs: number; toolsListMs: number; usedTools: string[]; server: unknown };
  upfront: Record<string, { what: string; bytes: number; tokens: number } | number>;
  tasks: {
    id: string;
    description: string;
    write: boolean;
    repeats: number;
    equivalence: string;
    variants: Partial<Record<Variant, VariantResult>>;
  }[];
  totals: Record<Variant, { calls: number; reqBytes: number; reqTokens: number; respBytes: number; respTokens: number; medianWallMs: number }>;
  session: { lin: number; mcpAllUpfront: number; mcpDeferred: number };
  apiCalls: Record<string, number>;
  finalState: { issue: string; state: string };
};

function markdown(o: Out): string {
  const tk = o.tokens.exact ? "tokens" : "~tokens";
  const ratio = (a: number, b: number) => (b ? `${(a / b).toFixed(1)}×` : "n/a");
  const n = (x: number) => x.toLocaleString("en-US");
  const u = o.upfront as Record<string, { what: string; bytes: number; tokens: number }>;
  const allUp = o.upfront.mcpAllUpfrontWithInstructions as number;
  const defUp = o.upfront.mcpDeferredWithInstructions as number;
  const L: string[] = [];
  L.push(`# lin vs Linear MCP: deterministic comparison (${o.startedAt})`, "");
  L.push(
    `No model in the loop. Measures what an agent would read and write for the same jobs. ` +
      `Tokens: **${o.tokens.exact ? `exact, Anthropic count_tokens (${o.tokens.model})` : `approximate, ${o.tokens.method}`}**. ` +
      `Read tasks repeated ${o.repeats}× (median wall time); writes once per arm. MCP: ${o.mcp.toolCount} tools, ` +
      `connect ${o.mcp.connectMs} ms, tools/list ${o.mcp.toolsListMs} ms.`,
    "",
  );

  L.push("## Upfront context", "");
  L.push(`| What the agent loads before doing anything | Bytes | ${tk} |`, "|---|---:|---:|");
  L.push(`| **lin**: ${u.lin!.what} | ${n(u.lin!.bytes)} | **${n(u.lin!.tokens)}** |`);
  L.push(`| **MCP, all upfront** (worst case): ${u.mcpAll!.what} + server instructions | ${n(u.mcpAll!.bytes + u.mcpInstructions!.bytes)} | **${n(allUp)}** |`);
  L.push(`| — tool definitions | ${n(u.mcpAll!.bytes)} | ${n(u.mcpAll!.tokens)} |`);
  L.push(`| — server instructions | ${n(u.mcpInstructions!.bytes)} | ${n(u.mcpInstructions!.tokens)} |`);
  L.push(
    `| **MCP, deferred** (best case, Claude Code ToolSearch): names + ${o.mcp.usedTools.length} used definitions + instructions | ` +
      `${n(u.mcpDeferredNames!.bytes + u.mcpDeferredUsed!.bytes + u.mcpInstructions!.bytes)} | **${n(defUp)}** |`,
  );
  L.push(`| — ${u.mcpDeferredNames!.what} | ${n(u.mcpDeferredNames!.bytes)} | ${n(u.mcpDeferredNames!.tokens)} |`);
  L.push(`| — ${u.mcpDeferredUsed!.what} | ${n(u.mcpDeferredUsed!.bytes)} | ${n(u.mcpDeferredUsed!.tokens)} |`);
  L.push("");
  L.push(
    `MCP upfront / lin upfront: **${ratio(allUp, u.lin!.tokens)}** all upfront, **${ratio(defUp, u.lin!.tokens)}** deferred.`,
    "",
  );

  L.push("## Per task (lin vs MCP, default output)", "");
  L.push(
    `| Task | lin calls | MCP calls | lin resp ${tk} | MCP resp ${tk} | MCP/lin | lin resp bytes | MCP resp bytes | lin req bytes | MCP req bytes | lin median ms | MCP median ms |`,
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  );
  for (const t of o.tasks) {
    const a = t.variants.lin;
    const b = t.variants.mcp;
    if (!a || !b) continue;
    L.push(
      `| ${t.id}${t.write ? " (write)" : ""} | ${a.calls} | ${b.calls} | ${n(a.respTokens)} | ${n(b.respTokens)} | ${ratio(b.respTokens, a.respTokens)} | ` +
        `${n(a.respBytes)} | ${n(b.respBytes)} | ${a.reqBytes} | ${b.reqBytes} | ${a.medianWallMs} | ${b.medianWallMs} |`,
    );
  }
  const tl = o.totals.lin;
  const tm = o.totals.mcp;
  L.push(
    `| **Total** | ${tl.calls} | ${tm.calls} | **${n(tl.respTokens)}** | **${n(tm.respTokens)}** | **${ratio(tm.respTokens, tl.respTokens)}** | ` +
      `${n(tl.respBytes)} | ${n(tm.respBytes)} | ${tl.reqBytes} | ${tm.reqBytes} | ${tl.medianWallMs} | ${tm.medianWallMs} |`,
  );
  L.push("");

  L.push("## Session totals (upfront + all task requests and responses)", "");
  L.push(`| Arm | ${tk} | vs lin |`, "|---|---:|---:|");
  L.push(`| lin | ${n(o.session.lin)} | 1.0× |`);
  L.push(`| MCP, all schemas upfront | ${n(o.session.mcpAllUpfront)} | ${ratio(o.session.mcpAllUpfront, o.session.lin)} |`);
  L.push(`| MCP, deferred (ToolSearch best case) | ${n(o.session.mcpDeferred)} | ${ratio(o.session.mcpDeferred, o.session.lin)} |`);
  L.push("");
  L.push(
    "A single pass over the six tasks; a real session re-sends all of this as context on every later turn " +
      "(cached or not), so the upfront share matters more than these sums show.",
    "",
  );

  L.push("## All variants", "");
  L.push(
    "`lin --json` adds `--json` to the same calls. `mcp fields` passes MCP's `fields` parameter to ask for roughly what lin prints " +
      "(list_issues, get_issue). Totals use the base arm for tasks where a variant is not defined (writes; team-states has no fields option).",
    "",
  );
  L.push(`| Task | Variant | Calls | Req bytes | Resp bytes | Resp ${tk} | Items | Median ms (min–max) | GraphQL reqs (lin) | OK |`);
  L.push("|---|---|---:|---:|---:|---:|---:|---|---:|---|");
  for (const t of o.tasks) {
    for (const v of VARIANTS) {
      const r = t.variants[v];
      if (!r) continue;
      L.push(
        `| ${t.id} | ${v} | ${r.calls} | ${r.reqBytes} | ${n(r.respBytes)}${r.respBytesVaried ? "*" : ""} | ${n(r.respTokens)} | ${r.items ?? ""} | ` +
          `${r.medianWallMs} (${r.minWallMs}–${r.maxWallMs}) | ${r.linGraphqlRequests ?? ""} | ${r.ok ? "yes" : "**no**"} |`,
      );
    }
  }
  L.push("");
  L.push(`| Totals | Calls | Req bytes | Resp bytes | Resp ${tk} | Sum of median ms |`, "|---|---:|---:|---:|---:|---:|");
  for (const v of VARIANTS) {
    const x = o.totals[v];
    L.push(`| ${v} | ${x.calls} | ${n(x.reqBytes)} | ${n(x.respBytes)} | ${n(x.respTokens)} | ${x.medianWallMs} |`);
  }
  L.push("", "`*` response size varied between repeats; the first repeat is reported.", "");

  L.push("## Task equivalence", "");
  for (const t of o.tasks) {
    L.push(`- **${t.id}** (${t.description}). ${t.equivalence}`);
    const cmds = (["lin", "mcp"] as const).map((v) => t.variants[v]?.requestText.map((s) => `\`${s}\``).join(" then ") ?? "not run");
    L.push(`  - lin: ${cmds[0]}`, `  - MCP: ${cmds[1]}`);
    const errs = VARIANTS.flatMap((v) => (t.variants[v]?.reps ?? []).flatMap((r) => r.errors.map((e) => `${v}: ${e}`)));
    for (const e of [...new Set(errs)]) L.push(`  - error: ${e}`);
  }
  L.push("");

  L.push("## Caveats", "");
  L.push(
    o.tokens.exact
      ? `- **Tokens are exact** for ${o.tokens.model} via the free count_tokens endpoint: text = count(message) − count(one-character message); tool definitions = count with \`tools\` − without (includes the API's tool-use system preamble).`
      : "- **Tokens are approximate** (UTF-8 bytes / 4); no ANTHROPIC_API_KEY was set, so count_tokens was not used. JSON with many short keys, UUIDs and timestamps usually tokenizes denser than prose, so the real MCP/lin ratio may differ from the byte ratio. Set ANTHROPIC_API_KEY to get exact counts.",
    "- **Deferred tools.** Claude Code defers MCP tool schemas by default (ToolSearch) and loads only names plus server instructions; each tool's full schema loads when searched. \"All upfront\" is the worst case for MCP (`ENABLE_TOOL_SEARCH=false`, or clients without deferral). The deferred figure is a best case: it leaves out the ToolSearch tool's own definition, the extra ToolSearch turns, and the search results' wrapping.",
    `- **Tool names** are counted with Claude Code's \`${TOOL_PREFIX}\` prefix. lin's arm has no tool-definition cost of its own because it runs through the shell tool the agent already has; that shell tool's definition is not counted for either arm.`,
    "- **Single workspace, tiny data.** One personal workspace with ~13 issues and a handful of comments. Response sizes scale with data: bigger teams and longer descriptions/comments grow MCP's default JSON (descriptions in list results) faster than lin's one-line lists.",
    "- **Network variance.** Wall times are one machine, one network, a few repeats. lin's time includes process start and a fresh TLS connection per call; MCP's reuses one HTTP session (connect and tools/list are timed separately above). MCP calls go through Linear's MCP server, lin's go straight to the GraphQL API.",
    "- **No model in the loop.** These are the bytes an agent would have to read and write for a known-correct call sequence. They do not measure whether a model finds that sequence, how many retries or discovery steps (`--help`, ToolSearch) it takes, or answer quality.",
    "- **Equivalence is approximate**; see the per-task notes. Where an arm returns more information (MCP's extra fields, lin team's labels and members), it is counted as returned, because the agent reads it either way.",
    "- **Requests written** are the command line (`lin ...`) vs the tool name plus arguments JSON; the tool-use wrapper around either is not counted.",
    "",
  );
  L.push(
    `API use this run: ${Object.entries(o.apiCalls).map(([k, v]) => `${k} ${v}`).join(", ")}. ` +
      `Writes ${o.writes ? "on" : "skipped"}; ${o.finalState.issue} ended in "${o.finalState.state}".`,
    "",
  );
  return L.join("\n");
}

main().catch((e) => fail(String((e as Error)?.stack ?? e)));
