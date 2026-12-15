import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Every path outside the repo goes through here, so tests (and dry runs) can point HOME, CODEX_HOME,
 * CLAUDE_CONFIG_DIR and XDG_* at a temporary directory and nothing touches the real ~/.claude, ~/.codex
 * or ~/.config.
 */
export const home = (): string => process.env.HOME || homedir();

/** Claude Code's user dir (`CLAUDE_CONFIG_DIR` moves it). */
export const claudeDir = (): string => process.env.CLAUDE_CONFIG_DIR || join(home(), ".claude");

/** Codex's user dir (`CODEX_HOME` moves it). */
export const codexHome = (): string => process.env.CODEX_HOME || join(home(), ".codex");

/** `~/.agents`: the cross-harness skills dir Codex (and OpenCode) read. */
export const agentsDir = (): string => join(home(), ".agents");

/** OpenCode's global config dir. */
export const opencodeDir = (): string => join(process.env.XDG_CONFIG_HOME || join(home(), ".config"), "opencode");

/** lin's own state dir root (before `lin` is appended). */
export const xdgState = (): string => process.env.XDG_STATE_HOME || join(home(), ".local", "state");
