# What a real agent costs with `lin` and with Linear's MCP server

> **Measured with `lin` 0.2.1 (JSON contract 1), not with 0.3.0 (contract 2).** Contract 2 has not been benchmarked yet.
>
> **As of 2026-12-15.** Claude Code 2.1.347 with Claude Opus 5.5 (medium effort), `lin` 0.2.1, and Linear's hosted MCP server. The [main report](lin-vs-mcp.md) measures what each tool sends, with no model in the loop. This one puts a model in the loop and looks at the bill.

## Result

Average of 5 runs per side, the whole bill for each conversation, at Anthropic's API prices:

| Conversation | `lin` | Linear MCP | Difference |
|---|---:|---:|---|
| Start of day, 6 questions | **$0.117** | **$0.214** | `lin` costs 46% less |
| One quick question | $0.025 | $0.026 | a tie |

Both sides listed every open and finished issue correctly in all 10 runs.

**Why the gap is smaller than the 8× in the main report:**

- **The agent asks for less.** Without being told to, it used the MCP's `fields` option in 20 of its 25 issue reads in the longer conversation.
- **The bill covers everything.** Claude Code's own instructions and the model's writing are in it, whichever tool is used.

**Why it opens up in a longer conversation:** everything the agent has read is read again at each step.

## Details

| Average per run | `lin`, 6 questions | MCP, 6 questions | `lin`, quick | MCP, quick |
|---|---:|---:|---:|---:|
| Cost, API key (5-minute cache) | $0.1166 | $0.2143 | $0.0252 | $0.0255 |
| Cost, as Claude Code reported it (1-hour cache) | $0.1434 | $0.2726 | $0.0324 | $0.0312 |
| Lowest and highest reported | $0.116-0.154 | $0.257-0.293 | $0.023-0.042 | $0.021-0.042 |
| Tokens written to the cache | 8,909 | 19,423 | 2,405 | 1,899 |
| Tokens read from the cache | 103,848 | 228,024 | 13,657 | 26,851 |
| Tokens the model wrote | 2,562 | 3,574 | 520 | 532 |
| Model requests | 12 | 14.4 | 2.2 | 3 |
| Seconds | 32.7 | 41.1 | 6.0 | 6.3 |

**Two prices, same tokens.** The runs were made on a Claude subscription, where Claude Code keeps the prompt cache for an hour. With an API key it defaults to 5 minutes, and those cache writes are cheaper. The API-key row is recalculated from the reported token counts. The same calculation at the 1-hour price gives Claude Code's own average totals.

## What it adds up to (a projection)

At API-key prices, if each person has 3 conversations like the longer one per working day:

| | `lin` | Linear MCP | Saved |
|---|---:|---:|---:|
| One person, one month (21 days) | $7.35 | $13.50 | $6.15 |
| 50 people, one year (252 days) | $4,400 | $8,100 | $3,700 |

Only the conversations were measured. Three a day is an assumption: change it and the totals change in proportion.

## Method

- **Questions, in order:** which issues do I have open; which has the team finished; what is one issue about; read another with its comments; what changed in 7 days; what should I work on first. The quick conversation is only "which issues has my team finished?". The exact wording is in the results file.
- **Same on both sides:** model, effort, questions and built-in tools, with no user settings, hooks, skills or `CLAUDE.md`.
- **`lin`'s side:** `lin skill` (the primer) in the system prompt.
- **MCP's side:** Linear's hosted server, with Claude Code's default on-demand tool loading.
- **Order:** alternated on each run, after one discarded warm-up round.
- **Read-only:** write commands and write tools were not allowed.

## Limits

1. **Small:** 5 runs per side, one model, one workspace with 18 issues.
2. **Reads only.** Creating and updating issues was not priced.
3. **Permissions cost both sides something.** The agent tried commands that were not allowed: 6 times with `lin` (mostly `lin api`) and twice with the MCP.
4. **Subscriptions** do not bill per token. There, fewer tokens mean more work before the usage limit.
5. **The author of `lin` ran this.** The script and the data are below.

## Data and reproduction

- Script: [`bench/agent-cost.ts`](../../bench/agent-cost.ts)
- Results, anonymised and without the agent's answers: [`bench/results/2026-12-15T16-36-29Z-agent-cost.json`](../../bench/results/2026-12-15T16-36-29Z-agent-cost.json). These runs came from a first version of the script with the same prompts and settings, and were converted to its format.
- Prices: [Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing), read on 2026-12-15. Cache lifetimes: [Claude Code prompt caching](https://code.claude.com/docs/en/prompt-caching).

```sh
npm run build
npx bun bench/agent-cost.ts --runs 5      # spends about $3, or the same in plan usage
```

The team and issue keys are set in `bench/lib/harness.ts` and with `--read-issue`.
