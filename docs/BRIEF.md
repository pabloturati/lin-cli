# Project brief (working name: linear-agent-cli)

## Goal
Build a command-line tool for Linear (linear.app) that is **designed for AI coding agents first** (Claude Code, Codex, OpenCode) and is still pleasant for humans. It is a portfolio piece meant to impress the Linear team, paired with an article ("The return of the CLI") about why CLIs are making a comeback in the age of AI agents.

## Why
- Linear has no official CLI. It ships a hosted MCP server (`https://mcp.linear.app/mcp`), a GraphQL API, a TypeScript SDK (`@linear/sdk`), webhooks, OAuth apps and an Agent platform.
- Several community CLIs exist (schpet/linear-cli, Linearis, linctl, Finesssee/linear-cli, etc.). Ours must stand out.
- Observed in practice: CLIs are often much more token-efficient for agents than MCP servers (no always-loaded tool schemas, filterable output, pipelines, model familiarity with shell).

## Differentiators we are aiming for
1. Agent-first output: compact by default, `--json` with field selection, stable exit codes, no interactive prompts, short help with examples.
2. Measured results: a reproducible **benchmark suite** comparing our CLI against Linear's official MCP server (and possibly community CLIs / raw API) on token usage, latency, cost, task success rate, number of turns/tool calls, and errors.
3. Polish to Linear's standard of craft: fast startup, great defaults, browser OAuth login, secure token storage.
4. Small, excellent scope rather than broad and shallow.

## Constraints and leanings
- Language leaning: TypeScript (Linear's own stack), possibly compiled to a single binary (e.g. Bun). Not decided yet; Rust/Go are alternatives. No Swift.
- Primary platform: macOS; should work on Linux too.
- Authentication: personal API keys and OAuth (browser login) are both on the table; token storage in the OS keychain.

## Phases
1. Research (this phase): what we build on top of (GraphQL API, @linear/sdk, Agent SDK/platform, MCP), authentication, landscape, runtime, benchmark methodology.
2. Proposal.
3. Review of the proposal.

Research documents live in `docs/research/`. Cite sources (URLs) for every factual claim, mark anything unverified, and flag open questions.
