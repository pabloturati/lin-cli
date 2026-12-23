// Security review v1, M1: the destructive confirmation needs stdin and stdout terminals and reads /dev/tty.
// A pseudo-terminal (script, expect) still passes it; that residual risk is documented in DECISIONS D11.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ttyPrompter } from "../src/commands/api.ts";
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
  dir = mkdtempSync(join(tmpdir(), "lin-tty-"));
  mock.requests.length = 0;
});

/** Runs a shell snippet under script(1), so it gets a pseudo-terminal; `$LIN` runs lin from source. */
async function underScript(snippet: string, input: string) {
  // script(1) needs a real pipe on stdin (Bun's "pipe" is a socket), so the shell builds the pipeline.
  const wrap = process.platform === "darwin" ? `script -q /dev/null sh -c "$SNIPPET"` : `script -qec 'sh -c "$SNIPPET"' /dev/null`;
  const proc = Bun.spawn(["sh", "-c", `(sleep 1; printf '%s' "$INPUT"; sleep 2) | ${wrap}`], {
    cwd: dir,
    env: {
      PATH: process.env.PATH!,
      HOME: dir,
      SNIPPET: snippet,
      INPUT: input,
      LIN: `${process.execPath} ${MAIN}`,
      LIN_API_URL: mock.url,
      LINEAR_API_KEY: "lin_api_placeholder",
      LIN_STATE_DIR: join(dir, "state"),
    },
    stdin: "ignore",
    stdout: "pipe",
    ...SPAWN_LIMITS,
    stderr: "pipe",
  });
  const [stdout, exit] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return { stdout, exit };
}

const DOC = `'mutation Wipe { issueDelete(id: "ENG-1") { success } }'`;
const hasScript = Bun.which("script") !== null;

describe("destructive confirmation and terminals", () => {
  test("no terminal in the test runner: the prompter says so", () => {
    expect(ttyPrompter.isTTY).toBe(false);
  });

  test.skipIf(!hasScript)("stdout redirected away from the terminal: refused, nothing sent", async () => {
    const r = await underScript(`$LIN api ${DOC} --allow-mutation > out.txt 2> err.txt; echo "exit=$?"`, "Wipe\n");
    expect(r.stdout).toContain("exit=4");
    expect(readFileSync(join(dir, "err.txt"), "utf8")).toContain("confirmation_required");
    expect(mock.requests).toHaveLength(0);
  }, 15_000);

  test.skipIf(!hasScript)("stdin from a pipe: refused, nothing sent", async () => {
    const r = await underScript(`echo Wipe | $LIN api ${DOC} --allow-mutation 2> err.txt; echo "exit=$?"`, "");
    expect(r.stdout).toContain("exit=4");
    expect(mock.requests).toHaveLength(0);
  }, 15_000);

  test.skipIf(!hasScript)("a wrong answer on the terminal: refused, nothing sent", async () => {
    const r = await underScript(`$LIN api ${DOC} --allow-mutation; echo "exit=$?"`, "nope\n");
    expect(r.stdout).toContain("Type Wipe to run it");
    expect(r.stdout).toContain("exit=4");
    expect(mock.requests).toHaveLength(0);
  }, 15_000);

  // Residual risk (DECISIONS D11): a pseudo-terminal is a terminal. The recipes deny script/expect/unbuffer.
  test.skipIf(!hasScript)("the right answer on a (pseudo-)terminal runs it", async () => {
    const r = await underScript(`$LIN api ${DOC} --allow-mutation; echo "exit=$?"`, "Wipe\n");
    expect(r.stdout).toContain("Type Wipe to run it");
    expect(mock.requests.map((x) => x.fields)).toEqual([["issueDelete"]]); // sent (the mock has no issueDelete)
  }, 15_000);
});
