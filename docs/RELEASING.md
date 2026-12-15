# Releasing `lin`

`npm run release` (`scripts/release.ts`) builds four bare binaries into `dist/`, writes `dist/SHA256SUMS`, and prints
the Homebrew formula (also saved as `dist/lin.rb`) with the checksums filled in from
`packaging/homebrew/lin.rb.tmpl`. It does **not** sign or notarize. Today's binaries are ad-hoc signed (Bun's default).
Every binary is built with Bun's config autoloading off (`bunfig.toml`, `.env`; security review v1 B1/B2), and the
release stops if the binary for this machine still picks up a `bunfig.toml` or `.env` from its working directory
(`scripts/autoload-check.ts`; run it by hand on a binary for another platform).

```sh
npm run check                                   # everything green first
LIN_OAUTH_CLIENT_ID=<id> npx bun scripts/release.ts \
  --version 0.2.0 \
  --base-url https://github.com/<owner>/<repo>/releases/download/v0.2.0
```

Targets: `lin-darwin-arm64`, `lin-darwin-x64`, `lin-linux-x64`, `lin-linux-arm64` (glibc). The first run downloads the
Bun runtime for each non-host target. `--skip-build` re-renders the formula from the files already in `dist/`.
`LIN_TEST_BUILD` is never defined by the build, so release binaries ignore the test-only switches.

Steps after the script:

1. Tag `v<version>` and upload the four binaries and `SHA256SUMS` to the GitHub release.
2. Copy `dist/lin.rb` to the tap repository (`homebrew-<tap>`, file `Formula/lin.rb`). Fill in `homepage` and a
   `license` line first; the template has neither because the repository has no remote or license yet.
3. `brew install <owner>/<tap>/lin && brew test lin` (the formula's `test do` runs `lin --version`).

The formula installs the download as `lin`, says "Unofficial" in its description, and pins each platform's sha256.

## Gatekeeper: browser downloads vs Homebrew

Measured in `research/07-runtime-and-distribution.md`: with the `com.apple.quarantine` attribute set, `spctl` rejects every
ad-hoc-signed binary (Bun, Deno, Node SEA, Go, Rust alike), and launching one from Terminal blocks on a Gatekeeper prompt.

| Path | Quarantine flag set? | Unsigned / ad-hoc binary | Developer ID + notarized |
|---|---|---|---|
| Browser download from the GitHub release | Yes | Blocked by Gatekeeper (user must override in System Settings) | Runs |
| `curl -fsSL ... -o lin` (installer script) | No | Runs | Runs |
| Homebrew formula (downloads with curl) | No | Runs | Runs |
| npm per-platform package | No | Runs | Runs |

So Homebrew and curl work without signing. Signing and notarizing is needed only for people who download from a browser.
Bare executables cannot be stapled; Gatekeeper checks the notarization ticket online on first run.

## Developer ID and notarization (not done yet)

Needs an Apple Developer Program membership and a macOS runner (`codesign` and `xcrun notarytool` do not run on Linux).

1. **Certificate.** Create a "Developer ID Application" certificate. Export it as a `.p12`. Store the `.p12` (base64),
   its password, and the notarytool credentials (an App Store Connect API key: key id, issuer id, `.p8`) as secrets in a
   protected GitHub environment that only tag builds can use and that needs approval.
2. **Entitlements.** The hardened runtime is required for notarization, and Bun's JIT needs the minimum set. Write
   `entitlements.plist` with only `com.apple.security.cs.allow-jit` and
   `com.apple.security.cs.allow-unsigned-executable-memory`. Add `disable-library-validation` only if a test shows it is needed.
3. **Sign** each macOS binary, replacing the ad-hoc signature:
   `codesign --force --timestamp --options runtime --entitlements entitlements.plist --sign "Developer ID Application: <Name> (<TEAMID>)" dist/lin-darwin-arm64`
   (same for `-x64`). Verify with `codesign -dv --verbose=4` and `codesign --verify --strict`.
4. **Notarize.** A bare binary cannot be submitted directly: `ditto -c -k --keepParent dist/lin-darwin-arm64 lin-darwin-arm64.zip`, then
   `xcrun notarytool submit lin-darwin-arm64.zip --key AuthKey.p8 --key-id <id> --issuer <issuer> --wait`. On failure, read
   `xcrun notarytool log <submission-id>`.
5. **Order matters.** Sign and notarize *before* `scripts/release.ts` computes the checksums (use `--skip-build`), since the
   sha256 in `SHA256SUMS` and the formula must match the shipped bytes. Ship the signed binary itself in the release (the zip is
   only for submission), or ship a zip and change the formula's `install` accordingly.
6. **Verify on a clean Mac:** download in a browser, then `spctl -a -t exec -vv lin-darwin-arm64` should say
   `accepted, source=Notarized Developer ID`.
7. **Open items (untested):** notarizing a hardened-runtime Bun binary end to end (Bun has had friction historically, and
   `rcodesign` from Linux is unverified), and whether the minimum entitlements are enough. Check both on the first real run.
8. Linux binaries are not signed. Publish `SHA256SUMS`, and add build provenance (`actions/attest-build-provenance`) in CI.
