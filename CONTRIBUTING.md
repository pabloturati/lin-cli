# Contributing

Issues and pull requests are welcome.

```sh
npm install
npm run check    # codegen/policy/contract checks, fixture lint, typecheck and tests (what CI runs)
npm run build    # single binary at bin/lin
```

Other commands:

```sh
npm test                       # bun test: fake Linear server, no network
LIN_TEST_KEYCHAIN=1 npm test   # also round-trips hostile values through the real keychain (throwaway accounts)
npm run typecheck
npm run gen:contract           # after adding or changing a command or flag: regenerate schemas/v2/commands.json
npm run lint:fixtures          # test data, docs and prompts hold only placeholders (no real emails, hosts, keys)
npm run codegen                # after editing a graphql(`...`) document: validates it and regenerates src/gql/
npm run gen:policy             # after updating schema/linear.graphql: regenerate the lin api allowlist
npm run lin -- issue list      # run from source
```

The auth tests run `lin` as a *test build* (`bun --define LIN_TEST_BUILD:true src/main.ts`). Only then do
`LIN_OAUTH_URL`, the file store (`LIN_TEST_STORE_DIR`) and the `LIN_TEST_*` knobs work, and only with a loopback
`LIN_API_URL`. `scripts/build.ts` never sets that define, so a release binary ignores them.

- Tests run against a fake Linear server; they need no network or API key.
- After adding or changing a command or flag, run `npm run gen:contract`; after editing a `graphql(...)` document,
  run `npm run codegen`. CI fails if generated files are stale.
- The JSON output is a contract: [docs/CONTRACT.md](docs/CONTRACT.md) and the schemas in `schemas/v2/`. A change that
  breaks a caller raises the contract number (`CONTRACT` in `src/version.ts`) and needs a migration note.
- Tests run with a 40 s timeout per test (90 s for the hook tests), because many start `lin` as a subprocess several
  times. The timeout is not what finds a hang: a `lin` child that a test helper starts is killed after 15 s (the few
  tests that use `script` for a terminal fail at the per-test timeout instead). Every test file calls
  `useDefaultTimeout()` from `test/setup.ts` after its imports (bun applies the default per file); a test that needs
  more gets its own timeout argument and a comment that says why. On a machine that is badly overloaded, set
  `LIN_TEST_TIMEOUT_SCALE=2` to double these limits.
- Never commit real keys, tokens, workspace names or issue content. Use placeholders in tests and docs
  (`ENG`, `user@example.com`, the `acme` workspace). `npm run lint:fixtures` checks this for the test files, the skill,
  the README and the contract docs.
- Report security problems privately: see [SECURITY.md](SECURITY.md).
