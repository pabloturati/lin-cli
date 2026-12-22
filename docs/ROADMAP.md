# Roadmap

What is planned after 0.3.0 (contract 2), in rough order. Nothing here is promised for a given date. Each item ships
when a caller needs it, in a minor release, and keeps contract 2 unless the item says otherwise. Shipped work is in
[CHANGELOG.md](../CHANGELOG.md).

## Next (0.4)

**Result cards and conditional updates**
- Attachment upsert and lookup by URL, so a caller can add or refresh one link card on an issue without making twins.
- A state precondition on writes (for example `--expect-state-id <uuid>`): change the issue only if it is still in
  the expected state.
- Linear's real behaviour is checked against the live API before lin calls either of these atomic or idempotent. A
  precondition that lin can only check before it writes (not on the server) is documented as such, never as a
  server-side guarantee.

**History and actor evidence**
- `issue history`: who changed what and when, with stable actor ids (user, app user or integration).
- Actor ids on comments (`authorId`) and on other outputs where Linear has them.
- Purpose: a caller can tell its own writes from a person's. Until this is checked against the live API, callers
  should treat any change they did not make themselves as a person's.

## Later

- **Children and context:** a `children` collection with the same completeness rules as `relations`; a multi-issue
  view (`issue view A B C --with children,blockers,…`) with one consistent snapshot.
- **Incremental sync:** `issue list --order asc`, `--created-since`, `--state-type`, team-wide lists, and a bounded
  `--all --max-pages` walk with a watermark a caller can store.
- **Teams:** stable team ids accepted wherever a team key is (`--team <uuid>`), team configuration (default and triage
  states, git automation states), and a test for the 100-page cap of `lin team`.
- **Relations:** `issue relation add|remove|list`; labels paired with their ids in one list.
- **Rate and cost visibility:** `--meta` with rate-limit and query-complexity figures; `lin rate`.
- **Errors:** every GraphQL error in `error.errors[]`, not only the first.
- **Comments:** `comment view`, reply and resolve, posting without subscribing, and evidence for what a retried
  `issue comment --id` does on the live API.
- **Projects:** `project view`.
- **Benchmarks:** measure contract 2 against the live API, as a separate run. The numbers in the README are from 0.2.0
  and stay labelled with that version until then.
- **Performance:** skip follow-up collection requests for collections that text output never prints.

## Open questions to check against the live API

These are written down in [CONTRACT.md](CONTRACT.md) and are not verified against Linear yet:

- whether `duplicate`-type states should count as closed (lin treats them as closed, provisionally; if Linear's
  meaning differs, a minor release corrects it);
- what `includeArchived` does on an issue's `relations` and `inverseRelations`, and whether `issue(id)` returns an
  archived issue;
- the query complexity of `issue list --limit 250` with `relations` or `blocked`;
- whether every agent appears in `users(filter: {app: {eq: true}})`, and what Linear says for a delegate that is not
  an agent;
- whether a write with relations can really end half-applied (exit 8): Linear rejects a whole request when one part
  is invalid, so `success: false` next to a success is the only known partial case.
