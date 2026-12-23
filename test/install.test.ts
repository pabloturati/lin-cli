import { beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

/**
 * `lin skill install|uninstall` in a temporary HOME. The env passed to lin is built from scratch, so
 * CODEX_HOME, CLAUDE_CONFIG_DIR or XDG_* from the developer's shell can never leak in and point at
 * the real ~/.claude, ~/.codex or ~/.config.
 */

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
const LIN_BIN = "/opt/test/bin/lin";
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "lin-home-"));
  expect(home).not.toBe(homedir());
});

async function lin(args: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: opts.cwd ?? home,
    env: { PATH: "/usr/bin:/bin", HOME: home, LIN_STATE_DIR: join(home, ".state"), LIN_BIN, ...opts.env },
    stdin: "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, exit };
}

const p = (...parts: string[]) => join(home, ...parts);
const read = (...parts: string[]) => readFileSync(p(...parts), "utf8");
const write = (rel: string, text: string) => {
  mkdirSync(dirname(p(rel)), { recursive: true });
  writeFileSync(p(rel), text);
};
const actions = (stdout: string) =>
  Object.fromEntries(
    stdout
      .split("\n")
      .filter((l) => /^(created|updated|unchanged|skipped|refused|removed|kept)\s/.test(l))
      .map((l) => {
        const [action, path] = l.split(/\s+/);
        return [path!.replace(/^~\//, ""), action!];
      }),
  );

const FILES: Record<string, string[]> = {
  "claude-code": [
    ".claude/skills/linear-cli/SKILL.md",
    ".claude/skills/linear-cli/references/permissions.md",
    ".claude/skills/linear-cli/.claude-plugin/plugin.json",
    ".claude/skills/linear-cli/hooks/hooks.json",
  ],
  codex: [".agents/skills/linear-cli/SKILL.md", ".agents/skills/linear-cli/references/permissions.md", ".codex/AGENTS.md", ".codex/rules/lin.rules", ".codex/hooks.json"],
  opencode: [
    ".config/opencode/skills/linear-cli/SKILL.md",
    ".config/opencode/skills/linear-cli/references/permissions.md",
    ".config/opencode/plugins/linear-cli/index.ts",
  ],
};

describe.each(Object.keys(FILES))("%s --global", (harness) => {
  test("install, re-install (idempotent), uninstall, uninstall again, re-install", async () => {
    const first = await lin(["skill", "install", harness, "--global"]);
    expect(first.exit).toBe(0);
    for (const f of FILES[harness]!) {
      expect(existsSync(p(f))).toBe(true);
      expect(actions(first.stdout)[f]).toBe("created");
    }
    expect(read(FILES[harness]![0]!)).toStartWith("---\nname: linear-cli\n");
    const mtimes = FILES[harness]!.map((f) => statSync(p(f)).mtimeMs);

    const second = await lin(["skill", "install", harness, "--global"]);
    expect(second.exit).toBe(0);
    expect(new Set(Object.values(actions(second.stdout)))).toEqual(new Set(["unchanged", ...(harness === "opencode" ? ["skipped"] : [])]));
    expect(FILES[harness]!.map((f) => statSync(p(f)).mtimeMs)).toEqual(mtimes);

    const un = await lin(["skill", "uninstall", harness, "--global"]);
    expect(un.exit).toBe(0);
    const owned = FILES[harness]!.filter((f) => f !== ".codex/AGENTS.md" && f !== ".codex/hooks.json");
    for (const f of owned) expect(existsSync(p(f))).toBe(false);
    // Our own directories go; shared files stay (emptied of our entries).
    expect(existsSync(p(dirname(owned[0]!)))).toBe(false);
    if (harness === "codex") {
      expect(read(".codex/AGENTS.md")).toBe("");
      expect(JSON.parse(read(".codex/hooks.json"))).toEqual({});
    }

    const again = await lin(["skill", "uninstall", harness, "--global"]);
    expect(again.exit).toBe(0);
    expect(Object.values(actions(again.stdout)).every((a) => a === "skipped" || a === "unchanged")).toBe(true);

    const re = await lin(["skill", "install", harness, "--global"]);
    expect(re.exit).toBe(0);
    for (const f of FILES[harness]!) expect(existsSync(p(f))).toBe(true);
  });

  test("a file the user edited: install refuses (and writes nothing), --force overwrites, uninstall keeps it", async () => {
    await lin(["skill", "install", harness, "--global"]);
    const skill = FILES[harness]![0]!;
    const refs = FILES[harness]![1]!;
    write(skill, read(skill) + "\nMy own note.\n");
    Bun.spawnSync(["rm", p(refs)]);

    const r = await lin(["skill", "install", harness, "--global"]);
    expect(r.exit).toBe(2);
    expect(actions(r.stdout)[skill]).toBe("refused");
    expect(r.stderr).toContain("error[install_refused]");
    expect(existsSync(p(refs))).toBe(false); // nothing written, not even the missing file
    expect(read(skill)).toContain("My own note.");

    const un = await lin(["skill", "uninstall", harness, "--global"]);
    expect(un.exit).toBe(0);
    expect(actions(un.stdout)[skill]).toBe("kept");
    expect(un.stdout).toContain("Kept 1 file(s) you edited");
    expect(read(skill)).toContain("My own note.");

    // Not ours any more (no record): refused without --force, overwritten with it.
    expect((await lin(["skill", "install", harness, "--global"])).exit).toBe(2);
    const forced = await lin(["skill", "install", harness, "--global", "--force"]);
    expect(forced.exit).toBe(0);
    expect(read(skill)).not.toContain("My own note.");
  });

  test("--dry-run prints diffs and writes nothing", async () => {
    const r = await lin(["skill", "install", harness, "--global", "--dry-run"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("+name: linear-cli");
    expect(r.stdout).toContain("--- /dev/null");
    for (const f of FILES[harness]!) expect(existsSync(p(f))).toBe(false);
    expect(existsSync(p(".state", "installs.json"))).toBe(false);
  });
});

describe("shared files are preserved", () => {
  test("codex: the user's hooks and AGENTS.md survive install and come back intact on uninstall", async () => {
    const userHooks = {
      hooks: {
        Stop: [{ hooks: [{ type: "command", command: "say done" }] }],
        PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./audit.sh" }] }],
      },
      other: { keep: true },
    };
    write(".codex/hooks.json", JSON.stringify(userHooks, null, 2) + "\n");
    const agents = "# My rules\n\nAlways be kind.\n";
    write(".codex/AGENTS.md", agents);

    expect((await lin(["skill", "install", "codex", "--global"])).exit).toBe(0);
    const merged = JSON.parse(read(".codex/hooks.json"));
    expect(merged.other).toEqual({ keep: true });
    expect(merged.hooks.Stop[0]).toEqual(userHooks.hooks.Stop[0]);
    expect(merged.hooks.Stop[1].hooks[0].command).toBe(`'${LIN_BIN}' agent hook stop --harness codex`);
    expect(merged.hooks.PostToolUse).toHaveLength(2);
    expect(Object.keys(merged.hooks).sort()).toEqual(["PostToolUse", "SessionEnd", "SessionStart", "Stop", "UserPromptSubmit"]);
    expect(read(".codex/AGENTS.md")).toStartWith(agents);
    expect(read(".codex/AGENTS.md")).toContain("<!-- lin:begin");
    expect(read(".codex/hooks.json.lin-backup")).toBe(JSON.stringify(userHooks, null, 2) + "\n");

    // Re-install after an upgrade that moved lin: our entries are replaced, not duplicated.
    expect((await lin(["skill", "install", "codex", "--global"], { env: { LIN_BIN: "/new/place/lin" } })).exit).toBe(0);
    const moved = JSON.parse(read(".codex/hooks.json"));
    expect(moved.hooks.Stop).toHaveLength(2);
    expect(moved.hooks.Stop[1].hooks[0].command).toContain("/new/place/lin");

    expect((await lin(["skill", "uninstall", "codex", "--global"])).exit).toBe(0);
    expect(JSON.parse(read(".codex/hooks.json"))).toEqual(userHooks);
    expect(read(".codex/AGENTS.md")).toBe(agents);
    // Byte-for-byte restored: the backup has served its purpose.
    expect(existsSync(p(".codex/hooks.json.lin-backup"))).toBe(false);
  });

  test("codex: a hooks.json with comments is refused, nothing is written", async () => {
    const jsonc = '{\n  // my hooks\n  "hooks": {}\n}\n';
    write(".codex/hooks.json", jsonc);
    const r = await lin(["skill", "install", "codex", "--global"]);
    expect(r.exit).toBe(2);
    expect(actions(r.stdout)[".codex/hooks.json"]).toBe("refused");
    expect(r.stdout).toContain("not strict JSON");
    expect(read(".codex/hooks.json")).toBe(jsonc);
    expect(existsSync(p(".agents/skills/linear-cli/SKILL.md"))).toBe(false);
    expect(existsSync(p(".codex/AGENTS.md"))).toBe(false);
  });

  test("claude-code --permissions: merged into settings.json, only our additions removed again", async () => {
    const settings = { model: "opus", permissions: { allow: ["Bash(ls)", "Bash(lin team *)"] }, env: { A: "1" } };
    write(".claude/settings.json", JSON.stringify(settings, null, 2) + "\n");
    expect((await lin(["skill", "install", "claude-code", "--global", "--permissions"])).exit).toBe(0);
    const merged = JSON.parse(read(".claude/settings.json"));
    expect(merged.model).toBe("opus");
    expect(merged.env).toEqual({ A: "1" });
    expect(merged.permissions.allow.filter((r: string) => r === "Bash(lin team *)")).toHaveLength(1);
    expect(merged.permissions.deny).toContain("Bash(lin skill install *)");
    expect(merged.permissions.ask).toContain("Bash(lin issue create *)");
    expect(merged.hooks).toBeUndefined(); // hooks live in the skills-dir plugin, not in settings

    expect((await lin(["skill", "uninstall", "claude-code", "--global"])).exit).toBe(0);
    // "Bash(lin team *)" was the user's before we came: it stays.
    expect(JSON.parse(read(".claude/settings.json"))).toEqual(settings);
  });

  test("claude-code --permissions again: rules an older recipe added and this one dropped are removed (security H3)", async () => {
    write(".claude/settings.json", '{\n  "permissions": { "allow": ["Bash(ls)"] }\n}\n');
    expect((await lin(["skill", "install", "claude-code", "--global", "--permissions"])).exit).toBe(0);
    // Simulate an install by an older lin that added `Bash(lin api *)` to allow and recorded it.
    const s = JSON.parse(read(".claude/settings.json"));
    s.permissions.allow.push("Bash(lin api *)");
    write(".claude/settings.json", JSON.stringify(s, null, 2) + "\n");
    const manifest = JSON.parse(read(".state/installs.json"));
    const rec = Object.values(manifest.installs)[0] as { permissions: { added: Record<string, string[]> } };
    rec.permissions.added.allow!.push("Bash(lin api *)");
    write(".state/installs.json", JSON.stringify(manifest));

    expect((await lin(["skill", "install", "claude-code", "--global", "--permissions"])).exit).toBe(0);
    const after = JSON.parse(read(".claude/settings.json"));
    expect(after.permissions.allow).not.toContain("Bash(lin api *)");
    expect(after.permissions.allow).toContain("Bash(lin api --dry-run *)");
    expect(after.permissions.ask).toContain("Bash(lin agent start *)");
    expect(after.permissions.deny).toContain(`Read(~/.state/recovery/**)`); // the real LIN_STATE_DIR
    expect((await lin(["skill", "uninstall", "claude-code", "--global"])).exit).toBe(0);
    expect(JSON.parse(read(".claude/settings.json"))).toEqual({ permissions: { allow: ["Bash(ls)"] } });
  });

  test("claude-code --hooks-in-settings, then back to the plugin: no stale hooks in settings", async () => {
    write(".claude/settings.json", '{\n  "model": "opus"\n}\n');
    expect((await lin(["skill", "install", "claude-code", "--global", "--hooks-in-settings"])).exit).toBe(0);
    const s = JSON.parse(read(".claude/settings.json"));
    expect(s.hooks.PostToolUse[0].hooks[0]).toMatchObject({ command: LIN_BIN, args: ["agent", "hook", "post-tool", "--harness", "claude-code"], async: true });
    expect(existsSync(p(".claude/skills/linear-cli/hooks/hooks.json"))).toBe(false);

    expect((await lin(["skill", "install", "claude-code", "--global"])).exit).toBe(0);
    expect(JSON.parse(read(".claude/settings.json"))).toEqual({ model: "opus" });
    expect(existsSync(p(".claude/skills/linear-cli/hooks/hooks.json"))).toBe(true);
  });

  test("--no-hooks after a hooks install removes the hook files", async () => {
    await lin(["skill", "install", "opencode", "--global"]);
    expect(existsSync(p(".config/opencode/plugins/linear-cli/index.ts"))).toBe(true);
    const r = await lin(["skill", "install", "opencode", "--global", "--no-hooks"]);
    expect(actions(r.stdout)[".config/opencode/plugins/linear-cli/index.ts"]).toBe("removed");
    expect(existsSync(p(".config/opencode/plugins/linear-cli"))).toBe(false);
  });

  test("opencode: never creates the global AGENTS.md, but fills in an existing one", async () => {
    const r = await lin(["skill", "install", "opencode", "--global"]);
    expect(actions(r.stdout)[".config/opencode/AGENTS.md"]).toBe("skipped");
    expect(existsSync(p(".config/opencode/AGENTS.md"))).toBe(false);

    write(".config/opencode/AGENTS.md", "# Mine\n");
    await lin(["skill", "install", "opencode", "--global"]);
    expect(read(".config/opencode/AGENTS.md")).toContain("`linear-cli` skill");
    await lin(["skill", "uninstall", "opencode", "--global"]);
    expect(read(".config/opencode/AGENTS.md")).toBe("# Mine\n");
  });

  test("codex: warns when config.toml already defines [hooks]", async () => {
    write(".codex/config.toml", 'model = "x"\n\n[[hooks.Stop]]\ncommand = "say hi"\n');
    const r = await lin(["skill", "install", "codex", "--global"]);
    expect(r.stdout).toContain("config.toml also defines [hooks]");
  });
});

describe("project scope and output", () => {
  test("project install writes the committable skill only, inside the repo", async () => {
    const repo = join(home, "repo");
    mkdirSync(repo);
    spawnSync("git", ["init", "-q"], { cwd: repo });
    const r = await lin(["skill", "install", "claude-code"], { cwd: repo });
    expect(r.exit).toBe(0);
    expect(existsSync(join(repo, ".claude/skills/linear-cli/SKILL.md"))).toBe(true);
    expect(existsSync(p(".claude"))).toBe(false);
    const c = await lin(["skill", "install", "codex", "--agents-md"], { cwd: repo });
    expect(c.exit).toBe(0);
    expect(readFileSync(join(repo, "AGENTS.md"), "utf8")).toContain("$linear-cli");
    expect((await lin(["skill", "uninstall", "codex"], { cwd: repo })).exit).toBe(0);
    expect(existsSync(join(repo, ".agents/skills/linear-cli"))).toBe(false);
    expect(readFileSync(join(repo, "AGENTS.md"), "utf8")).toBe("");
  });

  test("project install refuses symbolic links: never reads their target, never writes outside (security M3)", async () => {
    const repo = join(home, "repo");
    mkdirSync(repo);
    spawnSync("git", ["init", "-q"], { cwd: repo });
    write("secret/id_key", "PRIVATE KEY MATERIAL\n");
    symlinkSync(p("secret/id_key"), join(repo, "AGENTS.md"));
    const c = await lin(["skill", "install", "codex", "--agents-md", "--json"], { cwd: repo });
    expect(c.exit).toBe(2);
    expect(c.stdout + c.stderr).not.toContain("PRIVATE KEY");
    // JSON mode: stdout stays empty on failure and the refusal's reasons ride in the error (results).
    expect(c.stdout).toBe("");
    expect(c.stderr).toContain("AGENTS.md is a symbolic link");
    expect(lstatSync(join(repo, "AGENTS.md")).isSymbolicLink()).toBe(true);
    expect(read("secret/id_key")).toBe("PRIVATE KEY MATERIAL\n");
    expect(existsSync(join(repo, "AGENTS.md.lin-backup"))).toBe(false);

    // A linked directory: nothing lands outside the repo.
    mkdirSync(join(repo, ".claude"));
    symlinkSync(p("secret"), join(repo, ".claude", "skills"));
    const cc = await lin(["skill", "install", "claude-code"], { cwd: repo });
    expect(cc.exit).toBe(2);
    expect(existsSync(p("secret/linear-cli"))).toBe(false);
  });

  test("global install: a linked settings.json stays a link and its target gets the change (M3); backup is 0600 (L7)", async () => {
    write("dotfiles/claude-settings.json", '{\n  "env": { "TOKEN": "x" }\n}\n');
    mkdirSync(p(".claude"), { recursive: true });
    symlinkSync(p("dotfiles/claude-settings.json"), p(".claude/settings.json"));
    expect((await lin(["skill", "install", "claude-code", "--global", "--permissions"])).exit).toBe(0);
    expect(lstatSync(p(".claude/settings.json")).isSymbolicLink()).toBe(true);
    expect(JSON.parse(read("dotfiles/claude-settings.json")).permissions.deny).toContain("Bash(lin auth login *)");
    expect(statSync(p("dotfiles/claude-settings.json.lin-backup")).mode & 0o777).toBe(0o600);
  });

  test("shared JSON with an integer JavaScript can't hold exactly is refused (L7)", async () => {
    write(".claude/settings.json", '{ "big": 12345678901234567890 }\n');
    const r = await lin(["skill", "install", "claude-code", "--global", "--permissions"]);
    expect(r.exit).toBe(2);
    expect(read(".claude/settings.json")).toBe('{ "big": 12345678901234567890 }\n');
  });

  test("project install outside a git repo is a usage error", async () => {
    const r = await lin(["skill", "install", "claude-code"]);
    expect(r.exit).toBe(2);
    expect(r.stderr).toContain("not inside a git repository");
  });

  test("unknown harness is exit 2 and lists the valid ones", async () => {
    const r = await lin(["skill", "install", "cursor", "--global"]);
    expect(r.exit).toBe(2);
    expect(r.stderr).toContain("claude-code, codex, opencode");
  });

  test("--json: one list envelope, one item per file", async () => {
    const r = await lin(["skill", "install", "codex", "--global", "--json"]);
    const doc = JSON.parse(r.stdout);
    expect(doc.pageInfo).toEqual({ hasNextPage: false, endCursor: null });
    const rows = doc.items;
    expect(rows).toHaveLength(5);
    expect(rows.every((x: { action: string }) => x.action === "created")).toBe(true);
  });

  test("topics: agent and permissions; unknown topic is exit 2", async () => {
    const a = await lin(["skill", "--topic", "agent"]);
    expect(a.stdout).toContain("lin agent end --summary");
    expect(a.stdout).toContain("Paused");
    const pr = await lin(["skill", "--topic", "permissions"]);
    expect(pr.stdout).toContain("prefix_rule(");
    expect(pr.stdout).toContain('"Bash(lin auth login *)"');
    expect(pr.stdout).toContain('"effect": "allow"');
    const bad = await lin(["skill", "--topic", "nope"]);
    expect(bad.exit).toBe(2);
    expect(bad.stderr).toContain("agent, permissions");
  });

  test("SKILL.md stays small: description under the 1,536-char listing cap, whole file ~1.5K tokens", async () => {
    await lin(["skill", "install", "claude-code", "--global", "--no-hooks"]);
    const md = read(".claude/skills/linear-cli/SKILL.md");
    const description = md.match(/^description: (.*)$/m)![1]!;
    expect(description.length).toBeLessThanOrEqual(1536);
    expect(md.length).toBeLessThan(6000);
  });

  test("the hook entrypoint is internal: not in the primer or the overview", async () => {
    const primer = await lin(["skill"]);
    expect(primer.stdout).not.toContain("agent hook");
    expect(primer.stdout.length).toBeLessThan(2200);
    const overview = await lin(["agent", "--help"]);
    expect(overview.stdout).not.toContain("agent hook");
  });
});
