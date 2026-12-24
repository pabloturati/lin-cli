# Changelog

Versions follow the JSON contract number (see [docs/CONTRACT.md](docs/CONTRACT.md)): a new contract number means
breaking changes for programs that read `--json`. Text output is for people and may change in any release. What is
planned next is in [docs/ROADMAP.md](docs/ROADMAP.md). Releases before 0.3.0 have their notes on the GitHub releases
page only.

## 0.3.1 (unreleased)

Tests only; the program and the JSON contract do not change.

### Fixed

1. Test timeouts on a busy machine. Bun applies `setDefaultTimeout` to the test file that is running when it is
   called, so the 20 s default in the old `bunfig.toml` preload covered one file and left the rest at bun's own 5 s.
   Every test file now sets the default itself (`useDefaultTimeout()` in `test/setup.ts`), `bunfig.toml` is gone, and a
   test checks that no file forgets the call or makes it after the first test.
2. The default is now 40 s, and 90 s for `test/hooks.test.ts`: on a machine that was busy with other work, one start
   of `lin` took about 3 s, the longest tests took 16 s, and the hook tests (many starts and real waits) took over 20 s.
   A `lin` child that a test helper starts is still killed after 15 s, so the longer limit does not hide a hang. (The few tests that run `lin` under `script` for a
   terminal fail at the per-test limit instead; either way a hang fails.)
3. Three tests started `lin` many times in one test and ran out of the 40 s on a machine that was loaded far beyond the
   numbers in 2 (about 5 s per start). The hook test "garbage stdin, every event" (80 starts, 60 s limit) is now 16
   tests of 5 or 6 starts each; `--dry-run` on agent start, plan and end (8 starts) is two tests; "unknown --assignee,
   --label, ..." (10 starts) is one test per flag. The checks are the same. Four more were split the same way after
   a run with three suites side by side (a start took about 5 s): the "empty or blank content" test per command (6
   starts, now a file test and a stdin test), "plan and end only edit this worktree's run comment" (8 starts, now a
   no-run test and a with-run test) and `lin contract --schema NAME` (10 starts, now one test per schema).
4. Per-test timeouts below the default were removed; the ones that stay above it say why.
5. `test/contract-v2.test.ts` resets the fake's delegate on `ENG-2` before each test, so a test that is cut off by a
   timeout cannot leave state that fails the tests after it with a second, misleading error.
6. `test/auth.test.ts`, "JSON mode, lin opens the browser": the pseudo-terminal echoes `^D` when its input ends, and
   on a busy machine that landed in front of the JSON line, so the line did not parse. The test now parses from the
   first brace. It checks the same things.
7. `LIN_TEST_TIMEOUT_SCALE=2` (1 to 10, default 1) multiplies the per-test timeouts and the 15 s and 90 s kill limits,
   for a machine that is overloaded far beyond the numbers above (a start of `lin` took over 10 s at a load average
   of 45 on 14 cores). Without it nothing changes.
8. `test/auth.test.ts`, "JSON mode, lin opens the browser": `lin` starts `open` detached and does not wait for it, so on
   a busy machine the fake `open` could write its file after `lin` had exited and the test read a file that was not
   there yet. The test now waits for the file (at most 10 s), then checks the same URL.

## 0.3.0: JSON contract 2

**`--json` lists now return `{items, pageInfo}`; use `--ndjson` for the old stream.** Programs that read `--json`
must change. Step by step: [docs/MIGRATING-TO-CONTRACT-2.md](docs/MIGRATING-TO-CONTRACT-2.md). Tests run against a
fake Linear server; the open questions about Linear's own behaviour are listed in the roadmap.

### Breaking changes

1. Every `--json` command prints one JSON document. Lists are `{items, pageInfo}`; `issue list --ndjson` streams.
2. In JSON mode stderr is JSON lines only: `{"warning": …}` and at most one `{"error": …}`, last.
3. `issue update --json` is always a list envelope, for one ref or many; exit 8 has one shape on every path.
4. `team --json` is an envelope; teams, labels and members carry ids; a list cut short says so.
5. `relations` entries are objects with the relation id, the other issue's id and identifier, and its state type;
   `duplicateOf` is an array.
6. `relationsCreated` has ids and is always printed when relation flags ran.
7. `skill install` and `skill uninstall` print one envelope; a refusal is only in the error.
8. `--version --json` has `contract: 2`; new command `lin contract`.
9. Schemas moved to `schemas/v2/`, with new schemas for lists, teams, warnings and the contract.
10. `--delegate NAME` matches agents (app users) only and fails closed on any doubt; a UUID is sent as given.
11. `--state closed` and `blocked` treat `duplicate`-type states as closed (provisional, not yet checked against
    Linear).

### Added

- `issue list --blocked`, `--not-blocked`, `--blocking`, `--delegate`, `--include-archived`.
- `issue view --include-archived`, and `relationsIncludeArchived` on issues that print relations or `blocked`.
- `--include-similar` on `issue view` and `issue list` (Linear's deprecated `similar` relations stay out by default).
- `blocked`: `true` if an open issue blocks this one, `null` when the relations could not be read in full. A blocker
  with no state or an unknown state type counts as open.
- Stable ids, creator and timestamps on issues, opt-in with `--fields`.
- Labels and relations are read in full (up to 2,000 per collection); an item that could not be has `incomplete`.
- `issue comment --body-file PATH` and `issue create|update --description-file PATH` (`-` is stdin), so the text
  does not appear in the process list.
- Exit 8 (partly applied) prints what landed on stdout and one `{step, status}` per step in `error.results`; nothing
  is ever reported as undone.

### Not measured

The benchmark figures in the README are from 0.2.0 and are labelled so. Contract 2 has not been benchmarked.
