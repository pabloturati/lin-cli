# Contributing

Issues and pull requests are welcome.

```sh
npm install
npm run check    # codegen/policy/contract checks, typecheck and tests (what CI runs)
npm run build    # single binary at bin/lin
```

- Tests run against a fake Linear server; they need no network or API key.
- After adding or changing a command or flag, run `npm run gen:contract`; after editing a `graphql(...)` document,
  run `npm run codegen`. CI fails if generated files are stale.
- Never commit real keys, tokens, workspace names or issue content. Use placeholders in tests and docs.
- Report security problems privately: see [SECURITY.md](SECURITY.md).
