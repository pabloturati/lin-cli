# Homebrew tap for `lin`

`brew install pabloturati/tap/lin` reads the formula from the GitHub repository `pabloturati/homebrew-tap`
(Homebrew expands `pabloturati/tap` to `github.com/pabloturati/homebrew-tap`).

## Create the tap (once)

1. Create a public, empty GitHub repository named exactly `homebrew-tap` under `pabloturati`.
2. Clone it, add a `Formula/` directory and a short README, commit and push.

## Update the formula for each release

The release workflow (`.github/workflows/release.yml`) renders `lin.rb.tmpl` with the release's version, URLs and
sha256 sums, and attaches the result to the GitHub Release as `lin.rb`. For each release:

```sh
gh release download v0.2.0 --repo pabloturati/lin-cli --pattern lin.rb --dir /tmp/lin-formula
cp /tmp/lin-formula/lin.rb <path-to>/homebrew-tap/Formula/lin.rb
cd <path-to>/homebrew-tap && git add Formula/lin.rb && git commit -m "lin 0.2.0" && git push
```

Building locally instead: `npm run release -- --version 0.2.0` writes `dist/lin.rb` (the base URL defaults to
the `pabloturati/lin-cli` release for that version).

Then check the install on a clean machine:

```sh
brew install pabloturati/tap/lin
brew test lin          # runs `lin --version` and matches the formula's version
```

The formula's test compares `lin --version` with the formula version, so `VERSION` in `src/version.ts` must equal
the tag (the release workflow checks this before building).

The tap is updated by hand on purpose: automating it needs a token with write access to a second repository,
and this project keeps no secrets in CI.
