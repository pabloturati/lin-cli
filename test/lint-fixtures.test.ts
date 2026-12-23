// The fixture lint (scripts/lint-fixtures.ts): real-looking emails, workspace URLs, tokens and hosts stay out of
// tests, docs and prompts. The bad samples below are built by concatenation at run time, so this file is clean too.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { formatFinding, lintText, lintTree, scannedFiles } from "../scripts/lint-fixtures.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const ROOT = join(import.meta.dir, "..");
const SCRIPT = join(ROOT, "scripts", "lint-fixtures.ts");

let tmp: string;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "lin-lint-"));
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
/** Writes files into a fresh temp root and returns it. */
function seed(files: Record<string, string | Buffer>): string {
  const root = join(tmp, `t${++n}`);
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
  return root;
}

// Real-looking values, assembled at run time.
const BAD_EMAIL = "jane.doe" + "@" + "acme-corp" + ".com";
const BAD_WORKSPACE = "https://" + "linear." + "app/" + "mycorp" + "/issue/ENG-1";
const BAD_LIN_TOKEN = "lin_" + "api_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const BAD_OAUTH_TOKEN = "lin_" + "oauth_" + "Zy9x8W7v6U5t4S3r2Q1p0O9n8M7l6K5j4I3h";
const BAD_GH_TOKEN = "gh" + "p_" + "Q1w2E3r4T5y6U7i8O9p0A1s2D3f4G5h6J7k8";
const BAD_GH_PAT = "github_" + "pat_" + "11AbCdEfG0aBcDeFgHiJkLmNoPqRsTuVwXyZ";
const BAD_SK = "sk" + "-" + "Ab12Cd34Ef56Gh78Ij90Kl12Mn34";
const BAD_KEY_HEADER = "-----BEGIN " + "OPENSSH PRIVATE KEY-----";
const BAD_HOST_URL = "http://" + "build-box.corp.lan:8080/x";
const BAD_WS_URL = "wss://" + "relay.internal-co.io/socket";

describe("bad samples are rejected with the rule and file:line", () => {
  const cases: { rule: string; text: string; excerpt: string }[] = [
    { rule: "email", text: `contact ${BAD_EMAIL} for access`, excerpt: BAD_EMAIL },
    { rule: "email", text: `From: ${"Sam.Lee" + "+tag" + "@" + "mail.example" + ".co.uk"}`, excerpt: "Sam.Lee+tag@mail" },
    { rule: "workspace-url", text: `see ${BAD_WORKSPACE}`, excerpt: "linear." + "app/mycorp/" },
    { rule: "token", text: `key=${BAD_LIN_TOKEN}`, excerpt: "lin_api_A1b2" },
    { rule: "token", text: `key=${BAD_OAUTH_TOKEN}`, excerpt: "lin_oauth_Zy9x" },
    { rule: "token", text: `token ${BAD_GH_TOKEN}`, excerpt: "ghp_Q1w2" },
    { rule: "token", text: `token ${BAD_GH_PAT}`, excerpt: "github_pat_11Ab" },
    { rule: "token", text: `OPENAI=${BAD_SK}`, excerpt: "sk-Ab12" },
    { rule: "token", text: BAD_KEY_HEADER, excerpt: "PRIVATE KEY-----" },
    { rule: "hostname", text: `curl ${BAD_HOST_URL}`, excerpt: "build-box.corp.lan" },
    { rule: "hostname", text: `connect(${JSON.stringify(BAD_WS_URL)})`, excerpt: "relay.internal-co.io" },
    { rule: "hostname", text: "see " + "https://" + "user:pw@" + "files.corp.lan" + "/a", excerpt: "files.corp.lan" },
  ];

  for (const c of cases) {
    test(`${c.rule}: ${c.excerpt}`, () => {
      const root = seed({ "test/a.txt": `line one\nline two\n${c.text}\n`, "README.md": "# clean\n" });
      const found = lintTree(root);
      const hit = found.find((f) => f.rule === c.rule);
      expect(hit).toBeDefined();
      expect(hit!.file).toBe("test/a.txt");
      expect(hit!.line).toBe(3);
      expect(hit!.excerpt).toContain(c.excerpt);
      expect(formatFinding(hit!)).toMatch(/^test\/a\.txt:3: [a-z-]+: .+/);
      expect(found.every((f) => f.file === "test/a.txt" && f.line === 3)).toBe(true);
    });
  }

  test("a token's full secret is never printed", () => {
    const f = lintText("x.md", `k ${BAD_LIN_TOKEN}`)[0]!;
    expect(f.rule).toBe("token");
    expect(f.excerpt).not.toContain(BAD_LIN_TOKEN);
    expect(f.excerpt).not.toContain(BAD_LIN_TOKEN.slice(0, -6));
  });

  test("two findings on different lines keep their own line numbers", () => {
    const found = lintText("a.md", `ok\n${BAD_EMAIL}\nok\n${BAD_HOST_URL}\n`);
    expect(found.map((f) => [f.line, f.rule])).toEqual([
      [2, "email"],
      [4, "hostname"],
    ]);
  });
});

describe("good placeholders pass", () => {
  const good = [
    "user@example.com",
    "BOB@Example.ORG",
    "a@b.example",
    "x@host.invalid",
    "dev@mail.example.net",
    "12345678+someone@users.noreply.github.com",
    "linear.app/acme/issue/ENG-1",
    "https://linear.app/your-workspace/issue/ENG-1",
    "https://linear.app/test/issue/ENG-1/some-title",
    "https://linear.app/oauth/authorize",
    "https://linear.app/settings/api",
    "https://api.linear.app/graphql",
    "https://mcp.linear.app/mcp",
    "http://127.0.0.1:1234/x",
    "http://127.0.0.1",
    "http://localhost:3000/cb",
    "http://[::1]:8080/x",
    "https://github.com/someone/repo/releases",
    "https://lin.invalid/graphql",
    "https://evil.example.com/x",
    "https://evil.example/x",
    "wss://relay.example.org/socket",
    "lin_api_placeholder",
    "lin_api_" + "a".repeat(40),
    "lin_oauth_" + "x".repeat(64),
    "lin_api_test_token_for_the_mock_server",
    "lin_api_" + "0123456789".repeat(2) + "example",
    "ghp_" + "b".repeat(36),
    "sk-" + "this-is-a-fake-key-for-tests",
    "lin_api_ABCDEF1234567890", // too short to be a key
    "task-abcdefghijklmnopqrstuvwxyz", // `sk-` inside a word
    "`${base}/x`",
    "https://${base}/x",
    "http://127.0.0.1:${port}/x",
    "https://api.${domain}.com/x",
    "https://<host>/x",
    "http://{host}/x",
    "https://linear.app/${workspace}/issue/ENG-1",
    "lin_oauth_${'a'.repeat(64)}",
    "install foo@1.2.3 and typescript@7.0.2-beta.1",
    "import type { X } from '@types/node'",
    "uses: actions/checkout@v4",
    "ssh user@host",
    "@decorator.method()",
    "icon@2x.png",
    "-----BEGIN CERTIFICATE-----",
    "a-----BEGIN-----PRIVATE KEY",
  ];
  for (const g of good) {
    test(JSON.stringify(g), () => {
      expect(lintText("a.md", g)).toEqual([]);
    });
  }
});

describe("what is scanned", () => {
  test("test/**, skills/** and the named docs are scanned; other places are not", () => {
    const bad = `${BAD_EMAIL}\n`;
    const root = seed({
      "test/sub/deep.ts": bad,
      "skills/linear/SKILL.md": bad,
      "src/install/content.ts": bad,
      "README.md": bad,
      "docs/USAGE.md": bad,
      "docs/CONTRACT.md": bad,
      "docs/MIGRATING-TO-CONTRACT-2.md": bad,
      "bench/tasks.ts": bad,
      "src/other.ts": bad,
      "docs/OTHER.md": bad,
      "bench/other.ts": bad,
      "scripts/x.ts": bad,
    });
    expect(lintTree(root).map((f) => f.file)).toEqual([
      "README.md",
      "bench/tasks.ts",
      "docs/CONTRACT.md",
      "docs/MIGRATING-TO-CONTRACT-2.md",
      "docs/USAGE.md",
      "skills/linear/SKILL.md",
      "src/install/content.ts",
      "test/sub/deep.ts",
    ]);
  });

  test("missing optional files are skipped silently; binary files and __snapshots__ are skipped", () => {
    const root = seed({
      "README.md": "# clean\n",
      "test/__snapshots__/a.snap": `${BAD_EMAIL}\n`,
      "test/blob.bin": Buffer.concat([Buffer.from([0, 1, 2, 3]), Buffer.from(BAD_EMAIL)]),
      "test/ok.ts": "export {};\n",
    });
    expect(scannedFiles(root).sort()).toEqual(["README.md", "test/ok.ts"]);
    expect(lintTree(root)).toEqual([]);
  });

  test("an empty tree is clean", () => {
    expect(lintTree(seed({ "unrelated.txt": BAD_EMAIL }))).toEqual([]);
  });
});

describe("the real tree", () => {
  test("has no real-looking emails, workspaces, tokens or hosts", () => {
    const found = lintTree(ROOT);
    expect(found.map(formatFinding)).toEqual([]);
    expect(scannedFiles(ROOT)).toContain("test/lint-fixtures.test.ts");
  });
});

describe("the command line", () => {
  async function run(root: string) {
    const proc = Bun.spawn([process.execPath, SCRIPT, root], {
      env: { PATH: process.env.PATH ?? "" },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      ...SPAWN_LIMITS,
    });
    const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { stdout, stderr, exit };
  }

  test("a bad tree: exit 1 and one `file:line: rule: excerpt` line per finding", async () => {
    const root = seed({
      "test/a.ts": `// ok\nconst e = "${BAD_EMAIL}";\n`,
      "skills/s.md": `ok\nok\n${BAD_WORKSPACE}\n`,
    });
    const r = await run(root);
    expect(r.exit).toBe(1);
    const lines = (r.stdout + r.stderr).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^skills\/s\.md:3: workspace-url: .*linear\.app\/mycorp\//);
    expect(lines[1]).toMatch(/^test\/a\.ts:2: email: .*acme-corp/);
  });

  test("a clean tree: exit 0", async () => {
    const r = await run(seed({ "test/a.ts": "const e = 'user@example.com';\n", "README.md": "# hi\n" }));
    expect(r.exit).toBe(0);
    expect(r.stdout.trim()).toBe("ok: 2 files");
    expect(r.stderr).toBe("");
  });

  test("with no argument it scans the repo root and passes", async () => {
    const proc = Bun.spawn([process.execPath, SCRIPT], {
      cwd: tmp,
      env: { PATH: process.env.PATH ?? "" },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      ...SPAWN_LIMITS,
    });
    const [stdout, exit] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    expect(stdout.split("\n").filter((l) => !/^ok: \d+ files$/.test(l) && l !== "")).toEqual([]);
    expect(exit).toBe(0);
  });
});
