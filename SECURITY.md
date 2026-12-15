# Security policy

`lin` handles Linear API keys and OAuth tokens, so security reports are welcome.

**Please report vulnerabilities privately** with a GitHub security advisory:
<https://github.com/pabloturati/lin-cli/security/advisories/new>

Do not open a public issue for a vulnerability, and never paste a real API key or token into any report. Include
the version (`lin --version`), your OS, and the steps to reproduce. I aim to reply within a few days.

Supported versions: the latest release.

What counts: credential leaks (output, logs, traces, the keychain), the `lin api` destructive-mutation guard,
config autoloading in release binaries, and the install or release pipeline. Issues in Linear itself belong
with Linear.
