import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { VERSION } from "../version.ts";
import { agentsDir, claudeDir, codexHome, home, opencodeDir } from "../paths.ts";
import { stateDir } from "../state.ts";
import {
  claudePermissions,
  claudeHooks,
  claudeHooksJson,
  claudePluginJson,
  CODEX_RULES,
  codexHooks,
  isOurHandler,
  MARKER_BEGIN,
  MARKER_END,
  markerBlock,
  opencodePlugin,
  permissionsMd,
  SKILL_ID,
  skillMd,
  type HookMap,
} from "./content.ts";
import { installKey, readManifest, updateManifest, type InstallRecord } from "./manifest.ts";

/**
 * `lin skill install|uninstall` (research 12 §4.2):
 * - owned files (the skill, plugin files, lin.rules, the OpenCode shim): whole-file atomic writes,
 *   tracked by sha256 in installs.json; a file someone edited is never overwritten (without --force)
 *   and never deleted;
 * - shared JSON (~/.codex/hooks.json, Claude settings): strict JSON only; remove our entries, re-add
 *   them, leave everything else alone;
 * - shared Markdown (AGENTS.md): one block between lin:begin / lin:end markers.
 * Every path comes from src/paths.ts, so tests run against a temporary HOME.
 */

export const HARNESS_IDS = ["claude-code", "codex", "opencode"] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];

export interface InstallOptions {
  harness: HarnessId;
  /** User level; otherwise the repo at `repo`. */
  global: boolean;
  repo?: string;
  /** Path of lin to write into hooks (needed when hooks are installed). */
  lin?: string;
  hooks: boolean;
  permissions: boolean;
  hooksInSettings: boolean;
  agentsMd: boolean;
  force: boolean;
}

type Action =
  | { kind: "owned"; path: string; content: string; root?: string }
  | { kind: "hooks-json"; path: string; hooks: HookMap }
  | { kind: "marker"; path: string; block: string; create: boolean }
  | { kind: "permissions"; path: string; rules: Record<string, string[]> };

export type FileAction = "created" | "updated" | "unchanged" | "skipped" | "refused" | "removed" | "kept";

export interface FileResult {
  path: string;
  action: FileAction;
  reason?: string;
  before: string | null;
  after: string | null;
  /** Owned files: the dir we own and may remove once empty. */
  root?: string;
  /** Permission rules this install added (recorded so uninstall removes only those). */
  added?: Record<string, string[]>;
  kind: Action["kind"];
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Symbolic links (security review v1, M3). A cloned repo can ship `AGENTS.md -> ~/.ssh/id_ed25519` or
 * `.claude/skills -> ~/.ssh`: in a repo-scoped install every existing path component under the repo must be
 * a real file or directory, and the parent must resolve inside the repo, or the file is refused (and never
 * read). In a global install a linked file (a dotfiles repo) is read and written at its target, keeping the link.
 * Returns the path to do I/O on, or why lin refuses.
 */
function linkCheck(path: string, o: InstallOptions): { io: string } | { refused: string } {
  if (o.global) {
    let st;
    try {
      st = lstatSync(path);
    } catch {
      return { io: path };
    }
    if (!st.isSymbolicLink()) return { io: path };
    try {
      return { io: realpathSync(path) };
    } catch {
      return { refused: "a symbolic link to nothing; lin won't replace it" };
    }
  }
  const root = o.repo!;
  const rel = relative(root, path);
  if (rel.startsWith("..") || isAbsolute(rel)) return { refused: "outside the repo" };
  let cur = root;
  for (const part of rel.split(sep)) {
    cur = join(cur, part);
    let st;
    try {
      st = lstatSync(cur);
    } catch {
      break; // does not exist yet: lin creates real directories from here
    }
    if (st.isSymbolicLink()) return { refused: `${relative(root, cur)} is a symbolic link; lin doesn't write through links in a repo` };
  }
  try {
    const realRoot = realpathSync(root);
    let parent = dirname(path);
    while (!existsSync(parent)) parent = dirname(parent);
    const real = realpathSync(parent);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return { refused: "resolves outside the repo" };
  } catch {
    return { refused: "could not resolve its directory" };
  }
  return { io: path };
}

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

// ---- what each harness gets ----

/** The Claude Code recipe with lin's real state and cache dirs (`~/…`, or `//abs/…` outside home). */
function claudeRules(): Record<string, string[]> {
  const h = home();
  const rulePath = (p: string) => (p === h ? "~" : p.startsWith(h + "/") ? `~${p.slice(h.length)}` : `/${p}`);
  const cache = process.env.LIN_CACHE_DIR || join(process.env.XDG_CACHE_HOME || join(h, ".cache"), "lin");
  return claudePermissions(rulePath(stateDir()), rulePath(cache));
}

function actions(o: InstallOptions, rec?: InstallRecord): Action[] {
  const hadShared = (p: string) => Boolean(rec?.shared.includes(p));
  const skillFiles = (dir: string): Action[] => [
    { kind: "owned", path: join(dir, "SKILL.md"), content: skillMd(), root: dir },
    { kind: "owned", path: join(dir, "references", "permissions.md"), content: permissionsMd(), root: dir },
  ];
  const out: Action[] = [];
  if (!o.global) {
    const repo = o.repo!;
    if (o.harness === "claude-code") {
      out.push(...skillFiles(join(repo, ".claude", "skills", SKILL_ID)));
      if (o.permissions) out.push({ kind: "permissions", path: join(repo, ".claude", "settings.local.json"), rules: claudeRules() });
    } else if (o.harness === "codex") {
      out.push(...skillFiles(join(repo, ".agents", "skills", SKILL_ID)));
      if (o.agentsMd) out.push({ kind: "marker", path: join(repo, "AGENTS.md"), block: markerBlock("codex"), create: true });
    } else {
      out.push(...skillFiles(join(repo, ".opencode", "skills", SKILL_ID)));
    }
    return out;
  }
  if (o.harness === "claude-code") {
    const dir = join(claudeDir(), "skills", SKILL_ID);
    out.push(...skillFiles(dir));
    if (o.hooks && !o.hooksInSettings) {
      out.push({ kind: "owned", path: join(dir, ".claude-plugin", "plugin.json"), content: claudePluginJson(), root: dir });
      out.push({ kind: "owned", path: join(dir, "hooks", "hooks.json"), content: claudeHooksJson(o.lin!), root: dir });
    }
    const settings = join(claudeDir(), "settings.json");
    // Hooks in settings.json are the fallback for orgs that block skills-dir plugins. When an earlier
    // install put them there, the merge also runs to take them out again (mode switch or --no-hooks).
    if (o.hooksInSettings || hadShared(settings)) {
      out.push({ kind: "hooks-json", path: settings, hooks: o.hooks && o.hooksInSettings ? claudeHooks(o.lin!) : {} });
    }
    if (o.permissions) out.push({ kind: "permissions", path: settings, rules: claudeRules() });
  } else if (o.harness === "codex") {
    out.push(...skillFiles(join(agentsDir(), "skills", SKILL_ID)));
    out.push({ kind: "marker", path: join(codexHome(), "AGENTS.md"), block: markerBlock("codex"), create: true });
    out.push({ kind: "owned", path: join(codexHome(), "rules", "lin.rules"), content: CODEX_RULES });
    const hooksFile = join(codexHome(), "hooks.json");
    if (o.hooks || hadShared(hooksFile)) out.push({ kind: "hooks-json", path: hooksFile, hooks: o.hooks ? codexHooks(o.lin!) : {} });
  } else {
    const dir = join(opencodeDir(), "skills", SKILL_ID);
    out.push(...skillFiles(dir));
    // Never create the global AGENTS.md: without it OpenCode reads ~/.claude/CLAUDE.md instead.
    out.push({ kind: "marker", path: join(opencodeDir(), "AGENTS.md"), block: markerBlock("opencode"), create: false });
    if (o.hooks) {
      const pdir = join(opencodeDir(), "plugins", SKILL_ID);
      out.push({ kind: "owned", path: join(pdir, "index.ts"), content: opencodePlugin(o.lin!), root: pdir });
    }
  }
  return out;
}

// ---- shared-file transforms ----

class Refusal extends Error {}

function parseStrict(text: string | null, path: string): Record<string, any> {
  if (text === null || !text.trim()) return {};
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new Refusal(`not strict JSON (comments or trailing commas?), so lin won't touch it: ${(e as Error).message}`);
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Refusal(`${path} is not a JSON object`);
  // Rewriting would silently change a number JavaScript cannot hold exactly (security L7).
  const unsafe = (x: unknown): boolean =>
    typeof x === "number"
      ? !Number.isFinite(x) || (Number.isInteger(x) && !Number.isSafeInteger(x))
      : Boolean(x) && typeof x === "object" && Object.values(x as object).some(unsafe);
  if (unsafe(v)) throw new Refusal("holds a number too large to rewrite exactly, so lin won't touch it");
  return v as Record<string, any>;
}

const stringify = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Remove every handler of ours from `obj.hooks`, drop groups and events left empty, then add `hooks`. */
function mergeHooks(obj: Record<string, any>, hooks: HookMap): Record<string, any> {
  const out = structuredClone(obj);
  if (out.hooks !== undefined && (typeof out.hooks !== "object" || Array.isArray(out.hooks) || out.hooks === null)) {
    throw new Refusal(`"hooks" is not an object`);
  }
  const map: Record<string, any> = out.hooks ?? {};
  for (const event of Object.keys(map)) {
    if (!Array.isArray(map[event])) continue;
    const groups = (map[event] as any[])
      .map((g) => {
        if (!g || typeof g !== "object" || !Array.isArray(g.hooks)) return g;
        const kept = g.hooks.filter((h: unknown) => !isOurHandler(h));
        return kept.length === g.hooks.length ? g : kept.length ? { ...g, hooks: kept } : null;
      })
      .filter((g) => g !== null);
    if (groups.length) map[event] = groups;
    else delete map[event];
  }
  for (const [event, groups] of Object.entries(hooks)) map[event] = [...(map[event] ?? []), ...groups];
  if (Object.keys(map).length) out.hooks = map;
  else delete out.hooks;
  return out;
}

function addPermissions(obj: Record<string, any>, rules: Record<string, string[]>) {
  const out = structuredClone(obj);
  const perms = (out.permissions ??= {});
  const added: Record<string, string[]> = {};
  for (const [list, wanted] of Object.entries(rules)) {
    const cur: string[] = Array.isArray(perms[list]) ? perms[list] : (perms[list] = []);
    const missing = wanted.filter((r) => !cur.includes(r));
    if (missing.length) {
      cur.push(...missing);
      added[list] = missing;
    }
  }
  return { obj: out, added };
}

function removePermissions(obj: Record<string, any>, added: Record<string, string[]>) {
  const out = structuredClone(obj);
  const perms = out.permissions;
  if (!perms || typeof perms !== "object") return out;
  for (const [list, rules] of Object.entries(added)) {
    if (!Array.isArray(perms[list])) continue;
    perms[list] = perms[list].filter((r: unknown) => !rules.includes(r as string));
    if (!perms[list].length) delete perms[list];
  }
  if (!Object.keys(perms).length) delete out.permissions;
  return out;
}

const BLOCK = new RegExp(`\\n*${escape(MARKER_BEGIN)}[\\s\\S]*?${escape(MARKER_END)}\\n?`);
function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function upsertBlock(text: string, block: string): string {
  if (BLOCK.test(text)) return text.replace(BLOCK, (m) => (m.startsWith("\n") ? "\n\n" : "") + block + "\n");
  if (!text.trim()) return block + "\n";
  return text.replace(/\n*$/, "\n\n") + block + "\n";
}

function removeBlock(text: string): string {
  if (!BLOCK.test(text)) return text;
  const out = text.replace(BLOCK, "\n");
  return out.trim() ? out.replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "") : "";
}

// ---- planning ----

/** The `linear-cli` directory a file of ours sits in (removed once empty), if any. */
function ownRoot(path: string): string | undefined {
  for (let d = dirname(path); d !== dirname(d); d = dirname(d)) if (basename(d) === SKILL_ID) return d;
  return undefined;
}

function group(list: Action[]): Map<string, Action[]> {
  const m = new Map<string, Action[]>();
  for (const a of list) m.set(a.path, [...(m.get(a.path) ?? []), a]);
  return m;
}

/** Apply the shared-file actions for one path to `before`. */
function transformShared(path: string, before: string | null, acts: Action[], uninstall: boolean, rec?: InstallRecord) {
  let text = before;
  let obj: Record<string, any> | undefined;
  let original: Record<string, any> | undefined;
  let added: Record<string, string[]> | undefined;
  let skipped: string | undefined;
  for (const a of acts) {
    if (a.kind === "marker") {
      if (text === null && (!a.create || uninstall)) {
        skipped = uninstall ? "not present" : "doesn't exist, and lin doesn't create it";
        continue;
      }
      text = uninstall ? removeBlock(text ?? "") : upsertBlock(text ?? "", a.block);
    } else {
      if (uninstall && text === null) {
        skipped = "not present";
        continue;
      }
      original ??= parseStrict(before, path);
      obj ??= structuredClone(original);
      if (a.kind === "hooks-json") obj = mergeHooks(obj, uninstall ? {} : a.hooks);
      else if (a.kind === "permissions") {
        if (uninstall) {
          const recorded = rec?.permissions?.path === path ? rec.permissions.added : {};
          obj = removePermissions(obj, recorded);
        } else {
          // Rules an earlier install added that this recipe dropped (e.g. `Bash(lin api *)` in allow before
          // security review v1 H3) come out first. What lin owns afterwards: still-wanted old adds plus new ones.
          const recorded = rec?.permissions?.path === path ? rec.permissions.added : {};
          const stale: Record<string, string[]> = {};
          for (const [list, rules] of Object.entries(recorded)) stale[list] = rules.filter((r) => !(a.rules[list] ?? []).includes(r));
          obj = removePermissions(obj, stale);
          const r = addPermissions(obj, a.rules);
          obj = r.obj;
          added = {};
          for (const [list, rules] of Object.entries(a.rules)) {
            const owned = rules.filter((x) => (recorded[list] ?? []).includes(x) || (r.added[list] ?? []).includes(x));
            if (owned.length) added[list] = owned;
          }
        }
      }
    }
  }
  if (obj && original) text = same(obj, original) && before !== null ? before : stringify(obj);
  return { after: text, added, skipped };
}

export function plan(o: InstallOptions, uninstall: boolean): FileResult[] {
  const rec = readManifest().installs[installKey(o.harness, o.global ? "global" : o.repo!)];
  const wanted = actions(o, rec);
  if (rec) {
    // Owned files an earlier install wrote that this one no longer wants (e.g. --no-hooks): remove them.
    const paths = new Set(wanted.map((a) => a.path));
    for (const p of Object.keys(rec.owned)) if (!paths.has(p)) wanted.push({ kind: "owned", path: p, content: "", root: ownRoot(p) });
    if (uninstall) {
      const has = (p: string, k: Action["kind"]) => wanted.some((a) => a.path === p && a.kind === k);
      for (const p of rec.shared) {
        if (p.endsWith(".md")) has(p, "marker") || wanted.push({ kind: "marker", path: p, block: "", create: false });
        else has(p, "hooks-json") || wanted.push({ kind: "hooks-json", path: p, hooks: {} });
      }
      const perm = rec.permissions;
      if (perm && !has(perm.path, "permissions")) wanted.push({ kind: "permissions", path: perm.path, rules: {} });
    }
  }
  const results: FileResult[] = [];
  for (const [path, acts] of group(wanted)) {
    const first = acts[0]!;
    const link = linkCheck(path, o);
    if ("refused" in link) {
      results.push({ path, before: null, after: null, action: "refused", reason: link.refused, kind: first.kind });
      continue;
    }
    const before = read(link.io);
    if (first.kind === "owned") {
      const recorded = rec?.owned[path];
      const ours = before !== null && (sha(before) === recorded || (first.content !== "" && before === first.content));
      const base = { path, before, root: first.root, kind: first.kind } as const;
      const stale = first.content === "" && !uninstall;
      if (uninstall || stale) {
        if (before === null) results.push({ ...base, action: "skipped", reason: "not present", after: null });
        else if (ours) results.push({ ...base, action: "removed", after: null });
        else results.push({ ...base, action: "kept", reason: "edited since lin wrote it; left in place", after: before });
        continue;
      }
      const after = first.content;
      if (before === null) results.push({ ...base, action: "created", after });
      else if (before === after) results.push({ ...base, action: "unchanged", after });
      else if (ours || o.force) results.push({ ...base, action: "updated", after, reason: ours ? undefined : "overwrote changes (--force)" });
      else
        results.push({
          ...base,
          action: "refused",
          after: before,
          reason: recorded ? "edited since lin wrote it; --force overwrites" : "exists and wasn't written by lin; --force overwrites",
        });
      continue;
    }
    try {
      const { after, added, skipped } = transformShared(path, before, acts, uninstall, rec);
      const action: FileAction =
        skipped && after === before ? "skipped" : before === null ? (after === null ? "skipped" : "created") : after === before ? "unchanged" : "updated";
      results.push({ path, before, after, action, reason: action === "skipped" ? skipped : undefined, added, kind: first.kind });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      results.push({ path, before, after: before, action: "refused", reason: e.message, kind: first.kind });
    }
  }
  return results;
}

// ---- writing ----

function atomicWrite(path: string, content: string, mode: number) {
  mkdirSync(dirname(path), { recursive: true });
  // A fresh name, created exclusively: a planted file or link at the temp name is never written through.
  const tmp = `${path}.lin-${process.pid}-${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", mode);
  try {
    writeSync(fd, content);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  chmodSync(tmp, mode);
  renameSync(tmp, path);
}

function removeEmptyDirs(from: string, root: string) {
  let dir = from;
  while (dir.startsWith(root) && dir.length >= root.length) {
    try {
      if (readdirSync(dir).length) return;
      rmdirSync(dir);
    } catch {
      return;
    }
    if (dir === root) return;
    dir = dirname(dir);
  }
}

/** Write a plan. Shared files are re-read first: if a harness changed one meanwhile, merge again. */
export function apply(o: InstallOptions, results: FileResult[], uninstall: boolean): FileResult[] {
  const key = installKey(o.harness, o.global ? "global" : o.repo!);
  for (const r of results) {
    if (r.action !== "removed" && r.action !== "created" && r.action !== "updated") continue;
    // Checked again right before writing: refuse a link that appeared since the plan (M3).
    const link = linkCheck(r.path, o);
    if ("refused" in link) {
      r.action = "refused";
      r.reason = link.refused;
      continue;
    }
    if (r.action === "removed") {
      try {
        unlinkSync(r.path);
      } catch {
        // already gone
      }
      if (r.root) removeEmptyDirs(dirname(r.path), r.root);
      continue;
    }
    // A global file that is a link (dotfiles) is written at its target, so the link stays.
    const io = link.io;
    if (r.kind === "owned") {
      atomicWrite(io, r.after!, 0o644);
      continue;
    }
    let after = r.after!;
    const now = read(io);
    if (now !== r.before) {
      const again = plan(o, uninstall).find((x) => x.path === r.path);
      if (!again || again.action === "refused" || again.after === null) continue;
      after = again.after;
      r.added = again.added;
    }
    // The backup may hold secrets from the file (an "env" block in settings.json): owner-only (L7).
    const backup = io + ".lin-backup";
    if (now !== null && !existsSync(backup)) atomicWrite(backup, now, 0o600);
    atomicWrite(io, after, now !== null ? statSync(io).mode & 0o777 : 0o644);
    // Uninstall that restores the file byte for byte: the backup has nothing left to offer.
    if (uninstall && read(backup) === after) unlinkSync(backup);
  }

  updateManifest((m) => {
    if (uninstall) {
      delete m.installs[key];
      return;
    }
    const prev = m.installs[key];
    const owned: Record<string, string> = {};
    for (const r of results) {
      if (r.kind !== "owned" || r.after === null) continue;
      if (r.action === "created" || r.action === "updated" || r.action === "unchanged") owned[r.path] = sha(r.after);
    }
    const shared = results.filter((r) => r.kind !== "owned" && r.action !== "skipped").map((r) => r.path);
    // A permissions merge reports every rule lin owns in that file now (old adds still wanted, plus new ones).
    const permResult = results.find((r) => r.added !== undefined && r.action !== "refused");
    const permissions = permResult?.added ? { path: permResult.path, added: permResult.added } : prev?.permissions;
    m.installs[key] = {
      harness: o.harness,
      scope: o.global ? "global" : o.repo!,
      at: new Date().toISOString(),
      linVersion: VERSION,
      ...(o.hooks && o.global ? { bin: o.lin } : {}),
      hooks: o.hooks && o.global,
      owned,
      shared: [...new Set(shared)],
      ...(permissions ? { permissions } : {}),
    };
  });
  return results;
}

// ---- dry-run diffs ----

/** A small unified diff (LCS over lines, 3 lines of context). Config files are short. */
export function unifiedDiff(path: string, a: string | null, b: string | null): string {
  const x = a === null ? [] : a.replace(/\n$/, "").split("\n");
  const y = b === null ? [] : b.replace(/\n$/, "").split("\n");
  const n = x.length;
  const m = y.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = x[i] === y[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const ops: { t: " " | "-" | "+"; s: string; i: number; j: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) ops.push({ t: " ", s: x[i]!, i: i++, j: j++ });
    else if (j < m && (i === n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) ops.push({ t: "+", s: y[j]!, i, j: j++ });
    else ops.push({ t: "-", s: x[i]!, i: i++, j });
  }
  const out = [`--- ${a === null ? "/dev/null" : path}`, `+++ ${b === null ? "/dev/null" : path}`];
  const changed = ops.map((o, k) => (o.t !== " " ? k : -1)).filter((k) => k >= 0);
  let k = 0;
  while (k < changed.length) {
    const start = Math.max(0, changed[k]! - 3);
    let end = Math.min(ops.length, changed[k]! + 4);
    while (k + 1 < changed.length && changed[k + 1]! - 3 <= end) end = Math.min(ops.length, changed[++k]! + 4);
    k++;
    const hunk = ops.slice(start, end);
    const aLen = hunk.filter((o) => o.t !== "+").length;
    const bLen = hunk.filter((o) => o.t !== "-").length;
    out.push(`@@ -${hunk[0]!.i + (aLen ? 1 : 0)},${aLen} +${hunk[0]!.j + (bLen ? 1 : 0)},${bLen} @@`);
    for (const o of hunk) out.push(o.t + o.s);
  }
  return out.join("\n");
}
