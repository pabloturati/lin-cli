/**
 * `--body-file` and `--description-file` (docs/CONTRACT.md §10, "Text input"): text from a file or from stdin,
 * the same rules as `--body -`, and exclusive with the inline form. Against the fake Linear.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorOf, runLin } from "./lin-run.ts";
import { startMockLinear } from "./mock-linear.ts";
import { SPAWN_LIMITS } from "./spawn-limits.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

const MAIN = join(import.meta.dir, "..", "src", "main.ts");
let mock: ReturnType<typeof startMockLinear>;
let dir: string;
beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-text-"));
  mock.requests.length = 0;
});

const lin = (args: string[], stdin?: string | Uint8Array) => runLin(mock, dir, args, { stdin });
const file = (name: string, content: string | Uint8Array) => {
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
};
const ops = () => mock.requests.map((r) => r.operation);

/** One row per command: how to call it with a given flag value, and where the text lands in a dry run. */
const COMMANDS = [
  {
    name: "issue comment --body-file",
    inline: ["issue", "comment", "ENG-1", "--body"],
    flag: ["issue", "comment", "ENG-1", "--body-file"],
    sent: (v: any) => v.input.body as string,
    write: "CommentCreate",
  },
  {
    name: "issue create --description-file",
    inline: ["issue", "create", "--team", "ENG", "--title", "t", "--description"],
    flag: ["issue", "create", "--team", "ENG", "--title", "t", "--description-file"],
    sent: (v: any) => v.input.description as string,
    write: "IssueCreate",
  },
  {
    name: "issue update --description-file",
    inline: ["issue", "update", "ENG-1", "--description"],
    flag: ["issue", "update", "ENG-1", "--description-file"],
    sent: (v: any) => v.input.description as string,
    write: "IssueUpdate",
  },
];

describe("the text comes from a file or from stdin", () => {
  for (const c of COMMANDS) {
    test(`${c.name} PATH: sent as it is, one trailing newline dropped; dry-run shows it in the variables`, async () => {
      const text = "Line one\n\n  indented, with \"quotes\", $HOME, `ticks` and ünïcode ✓\nlast line";
      const p = file("in.md", text + "\n");
      const r = await lin([...c.flag, p, "--dry-run"]);
      expect(r.exit, r.stderr).toBe(0);
      expect(c.sent(JSON.parse(r.stdout).variables)).toBe(text);
      expect(ops()).not.toContain(c.write);
      // A second newline is part of the text.
      const two = await lin([...c.flag, file("two.md", "a\n\n"), "--dry-run"]);
      expect(c.sent(JSON.parse(two.stdout).variables)).toBe("a\n");
      // CRLF endings: the last one is dropped too, like for stdin.
      const crlf = await lin([...c.flag, file("crlf.md", "a\r\nb\r\n"), "--dry-run"]);
      expect(c.sent(JSON.parse(crlf.stdout).variables)).toBe("a\r\nb");
    });

    test(`${c.name} -: stdin, same text`, async () => {
      const text = "From a pipe\nsecond line with 'single' and \"double\" quotes";
      const r = await lin([...c.flag, "-", "--dry-run"], text + "\n");
      expect(r.exit, r.stderr).toBe(0);
      expect(c.sent(JSON.parse(r.stdout).variables)).toBe(text);
    });

    test(`${c.name}: the text is really written`, async () => {
      const text = "Written for real\nwith two lines";
      const r = await lin([...c.flag, file("w.md", text), "--json"]);
      expect(r.exit, r.stderr).toBe(0);
      const v = mock.requests.find((q) => q.operation === c.write)!.variables;
      expect(c.sent(v)).toBe(text);
    });

    // Two tests of three starts each (it was one test of six), so a busy machine cannot run one out of time.
    test(`${c.name}: empty or blank file content is exit 2 and nothing is sent`, async () => {
      for (const [name, content] of [["empty", ""], ["blank", "  \n\t\n"], ["newline", "\n"]] as const) {
        const r = await lin([...c.flag, file(`${name}.md`, content), "--json"]);
        expect(r.exit, name).toBe(2);
        expect(errorOf(r.stderr).code, name).toBe("usage");
        expect(r.stdout).toBe("");
      }
      expect(mock.requests.filter((q) => q.operation === c.write)).toEqual([]);
    });

    test(`${c.name}: empty or blank stdin is exit 2 and nothing is sent`, async () => {
      for (const stdin of ["", "\n", "   \n"]) {
        const r = await lin([...c.flag, "-", "--json"], stdin);
        expect(r.exit, JSON.stringify(stdin)).toBe(2);
        expect(errorOf(r.stderr).message).toContain("stdin is empty");
      }
      expect(mock.requests.filter((q) => q.operation === c.write)).toEqual([]);
    });

    test(`${c.name}: a missing path or a directory is exit 2 and names the path`, async () => {
      const missing = join(dir, "no-such-file.md");
      const r = await lin([...c.flag, missing, "--json"]);
      expect(r.exit).toBe(2);
      expect(errorOf(r.stderr)).toMatchObject({ code: "usage" });
      expect(errorOf(r.stderr).message).toContain(missing);
      mkdirSync(join(dir, "adir"));
      const d = await lin([...c.flag, join(dir, "adir"), "--json"]);
      expect(d.exit).toBe(2);
      expect(errorOf(d.stderr).message).toContain(join(dir, "adir"));
      expect(errorOf(d.stderr).message).toContain("directory");
      expect(ops()).not.toContain(c.write);
    });

    test(`${c.name}: an unreadable file is exit 2 and names the path`, async () => {
      const p = file("locked.md", "SECRET-MARKER text");
      chmodSync(p, 0o000);
      try {
        const r = await lin([...c.flag, p, "--json"]);
        // A user that can read any file (root) cannot be refused: only the refusal is checked.
        if (r.exit === 0) return;
        expect(r.exit).toBe(2);
        expect(errorOf(r.stderr).message).toContain(p);
        expect(r.stderr).not.toContain("SECRET-MARKER");
      } finally {
        chmodSync(p, 0o600);
      }
    });

    test(`${c.name}: content that is not valid UTF-8 is exit 2, and is never printed`, async () => {
      const bytes = Buffer.concat([Buffer.from("SECRET-MARKER "), Buffer.from([0xff, 0xfe, 0xc3, 0x28]), Buffer.from(" tail")]);
      const r = await lin([...c.flag, file("bin.md", bytes), "--json"]);
      expect(r.exit).toBe(2);
      expect(errorOf(r.stderr).code).toBe("usage");
      expect(errorOf(r.stderr).message).toContain("UTF-8");
      expect(r.stderr + r.stdout).not.toContain("SECRET-MARKER");
      const s = await lin([...c.flag, "-", "--json"], bytes);
      expect(s.exit).toBe(2);
      expect(errorOf(s.stderr).message).toContain("UTF-8");
      expect(s.stderr + s.stdout).not.toContain("SECRET-MARKER");
      expect(ops()).not.toContain(c.write);
    });

    test(`${c.name}: with the inline flag too is exit 2, before anything is read or sent`, async () => {
      const fileFlag = c.flag.at(-1)!;
      const r = await lin([...c.inline, "inline text", fileFlag, file("x.md", "file text"), "--json"]);
      expect(r.exit).toBe(2);
      expect(errorOf(r.stderr).code).toBe("usage");
      expect(errorOf(r.stderr).message).toMatch(/can't be combined/);
      // `-` and a file path together are refused the same way, and stdin is not needed.
      const both = await lin([...c.inline, "-", fileFlag, file("y.md", "file text"), "--json"], "piped");
      expect(both.exit).toBe(2);
      expect(mock.requests).toEqual([]);
    });

    test(`${c.name}: --dry-run with the file flag prints the text and sends no write`, async () => {
      const r = await lin([...c.flag, file("d.md", "dry text"), "--dry-run"]);
      expect(JSON.parse(r.stdout)).toMatchObject({ dryRun: true });
      expect(c.sent(JSON.parse(r.stdout).variables)).toBe("dry text");
      expect(ops()).not.toContain(c.write);
    });
  }
});

describe("rules that belong to one command", () => {
  test("issue comment needs exactly one of --body and --body-file", async () => {
    const none = await lin(["issue", "comment", "ENG-1", "--json"]);
    expect(none.exit).toBe(2);
    expect(errorOf(none.stderr).message).toContain("--body-file");
    expect(mock.requests).toEqual([]);
    const inline = await lin(["issue", "comment", "ENG-1", "--body", "hi", "--dry-run"]);
    expect(inline.exit).toBe(0);
  });

  test("an update of several issues refuses --description-file as it refuses --description, and reads nothing", async () => {
    const r = await lin(["issue", "update", "ENG-1", "ENG-2", "--description-file", file("m.md", "text"), "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr).message).toContain("one issue at a time");
    const piped = await lin(["issue", "update", "ENG-1", "ENG-2", "--description-file", "-", "--json"], "text");
    expect(piped.exit).toBe(2);
    const inline = await lin(["issue", "update", "ENG-1", "ENG-2", "--description", "x", "--json"]);
    expect(inline.exit).toBe(2);
    expect(mock.requests).toEqual([]);
  });

  test("--description-file alone is a change for issue update", async () => {
    const r = await lin(["issue", "update", "ENG-2", "--description-file", file("only.md", "New text"), "--json"]);
    expect(r.exit, r.stderr).toBe(0);
    expect(mock.issue("ENG-2")!.description).toBe("New text");
  });

  test("the comment is posted with the text of the file", async () => {
    const before = mock.comments.length;
    const r = await lin(["issue", "comment", "ENG-1", "--body-file", file("c.md", "Comment from a file\n"), "--json"]);
    expect(r.exit, r.stderr).toBe(0);
    expect(mock.comments.length).toBe(before + 1);
    expect(mock.comments.at(-1)!.body).toBe("Comment from a file");
  });

  test("--body-file - reads a long text from stdin whole", async () => {
    const text = Array.from({ length: 2000 }, (_, i) => `line ${i}`).join("\n");
    const r = await lin(["issue", "comment", "ENG-1", "--body-file", "-", "--dry-run"], text + "\n");
    expect(JSON.parse(r.stdout).variables.input.body).toBe(text);
  });
});

describe("a terminal on stdin is exit 2, not a hang", () => {
  const hasScript = Bun.which("script") !== null;

  /** lin under script(1), so its stdin is a pseudo-terminal that never sends anything. */
  async function onTerminal(args: string) {
    const wrap = process.platform === "darwin" ? `script -q /dev/null sh -c "$SNIPPET"` : `script -qec 'sh -c "$SNIPPET"' /dev/null`;
    const proc = Bun.spawn(["sh", "-c", `(sleep 3) | ${wrap}`], {
      cwd: dir,
      env: {
        PATH: process.env.PATH!,
        HOME: dir,
        SNIPPET: `${process.execPath} ${MAIN} ${args} 2> err.txt; echo "exit=$?"`,
        LIN_API_URL: mock.url,
        LINEAR_API_KEY: "lin_api_placeholder",
        LIN_STATE_DIR: join(dir, "state"),
      },
      stdin: "ignore",
      stdout: "pipe",
      ...SPAWN_LIMITS,
      stderr: "pipe",
    });
    const [stdout] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return { stdout, err: await Bun.file(join(dir, "err.txt")).text() };
  }

  test.skipIf(!hasScript)("--body-file - with nothing piped: exit 2, says so, sends nothing", async () => {
    const r = await onTerminal("issue comment ENG-1 --body-file - --json");
    expect(r.stdout).toContain("exit=2");
    expect(r.err).toContain("nothing is piped");
    expect(mock.requests).toEqual([]);
  });

  test.skipIf(!hasScript)("--description-file - on create and update: the same", async () => {
    for (const a of ["issue create --team ENG --title t --description-file - --json", "issue update ENG-1 --description-file - --json"]) {
      const r = await onTerminal(a);
      expect(r.stdout, a).toContain("exit=2");
      expect(r.err, a).toContain("nothing is piped");
    }
    expect(mock.requests).toEqual([]);
  });
});

describe("help", () => {
  test("the three commands show --body-file - / --description-file - with a heredoc or a pipe, and say the text stays out of the process list", async () => {
    for (const [args, flag] of [
      [["issue", "comment", "--help"], "--body-file -"],
      [["issue", "create", "--help"], "--description-file -"],
      [["issue", "update", "--help"], "--description-file -"],
    ] as const) {
      const r = await lin([...args]);
      expect(r.exit).toBe(0);
      expect(r.stdout).toContain(flag);
      expect(r.stdout).toMatch(/<<'EOF'/);
      expect(r.stdout).toContain("process list");
    }
    expect((await lin(["issue", "comment", "--help"])).stdout).toMatch(/\| lin issue comment @branch --body-file -/);
  });
});
