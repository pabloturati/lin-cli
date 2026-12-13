# 06 - Landscape: community Linear CLIs and agent tools

Date of research: 2026-12-12. Stats were pulled live from the GitHub API (`gh api`), npm and crates.io APIs, and project READMEs on that date. Items marked **[unverified]** were not confirmed from a primary source. "Claims" quoted from READMEs are vendor/author claims, not measurements.

## TL;DR

- The space is crowded and the leader is strong. **schpet/linear-cli** (1,082 stars, ~160k npm downloads/month, v4.1.0 released 2026-12-08) was rewritten in Rust, ships OAuth + keyring, git/jj/gh integration, an agent skill with Claude Code `SessionStart` hooks, a raw `linear api` escape hatch, pre-write hooks and stable exit codes. We will not win on "has a CLI" or "has a skill".
- "Token-efficient" is already table stakes in marketing: Linearis, lineark, joa23, lncli, nesszer and magi-linear-axi all claim big savings over the official MCP (~13k tokens just to connect, per Linearis and lineark READMEs). **Almost none publish reproducible evidence.** The only published benchmark found is magi-linear-axi's (38.9% fewer tokens, 8 tasks x 3 repeats, raw artifacts not published, wall time 14.2% *worse*). A rigorous, reproducible, open benchmark is still an open lane.
- Real gaps: (1) measured, reproducible efficiency; (2) agent-session integration beyond "install a skill" (Radial and linctl touch it from opposite ends); (3) deterministic, schema-validated input/output contracts with field selection that works everywhere; (4) a local cache/offline read layer with freshness semantics (only nesszer and joa23 have a cache, and not as a headline); (5) OAuth that works headless for agents without the user creating their own OAuth app (joa23 requires that; schpet and lnr solved it); (6) Linear Agent platform (delegate/agent session) support as a first-class actor (only joa23 "agent mode" and linctl "agent sessions" touch it).
- Radial (radial.build) is a *different product* (a hosted tracker replacing Linear), not a Linear client; it matters as positioning evidence that "CLI-first for agents" is a recognised pitch.
- Recommendation: do not compete on breadth. Compete on **proof** (benchmark), **contract** (stable schemas, exit codes, field selection, no prompts), and **session/branch integration** done better than schpet's, in a small scope.

## Per-tool findings

### schpet/linear-cli (the incumbent)
- Repo: https://github.com/schpet/linear-cli. Created 2024-11-23. 1,082 stars, 9 open issues, ISC license, last push 2026-12-12 (alpha 4.2.0 tags 12-09..12-12; stable v4.1.0 on 2026-12-08, v4.0.0 on 2026-11-30). Very active.
- Language/runtime: Rust single binary (README says "pre-built binaries"; the older 2.x line was TypeScript/Deno, per the auth doc's "2.x releases (the TypeScript CLI)"). Aside: the README claims 4.x moved to Rust; I did not read the source.
- Install: Homebrew (`brew install schpet/tap/linear`), npm/bun/pnpm (`@schpet/linear-cli`, ships prebuilt binaries; ~160k downloads last month per npm API), curl shell installer, GitHub releases, cargo, nix.
- Auth: API key or OAuth (PKCE, loopback `127.0.0.1:47653`, ships its own public OAuth app "schpet cli"), tokens in system keyring (macOS Keychain, libsecret, Windows Credential Manager), multi-workspace, SSH/headless paste-the-URL flow, lock file so parallel agents coordinate token refresh. Plaintext only with explicit `--plaintext`. Env `LINEAR_API_KEY` takes precedence.
- Command surface: issue (view/mine/query/start/create/update/comment/attach/archive/delete/gh pr/git start/jj start), team, user, project, project-update, initiative, initiative-update, cycle, milestone, document, template, config, completions, `skill`. Also a raw `linear api` GraphQL command.
- Output: tables/markdown by default, `--json` on many commands (e.g. `issue view --json`, `issue query --json --limit all`); MiniJinja templates to customise guide/commit/PR layouts (experimental). No generic field-selection flag found in README **[unverified: not checked in source]**.
- Agent features: `linear skill setup` installs a skill for Claude Code, Codex, OpenCode, Pi; also adds a `SessionStart` hook to `~/.claude/settings.json` and Codex hooks; `linear skill show` prints a version-matched guide (no network needed); skills.sh install; pre-write hooks (user program can veto any write); `@git` / `@jj` references resolve the issue from the current branch/trailers; exit codes 0/1/2/3/4 (usage/not-found/auth); `--no-input`.
- Git: strongest in class. Creates branch from Linear's branch name, `issue gh pr` builds PR title/body with "Fixes ABC-123", jj-aware.
- Strengths: maturity, install breadth, git/jj, OAuth done well, documented exit codes, hooks for agents.
- Weaknesses / complaints (open issues): Windows unsigned exe blocked (#308), Homebrew formula crashes on Intel macOS (#80), no required-field config (#321), no Graphite support (#60), skill lacks "common tasks" section (#207). Interactive-first heritage (many commands prompt unless flags given). Large surface (README is ~34 KB) works against the "small scope" goal.
- Sources: https://github.com/schpet/linear-cli , https://github.com/schpet/linear-cli/blob/main/docs/authentication.md , https://www.npmjs.com/package/@schpet/linear-cli , https://api.npmjs.org/downloads/point/last-month/@schpet/linear-cli

### Linearis (czottmann -> linearis-oss/linearis)
- Repo moved: `czottmann/linearis` now resolves to https://github.com/linearis-oss/linearis. 269 stars, 15 open issues, MIT, created 2025-09-02, latest release v2026.8.0 (2026-08-14); last push 2026-12-12 (active, but no release in ~4 months).
- TypeScript, Node >= 22, `npm install -g linearis` (~134k downloads last month). Alias `linear`.
- Auth: interactive login that opens Linear and walks through creating an API key, stored "encrypted" in `~/.linearis/token`; also `--api-token`, `LINEAR_API_TOKEN`, deprecated `~/.linear_api_token`. No OAuth. Encryption scheme not verified **[unverified]**.
- Surface: issues, projects, cycles, milestones, initiatives, documents, labels, teams, users, files, discussions (root threads + replies), batch create/update from JSON (transactional claim), JSON Schemas for batch inputs shipped in the package. 114 of 520 root GraphQL operations wired (their own count, with a verify script).
- Output: JSON only. No tables. Two-tier discovery: `linearis usage` (~200 tokens) and `linearis <domain> usage` (~300-500 tokens); claims ~500-700 tokens per typical interaction vs ~13k for the official MCP (self-reported).
- Agent features: usage tiers, smart ID resolution, skills.sh listing. Honest "Coverage" table in README is a good practice.
- Weaknesses: Node-only; open issues: Windows libuv crash on API error path (#312), codegen fails against live schema because five queried fields were removed (#313; shows schema-drift fragility of codegen'd queries), CI failure (#315), no file/stdin convention for free-text (#305). No git/branch integration; no keychain.
- Sources: https://github.com/linearis-oss/linearis , https://www.npmjs.com/package/linearis

### dorkitude/linctl (owner verified: `dorkitude`)
- https://github.com/dorkitude/linctl. 145 stars, MIT, Go + Cobra, created 2025-07-13, latest v0.1.12 (2026-08-23), last push 2026-10-21. Issues tab is enabled but 0 open.
- Install: Homebrew tap (`dorkitude/linctl`), nix, from source. No npm.
- Auth: personal API key only; stored in plaintext `~/.linctl-auth.json` by default; optional GPG-backed `pass` via `LINCTL_PASS_NAME`; env `LINCTL_API_KEY`; config in `~/.linctl.yaml`. No keychain, no OAuth.
- Surface: issues (incl. relations, cycles, delegation, attachments, comments), projects, teams, users, labels, comments, raw GraphQL, `linctl docs`.
- Output: table, `--plaintext`, `--json`. README instructs agents to use `--json` on all reads. Default filters hide items older than 6 months and completed/cancelled, which is a footgun for agents (documented loudly in README).
- Agent features (distinctive): **Agent Sessions** commands (inspect issue agent-session state, mention delegated/active agents) and a **dynamic MCP namespace** `linctl mcp sync|tools|call` that discovers schema-backed operations and lets you call them with `--selection` for GraphQL field selection. Paste Linear URLs (including GitHub PR URLs) in place of IDs.
- Weaknesses: plaintext credential file default, API-key only, silent time-window defaults, slower release cadence.
- Source: https://github.com/dorkitude/linctl

### Finesssee/linear-cli (now nesszer/linear-cli; Rust)
- The repo URL `Finesssee/linear-cli` redirects to https://github.com/nesszer/linear-cli (owner renamed). 140 stars, MIT, created 2026-01-01, v0.3.28 (2026-09-13), 2 open issues. crates.io `linear-cli` 0.3.28, ~3,046 total downloads (small).
- Install: `cargo binstall`/`cargo install` (keyring needs `--features secure-storage`), prebuilt binaries for Linux/macOS/Windows.
- Auth: API key, OAuth 2.0 + PKCE (`auth oauth`), optional OS keyring (only in feature-flagged builds; README warns unsigned local macOS builds may re-prompt keychain). Priority: env > keyring > OAuth > config file.
- Surface: very broad (issues, projects, templates, import/export CSV/JSON, git, cache, bulk ops, watch, doctor **[unverified]** exact list).
- Output: `--output json|ndjson`, `--compact`, `--fields a,b.c` (dot paths), `--sort`, `--format "{{identifier}} {{title}}"`, `--fail-on-empty`, `--dry-run`, `--no-cache`, `LINEAR_CLI_OUTPUT=json` env default. Exit codes 0/1/2 not-found/3 auth/4 rate-limited. Local cache with `cache status|clear`.
- Agent features: 38 Agent Skills via `npx skills add nesszer/linear-cli`, claims "10-50x more token-efficient than MCP" (self-reported).
- Weaknesses: surface sprawl, keyring is opt-in at build time, small download base, issue asks for `LINEAR_API_URL` override and documents (#53, #54).
- Source: https://github.com/nesszer/linear-cli , https://crates.io/crates/linear-cli

### joa23/linear-cli (Go)
- https://github.com/joa23/linear-cli. 148 stars, MIT, 22 open issues, 30 releases, v1.11.0 (2026-09-13); no pushes since (3 months).
- Install: Homebrew tap (`brew tap joa23/linear-cli <url>`), manual downloads.
- Auth: OAuth via an OAuth app *you must create in Linear* (callback port 37412 by default; credentials saved in `~/.config/linear/config.yaml`; token dir under config), or `LINEAR_API_KEY`. Notable: **"Agent/App" mode** (authenticates as an app actor, `--assignee me` uses the delegate field, needs workspace admin approval).
- Output: text by default ("token-efficient ASCII"), `--output json`, `--format minimal|compact|full` (~50/~150/~500 tokens per issue, self-reported). Smart caching, human identifiers.
- Agent features: `linear skills install --all` (Claude Code skills), "Claude Code task export", positioned around multi-agent team coordination.
- Weaknesses (open issues): team resolution hard-capped at 50 with no pagination (#71, teams beyond page 1 unreachable), missing documents (#67), project updates/comments (#66), project attachments (#65), removing parent (#64). Stale since September. Heavy OAuth-app setup friction.
- Source: https://github.com/joa23/linear-cli

### cmpadden/linear (Python)
- https://github.com/cmpadden/linear. 4 stars, v0.0.19 (2026-10-27), no license shown in GitHub metadata, 0 open issues. PyPI package `linear-app` (run via `uvx --from linear-app linear`).
- Auth: browser OAuth with PKCE (no client secret), keychain storage, `LINEAR_API_KEY` for CI/SSH; `linear auth status --format json`.
- Surface: issues list and project views; small. Hobby-scale but its auth flow is a clean reference.
- Source: https://github.com/cmpadden/linear

### linear-app-cli (PyPI)
- https://pypi.org/project/linear-app-cli/ : v0.1.2 (latest upload 2025-11-13; first 2025-05-25), MIT, repo `royreznik/linear-cli` (from README badges). Python, `uv pip install`. README says it authenticates with "email and password or API key" (email/password login would not be supported by Linear's public API; **[unverified: not tested]**). Features: list projects/issues, create issue, default project, profile. Effectively abandoned and minimal. Not a competitor; useful only for naming-collision avoidance (`linear` binary name is claimed by schpet, cmpadden, and this).
- Source: https://pypi.org/pypi/linear-app-cli/json

### Composio Linear toolkit
- https://composio.dev/toolkits/linear : 47 Linear tools plus 12 event triggers; OAuth2 and API key with Composio-managed auth (no own OAuth app needed); consumed via Composio's hosted MCP session URL or their SDK (TypeScript/Python). Free tier 100k tool calls/month (up to 20k via managed apps like Linear). Closed-source hosted middle layer; adds a vendor between agent and Linear and the usual MCP schema-bloat cost **[unverified token count]**. Not a CLI.

### Raycast Linear extension
- https://www.raycast.com/linear/linear : 14 commands (Create Issue, Search Issues, My Issues, Active Cycle, Search Projects/Documents/Views, Notifications menu bar, quick comment, etc.), OAuth, macOS and Windows, 452,786 installs, open source in raycast/extensions, last listed update 2026-11-17. A human-launcher UX benchmark (instant, keyboard-first), not an agent tool.

### Official Linear MCP server (the baseline to beat)
- https://mcp.linear.app/mcp (Streamable HTTP; `/mcp/readonly` variant; `/sse` deprecated). OAuth 2.1 with dynamic client registration, or `Authorization: Bearer` with an OAuth token / API key. Team scoping available. 25-day refresh window. Docs do not list tools or token cost. The "~13k tokens to connect" figure comes from Linearis and lineark READMEs and is **unverified** by us; measuring it is a benchmark task.
- Source: https://linear.app/docs/mcp

### Other CLIs found (long tail)
| Repo | Lang | Stars | Notes |
|---|---|---|---|
| flipbit03/lineark | Rust (+SDK crate `lineark-sdk`) | 57 | v6.1.0, MIT, active 2026-12-08. `lineark usage` <2,000 tokens; API key in `~/.linear_api_token` (plaintext file) with `--profile`; `self update`; `find-branch`, batch-update. Strongest of the small agent-first CLIs. https://github.com/flipbit03/lineark |
| magimetal/magi-linear-axi | Rust | 3 | v0.2.3, ISC. Follows AXI methodology (axi.md), TOON output, `--fields compact`, stable exit codes, raw GraphQL, schema export, `setup` for Claude/Codex/OpenCode/Pi. **Only one found with a published benchmark vs official MCP** (see TL;DR; methodology in repo `benchmarks/linear`, raw artifacts not published). https://github.com/magimetal/magi-linear-axi |
| tdwells90/lncli | Rust | 5 | v0.4.0. Defaults to **TOON** output, `--fields` with dot paths, API key flag/env/file. https://github.com/tdwells90/lncli |
| phnx-labs/linear-cli | Python single file, stdlib only | 5 | v0.34.0, MIT. Human-assignee + agent-`--delegate` workflow, `--pickup`, `--done --proof` requires evidence before closing. Interesting workflow semantics. https://github.com/phnx-labs/linear-cli |
| dkarter/lnr | Go/TUI | 6 | v3.2.0. Browser OAuth using Dynamic Client Registration (no manual OAuth app), `lnr skill`, TUI create form for tmux popups. https://github.com/dkarter/lnr |
| melonmanchan/lnr | TypeScript(?) | 11 | v0.3.4, MIT; interactive, personal API token. **[unverified language]** |
| hoja-work/hoja | Python | 5 | Not a Linear client: a self-hosted Linear-like tracker with a Linear wire-compatible GraphQL API, read-only MCP, offline-first SQLite. Competitor-adjacent. https://github.com/hoja-work/hoja |
| aaronkwhite/linear-cli (`lin`) | Rust | 7 | v2026.9.0, MIT. |
| choam2426/Linear-CLI | Python | 9 | "agent-optimized, no deps"; no releases. |
| evangodon/linear-cli | TypeScript | 91 | Last push 2025-10-15, likely dormant. |
| juanbermudez/linear-agent-cli | TypeScript | 5 | Very close name to ours; dormant since 2025-11. Check naming. https://github.com/juanbermudez/linear-agent-cli |

Search note: GitHub search for "linear cli" returned dozens of repos; only those with >=3 stars were reviewed. Homebrew taps found: schpet/tap/linear, dorkitude/linctl, joa23/linear-cli, melonmanchan/lnr. Not exhaustive for brew core **[unverified]**.

### Radial (radial.build)
- Hosted issue tracker that replaces Linear (not a Linear client). Pitch: "built for coding agents like Claude Code and Codex"; agent picks up, builds, closes an issue via the CLI or hosted MCP server. npm package `radial.build` v1.3.1 (MIT; ~379 downloads last month: tiny adoption), "script your issue tracker from the terminal or your agents".
- Distinctive features (vendor claims): device-code login, agent skills (e.g. `/rd-build`), a hook that redacts and appends each agent turn to the issue (session capture), repo-defined stages and **gates** that record whether the CLI itself ran a check vs. agent-asserted, token/time analytics per issue, PR link/status automation, $50/user/year flat, agents not billed as seats, "no built-in AI" pledge.
- Takeaway: validates demand for "session attached to issue" and "evidence-based completion"; we can offer those on top of Linear (which people already use) rather than a new tracker.
- Sources: https://www.radial.build , https://dev.to/radial (blog), https://www.npmjs.com/package/radial.build , https://api.npmjs.org/downloads/point/last-month/radial.build . Marketing claims; unverified independently.

## Comparison table

| Tool | Lang | Stars | Last release | License | Install | Auth | Output / field select | Agent features | Git |
|---|---|---|---|---|---|---|---|---|---|
| schpet/linear-cli | Rust | 1,082 | v4.1.0 2026-12-08 | ISC | brew, npm, curl, cargo, nix | API key + OAuth PKCE, keyring | table/md, `--json`, templates; no field select seen | skill + SessionStart hooks, `skill show`, pre-write hooks, exit codes | best (git, jj, gh pr) |
| linearis | TS/Node 22 | 269 | v2026.8.0 2026-08-14 | MIT | npm | API key, `~/.linearis/token` | JSON only; usage tiers | 2-tier usage, batch w/ JSON Schema | none |
| linctl | Go | 145 | v0.1.12 2026-08-23 | MIT | brew, nix | API key, plaintext file / `pass` | table/plain/json; GraphQL `--selection` via `mcp call` | agent sessions, dynamic MCP namespace, raw GraphQL | none |
| nesszer (Finesssee) | Rust | 140 | v0.3.28 2026-09-13 | MIT | cargo, binstall, releases | API key, OAuth PKCE, opt-in keyring | json/ndjson, `--fields`, `--compact`, `--format` tpl | 38 skills, cache, dry-run | yes (some) |
| joa23/linear-cli | Go | 148 | v1.11.0 2026-09-13 | MIT | brew tap | OAuth (own app) / agent app mode / key | text min/compact/full, json | skills install, agent actor mode | none seen |
| cmpadden/linear | Python | 4 | v0.0.19 2026-10-27 | n/a | uvx/pip | OAuth PKCE + keychain | basic | none | none |
| linear-app-cli | Python | n/a | v0.1.2 2025-11 | MIT | uv pip | key / email-pw (claimed) | rich tables | none | none |
| lineark | Rust | 57 | v6.1.0 | MIT | curl, cargo | key file, profiles | usage <2k tokens | `usage`, SDK crate | find-branch |
| magi-linear-axi | Rust | 3 | v0.2.3 | ISC | cargo | API key env | TOON/JSON, `--fields` | published benchmark, setup for 4 agents | no |
| lncli | Rust | 5 | v0.4.0 | n/a | curl | key flag/env/file | TOON, `--fields` | CLAUDE.md snippet | no |
| Composio | hosted | n/a | n/a | closed | SDK/MCP | managed OAuth/key | tool JSON | 47 tools + triggers | no |
| Raycast ext. | TS | n/a | 2026-11 | open | Raycast | OAuth | GUI | none | no |
| Radial | hosted | n/a | v1.3.1 | MIT (CLI pkg) | npm | device code | JSON(?) | session capture, gates | PR links |
| Official MCP | hosted | n/a | n/a | n/a | URL | OAuth 2.1 / bearer | tool JSON | native in clients | n/a |

## Gaps nobody fills well

1. **Reproducible benchmark vs MCP and vs each other.** Everyone claims savings (13k tokens connect cost; 10-50x; 90%); only magi publishes anything, with no raw artifacts and slower wall time. Nobody measures task success rate, turns, retries, error recovery or cost across agents (Claude Code, Codex, OpenCode).
2. **Agent-session integration.** schpet installs a skill and a SessionStart hook; Radial captures sessions but on its own tracker; linctl reads agent-session state. Nobody ties a Claude Code/Codex session to a Linear issue (transcript summary, tokens/cost, PR, status transitions) on Linear itself, or uses Linear's Agent platform (delegate + agent activities) from a CLI as the actor.
3. **Contract rigor.** Few have documented, tested JSON schemas for output, stable error objects on stderr, and a no-prompt guarantee. schpet has exit codes; nesszer has exit codes and `--fields`; linearis has input schemas. None combines output schemas + error schema + `--fields` + exit codes + `--help` examples tested in CI.
4. **Safe token storage plus headless OAuth for agents.** linctl/lineark/linearis use plaintext/obscure files; nesszer keyring is opt-in at compile time; joa23 forces you to create an OAuth app; schpet does it well (and is the bar).
5. **Local cache / offline read layer.** Only nesszer (`cache`) and joa23 mention caching; nobody offers a deliberate, inspectable snapshot (e.g. "my active issues, team states, labels") with freshness metadata that avoids repeat round-trips and ID-resolution queries.
6. **Schema drift resilience.** Linearis codegen broke when Linear removed five fields (#313); linctl/schpet type-check against a vendored schema. A CLI that detects and degrades gracefully, or introspects, is differentiating.
7. **Pagination/scale correctness.** joa23 #71 (50-team cap), linctl 6-month silent filter. Agents get wrong answers silently.
8. **Small, opinionated scope.** The leaders are 100+ commands. A CLI covering the ~15 operations agents actually perform, extremely well, is unoccupied.

## Differentiation ideas (concrete)

1. **Benchmark as product.** Ship `bench/` in the repo: tasks (triage my issues, create+link, update state from a branch, search+summarise, comment thread), harness running Claude Code/Codex headless, comparing us vs official MCP vs schpet vs linearis vs lineark vs raw GraphQL. Report tokens (input/output/cache), cost, turns, tool calls, latency, success rate, error count, with N repeats, confidence intervals, raw artifacts published (what magi omitted), and the prompts/seeds. First step: measure the "13k tokens" claim ourselves.
2. **Contract first.** `--json` everywhere with `--fields` (dot paths) and a hard default of compact; `schema` subcommand printing JSON Schema for every command's output and errors; one error envelope; exit codes (match schpet's 2/3/4 where sensible to ease adoption); `--no-input` is the only mode; help text <= N tokens with examples, tested in CI.
3. **Agent session integration.** `linear-agent session start ENG-123` records agent, model, start time; hooks for Claude Code/Codex (`SessionStart`, `Stop`) post a compact progress/summary comment, attach token/cost totals and PR link, and move status. Optionally act as a Linear Agent (delegate + agent activity API) when installed as an OAuth app. Verify the Agent API surface in research doc on the Agent platform.
4. **Git branch integration equal to schpet's but agent-shaped.** `@branch` auto-resolution, `start` = branch + status + assign, `pr` = title/body with `Fixes`. Add worktree awareness (parallel agents each in a worktree, each bound to an issue), which no competitor documents.
5. **Offline cache with provenance.** `sync` snapshot of teams/states/labels/users/cycles and my issues in SQLite or JSON; every cached read returns `fetchedAt` and `--fresh` to bypass; ID resolution (`ENG-42`, state names, labels) served locally, cutting round-trips and tokens. Optionally a read-only offline mode for planning.
6. **Best-in-class auth.** Browser OAuth PKCE with Dynamic Client Registration (as dkarter/lnr does) or a shipped public app (as schpet), keychain by default, headless/device-code flow, API-key env for CI, lock-protected refresh for parallel agents (schpet has this; copy the design).
7. **Distribution polish.** Single binary (Bun compile or Rust/Go), brew + npm + curl, signed/notarized on macOS (schpet's unsigned Windows and Intel-brew bugs show the cost), sub-50ms startup measured and published.
8. **Skill that is honest and tiny.** One short skill + `usage` tiers (<500 tokens) rather than 38 skills; version-locked to the binary (schpet's `skill show` idea).
9. **Safety for agents.** `--dry-run`, idempotency keys for creates, confirmation-free but reversible destructive ops (archive over delete), optional pre-write hook like schpet's.

## Risks / things to check before proposal
- Naming: `linear` binary is taken by schpet and cmpadden; `juanbermudez/linear-agent-cli` is a near-identical name (dormant). Choose a distinct binary name.
- schpet is shipping fast (4.2 alphas this week); re-check before publishing the article.
- All token-savings figures in competitor READMEs are unverified self-claims.
- Linear Agent platform capabilities (delegate, agent activities, session) should be confirmed in the dedicated research doc before committing to idea 3.

## Sources
- https://github.com/schpet/linear-cli , https://github.com/schpet/linear-cli/blob/main/docs/authentication.md , https://www.npmjs.com/package/@schpet/linear-cli
- https://github.com/linearis-oss/linearis (formerly czottmann/linearis) , https://www.npmjs.com/package/linearis
- https://github.com/dorkitude/linctl
- https://github.com/nesszer/linear-cli (formerly Finesssee/linear-cli) , https://crates.io/crates/linear-cli
- https://github.com/joa23/linear-cli
- https://github.com/cmpadden/linear
- https://pypi.org/project/linear-app-cli/ , https://pypi.org/pypi/linear-app-cli/json
- https://composio.dev/toolkits/linear
- https://www.raycast.com/linear/linear
- https://linear.app/docs/mcp
- https://github.com/flipbit03/lineark , https://github.com/magimetal/magi-linear-axi , https://github.com/tdwells90/lncli , https://github.com/phnx-labs/linear-cli , https://github.com/dkarter/lnr , https://github.com/melonmanchan/lnr , https://github.com/hoja-work/hoja , https://github.com/juanbermudez/linear-agent-cli
- https://www.radial.build , https://dev.to/radial , https://www.npmjs.com/package/radial.build
- GitHub repo/release/issue data via `gh api repos/<owner>/<repo>` (2026-12-12); npm download counts via https://api.npmjs.org/downloads/point/last-month/<pkg>
