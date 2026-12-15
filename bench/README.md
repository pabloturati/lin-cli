# bench

Measurements of `lin` against Linear's official MCP server (`https://mcp.linear.app/mcp`). Except in `agent-cost.ts`,
no model is in the loop: the scripts record what an agent would read (definitions, tool results) and write (command lines, tool-call
arguments). Run everything from the repo root with `npx bun`.

## Scripts

| Script | What it does | Run |
|---|---|---|
| `compare-mcp.ts` | The task-by-task comparison of `lin` and MCP (`tasks.ts` holds the tasks). Writes `<stamp>.json` and `<stamp>.md`. | `npx bun bench/compare-mcp.ts [--repeats 3] [--out bench/results] [--no-writes]` (or `npm run compare`) |
| `experiments.ts` | Live follow-up experiments: `anatomy` (size of MCP's tool definitions vs lin's docs), `spectrum` (each read task in every output mode), `scaling` (1 to all issues per mode), `errors`, `session` (scripted 20-step workflow per arm), `latency` (p50/p95, warm vs cold cache). Writes `<stamp>-experiments.json`. | `npx bun bench/experiments.ts [--only anatomy,spectrum,...] [--out bench/results]` |
| `agent-cost.ts` | Claude Code answers the same questions with `lin` and with MCP, and its token use is priced. Read-only. **Spends money or plan usage** (about $3 by default). Writes `<stamp>-agent-cost.json`. | `npx bun bench/agent-cost.ts [--runs 5] [--tasks quick,day] [--max-usd 10]` |
| `charts.ts` | Turns an experiments file into derived numbers, standalone SVG charts (each a dark `<name>.svg` and a light `<name>-light.svg`) and markdown tables. Writes `<stamp>-derived.json` next to the input. No network. | `npx bun bench/charts.ts bench/results/<stamp>-experiments.json --charts <dir> [--tables <file>]` |
| `leak-check.ts` | Checks files for the workspace's private strings and for the API key. Prints counts and file names only, never the strings. Exit 1 on any hit. | `npx bun bench/leak-check.ts <file>...` |

`lib/harness.ts` is shared: the anonymiser, the safety asserts and the byte/token helpers.

Credentials: `compare-mcp.ts`, `experiments.ts` and `leak-check.ts` need `LINEAR_API_KEY` (Bun loads `.env` from the
repo root), or the OAuth login (`lin auth login`) for `leak-check.ts` and the harness, to build the list of private strings.
The key goes only to Linear and is scrubbed from everything written. Never print or commit it.

## Results

`bench/results/` holds:

- `<UTC stamp>.json` and `<UTC stamp>.md`: a `compare-mcp.ts` run, for example `2026-12-15T03-53-59Z.json`.
- `<UTC stamp>-experiments.json`: an `experiments.ts` run.
- `<UTC stamp>-agent-cost.json`: an `agent-cost.ts` run. Report: [docs/experiments/agent-cost.md](../docs/experiments/agent-cost.md).
- `<UTC stamp>-derived.json`: what `charts.ts` computed from the experiments file with the same stamp.

The stamp is the run's start in UTC, `YYYY-MM-DDTHH-MM-SSZ`. The live experiments are `2026-12-15T12-40-55Z-*.json`.

## Token method

Tokens are estimated as bytes / 4 and labelled "~tokens". Where `TOKENIZER_DIR` points at an npm prefix with
`gpt-tokenizer` and `@anthropic-ai/tokenizer` installed, `experiments.ts` also records `o200k` (OpenAI's
`o200k_base`) and `claudeLegacy` counts as offline cross-checks. Neither is the tokenizer of current Claude models.
`compare-mcp.ts` uses exact counts only when `ANTHROPIC_API_KEY` is set (the free `count_tokens` endpoint).
No paid API is used, except by `agent-cost.ts`, which runs Claude Code and uses the token counts it reports.

## Privacy rules

- Write to the test issue **MYP-13** only. `assertSafeLin` and `assertSafeMcp` in `lib/harness.ts` refuse anything else.
  Comments a run posts are deleted again, and MYP-13 is restored to its starting state and checked at the end.
  If a run dies midway, restore MYP-13 by hand.
- Anonymise everything written to `bench/results/`: workspace name and slug, issue titles and descriptions,
  comments, people's names and emails.
- Run `npx bun bench/leak-check.ts <files>` on every file before pushing bench data. It must pass.
- Never write the API key or any token to a file.
