# Where `lin` keeps things

`lin` has no config file. Everything it remembers falls into four places:
- your login, in the OS keychain;
- state and cache files under XDG directories;
- files that `lin skill install` writes into your coding agent's config;
- environment variables, which you set yourself.

The paths below are the defaults on macOS and Linux.

## 1. Login: the OS keychain

| What | Where |
|---|---|
| Stored login (OAuth token pair or API key) | **macOS:** Keychain, service **`io.github.pabloturati.lin`**. **Linux:** Secret Service via `secret-tool`, same service name |

- Each item is a versioned blob that records its workspace; `lin` checks the workspace on every read. There is never a plaintext copy on disk.
- One item per profile (`LIN_PROFILE`, default `default`).
- To view or delete the item on macOS: open *Keychain Access* and search for `io.github.pabloturati.lin`. Or run `lin auth logout`, which also revokes the login at Linear.
- An environment key (`LINEAR_API_KEY` or `LINEAR_ACCESS_TOKEN`) wins over the keychain and is never stored. See [AUTH.md](AUTH.md).

## 2. State: `~/.local/state/lin/`

Moved by `LIN_STATE_DIR`, else `$XDG_STATE_HOME/lin`. The directory is `0700` and its files are `0600`.

| File | What it holds | Secret? |
|---|---|---|
| `profiles.json` | Which workspace and user each login profile belongs to | No |
| `installs.json` | What `lin skill install` wrote, with hashes, so re-installs and uninstalls are exact | No |
| `enabled-repos` | Repos where you ran `lin agent hook enable` | No |
| `runs.json`, `worktrees.json` | The agent run in progress per worktree, and which comment it edits | No |
| `hook.log` | Errors from agent hooks; hooks never fail loudly | No |
| `oauth/` | Pending browser logins from `lin auth login --start`. They expire after a few minutes | Short-lived |
| `locks/`, `state.lock` | Locks so parallel agents refresh a token once and don't clobber run state | No |
| `recovery/` | Tokens a refresh got but could not save to the keychain, kept so the next run can repair the login | **Yes**, `0600` |

To delete all state, run `rm -rf ~/.local/state/lin`. You keep your keychain login; agent runs and the enabled-repo list are forgotten.

## 3. Cache: `~/.cache/lin/`

Moved by `LIN_CACHE_DIR`, else `$XDG_CACHE_HOME/lin`.

- **Contents:** team info (states, labels, members), team keys and workspace info, one file per credential and workspace. It never holds tokens.
- **Lifetime:** entries are kept for about an hour.
- **Bypassing it:** `--fresh` skips reading it for one command, and `LIN_NO_CACHE=1` turns it off.
- **Clearing it:** `rm -rf ~/.cache/lin` is always safe.

## 4. Files `lin skill install` writes

What gets written depends on the harness and on `--global` vs project installs. `installs.json` records every file, and `lin skill uninstall <harness>` removes exactly those.

| Harness | Global (`--global`) | Project (default) |
|---|---|---|
| Claude Code | `~/.claude/skills/linear-cli/` (skill, `references/`, and the hooks plugin `.claude-plugin/plugin.json` + `hooks/hooks.json`). `--hooks-in-settings` puts the hooks in `~/.claude/settings.json` instead | `.claude/skills/linear-cli/` in the repo. `--permissions` adds rules to `.claude/settings.local.json` |
| Codex | `~/.agents/skills/linear-cli/`, `~/.codex/rules/lin.rules`, hooks in `~/.codex/hooks.json`, and a marked block in `~/.codex/AGENTS.md` | `.agents/skills/linear-cli/`. `--agents-md` adds a marked block to the repo's `AGENTS.md` |
| OpenCode | `~/.config/opencode/skills/linear-cli/`, the plugin `~/.config/opencode/plugins/linear-cli/index.ts`, and a marked block in `~/.config/opencode/AGENTS.md` if that file exists | `.opencode/skills/linear-cli/` |

`CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `XDG_CONFIG_HOME` move these locations as they do for the harnesses themselves.

The hooks call `lin` by absolute path: for a Homebrew install on Apple silicon, `/opt/homebrew/bin/lin`. If you move or reinstall `lin` elsewhere, run `lin skill install <harness> --global` again.

## 5. Environment variables

| Variable | Effect |
|---|---|
| `LINEAR_API_KEY` / `LINEAR_ACCESS_TOKEN` | Use this credential instead of the keychain; it is never stored |
| `LIN_PROFILE` | Which stored login to use (default `default`) |
| `LIN_OAUTH_CLIENT_ID` | Use another OAuth app for `lin auth login`. Release builds already include one |
| `LIN_STATE_DIR`, `LIN_CACHE_DIR` | Move the state and cache directories |
| `LIN_NO_CACHE=1` | Turn the cache off |
| `LIN_MAX_WAIT` | How long to wait out a rate limit, in seconds (default 5) |
| `LIN_TRACE_FILE` | Append one NDJSON record per command: request counts, bytes, complexity and timings, but no user text |
| `LIN_HOOKS=0` | Turn every agent hook off |
| `LIN_HOOK_THROTTLE_MS` | Minimum time between hook-driven comment edits (default 60000) |
| `LIN_HOOK_DEBUG=1` | Log every hook event to `hook.log` |
| `LIN_AGENT_NAME` | The agent name shown in the run comment |
| `LIN_API_URL` | Point at a local fake server for tests. It must be loopback `http://`, so credentials can only go to `api.linear.app` |

## Starting over

```sh
lin auth logout                                      # revoke at Linear and delete the keychain item
lin skill uninstall claude-code --global             # remove what lin installed (and codex / opencode)
rm -rf ~/.local/state/lin ~/.cache/lin               # state and cache
brew uninstall lin && brew untap pabloturati/tap     # the binary
```

The OAuth app grant can also be revoked in Linear under *Settings > Account > Security & access*.
