<p align="center">
  <img src="docs/assets/lin-icon-256.png" alt="lin" width="128" height="128">
</p>

<h1 align="center">lin: an agent-first CLI for Linear</h1>

<p align="center">Work with Linear issues from the shell, built for coding agents first and pleasant for people too.</p>

> **Disclaimer:** An independent project. Not affiliated with or endorsed by Linear. See [Disclaimer](#disclaimer).

## Why

Coding agents (Claude Code, Codex, OpenCode) already have a shell. `lin` gives them Linear through it: a
short primer (490 tokens in 0.2.0) instead of a tool catalogue, one line per issue by default, exit codes an agent can act on, errors
that name the valid values, and **one comment on the issue that the agent keeps editing** to show its run (plan,
status, notes, summary). No hosted service: one binary that talks to Linear's API.

### Results

**These numbers are from `lin` 0.2.0 (JSON contract 1).** They were measured live against Linear's hosted MCP server on
2026-12-15, with no model in the loop (~tokens = UTF-8 bytes ÷ 4). `lin` 0.3.0 (contract 2) has not been measured: its
primer is about 6% longer, and its `--json` lists add an envelope, so its figures will differ somewhat. Full report, with methodology and caveats: [**`lin` vs Linear's MCP server**](docs/experiments/lin-vs-mcp.md).

| | `lin` | Linear MCP |
|---|---:|---:|
| Context loaded before the first call | **490** ~tokens | **25,887** (53×); 6,827 with deferred loading (14×) |
| Responses over a scripted 20-step issue session | **3,275** ~tokens | **26,661** (8.1×) |
| Cost of each extra issue in a list | **22** ~tokens | **327** |
| Common mistakes answered with an empty list and no error | **1** of 12 | **5** of 12 |
| Median time to read one issue (p50) | **151 ms** | **285 ms** |

MCP figures are for its default output, and timings are from one machine and network. The gap is mostly a default,
not the protocol: asked for the same fields, MCP and `lin --json --fields` are within about 10%.

With a real agent (Claude Code, 5 runs per side, `lin` 0.2.1), a six-question conversation cost **$0.12** with `lin` and **$0.21** with
MCP. A single quick question was a tie. Details: [**what a real agent costs**](docs/experiments/agent-cost.md).

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/experiments/charts/03-session-context-light.svg">
  <img alt="Linear context in a scripted 20-step issue session: lin compact 3,965 ~tokens, MCP default with all tools upfront 52,852" src="docs/experiments/charts/03-session-context.svg">
</picture>

## Quick start

Sign in through your browser, then list your open issues. `lin` stores the login in your OS keychain.

```sh
brew install pabloturati/tap/lin
lin auth login
lin issue list --assignee me --state open
```

Replace `ENG-123` with an issue from the list to read its details and comments:

```sh
lin issue view ENG-123 --comments
```

When you're ready to work on it, run this from your Git repository. It assigns the issue to you,
moves it to In Progress and switches to its branch:

```sh
lin issue start ENG-123 --checkout
```

`lin auth login` works out of the box since 0.2.1 (release builds include the client id of the public
"lin (unofficial)" Linear app). Prefer an API key (*Settings > Account > Security & access*)? Store it with
`pbpaste | lin auth login --with-token`, or skip the keychain with `LINEAR_API_KEY=<key> lin issue list`.
More ways to log in, scopes, refresh and logout: [docs/AUTH.md](docs/AUTH.md).

## Usage

```sh
lin issue list --team ENG --label bug --priority urgent,high --cycle current
lin issue list --search "login redirect" --state open
lin issue create --team ENG --title "Fix login loop" --assignee me --label bug
lin issue update ENG-123 --state "In Review" --add-label bug --due none
lin issue update ENG-1 ENG-2 OPS-7 --state completed     # several issues, several teams, one request
lin issue comment @branch --body "Fixed in #42"          # @branch: the issue of the current git branch
lin team ENG                                             # states, labels and members
lin open ENG-123                                         # Linear app or browser; prints the URL without a terminal
lin api '{ viewer { name email } }'                      # raw GraphQL, read-only unless --allow-mutation
```

- **References:** `ENG-123` (any case), a UUID, an issue URL, `@branch` or `@branch:<name>`.
- **Names** (states, labels, users, projects, cycles) match exactly or by unique prefix, any case; an ambiguous or
  unknown name is exit 2 with the valid values, never a guess.
- **Output:** compact text by default. `--json` prints one JSON document: an object, or `{items, pageInfo}` for lists
  (page with `--after`; `--ndjson` streams one issue per line). `--fields a,b,c` returns only those fields, and Linear
  only resolves what was asked; `--fields ids` adds every stable id.
- **For programs:** the JSON is a versioned contract ([docs/CONTRACT.md](docs/CONTRACT.md); `lin contract --json`).
  Labels and relations are never cut short silently: an issue that could not be read in full says `incomplete`, and
  `--not-blocked` and `blocked` help pick work that is free to start.
- **Writes:** every write takes `--dry-run`; `-` reads `--description`, `--body` or `--summary` from stdin.
- **Help:** every command takes `--help` (examples first). `lin skill` prints the short primer for agents.

**Exit codes**

| Code | Meaning |
|---:|---|
| 0 | ok |
| 2 | bad input (the message lists valid values) |
| 3 | not found |
| 4 | auth |
| 5 | rate-limited |
| 6 | rejected by Linear |
| 7 | network or transient (retryable unless a write may have landed) |
| 8 | partly applied |

With `--json`, stderr carries only JSON lines: warnings, and on failure `{"error":{"code","exit","message","hint","retryable",...}}`. The full
command table, name rules, safe retries and the JSON schemas are in [docs/USAGE.md](docs/USAGE.md).

## Use with coding agents

```sh
lin skill install claude-code --global      # or: codex, opencode. --dry-run shows the diff first
cd ~/code/my-repo && lin agent hook enable  # hooks do nothing until you enable a repo
```

This installs the `linear-cli` skill, which teaches the agent the commands, and hooks that show the agent's run on
the issue named by the branch (`feat/ENG-123-login`) as **one comment it keeps editing**: the plan, the current
step (edits, then *Verify* when tests run, then *Open PR* when `gh pr create` prints a URL), and a summary at
`lin agent end`. The comment is edited at most once a minute. Hooks always exit 0 and print nothing, so a Linear
problem never gets in the agent's way. Only plan text, status, notes, the summary and the PR URL leave the machine,
with anything that looks like a secret replaced by `[redacted]`.

Agents can also drive the run comment themselves:

```sh
lin agent start ENG-123 --plan "Reproduce; Fix; Add test"
lin agent plan --done 1 --active 2         # tick step 1, work on step 2
lin agent end --summary "Fixed the redirect loop" --pr https://github.com/acme/app/pull/42
```

What each harness install writes, every hook event and `LIN_HOOKS=0`: [docs/USAGE.md](docs/USAGE.md#use-with-coding-agents).

## How it works

```mermaid
flowchart TB
    agent["Coding agent<br/>Claude Code, Codex, OpenCode"] --> shell["Shell"]
    human["Human"] --> shell
    shell --> dispatch

    subgraph lin["lin (one binary)"]
        dispatch["Command dispatch<br/>flags, names, output"]
        hook["lin agent hook"]
        client["GraphQL client<br/>team cache, retries, trace"]
        auth["Auth<br/>keychain, OAuth refresh"]
        dispatch --> client
        hook --> client
        client --> auth
    end

    agent -. "events: edits, tests, PR, stop" .-> harness["Agent harness hooks"]
    harness --> hook

    client -- "HTTPS" --> api["Linear GraphQL API<br/>api.linear.app"]
    auth -- "login, refresh, revoke" --> oauth["Linear OAuth app<br/>lin (unofficial)"]
    api --> comment["Run comment<br/>on the Linear issue"]
```

- **Dispatch** parses flags, resolves names against cached team metadata and formats the output.
- **The client** sends small hand-written queries, caches team metadata for an hour per credential, retries only
  what is safe to retry, and can write one trace record per run (`LIN_TRACE_FILE`).
- **Auth** reads `LINEAR_API_KEY` or the login stored in the OS keychain, and refreshes OAuth tokens under a lock so
  parallel agents refresh once. Credentials only ever go to Linear. Details: [docs/AUTH.md](docs/AUTH.md#safety).
- **Hooks** turn harness events into edits of the same run comment, through the same client.

### Why not use the GraphQL API directly?

An agent could: `lin` is a thin layer over Linear's public GraphQL API, and GraphQL returns only what you ask for.
But somebody has to write the query, pick the fields, know the filter syntax, and turn names into IDs (a status
change needs the team's state UUID, not "Done"). `lin` has those decisions made once, so the agent doesn't redo them
in every conversation, and its replies are shorter still: for one list of 8 issues, about half the bytes of the
matching GraphQL reply ([report, 3.11](docs/experiments/lin-vs-mcp.md#311-one-question-three-ways-raw-graphql-lin-and-mcp)).
For anything `lin` doesn't cover, `lin api` sends raw GraphQL (read-only unless `--allow-mutation`).

## Install alternatives

**GitHub Releases.** Download the binary for your platform (`lin-darwin-arm64`, `lin-darwin-x64`, `lin-linux-arm64`,
`lin-linux-x64`) and `SHA256SUMS` from the [latest release](https://github.com/pabloturati/lin-cli/releases/latest),
verify the checksum, and put it on your `PATH`:

```sh
shasum -a 256 -c SHA256SUMS --ignore-missing    # Linux: sha256sum -c SHA256SUMS --ignore-missing
chmod +x lin-darwin-arm64 && mv lin-darwin-arm64 /usr/local/bin/lin
```

Binaries are ad-hoc signed only, not notarized. Homebrew and `curl` installs run fine; a browser download on macOS
is blocked by Gatekeeper until you allow it in System Settings (or remove the quarantine flag with
`xattr -d com.apple.quarantine lin-darwin-arm64`). See [docs/RELEASING.md](docs/RELEASING.md).

**From source** (needs Node 22 or newer; Bun is installed as a dev dependency):

```sh
git clone https://github.com/pabloturati/lin-cli.git && cd lin-cli
npm install
npm run build          # single binary at bin/lin
bin/lin --version
```

Source builds have no OAuth client id unless you build with one (`LIN_OAUTH_CLIENT_ID=<id> npx bun scripts/build.ts`)
or set `LIN_OAUTH_CLIENT_ID` at run time; without one, use an API key. See [docs/AUTH.md](docs/AUTH.md#the-oauth-app).

## Documentation

| Document | What it covers |
|---|---|
| [docs/experiments/lin-vs-mcp.md](docs/experiments/lin-vs-mcp.md) | The full `lin` vs MCP report: findings, methodology, charts, caveats, raw data |
| [docs/USAGE.md](docs/USAGE.md) | Every command, name rules, retries, exit codes, agent hooks, trace, JSON schemas |
| [docs/CONTRACT.md](docs/CONTRACT.md) | The JSON contract for programs that call `lin`: envelopes, stderr lines, errors, pagination, ids |
| [docs/MIGRATING-TO-CONTRACT-2.md](docs/MIGRATING-TO-CONTRACT-2.md) | What changed for callers in 0.3.0, before and after |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each release from 0.3.0 on |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What is planned after 0.3.0, and what is not yet checked against Linear |
| [docs/AUTH.md](docs/AUTH.md) | Logging in, tokens, logout, the OAuth app, keychain and safety, the `lin api` guard |
| [docs/CONFIG.md](docs/CONFIG.md) | Where `lin` keeps things: keychain, state, cache, installed skills, env vars |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Design and publishing decisions |
| [docs/BUILD-PLAN.md](docs/BUILD-PLAN.md) | What was built, in what order, and what is next |
| [docs/RELEASING.md](docs/RELEASING.md) | How releases and the Homebrew tap are made |
| [docs/research/](docs/research/) | Research behind the design: Linear's API, auth, its MCP server, agent-friendly CLIs |
| [docs/review/v1/](docs/review/v1/) | Code and security reviews of v1 |
| [docs/experiments/agent-cost.md](docs/experiments/agent-cost.md) | What a real agent costs with `lin` and with MCP, in dollars |
| [bench/README.md](bench/README.md) | The benchmark scripts and how to rerun them |
| [SECURITY.md](SECURITY.md) | Reporting vulnerabilities |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Development setup and checks |

## License

[MIT](LICENSE) © 2026 Pablo Turati.

## Disclaimer

`lin` is an independent, community project. It is not affiliated with, sponsored by, or endorsed by Linear Orbit,
Inc. ("Linear"). "Linear" and the Linear logo are trademarks of Linear Orbit, Inc.; the name is used here only to
describe what this tool works with. `lin` uses Linear's public API, and your use of Linear through it remains subject
to [Linear's terms](https://linear.app/terms) and your workspace's policies. The software is provided "as is",
without warranty of any kind, as set out in the [MIT License](LICENSE).
