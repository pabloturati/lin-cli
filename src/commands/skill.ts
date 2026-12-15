import { readFileSync } from "node:fs";
import { join } from "node:path";
import { one, str, type Context, type Parsed } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";
import { PRIMER, TOPICS } from "../install/content.ts";
import { apply, HARNESS_IDS, plan, unifiedDiff, type FileResult, type HarnessId, type InstallOptions } from "../install/install.ts";
import { hooksInstalled } from "../install/manifest.ts";
import { codexHome, home } from "../paths.ts";
import { gitInfo } from "../git.ts";
import { clearEnabledRepos } from "../state.ts";

/** `lin skill`: flags and help are in src/commands/index.ts (skill). */
export async function runShow(ctx: Context, args: Parsed): Promise<void> {
  const topic = str(args.values.topic);
  if (topic === undefined) return ctx.out.line(PRIMER);
  const text = TOPICS[topic];
  if (!text) throw new LinError("usage", EXIT.usage, `unknown topic: ${topic}`, `topics: ${Object.keys(TOPICS).join(", ")}`);
  ctx.out.line(text);
}

// ---- install / uninstall ----

const tilde = (p: string) => (p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);

function harnessArg(args: Parsed): HarnessId {
  const h = one(args, "harness: claude-code, codex or opencode");
  if (!HARNESS_IDS.includes(h as HarnessId)) {
    throw new LinError("usage", EXIT.usage, `unknown harness: ${h}`, `use one of: ${HARNESS_IDS.join(", ")}`);
  }
  return h as HarnessId;
}

/**
 * The lin that hooks should call: $LIN_BIN, else `lin` on PATH (the symlink, so upgrades keep working), else this
 * binary. Not hook.ts selfCommand(), which re-runs exactly this process (source or binary) for a detached flush.
 */
function linPath(): string {
  if (process.env.LIN_BIN) return process.env.LIN_BIN;
  const onPath = Bun.which("lin");
  if (onPath) return onPath;
  if (Bun.main.startsWith("/$bunfs/")) return process.execPath;
  throw usage("can't find lin on PATH to write into the hooks", "put lin on PATH, or set LIN_BIN=/path/to/lin");
}

function options(args: Parsed, harness: HarnessId, needLin: boolean): InstallOptions {
  const global = Boolean(args.values.global);
  let repo: string | undefined;
  if (!global) {
    const git = gitInfo();
    if (!git) throw usage("not inside a git repository", "cd into the repo, or pass --global for your user account");
    repo = git.toplevel;
  }
  const hooks = global && !args.values["no-hooks"];
  return {
    harness,
    global,
    repo,
    lin: hooks && needLin ? linPath() : undefined,
    hooks,
    permissions: Boolean(args.values.permissions),
    hooksInSettings: Boolean(args.values["hooks-in-settings"]),
    agentsMd: Boolean(args.values["agents-md"]),
    force: Boolean(args.values.force),
  };
}

function print(ctx: Context, results: FileResult[], dryRun: boolean) {
  for (const r of results) {
    if (ctx.json) {
      ctx.out.json({ path: r.path, action: r.action, ...(r.reason ? { reason: r.reason } : {}), ...(dryRun ? { dryRun: true } : {}) });
      continue;
    }
    ctx.out.line(`${r.action.padEnd(9)}  ${tilde(r.path)}${r.reason ? `  (${r.reason})` : ""}`);
  }
  if (dryRun && !ctx.json) {
    for (const r of results) {
      if (r.action === "unchanged" || r.action === "skipped" || r.action === "refused" || r.action === "kept") continue;
      ctx.out.line("");
      ctx.out.line(unifiedDiff(tilde(r.path), r.before, r.after));
    }
  }
}

function nextSteps(o: InstallOptions): string[] {
  const steps: string[] = [];
  if (!o.global) {
    steps.push("Project skill written; commit it if your team should share it. Hooks are user-level: add --global.");
    return steps;
  }
  if (o.harness === "claude-code") {
    steps.push("Start a new Claude Code session (or run /reload-plugins) to load the skill" + (o.hooks ? " and hooks." : "."));
    if (o.hooks && !o.hooksInSettings) {
      steps.push("If your organization blocks skills-dir plugins, re-run with --hooks-in-settings.");
    }
  } else if (o.harness === "codex") {
    if (o.hooks) steps.push("In Codex, open /hooks and trust lin's 5 hooks (Codex skips untrusted hooks).");
    steps.push("Restart Codex so it reads the rules (~/.codex/rules/lin.rules) and the skill.");
    try {
      if (/^\s*\[\[?hooks/m.test(readFileSync(join(codexHome(), "config.toml"), "utf8"))) {
        steps.push("Warning: ~/.codex/config.toml also defines [hooks]; Codex warns when one layer has both formats.");
      }
    } catch {
      // no config.toml
    }
  } else {
    steps.push("Restart OpenCode (opencode service restart, if the background service runs).");
  }
  if (o.hooks) steps.push("Hooks do nothing until you run `lin agent hook enable` inside a repo.");
  if (!o.permissions) steps.push("Permission recipe: lin skill --topic permissions" + (o.harness === "claude-code" ? " (or add --permissions)." : "."));
  return steps;
}

/** `lin skill install`: flags and help are in src/commands/index.ts (skillInstall). */
export async function runInstall(ctx: Context, args: Parsed): Promise<void> {
  const harness = harnessArg(args);
  const o = options(args, harness, true);
  const dryRun = Boolean(args.values["dry-run"]);
  const results = plan(o, false);
  print(ctx, results, dryRun);
  const refused = results.filter((r) => r.action === "refused");
  if (refused.length) {
    throw new LinError("install_refused", EXIT.usage, `nothing written: ${refused.length} file(s) refused`, "see the reasons above; --force overwrites lin's own files");
  }
  if (dryRun) return;
  apply(o, results, false);
  if (!ctx.json) {
    ctx.out.line("");
    for (const s of nextSteps(o)) ctx.out.line(s);
  }
}

/** `lin skill uninstall`: flags and help are in src/commands/index.ts (skillUninstall). */
export async function runUninstall(ctx: Context, args: Parsed): Promise<void> {
  const harness = harnessArg(args);
  const global = Boolean(args.values.global);
  const o: InstallOptions = { ...options(args, harness, false), hooks: global, lin: process.env.LIN_BIN ?? Bun.which("lin") ?? "lin" };
  o.agentsMd = true; // marker removal never needs to parse anything; recorded permissions come from the manifest
  const dryRun = Boolean(args.values["dry-run"]);
  const results = plan(o, true);
  print(ctx, results, dryRun);
  const refused = results.filter((r) => r.action === "refused");
  if (refused.length) {
    throw new LinError("install_refused", EXIT.usage, `nothing removed: ${refused.length} file(s) refused`, "fix or remove lin's entries by hand");
  }
  if (dryRun) return;
  apply(o, results, true);
  const kept = results.filter((r) => r.action === "kept");
  if (global && !hooksInstalled().length) clearEnabledRepos();
  if (!ctx.json && kept.length) {
    ctx.out.line("");
    ctx.out.line(`Kept ${kept.length} file(s) you edited; delete them yourself if you don't need them.`);
  }
}
