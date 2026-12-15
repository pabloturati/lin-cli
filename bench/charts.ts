/**
 * Turns an experiments file (bench/experiments.ts) into derived numbers, standalone SVG charts and
 * markdown tables. No network.
 *
 *   npx bun bench/charts.ts bench/results/<stamp>-experiments.json --charts <dir> [--tables <file>]
 *
 * Writes <stamp>-derived.json next to the input. Token figures are bytes/4 ("~tokens") unless a column
 * says o200k (OpenAI's o200k_base via gpt-tokenizer) or claudeLegacy (@anthropic-ai/tokenizer, pre-Claude 3):
 * offline cross-checks, neither is the tokenizer of current Claude models.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";

const { values: opts, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: { charts: { type: "string" }, tables: { type: "string" } },
});
const input = positionals[0];
if (!input || !opts.charts) {
  process.stderr.write("usage: bun bench/charts.ts <experiments.json> --charts <dir> [--tables <file>]\n");
  process.exit(2);
}

type T = { approx: number; o200k?: number; claudeLegacy?: number };
// The experiments file is plain JSON written by bench/experiments.ts; typed loosely on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const D = JSON.parse(readFileSync(input, "utf8")) as any;
const E = D.experiments;
const WINDOW = 200_000;

// ---------- formatting ----------

const n = (x: number) => Math.round(x).toLocaleString("en-US");
const f1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const x1 = (a: number, b: number) => `${f1(a / b)}×`;
const pct = (a: number, b: number) => `${(Math.round((a / b) * 1000) / 10).toFixed(1)}%`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- themes ----------
//
// Linear-inspired, dark first. Surfaces, inks and lines are linear.app's own theme tokens (bg-level-0/1,
// border-primary, text-primary/secondary/tertiary, line-primary/secondary). Series: lin takes Linear's
// accent (#7170ff; a darker step on white) with cool neighbours for its JSON modes; MCP takes warm,
// muted tones. Deferred-tool variants are a softer step of their MCP hue and are drawn dashed.
// Checked with the dataviz skill's validator, per chart (neighbouring end labels and bars; all pairs in
// the scatter): ΔE ≥ 15 for normal vision, ≥ 8 under protan/deutan except one light pair at 7.7 that
// direct labels carry; every mark ≥ 3:1 on its canvas, text ≥ 4.5:1. The two soft dark steps sit above
// the validator's dark lightness band on purpose (pastel reads as "softer" on near-black).

type Tone = "lin" | "linJson" | "linJsonFields" | "mcp" | "mcpDeferred" | "mcpFields" | "mcpFieldsDeferred";
type Theme = Record<Tone, string> & {
  name: "dark" | "light";
  surface: string;
  raised: string;
  border: string;
  ink: string;
  ink2: string;
  muted: string;
  grid: string;
  axis: string;
  neutral: string;
  good: string;
  critical: string;
  onMark: string;
};

const DARK: Theme = {
  name: "dark",
  surface: "#0f1011",
  raised: "#161718",
  border: "#23252a",
  ink: "#f7f8f8",
  ink2: "#d0d6e0",
  muted: "#8a8f98",
  grid: "#202122",
  axis: "#37393a",
  lin: "#7170ff",
  linJson: "#0ca3cf",
  linJsonFields: "#10b6a2",
  mcp: "#f07020",
  mcpDeferred: "#ecbc65",
  mcpFields: "#b85587",
  mcpFieldsDeferred: "#daaefa",
  neutral: "#62666d",
  good: "#27a644",
  critical: "#eb5757",
  onMark: "#ffffff",
};

const LIGHT: Theme = {
  name: "light",
  surface: "#ffffff",
  raised: "#f8f8f8",
  border: "#e9e8ea",
  ink: "#282a30",
  ink2: "#3c4149",
  muted: "#6f6e77",
  grid: "#eaeaeb",
  axis: "#d4d4d6",
  lin: "#5446c7",
  linJson: "#0a97c7",
  linJsonFields: "#229c73",
  mcp: "#c33f07",
  mcpDeferred: "#bd8630",
  mcpFields: "#912856",
  mcpFieldsDeferred: "#a65498",
  neutral: "#86848d",
  good: "#27a644",
  critical: "#eb5757",
  onMark: "#ffffff",
};

/** The theme being drawn; set by the render loop at the bottom. */
let C: Theme = DARK;
const DASHED: ReadonlySet<Tone> = new Set(["mcpDeferred", "mcpFieldsDeferred"]);
const dash = (t: Tone) => (DASHED.has(t) ? ` stroke-dasharray="6 4"` : "");

// Inter where it is installed; GitHub serves SVGs through <img>, which cannot load web fonts, so the
// stack falls back to the system UI font. Layout assumes the wider of the two (SF Pro).
const FONT = `Inter, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif`;

// ---------- svg primitives ----------

function doc(w: number, h: number, title: string, desc: string, body: string[]): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d" font-family="${FONT}">`,
    `<title id="t">${esc(title)}</title>`,
    `<desc id="d">${esc(desc)}</desc>`,
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${C.surface}" stroke="${C.border}"/>`,
    ...body,
    `</svg>`,
    "",
  ].join("\n");
}

/** `halo` rings the glyphs in the canvas colour, for a label that sits on a gridline. */
const text = (x: number, y: number, s: string, o: { size?: number; fill?: string; anchor?: string; weight?: number; italic?: boolean; spacing?: number; halo?: boolean } = {}) =>
  `<text x="${f1(x)}" y="${f1(y)}" font-size="${o.size ?? 12}" fill="${o.fill ?? C.ink}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.weight ? ` font-weight="${o.weight}"` : ""}${o.italic ? ` font-style="italic"` : ""}${o.spacing ? ` letter-spacing="${o.spacing}"` : ""}${o.halo ? ` stroke="${C.surface}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ""}>${esc(s)}</text>`;

/** Title and subtitle. A subtitle too long for one line at 13px (sized for SF Pro, 0.56em a character) is set smaller. */
function header(title: string, subtitle: string[], W: number, x = 24): string[] {
  const out = [text(x, 38, title, { size: 18, weight: 600, spacing: -0.2 })];
  subtitle.forEach((s, i) => {
    const size = Math.min(13, Math.floor(((W - 2 * x) / (s.length * 0.56)) * 2) / 2);
    out.push(text(x, 60 + i * 18, s, { size, fill: C.muted }));
  });
  return out;
}

/** Wraps text at word boundaries to about `max` characters per line. */
function wrap(lines: string[], max: number): string[] {
  const out: string[] = [];
  for (const line of lines) {
    let cur = "";
    for (const w of line.split(" ")) {
      if (cur && (cur + " " + w).length > max) {
        out.push(cur);
        cur = w;
      } else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) out.push(cur);
  }
  return out;
}

let footerLines = 0;
/** Footnotes, 11px, wrapped at 5.6px a character: Inter and SF Pro (the fallback) set about 5.3. */
function footer(lines: string[], y: number, x = 24, W = 820): string[] {
  const wrapped = wrap(lines, Math.floor((W - 2 * x) / 5.6));
  footerLines = wrapped.length;
  return wrapped.map((s, i) => text(x, y + i * 16, s, { size: 11, fill: C.muted }));
}

function niceMax(max: number, steps = 5): { top: number; step: number } {
  const raw = max / steps;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}

const tick = (v: number) => (v >= 10_000 ? `${v / 1000}K` : n(v));

/** A bar with a 4px rounded data end and a square baseline end (horizontal). */
function hbar(x: number, y: number, w: number, h: number, fill: string, tip: string): string {
  const r = Math.min(4, w / 2, h / 2);
  if (w <= 0) return "";
  const d = `M${f1(x)},${f1(y)} H${f1(x + w - r)} Q${f1(x + w)},${f1(y)} ${f1(x + w)},${f1(y + r)} V${f1(y + h - r)} Q${f1(x + w)},${f1(y + h)} ${f1(x + w - r)},${f1(y + h)} H${f1(x)} Z`;
  return `<path d="${d}" fill="${fill}"><title>${esc(tip)}</title></path>`;
}

function legend(items: { label: string; color: string; kind?: "line" | "box" | "dot" }[], x: number, y: number, maxW = 760): string[] {
  const out: string[] = [];
  let cx = x;
  let cy = y;
  for (const it of items) {
    const w = 22 + it.label.length * 6.8 + 18;
    if (cx + w > x + maxW) {
      cx = x;
      cy += 18;
    }
    if (it.kind === "line") out.push(`<line x1="${cx}" y1="${cy - 4}" x2="${cx + 16}" y2="${cy - 4}" stroke="${it.color}" stroke-width="2" stroke-linecap="round"/>`);
    else if (it.kind === "dot") out.push(`<circle cx="${cx + 5}" cy="${cy - 4}" r="4" fill="${it.color}"/>`);
    else out.push(`<rect x="${cx}" y="${cy - 9}" width="10" height="10" rx="3" fill="${it.color}"/>`);
    out.push(text(cx + (it.kind === "line" ? 22 : 16), cy, it.label, { size: 12, fill: C.ink2 }));
    cx += w;
  }
  return out;
}

// ---------- derived numbers ----------

const A = E.anatomy;
const M = A.mcp;
const L = A.lin;
const USED = ["list_issues", "get_issue", "list_comments", "list_issue_statuses", "save_issue", "save_comment"];
const toolTok = (name: string): T => M.perTool.find((t: { name: string }) => t.name === name).tokens;
const sumT = (ts: T[]): T => ({
  approx: ts.reduce((a, t) => a + t.approx, 0),
  o200k: ts.reduce((a, t) => a + (t.o200k ?? 0), 0),
  claudeLegacy: ts.reduce((a, t) => a + (t.claudeLegacy ?? 0), 0),
});
const addT = (...ts: T[]) => sumT(ts);

const upfront = {
  linSkillMeta: L.skillMetadataTokens as T,
  linPrimer: L.primerTokens as T,
  linSkillMd: L.skillMdTokens as T,
  linManual: addT(L.primerTokens, { approx: L.helpTokens, o200k: L.help.reduce((a: number, h: { tokens: T }) => a + (h.tokens.o200k ?? 0), 0), claudeLegacy: L.help.reduce((a: number, h: { tokens: T }) => a + (h.tokens.claudeLegacy ?? 0), 0) }),
  mcpNamesPlusInstructions: addT(M.namesOnlyTokens, M.instructionsTokens),
  mcpUsedDefs: sumT(USED.map(toolTok)),
  mcpReadonly: addT(M.readonlyEndpoint.tokens, M.readonlyEndpoint.instructionsTokens),
  mcpAll: addT(M.allToolsTokens, M.instructionsTokens),
};
const mcpDeferredFull = addT(upfront.mcpNamesPlusInstructions, upfront.mcpUsedDefs);

// Session: cumulative context per configuration.
type Row = { step: number; id: string; write: boolean; calls: number; tools: string[]; reqTokens: T; respTokens: T; wallMs: number; ok: boolean };
const S = E.session;
const arms: Record<string, Row[]> = S.arms;
type Method = "approx" | "o200k";

interface Config {
  key: string;
  label: string;
  arm: string;
  tone: Tone;
  /** Upfront at step 0. */
  upfront: (m: Method) => number;
  /** Tool definitions loaded on first use (deferred). */
  deferred: boolean;
}
const CONFIGS: Config[] = [
  { key: "lin", label: "lin (compact text)", arm: "lin", tone: "lin", upfront: (m) => upfront.linPrimer[m] ?? 0, deferred: false },
  { key: "linJson", label: "lin --json", arm: "lin --json", tone: "linJson", upfront: (m) => upfront.linPrimer[m] ?? 0, deferred: false },
  { key: "mcpUpfront", label: "MCP default, all tools upfront", arm: "mcp", tone: "mcp", upfront: (m) => upfront.mcpAll[m] ?? 0, deferred: false },
  { key: "mcpDeferred", label: "MCP default, deferred tools", arm: "mcp", tone: "mcpDeferred", upfront: (m) => upfront.mcpNamesPlusInstructions[m] ?? 0, deferred: true },
  { key: "mcpFieldsDeferred", label: "MCP fields, deferred tools", arm: "mcp fields", tone: "mcpFieldsDeferred", upfront: (m) => upfront.mcpNamesPlusInstructions[m] ?? 0, deferred: true },
  { key: "mcpFieldsUpfront", label: "MCP fields, all tools upfront", arm: "mcp fields", tone: "mcpFields", upfront: (m) => upfront.mcpAll[m] ?? 0, deferred: false },
];

function curve(c: Config, m: Method) {
  const rows = arms[c.arm]!;
  const seen = new Set<string>();
  let ctx = c.upfront(m);
  let defs = c.upfront(m);
  const points = [{ step: 0, context: ctx, defs }];
  let processed = ctx; // the turn that decides on step 1 reads the upfront context
  for (const r of rows) {
    if (c.deferred) {
      for (const t of r.tools) {
        if (t !== "shell" && !seen.has(t)) {
          seen.add(t);
          const add = toolTok(t)[m] ?? 0;
          ctx += add;
          defs += add;
        }
      }
    }
    ctx += (r.reqTokens[m] ?? 0) + (r.respTokens[m] ?? 0);
    points.push({ step: r.step, context: ctx, defs });
    processed += ctx; // the next turn reads everything so far
  }
  const perStep = (ctx - defs) / rows.length;
  return { points, final: ctx, defs, perStep, processed };
}

const curves = Object.fromEntries(
  (["approx", "o200k"] as Method[]).map((m) => [m, Object.fromEntries(CONFIGS.map((c) => [c.key, curve(c, m)]))]),
) as Record<Method, Record<string, ReturnType<typeof curve>>>;

/** Steps until the definitions are half of the context, at the session's mean per-step cost. */
const halfStep = (k: string, m: Method = "approx") => {
  const c = curves[m][k]!;
  return c.defs / c.perStep;
};
/**
 * Steps until `big` (larger upfront, smaller cost per step) has paid back its upfront against `small`,
 * at the session's mean cost per step. Null when `big` is not cheaper per step (it never catches up).
 */
function breakEven(big: string, small: string, m: Method = "approx"): number | null {
  const B = curves[m][big]!;
  const S1 = curves[m][small]!;
  const d = S1.perStep - B.perStep;
  return d <= 0 ? null : Math.round((B.defs - S1.defs) / d);
}

// Spectrum totals over the tasks that have every mode (my-open-issues uses MCP's exact-parity calls).
const SP = E.spectrum as { id: string; description: string; note: string; variants: { name: string; calls: number; respBytes: number; respTokens: T; items?: number; wallMs: number; linRequests?: number; linComplexity?: number; linBytesReceived?: number; reqBytes: number }[] }[];
const spv = (task: string, name: string) => SP.find((t) => t.id === task)!.variants.find((v) => v.name === name);
const DECOMP_TASKS = ["my-open-issues", "view-issue", "view-issue-comments", "filter-team-done"];
const DECOMP: { key: string; label: string; tone: Tone; pick: (task: string) => string }[] = [
  { key: "mcp", label: "MCP default", tone: "mcp", pick: (t) => (t === "my-open-issues" ? "mcp exact (4 calls)" : "mcp") },
  { key: "linJson", label: "lin --json", tone: "linJson", pick: () => "lin --json" },
  { key: "mcpFields", label: "MCP with fields", tone: "mcpFields", pick: (t) => (t === "my-open-issues" ? "mcp exact fields (4 calls)" : "mcp fields") },
  { key: "linJsonFields", label: "lin --json --fields", tone: "linJsonFields", pick: () => "lin --json --fields" },
  { key: "lin", label: "lin (compact text)", tone: "lin", pick: () => "lin" },
];
const decomp = DECOMP.map((d) => {
  const vs = DECOMP_TASKS.map((t) => spv(t, d.pick(t))!);
  return { ...d, tokens: sumT(vs.map((v) => v.respTokens)), bytes: vs.reduce((a, v) => a + v.respBytes, 0), calls: vs.reduce((a, v) => a + v.calls, 0) };
});
const dget = (k: string) => decomp.find((d) => d.key === k)!;

// Scaling: least-squares slope and intercept, per variant, in bytes and tokens.
const SC = E.scaling;
const SCALE_VARIANTS: { key: string; label: string; tone: Tone }[] = [
  { key: "mcp", label: "MCP default", tone: "mcp" },
  { key: "lin --json", label: "lin --json", tone: "linJson" },
  { key: "mcp fields", label: "MCP with fields", tone: "mcpFields" },
  { key: "lin --json --fields", label: "lin --json --fields", tone: "linJsonFields" },
  { key: "lin", label: "lin (compact text)", tone: "lin" },
];
function fit(xs: number[], ys: number[]) {
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const b = xs.reduce((a, x, i) => a + (x - mx) * (ys[i]! - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const ss = ys.reduce((a, y, i) => a + (y - (my - b * mx + b * xs[i]!)) ** 2, 0);
  const st = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  return { slope: b, intercept: my - b * mx, r2: 1 - ss / st };
}
const scaleFits = SCALE_VARIANTS.map((v) => {
  const xs = SC.rows.map((r: { n: number }) => r.n);
  const get = (r: { variants: Record<string, { respBytes: number; respTokens: T }> }) => r.variants[v.key]!;
  return {
    ...v,
    bytes: fit(xs, SC.rows.map((r: never) => get(r).respBytes)),
    approx: fit(xs, SC.rows.map((r: never) => get(r).respTokens.approx)),
    o200k: fit(xs, SC.rows.map((r: never) => get(r).respTokens.o200k ?? 0)),
  };
});
const project = (k: string, N: number, m: "approx" | "o200k" | "bytes" = "approx") => {
  const f = scaleFits.find((s) => s.key === k)![m];
  return f.intercept + f.slope * N;
};

// Per-issue (N = all): description bytes vs per-issue bytes.
const PI = SC.perIssue as { identifier: string; descriptionBytes: number; lin: { bytes: number }; linJson: { bytes: number }; linJsonFields: { bytes: number }; mcp: { bytes: number; tokens: T }; mcpFields: { bytes: number } }[];

// Latency.
const LAT = E.latency.series as Record<string, { n: number; min: number; p50: number; p90: number; p95: number; max: number; mean: number; samples: number[] }>;

// Errors.
type Outcome = "works" | "error+options" | "error" | "silent-empty";
const ERR = E.errors.cases as {
  id: string;
  mistake: string;
  lin: { command: string; exit: number; errorCode: string | null; stdout: string; stderr: string; tokens: T; items: number; requests: number };
  mcp: { call: string; isError: boolean; thrown: boolean; text: string; tokens: T; items?: number };
}[];
function outcome(side: "lin" | "mcp", c: (typeof ERR)[number]): Outcome {
  if (side === "lin") {
    if (c.lin.exit === 0) return c.lin.items > 0 ? "works" : "silent-empty";
    return /hint: valid|"hint":"valid|hint: use /.test(c.lin.stderr) ? "error+options" : "error";
  }
  if (!c.mcp.isError) return (c.mcp.items ?? 0) > 0 ? "works" : "silent-empty";
  return /expected one of/.test(c.mcp.text) ? "error+options" : "error";
}
const outcomes = ERR.map((c) => ({ id: c.id, mistake: c.mistake, lin: outcome("lin", c), mcp: outcome("mcp", c) }));
const countOut = (side: "lin" | "mcp", o: Outcome) => outcomes.filter((x) => x[side] === o).length;

// Tokenizer cross-check: o200k / approx and legacy / approx per content type.
const sessTot = (arm: string, m: Method | "claudeLegacy") => arms[arm]!.reduce((a, r) => a + (r.respTokens[m] ?? 0), 0);
const TOKX = [
  { label: "MCP tool definitions (66)", t: M.allToolsTokens as T },
  { label: "MCP server instructions", t: M.instructionsTokens as T },
  { label: "lin primer", t: L.primerTokens as T },
  { label: "lin output, compact text (session)", t: { approx: sessTot("lin", "approx"), o200k: sessTot("lin", "o200k"), claudeLegacy: sessTot("lin", "claudeLegacy") } },
  { label: "lin --json output (session)", t: { approx: sessTot("lin --json", "approx"), o200k: sessTot("lin --json", "o200k"), claudeLegacy: sessTot("lin --json", "claudeLegacy") } },
  { label: "MCP fields output (session)", t: { approx: sessTot("mcp fields", "approx"), o200k: sessTot("mcp fields", "o200k"), claudeLegacy: sessTot("mcp fields", "claudeLegacy") } },
  { label: "MCP default output (session)", t: { approx: sessTot("mcp", "approx"), o200k: sessTot("mcp", "o200k"), claudeLegacy: sessTot("mcp", "claudeLegacy") } },
];

// ---------- charts ----------

/** Draws every chart in the current theme `C`. */
function renderCharts(): Record<string, string> {
  const charts: Record<string, string> = {};

  // C1: upfront context.
  {
    const rows = [
      { label: "lin: skill name + description (Claude Code skill)", v: upfront.linSkillMeta.approx, c: C.lin },
      { label: "lin: primer (lin skill)", v: upfront.linPrimer.approx, c: C.lin },
      { label: "lin: whole manual (primer + 19 --help pages)", v: upfront.linManual.approx, c: C.lin },
      { label: "MCP: deferred listing (66 names + instructions)", v: upfront.mcpNamesPlusInstructions.approx, c: C.mcp },
      { label: "MCP: deferred + the 6 tools this workflow uses", v: mcpDeferredFull.approx, c: C.mcp },
      { label: "MCP: read-only endpoint (36 tools) upfront", v: upfront.mcpReadonly.approx, c: C.mcp },
      { label: "MCP: all 66 tools upfront", v: upfront.mcpAll.approx, c: C.mcp },
    ];
    const W = 820;
    const left = 340;
    const top = 96;
    const rowH = 34;
    const plotW = W - left - 90;
    const { top: max, step } = niceMax(28_000, 7);
    const sx = (v: number) => left + (v / max) * plotW;
    const body = header("What an agent loads before its first Linear call", [
      "Approximate tokens (UTF-8 bytes ÷ 4). Linear's MCP server and lin 0.2.0, measured 2026-12-15.",
    ], W);
    const plotBottom = top + rows.length * rowH;
    for (let v = 0; v <= max; v += step) {
      body.push(`<line x1="${f1(sx(v))}" y1="${top - 6}" x2="${f1(sx(v))}" y2="${plotBottom}" stroke="${C.grid}" stroke-width="1"/>`);
      body.push(text(sx(v), plotBottom + 16, tick(v), { size: 11, fill: C.muted, anchor: "middle" }));
    }
    rows.forEach((r, i) => {
      const y = top + i * rowH + 6;
      body.push(text(left - 10, y + 15, r.label, { size: 12, anchor: "end", fill: C.ink2 }));
      body.push(hbar(left, y, sx(r.v) - left, 22, r.c, `${r.label}: ${n(r.v)} ~tokens (${pct(r.v, WINDOW)} of 200k)`));
      body.push(text(sx(r.v) + 6, y + 15, n(r.v), { size: 12, weight: 500 }));
    });
    body.push(`<line x1="${left}" y1="${top - 6}" x2="${left}" y2="${plotBottom}" stroke="${C.axis}"/>`);
    body.push(...footer([
      `Share of a 200,000-token window: all 66 MCP tools ${pct(upfront.mcpAll.approx, WINDOW)}, read-only endpoint ${pct(upfront.mcpReadonly.approx, WINDOW)}, lin primer ${pct(upfront.linPrimer.approx, WINDOW)}.`,
      "Deferred = Claude Code's tool search: names load first, a tool's schema when it is first used. Its own tool and extra turns are not counted.",
      "lin runs through the shell tool the agent already has; that tool's definition is not counted for either side.",
    ], plotBottom + 40, 24, W));
    charts["01-upfront-context.svg"] = doc(W, plotBottom + 40 + footerLines * 16 + 10, "What an agent loads before its first Linear call", rows.map((r) => `${r.label}: ${n(r.v)}`).join("; "), body);
  }

  // C2: tool-definition anatomy.
  {
    const per = M.perTool as { name: string; tokens: T; readOnly: boolean }[];
    const top20 = per.slice(0, 20).map((t, i) => ({ ...t, rank: i + 1 }));
    const extra = per.map((t, i) => ({ ...t, rank: i + 1 })).filter((t) => t.rank > 20 && USED.includes(t.name));
    const rows = [...top20, ...extra];
    const W = 820;
    const left = 246;
    const top = 108;
    const rowH = 21;
    const plotW = W - left - 80;
    const { top: max, step } = niceMax(2600, 6);
    const sx = (v: number) => left + (v / max) * plotW;
    const total = M.allToolsTokens.approx;
    const top5 = per.slice(0, 5).reduce((a, t) => a + t.tokens.approx, 0);
    const usedSum = upfront.mcpUsedDefs.approx;
    const body = header("Linear MCP: the 20 largest of 66 tool definitions", [
      `All 66 definitions: ${n(total)} ~tokens. The 5 largest are ${pct(top5, total)} of that; the 6 tools an issue workflow uses are ${pct(usedSum, total)}.`,
    ], W);
    body.push(...legend([{ label: "Used in the 20-step issue workflow", color: C.mcp }, { label: "Not used", color: C.neutral }], 24, 90));
    const gap = extra.length ? 18 : 0;
    const plotBottom = top + rows.length * rowH + gap;
    for (let v = 0; v <= max; v += step) {
      body.push(`<line x1="${f1(sx(v))}" y1="${top - 4}" x2="${f1(sx(v))}" y2="${plotBottom}" stroke="${C.grid}"/>`);
      body.push(text(sx(v), plotBottom + 16, tick(v), { size: 11, fill: C.muted, anchor: "middle" }));
    }
    rows.forEach((r, i) => {
      const y = top + i * rowH + (r.rank > 20 ? gap : 0) + 3;
      const used = USED.includes(r.name);
      body.push(text(left - 10, y + 12, `${r.rank}. ${r.name}`, { size: 12, anchor: "end", fill: C.ink2 }));
      body.push(hbar(left, y, sx(r.tokens.approx) - left, 15, used ? C.mcp : C.neutral, `${r.name}: ${n(r.tokens.approx)} ~tokens${used ? " (used)" : ""}`));
      body.push(text(sx(r.tokens.approx) + 6, y + 12, n(r.tokens.approx), { size: 11, fill: C.muted }));
    });
    if (extra.length) body.push(text(left - 10, top + 20 * rowH + 13, "…", { size: 12, anchor: "end", fill: C.ink2 }));
    body.push(`<line x1="${left}" y1="${top - 4}" x2="${left}" y2="${plotBottom}" stroke="${C.axis}"/>`);
    body.push(...footer([
      "Each definition as Claude Code sends it: prefixed name (mcp__linear__…), description and JSON input schema; ~tokens = bytes ÷ 4.",
      `Not shown: ranks 21–66 except the used ones (${n(total - per.slice(0, 20).reduce((a, t) => a + t.tokens.approx, 0))} ~tokens together). tools/list on mcp.linear.app/mcp, 2026-12-15.`,
    ], plotBottom + 40, 24, W));
    charts["02-tool-definitions.svg"] = doc(W, plotBottom + 40 + footerLines * 16 + 10, "Linear MCP: the 20 largest of 66 tool definitions", rows.map((r) => `${r.name} ${r.tokens.approx}`).join("; "), body);
  }

  // Line chart helper.
  function lineChart(o: {
    file: string;
    title: string;
    subtitle: string[];
    xLabel: string;
    yLabel: string;
    xs: number[];
    xMax: number;
    xTicks: number[];
    yMax: number;
    series: { label: string; tone: Tone; ys: number[]; projectedFrom?: number; endLabel?: string }[];
    notes: string[];
    refLine?: { y: number; label: string };
    projectedFrom?: number;
    yFmt?: (v: number) => string;
    W?: number;
    rightPad?: number;
    markers?: boolean;
    refLabelX?: number;
  }) {
    const W = o.W ?? 820;
    const left = 74;
    const right = o.rightPad ?? 210;
    const top = 96;
    const H = 330;
    const plotW = W - left - right;
    const { top: ymax, step } = niceMax(o.yMax, 5);
    const sx = (x: number) => left + (x / o.xMax) * plotW;
    const sy = (y: number) => top + H - (y / ymax) * H;
    const body = header(o.title, o.subtitle, W);
    if (o.projectedFrom !== undefined) {
      body.push(`<rect x="${f1(sx(o.projectedFrom))}" y="${top}" width="${f1(sx(o.xMax) - sx(o.projectedFrom))}" height="${H}" fill="${C.raised}"/>`);
      body.push(text(sx(o.projectedFrom) + 6, top + 14, "projected at the session's mean cost per step", { size: 11, fill: C.muted, italic: true }));
    }
    for (let v = 0; v <= ymax + 1e-9; v += step) {
      body.push(`<line x1="${left}" y1="${f1(sy(v))}" x2="${f1(sx(o.xMax))}" y2="${f1(sy(v))}" stroke="${C.grid}"/>`);
      body.push(text(left - 8, sy(v) + 4, (o.yFmt ?? tick)(v), { size: 11, fill: C.muted, anchor: "end" }));
    }
    for (const x of o.xTicks) body.push(text(sx(x), top + H + 17, String(x), { size: 11, fill: C.muted, anchor: "middle" }));
    body.push(`<line x1="${left}" y1="${top + H}" x2="${f1(sx(o.xMax))}" y2="${top + H}" stroke="${C.axis}"/>`);
    body.push(text(left + plotW / 2, top + H + 36, o.xLabel, { size: 12, fill: C.muted, anchor: "middle" }));
    body.push(`<text transform="translate(18 ${f1(top + H / 2)}) rotate(-90)" font-size="12" fill="${C.muted}" text-anchor="middle">${esc(o.yLabel)}</text>`);
    if (o.refLine) {
      body.push(`<line x1="${left}" y1="${f1(sy(o.refLine.y))}" x2="${f1(sx(o.xMax))}" y2="${f1(sy(o.refLine.y))}" stroke="${C.muted}" stroke-width="1"/>`);
      body.push(text(sx(o.refLabelX ?? 0) + 6, sy(o.refLine.y) - 6, o.refLine.label, { size: 11, fill: C.muted }));
    }
    // End labels, nudged apart when they collide, with leader lines.
    const ends = o.series.map((s) => ({ s, y: sy(s.ys[s.ys.length - 1]!), x: sx(o.xs[s.ys.length - 1]!) }));
    const order = [...ends].sort((a, b) => a.y - b.y);
    for (let i = 1; i < order.length; i++) if (order[i]!.y - order[i - 1]!.y < 15) order[i]!.y = order[i - 1]!.y + 15;
    for (const s of o.series) {
      const color = C[s.tone];
      const proj = s.projectedFrom ?? o.projectedFrom;
      const pts = s.ys.map((y, i) => [sx(o.xs[i]!), sy(y)] as const);
      const solid = proj === undefined ? pts : pts.filter((_, i) => o.xs[i]! <= proj);
      const dim = proj === undefined ? [] : pts.filter((_, i) => o.xs[i]! >= proj);
      const path = (ps: readonly (readonly [number, number])[]) => ps.map((p, i) => `${i ? "L" : "M"}${f1(p[0])},${f1(p[1])}`).join(" ");
      body.push(`<path d="${path(solid)}" fill="none" stroke="${color}" stroke-width="2"${dash(s.tone)} stroke-linejoin="round" stroke-linecap="round"><title>${esc(s.label)}</title></path>`);
      if (dim.length > 1) body.push(`<path d="${path(dim)}" fill="none" stroke="${color}" stroke-opacity="0.6" stroke-width="2"${dash(s.tone)} stroke-linejoin="round" stroke-linecap="round"/>`);
      if (o.markers) for (const [i, p] of pts.entries()) body.push(`<circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="4" fill="${color}" stroke="${C.surface}" stroke-width="2"><title>${esc(`${s.label}: x=${o.xs[i]}, ${n(s.ys[i]!)}`)}</title></circle>`);
      const e = ends.find((x) => x.s === s)!;
      const last = pts[pts.length - 1]!;
      body.push(`<circle cx="${f1(last[0])}" cy="${f1(last[1])}" r="4" fill="${color}" stroke="${C.surface}" stroke-width="2"/>`);
      if (Math.abs(e.y - last[1]) > 2) body.push(`<line x1="${f1(last[0] + 5)}" y1="${f1(last[1])}" x2="${f1(e.x + 10)}" y2="${f1(e.y - 4)}" stroke="${C.axis}"/>`);
      body.push(text(e.x + 12, e.y, s.endLabel ?? `${s.label}: ${n(s.ys[s.ys.length - 1]!)}`, { size: 12, fill: C.ink2 }));
    }
    body.push(...footer(o.notes, top + H + 62, 24, W));
    charts[o.file] = doc(W, top + H + 62 + footerLines * 16 + 12, o.title, o.series.map((s) => `${s.label}: ${s.ys.map((y) => Math.round(y)).join(", ")}`).join("; "), body);
  }

  // C3: session context.
  {
    const keys = ["mcpUpfront", "mcpDeferred", "mcpFieldsDeferred", "linJson", "lin"];
    const series = keys.map((k) => {
      const c = CONFIGS.find((x) => x.key === k)!;
      const pts = curves.approx[k]!.points;
      return { label: c.label, tone: c.tone, ys: pts.map((p) => p.context), endLabel: `${n(pts[pts.length - 1]!.context)}  ${c.label}` };
    });
    lineChart({
      file: "03-session-context.svg",
      title: "Linear context in a scripted 20-step issue session",
      subtitle: ["~Tokens the agent holds after each step: tool definitions or primer, plus every call it wrote and every result it read."],
      xLabel: "Step",
      yLabel: "~Tokens in context",
      xs: [...Array(21).keys()],
      xMax: 20,
      xTicks: [0, 5, 10, 15, 20],
      yMax: 56_000,
      series,
      W: 860,
      rightPad: 300,
      notes: [
        "Same 20 steps per arm (12 reads, 8 writes on one test issue), run live once per arm. No model in the loop: the calls are scripted.",
        "Deferred: tool names + instructions at step 0, each tool's schema when first used; tool search itself not counted (best case for MCP).",
        "lin: the 490-token primer at step 0. ~tokens = bytes ÷ 4; an o200k cross-check is in the tables.",
      ],
    });
  }

  // C4: definitions share, measured and projected.
  {
    const keys = ["mcpUpfront", "mcpFieldsUpfront", "mcpFieldsDeferred", "lin"];
    const xs = [...Array(81).keys()];
    const series = keys.map((k) => {
      const c = CONFIGS.find((x) => x.key === k)!;
      const cv = curves.approx[k]!;
      const ys = xs.map((x) => {
        if (x <= 20) {
          const p = cv.points[x]!;
          return (p.defs / p.context) * 100;
        }
        const ctx = cv.final + cv.perStep * (x - 20);
        return (cv.defs / ctx) * 100;
      });
      const label = k === "lin" ? "lin: share that is the primer" : `${c.label}: share that is definitions`;
      const short: Record<string, string> = { mcpUpfront: "MCP default, upfront", mcpFieldsUpfront: "MCP fields, upfront", mcpFieldsDeferred: "MCP fields, deferred", lin: "lin (primer)" };
      return { label, tone: c.tone, ys, endLabel: `${Math.round(ys[80]!)}%  ${short[k]}` };
    });
    lineChart({
      file: "04-definitions-share.svg",
      title: "How much of the Linear context is the tool manual?",
      subtitle: ["Share of the context that is tool definitions (MCP) or the primer (lin), step by step."],
      xLabel: "Step",
      yLabel: "% of Linear context",
      xs,
      xMax: 80,
      xTicks: [0, 10, 20, 30, 40, 50, 60, 70, 80],
      yMax: 100,
      yFmt: (v) => `${v}%`,
      series,
      projectedFrom: 20,
      refLine: { y: 50, label: "half of the context" },
      refLabelX: 36,
      W: 860,
      rightPad: 200,
      notes: [
        `Measured for steps 0–20; after that, each arm adds its own mean per-step cost from the session (MCP default ${n(curves.approx.mcpUpfront!.perStep)}, MCP fields ${n(curves.approx.mcpFieldsUpfront!.perStep)}, lin ${n(curves.approx.lin!.perStep)} ~tokens/step).`,
        `Half the context stops being definitions at step ~${Math.round(halfStep("mcpUpfront"))} (MCP default, all upfront) and ~${Math.round(halfStep("mcpFieldsUpfront"))} (MCP fields, all upfront; projected).`,
      ],
    });
  }

  // C5: scaling.
  {
    const xs = SC.rows.map((r: { n: number }) => r.n) as number[];
    const series = SCALE_VARIANTS.map((v) => ({
      label: v.label,
      tone: v.tone,
      ys: SC.rows.map((r: { variants: Record<string, { respTokens: T }> }) => r.variants[v.key]!.respTokens.approx) as number[],
      endLabel: `${n(SC.rows[SC.rows.length - 1].variants[v.key].respTokens.approx)}  ${v.label}  (+${Math.round(scaleFits.find((s) => s.key === v.key)!.approx.slope)}/issue)`,
    }));
    lineChart({
      file: "05-scaling.svg",
      title: "Response size as a list grows",
      subtitle: [`List the first N issues of one team (every issue it has: ${xs[xs.length - 1]}). Same issues, same order, in every mode.`],
      xLabel: "Issues returned (N)",
      yLabel: "~Tokens in the response",
      xs,
      xMax: xs[xs.length - 1]!,
      xTicks: xs,
      yMax: 6000,
      series,
      markers: true,
      W: 860,
      rightPad: 330,
      notes: [
        "Slope = least-squares ~tokens per extra issue. MCP's default list includes each issue's description, truncated to about 500 characters.",
        `Projected at 50 issues (MCP's default page): MCP default ~${n(project("mcp", 50))}, lin compact ~${n(project("lin", 50))} ~tokens. At 250 (both maximums): ~${n(project("mcp", 250))} vs ~${n(project("lin", 250))}.`,
      ],
    });
  }

  // C6: per-issue cost vs description length.
  {
    const W = 820;
    const left = 74;
    const top = 116;
    const H = 300;
    const right = 40;
    const plotW = W - left - right;
    const xMax = 650;
    const { top: yMax, step } = niceMax(1800, 6);
    const sx = (x: number) => left + (x / xMax) * plotW;
    const sy = (y: number) => top + H - (y / yMax) * H;
    const SER = [
      { k: "mcp", label: "MCP default", color: C.mcp },
      { k: "linJson", label: "lin --json", color: C.linJson },
      { k: "mcpFields", label: "MCP with fields", color: C.mcpFields },
      { k: "lin", label: "lin (compact text)", color: C.lin },
    ] as const;
    const body = header("What one issue costs in a list, by description length", [
      "Each dot is one issue from a list of all of a team's issues; bytes that issue takes in the response.",
    ], W);
    body.push(...legend(SER.map((s) => ({ label: s.label, color: s.color, kind: "dot" as const })), 24, 94));
    for (let v = 0; v <= yMax; v += step) {
      body.push(`<line x1="${left}" y1="${f1(sy(v))}" x2="${f1(sx(xMax))}" y2="${f1(sy(v))}" stroke="${C.grid}"/>`);
      body.push(text(left - 8, sy(v) + 4, n(v), { size: 11, fill: C.muted, anchor: "end" }));
    }
    for (let x = 0; x <= xMax; x += 100) body.push(text(sx(x), top + H + 17, String(x), { size: 11, fill: C.muted, anchor: "middle" }));
    body.push(`<line x1="${left}" y1="${top + H}" x2="${f1(sx(xMax))}" y2="${top + H}" stroke="${C.axis}"/>`);
    body.push(text(left + plotW / 2, top + H + 36, "Description bytes in MCP's list response (truncated at ~500 characters)", { size: 12, fill: C.muted, anchor: "middle" }));
    body.push(`<text transform="translate(18 ${top + H / 2}) rotate(-90)" font-size="12" fill="${C.muted}" text-anchor="middle">Bytes per issue</text>`);
    for (const s of SER) {
      for (const p of PI) {
        const y = (p as unknown as Record<string, { bytes: number }>)[s.k]!.bytes;
        body.push(`<circle cx="${f1(sx(p.descriptionBytes))}" cy="${f1(sy(y))}" r="4.5" fill="${s.color}" stroke="${C.surface}" stroke-width="2"><title>${esc(`${p.identifier}, ${s.label}: ${y} bytes (description ${p.descriptionBytes} bytes)`)}</title></circle>`);
      }
    }
    const fm = fit(PI.map((p) => p.descriptionBytes), PI.map((p) => p.mcp.bytes));
    body.push(text(sx(290), sy(1820), `MCP default ≈ ${Math.round(fm.intercept)} + ${f1(fm.slope)} × description bytes (fit)`, { size: 11, fill: C.muted, anchor: "middle" }));
    const means = SER.map((s) => `${s.label} ${n(PI.reduce((a, p) => a + (p as unknown as Record<string, { bytes: number }>)[s.k]!.bytes, 0) / PI.length)}`);
    body.push(...footer([`Mean bytes per issue: ${means.join(" · ")}. ${PI.length} issues, one team, 2026-12-15.`, "lin's list line and both field-selected modes leave the description out, so their cost per issue is flat."], top + H + 62, 24, W));
    charts["06-per-issue-cost.svg"] = doc(W, top + H + 62 + footerLines * 16 + 10, "What one issue costs in a list, by description length", PI.map((p) => `${p.descriptionBytes}: mcp ${p.mcp.bytes}, lin ${p.lin.bytes}`).join("; "), body);
  }

  // C7: output-mode spectrum (decomposition).
  {
    const rows = decomp;
    const W = 820;
    const left = 190;
    const top = 100;
    const rowH = 40;
    const plotW = W - left - 110;
    const { top: max, step } = niceMax(Math.max(...rows.map((r) => r.tokens.approx)) * 1.05, 5);
    const sx = (v: number) => left + (v / max) * plotW;
    const body = header("Same four reads, five output modes", [
      "~Tokens returned for: my open issues, one issue, one issue with comments, a team's Done issues (same issues in every mode).",
    ], W);
    const plotBottom = top + rows.length * rowH;
    for (let v = 0; v <= max; v += step) {
      body.push(`<line x1="${f1(sx(v))}" y1="${top - 6}" x2="${f1(sx(v))}" y2="${plotBottom}" stroke="${C.grid}"/>`);
      body.push(text(sx(v), plotBottom + 16, tick(v), { size: 11, fill: C.muted, anchor: "middle" }));
    }
    rows.forEach((r, i) => {
      const y = top + i * rowH + 8;
      body.push(text(left - 10, y + 16, `${r.label} (${r.calls} calls)`, { size: 12, anchor: "end", fill: C.ink2 }));
      body.push(hbar(left, y, sx(r.tokens.approx) - left, 24, C[r.tone], `${r.label}: ${n(r.tokens.approx)} ~tokens`));
      body.push(text(sx(r.tokens.approx) + 6, y + 16, n(r.tokens.approx), { size: 12, weight: 500 }));
    });
    body.push(`<line x1="${left}" y1="${top - 6}" x2="${left}" y2="${plotBottom}" stroke="${C.axis}"/>`);
    const m = dget("mcp").tokens.approx;
    const mf = dget("mcpFields").tokens.approx;
    const lj = dget("linJson").tokens.approx;
    const ljf = dget("linJsonFields").tokens.approx;
    const l = dget("lin").tokens.approx;
    body.push(...footer([
      `MCP default → MCP fields: ${x1(m, mf)} (default verbosity). MCP fields → lin --json --fields: ${x1(mf, ljf)} (list_comments has no fields option).`,
      `lin --json --fields → lin compact: ${x1(ljf, l)} (JSON → one line per issue). End to end: ${x1(m, l)}. lin --json vs MCP fields: ${x1(lj, mf)}.`,
      `"My open issues" on MCP is its exact equivalent: one call per open state type (4 calls), as MCP has no "open" filter.`,
    ], plotBottom + 40, 24, W));
    charts["07-output-modes.svg"] = doc(W, plotBottom + 40 + footerLines * 16 + 10, "Same four reads, five output modes", rows.map((r) => `${r.label}: ${r.tokens.approx}`).join("; "), body);
  }

  // C8: latency strip plot.
  {
    const SER = [
      { k: "lin view", label: "lin issue view", color: C.lin },
      { k: "mcp get_issue", label: "MCP get_issue", color: C.mcp },
      { k: "lin list (warm cache)", label: "lin issue list (warm cache)", color: C.lin },
      { k: "lin list (cold cache)", label: "lin issue list (cold cache)", color: C.lin },
      { k: "mcp list_issues", label: "MCP list_issues", color: C.mcp },
      { k: "mcp cold total (connect, list, first call)", label: "MCP new session + first call", color: C.mcp },
    ];
    const W = 860;
    const left = 246;
    const top = 108;
    const rowH = 52;
    const right = 40;
    const plotW = W - left - right;
    const xMax = 2000;
    const sx = (v: number) => left + (Math.min(v, xMax) / xMax) * plotW;
    const body = header("Wall time per call, every repetition", [
      "One machine and network, 2026-12-15. Dots: each run. Tall tick: median (p50). Short tick: p95.",
    ], W);
    body.push(...legend([{ label: "lin (a new process per call)", color: C.lin, kind: "dot" }, { label: "MCP (one HTTP session)", color: C.mcp, kind: "dot" }], 24, 92));
    const plotBottom = top + SER.length * rowH;
    for (let v = 0; v <= xMax; v += 250) {
      body.push(`<line x1="${f1(sx(v))}" y1="${top - 6}" x2="${f1(sx(v))}" y2="${plotBottom}" stroke="${C.grid}"/>`);
      body.push(text(sx(v), plotBottom + 16, `${n(v)}`, { size: 11, fill: C.muted, anchor: "middle" }));
    }
    body.push(text(left + plotW / 2, plotBottom + 36, "Milliseconds", { size: 12, fill: C.muted, anchor: "middle" }));
    SER.forEach((s, i) => {
      const d = LAT[s.k]!;
      const cy = top + i * rowH + rowH / 2;
      body.push(text(left - 12, cy - 2, s.label, { size: 12, anchor: "end", fill: C.ink2 }));
      body.push(text(left - 12, cy + 13, `p50 ${n(d.p50)} · p95 ${n(d.p95)} ms · n=${d.n}`, { size: 11, anchor: "end", fill: C.muted }));
      d.samples.forEach((v, j) => {
        const jitter = ((j * 7919) % 13) - 6;
        body.push(`<circle cx="${f1(sx(v))}" cy="${f1(cy + jitter)}" r="4" fill="${s.color}" fill-opacity="0.8" stroke="${C.surface}" stroke-width="1.5"><title>${esc(`${s.label}: ${v} ms`)}</title></circle>`);
      });
      body.push(`<line x1="${f1(sx(d.p50))}" y1="${f1(cy - 17)}" x2="${f1(sx(d.p50))}" y2="${f1(cy + 17)}" stroke="${C.ink}" stroke-width="2"/>`);
      body.push(`<line x1="${f1(sx(d.p95))}" y1="${f1(cy - 9)}" x2="${f1(sx(d.p95))}" y2="${f1(cy + 9)}" stroke="${C.ink}" stroke-width="1.5"/>`);
    });
    body.push(`<line x1="${left}" y1="${plotBottom}" x2="${f1(sx(xMax))}" y2="${plotBottom}" stroke="${C.axis}"/>`);
    body.push(...footer([
      "lin calls api.linear.app directly (process start ~7 ms, then one HTTPS request); MCP calls go to mcp.linear.app, which calls Linear's API for it.",
      "Cold cache: lin resolves team and state names first (2 requests instead of 1). Read-only calls; 15–20 runs each (6 for new MCP sessions).",
    ], plotBottom + 60, 24, W));
    charts["08-latency.svg"] = doc(W, plotBottom + 60 + footerLines * 16 + 10, "Wall time per call, every repetition", SER.map((s) => `${s.label}: p50 ${LAT[s.k]!.p50} ms, p95 ${LAT[s.k]!.p95} ms`).join("; "), body);
  }

  // C9: error outcomes grid.
  {
    const W = 860;
    const left = 360;
    const top = 112;
    const rowH = 27;
    const colW = 230;
    const meta: Record<Outcome, { label: string; color: string; icon: string }> = {
      works: { label: "Understood, right answer", color: C.good, icon: "✓" },
      "error+options": { label: "Error naming the valid values", color: C.good, icon: "!" },
      error: { label: "Plain error", color: C.neutral, icon: "!" },
      "silent-empty": { label: "No error, empty list", color: C.critical, icon: "✕" },
    };
    const body = header("Twelve common mistakes: what the agent gets back", [
      `Silent empty lists: MCP ${countOut("mcp", "silent-empty")} of ${outcomes.length}, lin ${countOut("lin", "silent-empty")}. Errors that name the valid values: lin ${countOut("lin", "error+options")}, MCP ${countOut("mcp", "error+options")}.`,
    ], W);
    body.push(text(left + colW / 2, top - 12, "lin", { size: 13, weight: 600, anchor: "middle" }));
    body.push(text(left + colW + colW / 2, top - 12, "Linear MCP", { size: 13, weight: 600, anchor: "middle" }));
    outcomes.forEach((o, i) => {
      const y = top + i * rowH;
      if (i % 2 === 0) body.push(`<rect x="16" y="${y}" width="${W - 32}" height="${rowH}" fill="${C.raised}" rx="6"/>`);
      body.push(text(left - 12, y + 18, o.mistake, { size: 12, anchor: "end", fill: C.ink2 }));
      (["lin", "mcp"] as const).forEach((side, j) => {
        const m = meta[o[side]];
        const cx = left + j * colW + 18;
        body.push(`<circle cx="${cx}" cy="${y + 13.5}" r="8" fill="${m.color}"/>`);
        body.push(text(cx, y + 18, m.icon, { size: 11, weight: 700, anchor: "middle", fill: C.onMark }));
        body.push(text(cx + 16, y + 18, m.label, { size: 12, fill: C.ink2 }));
      });
    });
    const bottom = top + outcomes.length * rowH;
    body.push(...footer([
      "Read from each side's real output on 2026-12-15 (exit code and stderr for lin; isError and text for MCP). Writes were attempted only on the test issue; none landed.",
      "lin's one silent case: an unknown team key (lin issue list --team NOPE) prints (0) and exits 0.",
    ], bottom + 26, 24, W));
    charts["09-error-outcomes.svg"] = doc(W, bottom + 26 + footerLines * 16 + 10, "Twelve common mistakes: what the agent gets back", outcomes.map((o) => `${o.mistake}: lin ${o.lin}, MCP ${o.mcp}`).join("; "), body);
  }

  // C10: tokenizer cross-check.
  {
    const rows = TOKX.map((r) => ({ label: r.label, v: (r.t.o200k ?? 0) / r.t.approx }));
    const W = 820;
    const left = 260;
    const top = 92;
    const rowH = 32;
    const plotW = W - left - 80;
    const max = 1.6;
    const sx = (v: number) => left + (v / max) * plotW;
    const body = header("How far off is “bytes ÷ 4”?", ["o200k_base tokens divided by bytes ÷ 4, per kind of text. 1.0 = the estimate is exact."], W);
    const plotBottom = top + rows.length * rowH;
    for (let v = 0; v <= max + 1e-9; v += 0.2) {
      body.push(`<line x1="${f1(sx(v))}" y1="${top - 6}" x2="${f1(sx(v))}" y2="${plotBottom}" stroke="${Math.abs(v - 1) < 1e-9 ? C.muted : C.grid}"/>`);
      body.push(text(sx(v), plotBottom + 16, v.toFixed(1), { size: 11, fill: C.muted, anchor: "middle" }));
    }
    rows.forEach((r, i) => {
      const y = top + i * rowH + 6;
      body.push(text(left - 10, y + 14, r.label, { size: 12, anchor: "end", fill: C.ink2 }));
      body.push(hbar(left, y, sx(r.v) - left, 20, C.neutral, `${r.label}: ${r.v.toFixed(2)}`));
      body.push(text(sx(r.v) + 6, y + 14, `${r.v.toFixed(2)}×`, { size: 12, weight: 500, halo: true }));
    });
    body.push(...footer([
      "Prose-heavy tool definitions come out slightly under the estimate; JSON with UUIDs and timestamps ~1.4× over it, and so does lin's compact text.",
      "o200k_base (gpt-tokenizer) is OpenAI's tokenizer, used offline as a cross-check; it is not Claude's. Anthropic's legacy tokenizer gives the same picture.",
    ], plotBottom + 40, 24, W));
    charts["10-tokenizer-check.svg"] = doc(W, plotBottom + 40 + footerLines * 16 + 10, "How far off is bytes divided by 4", rows.map((r) => `${r.label}: ${r.v.toFixed(2)}`).join("; "), body);
  }

  return charts;
}

// ---------- write ----------

// <name>.svg is the dark variant (the default); <name>-light.svg the light one, for GitHub's
// <picture><source media="(prefers-color-scheme: light)"> pattern.
mkdirSync(opts.charts!, { recursive: true });
let written = 0;
for (const theme of [DARK, LIGHT]) {
  C = theme;
  for (const [file, svg] of Object.entries(renderCharts())) {
    writeFileSync(join(opts.charts!, theme === LIGHT ? file.replace(/\.svg$/, "-light.svg") : file), svg);
    written++;
  }
}

const derived = {
  source: basename(input),
  window: WINDOW,
  upfront,
  mcpDeferredFull,
  session: Object.fromEntries(
    (["approx", "o200k"] as Method[]).map((m) => [
      m,
      Object.fromEntries(
        CONFIGS.map((c) => {
          const cv = curves[m][c.key]!;
          return [c.key, { label: c.label, final: Math.round(cv.final), definitions: Math.round(cv.defs), perStep: Math.round(cv.perStep), processedOver21Turns: Math.round(cv.processed), contextByStep: cv.points.map((p) => Math.round(p.context)) }];
        }),
      ),
    ]),
  ),
  halfDefinitionsStep: Object.fromEntries(CONFIGS.map((c) => [c.key, Math.round(halfStep(c.key) * 10) / 10])),
  breakEven: {
    mcpFieldsUpfrontVsLinJson: { approx: breakEven("mcpFieldsUpfront", "linJson"), o200k: breakEven("mcpFieldsUpfront", "linJson", "o200k") },
    mcpFieldsDeferredVsLinJson: { approx: breakEven("mcpFieldsDeferred", "linJson"), o200k: breakEven("mcpFieldsDeferred", "linJson", "o200k") },
    perStep: Object.fromEntries((["approx", "o200k"] as Method[]).map((m) => [m, { mcpFields: Math.round(curves[m].mcpFieldsUpfront!.perStep * 10) / 10, linJson: Math.round(curves[m].linJson!.perStep * 10) / 10 }])),
    note: "Steps until MCP with fields (cheaper per step than lin --json in this session) has paid back its larger upfront; session means, projected.",
  },
  decomposition: decomp.map((d) => ({ key: d.key, label: d.label, tokens: d.tokens, bytes: d.bytes, calls: d.calls })),
  scaling: scaleFits.map((s) => ({ key: s.key, bytesPerIssue: Math.round(s.bytes.slope), approxPerIssue: Math.round(s.approx.slope), o200kPerIssue: Math.round(s.o200k.slope), r2: Math.round(s.bytes.r2 * 10000) / 10000, at25: Math.round(project(s.key, 25)), at50: Math.round(project(s.key, 50)), at250: Math.round(project(s.key, 250)), at50o200k: Math.round(project(s.key, 50, "o200k")), at250o200k: Math.round(project(s.key, 250, "o200k")) })),
  errors: { outcomes, counts: Object.fromEntries((["works", "error+options", "error", "silent-empty"] as Outcome[]).map((o) => [o, { lin: countOut("lin", o), mcp: countOut("mcp", o) }])) },
  tokenizer: TOKX.map((r) => ({ label: r.label, ...r.t, o200kOverApprox: Math.round(((r.t.o200k ?? 0) / r.t.approx) * 100) / 100, legacyOverApprox: Math.round(((r.t.claudeLegacy ?? 0) / r.t.approx) * 100) / 100 })),
};
const derivedFile = join(dirname(input), basename(input).replace("-experiments.json", "-derived.json"));
writeFileSync(derivedFile, JSON.stringify(derived, null, 1) + "\n");
process.stderr.write(`wrote ${written} charts (dark + light) to ${opts.charts} and ${derivedFile}\n`);
if (opts.tables) writeFileSync(opts.tables, JSON.stringify(derived, null, 2));
