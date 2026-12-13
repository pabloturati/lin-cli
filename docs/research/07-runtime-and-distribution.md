# 07 — Runtime, framework and distribution

Status: research, 2026-12-12. Measurements were taken on this Mac (Apple M4, macOS / Darwin 27.0.0). Anything not measured or sourced is marked **(unverified)**.

## TL;DR

- **Startup cost differs by roughly 15x between runtimes, but the network still dominates.** For a minimal "POST + print JSON" CLI against a local server, startup costs were: Rust 2.0 ms, Go 3.5 ms, Bun-compiled 5.0 ms, Deno-compiled 14.6 ms, Node SEA 40.6 ms, Node 39.6–49.8 ms. A real HTTPS call to `api.linear.app` took about 130–260 ms with *every* runtime. Startup is roughly 2–25% of a real call.
- **Realistic TypeScript stacks change the picture more than the runtime does.** Importing `@linear/sdk` costs Node about 18 ms on top of baseline (40 ms bundled). Bun `--compile --bytecode` brings the same program to **6.5 ms**. For 100 agent calls that is about 4 s (Node) versus about 0.65 s (Bun bytecode) of pure overhead.
- **Recommendation: TypeScript, released as a Bun single-file binary (`bun build --compile --bytecode`), with the code kept runtime-portable so it also runs on Node.** Use **`@stricli/core`** (Bloomberg) as the CLI framework. Distribute through a Homebrew tap, GitHub Releases, a curl installer, and npm using per-platform `optionalDependencies` packages. Sign with Developer ID and notarize for browser downloads.
- **Gatekeeper is not a Bun-specific problem.** On this Mac, *every* ad-hoc-signed binary with the quarantine flag was rejected by `spctl`: Bun, Deno, Node SEA, Go and Rust. Launching one from Terminal blocked on a Gatekeeper prompt. curl, Homebrew formulae and npm do not set quarantine, so ad-hoc signing works on those paths. Browser-downloaded release assets need Developer ID signing plus notarization.
- **Go or Rust would be faster and smaller (2–6 MB versus 89 MB).** They would give up Linear's own language, `@linear/sdk` and its generated types, and readability for Linear engineers. For a portfolio piece aimed at Linear, TypeScript wins.

## Measurement method and versions

| Item | Version / detail |
|---|---|
| Hardware | Apple M4, arm64 |
| Node | v26.7.0 (Homebrew build *and* official nodejs.org tarball; the Homebrew build has SEA disabled: `node --build-sea` printed "Single executable application is disabled") |
| Bun | 1.4.5 (npm `bun` package, local to scratch) |
| Deno | 2.9.9 (npm `deno` package, local to scratch) |
| Go | 1.27.5 (official tarball in scratch), `-ldflags="-s -w"` |
| Rust | 1.100.1 (rustup into scratch `RUSTUP_HOME`/`CARGO_HOME`), release profile `opt-level="z"`, LTO, strip; `ureq` 3 + `serde_json` |
| hyperfine | 1.19.0 (release binary in scratch) |
| TS frameworks | commander 15.1.0, citty 0.2.2, cac 7.1.1, yargs 18.2.1, clipanion 4.0.0-rc.4, @stricli/core 1.3.0, cmd-ts 0.15.0, @oclif/core 5.1.17, incur 0.12.1, @linear/sdk 104.2.0, esbuild 0.28.2 |

Nothing was installed system-wide. All toolchains live under the session scratchpad, so they are removed with it.

**Method.** I used `hyperfine -N --warmup 5 --runs 40` (frameworks: `--warmup 3 --runs 20`) and report mean ± σ. "Warm" means the page cache is warm after the warmup runs. "Fetch" is a POST to a local Node HTTP server (127.0.0.1:8787) that returns a ~1.3 KB GraphQL-shaped JSON. The CLI parses it and prints `JSON.stringify` of the result. This isolates runtime cost from network cost. Memory is max RSS from `/usr/bin/time -l`. A true cold start (purged page cache) needs `sudo purge`, which I did not run. Instead, "first run" is the first execution of a **freshly copied** binary (new inode). On macOS this triggers signature and malware assessment of a never-seen executable, which is exactly what a user sees right after install. That timing was measured with perl `Time::HiRes`, which adds about 10 ms.

### Table 1: hello world and fetch + JSON print (warm)

| Option | hello (ms) | fetch+JSON (ms) | Max RSS fetch | Binary size | First run of a fresh copy (ms) |
|---|---|---|---|---|---|
| Node 26 (Homebrew) `node x.mjs` | 30.5 ± 0.9 | 49.8 ± 2.6 | 56.8 MB | n/a (needs Node) | n/a |
| Node 26 (official build) | 22.7 ± 0.7 | 39.6 ± 1.3 | 65.9 MB | n/a | n/a |
| Node SEA (`--build-sea`, `useCodeCache`) | 24.0 ± 1.4 | 40.6 ± 1.0 | 65.9 MB | **143 MB** | ~1,170–1,255 |
| `bun x.ts` (run from source) | 4.7 ± 0.1 | 5.5 ± 0.1 | 15.8 MB | n/a | n/a |
| `bun build --compile --minify` | 4.4 ± 0.4 | 5.0 ± 0.1 | 14.0 MB | **89 MB** | ~740–760 |
| `bun build --compile --bytecode` | 4.5 ± 0.4 | 5.4 ± 0.7 | n/m | 89 MB | n/m |
| `deno run` | 7.0 ± 0.2 | 15.0 ± 0.2 | 30.3 MB | n/a | n/a |
| `deno compile` | 6.6 ± 0.3 | 14.6 ± 0.2 | 34.2 MB | **71 MB** | ~625–640 |
| Go (net/http + encoding/json) | 1.9 ± 0.1 | 3.5 ± 0.1 | 11.2 MB | 6.4 MB (hello 1.6 MB) | ~90–210 |
| Rust (ureq + serde_json) | 1.5 ± 0.1 | 2.0 ± 0.1 | 2.8 MB | 1.8 MB (hello 0.29 MB) | ~40–150 |

n/m = not measured. Observations:
- The **Homebrew Node build is about 8 ms slower** than the official build, for hello and for fetch (unexplained; possibly build flags) **(cause unverified)**.
- Node's `fetch` (undici) adds about 17–19 ms on first use. Bun's fetch adds about 0.6 ms, Deno's about 8 ms.
- The first-run cost of a freshly installed binary scales with binary size: about 0.6–1.2 s for JS-runtime binaries and about 0.1 s for Go/Rust. It is paid **once per installed version**, not per call.

### Table 2: realistic stack, `@linear/sdk` imported (warm)

| Program | Node src | Node esbuild bundle | Node bundle + `NODE_COMPILE_CACHE` | Bun compile | Bun compile `--bytecode` | Deno compile |
|---|---|---|---|---|---|---|
| baseline (no deps) | 22.0 | 22.4 | n/m | 4.9 | n/m | n/m |
| `@linear/sdk` imported + client constructed | 51.6 ± 1.3 | 40.3 ± 0.7 | 37.5 ± 1.0 | 13.1 ± 0.2 | **6.5 ± 0.6** | 30.4 ± 1.3 (121 MB) |

### Table 3: real network, POST to `https://api.linear.app/graphql` (unauthenticated → 401 JSON), 15 runs

| Node | Node SEA | Bun compile | Deno compile | Go | Rust |
|---|---|---|---|---|---|
| 265 ± 199 (min 164) | 236 ± 112 (min 162) | 168 ± 39 (min 127) | 260 ± 30 (min 229) | 161 ± 17 (min 126) | 172 ± 21 (min 142) |

User CPU per call: Node about 64 ms, Deno about 58 ms, Rust about 42 ms (rustls handshake), Bun about 12 ms, Go about 11 ms. Network variance swamps the runtime differences. The practical gap is between Node/Deno and everything else, at about 60–100 ms per call.

### Per-call overhead for agents

Take an agent session that makes 50–100 CLI calls, a realistic number for a triage or planning task. The pure startup overhead for the realistic SDK program would be:
- Node bundle: 50 × 40 ms = 2.0 s, up to 4.0 s
- Bun bytecode: 50 × 6.5 ms = 0.33 s, up to 0.65 s
- Go/Rust: under 0.4 s

This is small next to LLM turn latency (seconds per turn) and API round trips (about 150 ms each). It still matters for the "fast like Linear" brand and for any benchmark that reports wall-clock latency against MCP. **`npx` is the trap:** `npx --no-install <bin>` measured **166 ms** against 31 ms for the direct bin shim, about 135 ms of overhead per call. Docs should tell agents to install the binary, not to run it through `npx`.

## CLI frameworks

The test program for each framework had a root `lin`, a `list` subcommand and a `--json` flag. Times are warm startup for `lin list`, in ms.

| Framework | Node src | Node bundle | Bun compile | Bun bytecode | Bundle size | Runtime deps | Help quality (observed) | Shell completion |
|---|---|---|---|---|---|---|---|---|
| (baseline) | 22.0 | 22.4 | 4.9 | — | 0.1 KB | 0 | — | — |
| cac 7 | 23.9 | 23.4 | 5.7 | — | 10 KB | 0 | Plain, compact | None built in **(unverified beyond README)** |
| citty 0.2 | 25.1 | 24.0 | 7.6 | — | 9 KB | 0 | Nice, but **emits ANSI color when piped** (clean only with `NO_COLOR=1`) | None built in **(unverified beyond README)** |
| @stricli/core 1.3 | 25.9 | 24.6 | 10.9 | — | 33 KB | 0 | Clear USAGE/FLAGS layout, auto `--noJson` negation, plain when piped | `@stricli/auto-complete`, **bash only** |
| commander 15 | 28.2 | 26.3 | 10.6 | 6.4 | 39 KB | 0 | Familiar, plain when piped | None built in |
| clipanion 4 rc | 29.4 | 26.1 | 12.7 | — | 50 KB | 1 | Decorative, **emits ANSI when piped** (gradient rule lines) | None built in |
| cmd-ts 0.15 | 32.3 | 28.4 | 12.0 | — | 61 KB | 4 | Odd format (`> description`) | None built in |
| yargs 18 | 55.5 | 49.6 | 18.1 | — | 112 KB | 6 | Verbose | Built in, bash/zsh (README) |
| oclif core 5 | 52.5 | bundle fails (dynamic manifest loading) | 26.2 | — | 350 KB | 18 | Rich; plugin ecosystem | `@oclif/plugin-autocomplete` |
| incur 0.12 | 54.4 | 50.3 | 26.8 | 9.0 | 1.1 MB | 7 (zod, MCP server, yaml, toon…) | Agent-oriented: `--llms`, `--schema`, `--format toon\|json`, `--token-limit`, built-in `mcp add`, `skills add` | Built in (`completions zsh` verified) |
| Go cobra | — | — | — | — | (2.5 MB binary) | — | Standard, plain | Built in; `completion` command auto-added (verified: bash/zsh/fish/pwsh) |
| Rust clap 4 | — | — | — | — | (0.45 MB binary) | — | Standard, plain | `clap_complete` crate **(not tested)** |

Notes:
- The oclif number is a lower bound. The test ran one class directly, and idiomatic oclif reads `package.json` manifests and plugins at startup.
- **incur** is a notable prior-art find. It is a TypeScript CLI framework from wevm, the team behind viem, built explicitly for agents. Its README claims "up to 3× fewer tokens per session vs. MCP", plus TOON output, `--llms` manifests and MCP/skills sync ([README](https://github.com/wevm/incur)). It overlaps heavily with our differentiators. Building *on* it would make our CLI look like an incur demo. It is also 0.x, heavy (zod and the MCP SDK) and opinionated about output format. **Recommendation:** study it, cite it in the article, and borrow ideas (`--llms`, schema, token limits), but do not depend on it.
- **Stricli** fits the portfolio goal best:
  - Commands are plain functions ("Every command that is exposed by a CLI should just be a function underneath", [principles](https://bloomberg.github.io/stricli/docs/getting-started/principles)).
  - It has zero dependencies, strongly typed flags, and a lazy `loader` per command (seen in `dist/*.d.ts`), which keeps startup flat as commands grow.
  - Its help output is clean when piped.
  - Weakness: completion is bash-only ([docs](https://bloomberg.github.io/stricli/docs/features/shell-autocomplete)). zsh/fish completion would need a small custom generator.
- **commander** is the safe, universally readable alternative, and was the fastest under `--bytecode` (6.4 ms).

## Distribution

| Channel | Works with | Notes |
|---|---|---|
| **Homebrew tap** (`brew install <user>/tap/<formula>`) | Any prebuilt binary | Repo must be named `homebrew-<tap>`. Direct install auto-taps ([Homebrew docs](https://docs.brew.sh/How-to-Create-and-Maintain-a-Tap)). GoReleaser and cargo-dist generate formulae for Go/Rust. For Bun binaries a small GitHub Action updates the formula **(tooling choice unverified)**. |
| **GitHub Releases** | Any | Browser downloads get `com.apple.quarantine` → need Developer ID signing + notarization (see below). |
| **curl \| sh installer** | Any | curl does not set the quarantine flag ([Apple dev forums](https://developer.apple.com/forums/thread/666452)), so ad-hoc-signed binaries run. |
| **npm** (`npm i -g`, `bunx`) | (a) plain JS package that needs Node; or (b) per-platform binary packages through `optionalDependencies` with `os`/`cpu` fields (the esbuild/biome/turborepo pattern) | Pattern documented by [Sentry](https://blog.sentry.io/publishing-binaries-on-npm/) and [putitoutthere](https://thekevinscott.github.io/putitoutthere/guide/npm-platform-packages). schpet/linear-cli (Rust) ships npm packages with prebuilt binaries ([repo](https://github.com/schpet/linear-cli)). Do not recommend `npx` for agent use (+135 ms per call, measured). |
| Cross-compilation | Bun: darwin x64/arm64, linux x64/arm64 (glibc + musl), windows x64/arm64 ([Bun docs](https://bun.com/docs/compiler/executables)). Deno: 6 targets from any host ([Deno docs](https://docs.deno.com/runtime/reference/cli/compile/)). Node SEA: cross-platform builds require `useCodeCache: false` (lose the startup benefit) ([Node docs](https://nodejs.org/api/single-executable-applications.html)). Go/Rust: native cross-compilation. | |

### macOS signing and Gatekeeper (measured)

- Bun, Deno, Go and Rust outputs are **ad-hoc signed** by default (`codesign -dv` → `Signature=adhoc`). Deno documents this ([docs](https://docs.deno.com/runtime/reference/cli/compile/)).
- **Node SEA output is unsigned after blob injection and is SIGKILLed on Apple Silicon** (exit 137, measured). It needs `codesign --sign -` as the docs instruct ([Node docs](https://nodejs.org/api/single-executable-applications.html)).
- I added `com.apple.quarantine` to ad-hoc-signed hello binaries from **all five** compilers. `spctl -a -t exec` **rejected all of them**. Running one from Terminal blocked on a Gatekeeper prompt (killed after timeout). The "unsigned Bun binary" Gatekeeper problem is really a "no Developer ID + notarization" problem, and it hits Go and Rust equally.
- Bun documents a codesign flow with an entitlements plist (JIT, `disable-library-validation`), Bun ≥ 1.2.4 ([Bun codesign guide](https://bun.com/docs/guides/runtime/codesign-macos-executable)). Notarizing bare Bun executables has had friction historically ([oven-sh/bun#7208](https://github.com/oven-sh/bun/issues/7208), 2023; **current status unverified**). JS-engine binaries need JIT entitlements under the hardened runtime. Go/Rust do not.
- GoReleaser can sign and notarize bare binaries from Linux CI via anchore/quill ([GoReleaser](https://goreleaser.com/customization/notarize/)). For Bun/Deno binaries, notarization needs a macOS runner with `codesign` + `xcrun notarytool` (or rcodesign) **(rcodesign + JIT entitlements on Bun binaries untested)**.
- Requires an Apple Developer Program membership (USD 99/yr) for a Developer ID **(price unverified)**.

## Native modules and keychain access

| Approach | Node npm | Bun compile | Deno compile | Node SEA | Go | Rust |
|---|---|---|---|---|---|---|
| `keytar` | Archived Dec 2022, unmaintained ([Zowe issue](https://github.com/zowe/zowe-cli/issues/1622)), avoid | — | — | — | — | — |
| `@napi-rs/keyring` (N-API binding of Rust keyring-rs) | Works (prebuilt per-platform packages) | `.node` files can be embedded ([Bun docs](https://bun.com/docs/compiler/executables)) **(not tested here)** | Needs `--bundle`, possibly `--self-extracting` (startup cost) ([Deno docs](https://docs.deno.com/runtime/reference/cli/compile/)) | `process.dlopen` cannot load from the VFS; must write a temp file ([Node docs](https://nodejs.org/api/single-executable-applications.html)) | — | — |
| `Bun.secrets` (built in: Keychain / libsecret / Credential Manager) | ✗ | ✓ but "new and experimental", "mostly useful for local development tools" ([Bun docs](https://bun.com/docs/runtime/secrets)) | ✗ | ✗ | — | — |
| Shell out to `/usr/bin/security` (macOS) / `secret-tool` (Linux) | ✓ zero native deps | ✓ | ✓ | ✓ | `zalando/go-keyring` does exactly this, no cgo ([repo](https://github.com/zalando/go-keyring)) | — |
| `keyring` crate | — | — | — | — | — | Native ([docs.rs](https://docs.rs/keyring/latest/keyring/)) |

Recommendation for TypeScript: put an abstraction behind a small `SecretStore` interface. Default to `Bun.secrets` in the compiled binary, and fall back to the `security`/`secret-tool` CLIs (or `@napi-rs/keyring`) on Node. Caveat: `security add-generic-password -w <secret>` puts the secret on argv, where it is briefly visible in `ps` **(mitigation, e.g. stdin, to be verified)**. Linux needs a running Secret Service, so a file fallback with 0600 permissions is needed for headless or CI use. This is covered in more depth in the auth research doc.

## Fit with Linear's stack and the portfolio goal

- Linear's job postings describe a TypeScript / Node.js / GraphQL / PostgreSQL stack with React and MobX on the frontend ([Linear careers](https://linear.app/careers/df4ab6f4-eb79-43f5-8b19-4948ae30cc6d)). They ship `@linear/sdk` in TypeScript. A TS CLI can reuse SDK types or a codegen'd lean GraphQL client, and Linear engineers can read it immediately.
- Bun is now owned by Anthropic, and Claude Code ships as a Bun executable ([Bun blog](https://bun.sh/blog/bun-joins-anthropic), [Anthropic](https://www.anthropic.com/news/anthropic-acquires-bun-as-claude-code-reaches-usd1b-milestone)). That makes "TS compiled with Bun" a credible, current choice for an agent-era CLI and a good story for the article.
- Go and Rust: the best raw numbers (2–3.5 ms, 2–6 MB, no JIT entitlements, mature release tooling in GoReleaser and cargo-dist). Several community Linear CLIs already use them (schpet/linear-cli is Rust; linctl is reportedly Go **(unverified)**), so we would not stand out on language. They lose SDK reuse and Linear-team readability.
- Deno compile: middle ground (about 15 ms fetch, about 30 ms with the SDK, 71–121 MB). No advantage over Bun for this use.
- Node SEA: no startup benefit over plain Node, the biggest binary (143 MB), still "active development", and the Homebrew Node build cannot produce one. Not recommended.

## Recommendation

**Runtime: TypeScript authored for portability, released as `bun build --compile --minify --bytecode` binaries.**
- Startup with the SDK is 6.5 ms, against 40 ms on Node.
- Code should use only web-standard APIs (`fetch`, `URL`) plus a thin adapter for secrets and the browser opener, so `node dist/cli.js` also works for contributors and CI. Use Vitest or `bun test`.
- Avoid top-level await in the entry point. `--bytecode` failed on top-level await here ("Unexpected ." at the `await` line); wrapping it in `main()` fixed it. The docs claim ESM bytecode support, so this may be version-specific **(unverified)**.

**Framework: `@stricli/core`.** It has zero dependencies, typed function-based commands, lazy loaders and clean piped help. Add a small custom zsh/fish completion generator. Fallback: commander.

**GraphQL client:** prefer a lean codegen'd client (or raw `fetch` + typed documents) over the full `@linear/sdk` if startup or size matters. The SDK import costs about 1.6 ms under Bun bytecode and about 18 ms on Node. This needs a decision in the API research doc.

**Distribution:**
1. Homebrew tap (primary for macOS).
2. curl installer + GitHub Releases (Developer ID signed + notarized arm64/x64 macOS; Linux glibc + musl).
3. npm with per-platform binary packages, so `npm i -g` and `bun add -g` work without Node at runtime.

Trade-offs accepted: 89 MB binaries (Go would be 6 MB), about 0.75 s one-time first-run scan, JIT entitlements in the signing setup, and Bun-specific build tooling.

## Open questions

1. Can we notarize a Bun binary with hardened runtime + JIT entitlements from CI reliably today (macOS runner + `notarytool`)? This needs a spike. Does the owner have an Apple Developer ID?
2. `@linear/sdk` (1.1 MB bundled) versus a lean codegen client: what are the size and startup trade-offs, and does readability favor the official SDK?
3. Is `Bun.secrets` stable enough for a v1, or should we default to `security`/`secret-tool` with stdin input?
4. Can binary size be reduced (Bun has no tree-shaking of the runtime itself)? Is 89 MB acceptable for Homebrew users? Measuring the compressed tarball size would help (expected about 30–35 MB **(unmeasured)**).
5. Should completions for zsh/fish be generated by our own code (Stricli has bash only)?
6. Windows: out of scope for v1?
7. Why is the Homebrew Node build about 8 ms slower than the official build? This only matters if we also ship a Node path.

## Reproduction

The scripts and sources were in the session scratchpad at `/private/tmp/claude-501/s/487412037483/scratchpad/bench` (`run.sh`, `ts/`, `go/`, `rs/`, `fw/`). They will not survive cleanup. The essentials are summarised above and can be rebuilt in about 15 minutes.

## Sources

- Node SEA docs (stability 1.1, `--build-sea` added v25.5.0, codesign, native addon and cross-platform caveats): https://nodejs.org/api/single-executable-applications.html
- Bun single-file executables (targets, `--bytecode`, `.node` embedding, codesign): https://bun.com/docs/compiler/executables
- Bun macOS codesign guide: https://bun.com/docs/guides/runtime/codesign-macos-executable
- Bun codesign/notarization issue: https://github.com/oven-sh/bun/issues/7208
- Bun.secrets: https://bun.com/docs/runtime/secrets
- Deno compile (targets, ad-hoc signing, native addons, `--self-extracting`): https://docs.deno.com/runtime/reference/cli/compile/
- Bun joins Anthropic: https://bun.sh/blog/bun-joins-anthropic ; https://www.anthropic.com/news/anthropic-acquires-bun-as-claude-code-reaches-usd1b-milestone
- Homebrew taps: https://docs.brew.sh/How-to-Create-and-Maintain-a-Tap
- curl and quarantine (Apple developer forums): https://developer.apple.com/forums/thread/666452
- GoReleaser notarization (quill): https://goreleaser.com/customization/notarize/
- Cobra shell completion: https://cobra.dev/docs/how-to-guides/shell-completion/
- Stricli principles: https://bloomberg.github.io/stricli/docs/getting-started/principles ; autocomplete: https://bloomberg.github.io/stricli/docs/features/shell-autocomplete
- incur: https://github.com/wevm/incur (README read from npm package 0.12.1)
- Publishing binaries on npm: https://blog.sentry.io/publishing-binaries-on-npm/ ; https://thekevinscott.github.io/putitoutthere/guide/npm-platform-packages
- keytar archived / replacement: https://github.com/zowe/zowe-cli/issues/1622 ; https://github.com/apify/mcpc/pull/7
- go-keyring: https://github.com/zalando/go-keyring
- keyring crate: https://docs.rs/keyring/latest/keyring/
- schpet/linear-cli: https://github.com/schpet/linear-cli
- Linear stack (job posting): https://linear.app/careers/df4ab6f4-eb79-43f5-8b19-4948ae30cc6d
- All timing, size, RSS, Gatekeeper and help-output observations: measured locally on 2026-12-12 (method above).
