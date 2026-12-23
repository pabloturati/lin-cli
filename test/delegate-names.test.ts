/**
 * `--delegate <name>` fails closed (docs/CONTRACT.md §7, "Delegates are agents"): a name that cannot be proven
 * to match one agent is refused, never guessed. A UUID is sent as given, with no lookup. Against the fake
 * Linear, so these are facts about lin's behaviour, not about Linear's.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorOf, runLin } from "./lin-run.ts";
import { startMockLinear } from "./mock-linear.ts";
import { useDefaultTimeout } from "./setup.ts";

useDefaultTimeout();

let mock: ReturnType<typeof startMockLinear>;
let dir: string;
beforeAll(() => {
  mock = startMockLinear();
});
afterAll(() => mock.stop());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lin-delegate-"));
  mock.requests.length = 0;
  mock.clearAgents();
  for (const i of ["ENG-1", "ENG-2", "OPS-4"]) mock.issue(i)!.delegateId = null;
});

const lin = (args: string[]) => runLin(mock, dir, args);
const ops = () => mock.requests.map((r) => r.operation);
const UUID = "11111111-2222-4333-8444-555555555555";
/** A success run: a list is the real read, a write is a dry run (it resolves every name, and sends nothing). */
const succeeding = (c: { name: string; args: (v: string) => string[] }, v: string) => (c.name === "issue list" ? c.args(v) : [...c.args(v), "--dry-run"]);

/** The same flag on every command that takes it. */
const COMMANDS: { name: string; args: (v: string) => string[]; writes: string }[] = [
  { name: "issue list", args: (v) => ["issue", "list", "--delegate", v, "--json"], writes: "IssueList" },
  { name: "issue create", args: (v) => ["issue", "create", "--team", "ENG", "--title", "x", "--delegate", v, "--json"], writes: "IssueCreate" },
  { name: "issue update (one ref)", args: (v) => ["issue", "update", "ENG-2", "--delegate", v, "--json"], writes: "IssueUpdate" },
  { name: "issue update (several refs)", args: (v) => ["issue", "update", "ENG-1", "ENG-2", "OPS-4", "--delegate", v, "--json"], writes: "IssueBatchUpdate" },
];

describe("a name that two agents share is ambiguous, and lin never picks one", () => {
  for (const c of COMMANDS) {
    test(`${c.name}: two agents with the same display name`, async () => {
      const a = mock.addAgent("Twin Bot", "Twin Bot", "twin-1@example.com");
      const b = mock.addAgent("Twin Bot", "Twin Bot Two", "twin-2@example.com");
      const r = await lin(c.args("twin bot"));
      expect(r.exit).toBe(2);
      expect(r.stdout).toBe("");
      const e = errorOf(r.stderr);
      expect(e.code).toBe("ambiguous");
      expect(e.exit).toBe(2);
      // Only the matching agents, told apart by their ids (the display names are the same).
      expect(e.candidates).toEqual([`Twin Bot (${a.id})`, `Twin Bot (${b.id})`]);
      expect(e.hint).toContain("UUID");
      expect(ops()).not.toContain(c.writes);
      expect(mock.issue("ENG-2")!.delegateId).toBeNull();
    });

    test(`${c.name}: a prefix that two agents share`, async () => {
      mock.addAgent("Deploy Bot", "Deploy Bot", "deploy@example.com");
      mock.addAgent("Deploy Helper", "Deploy Helper", "helper@example.com");
      const r = await lin(c.args("deploy"));
      expect(r.exit).toBe(2);
      const e = errorOf(r.stderr);
      expect(e.code).toBe("ambiguous");
      // Not build-agent, not the other people: only what matched.
      expect(e.candidates.sort()).toEqual(["Deploy Bot", "Deploy Helper"]);
      expect(ops()).not.toContain(c.writes);
    });

    test(`${c.name}: an exact name wins over a longer name it is the prefix of`, async () => {
      const a = mock.addAgent("Deploy", "Deploy", "deploy@example.com");
      mock.addAgent("Deploy Helper", "Deploy Helper", "helper@example.com");
      const r = await lin(succeeding(c, "deploy"));
      expect(r.exit, r.stderr).toBe(0);
      if (c.name === "issue list") {
        expect(mock.requests.find((q) => q.operation === "IssueList")!.variables.filter).toEqual({ delegate: { id: { eq: a.id } } });
      } else {
        expect(JSON.stringify(JSON.parse(r.stdout).variables)).toContain(a.id);
      }
    });

    test(`${c.name}: a person's name is unknown_user, with the agents as candidates`, async () => {
      mock.addAgent("Deploy Bot", "Deploy Bot", "deploy@example.com");
      const r = await lin(c.args("jane"));
      expect(r.exit).toBe(2);
      const e = errorOf(r.stderr);
      expect(e.code).toBe("unknown_user");
      expect(e.candidates).toEqual(["build-agent", "Deploy Bot"]);
      expect(ops()).not.toContain(c.writes);
    });
  }
});

describe("a truncated agent list refuses names and accepts UUIDs", () => {
  for (const c of COMMANDS) {
    test(`${c.name}: a name that matches exactly is still refused`, async () => {
      mock.flags.agentsTruncated = true;
      const r = await lin(c.args("build-agent"));
      expect(r.exit).toBe(2);
      expect(r.stdout).toBe("");
      const e = errorOf(r.stderr);
      expect(e.code).toBe("ambiguous");
      expect(e.hint).toContain("UUID");
      expect(e.candidates).toEqual(["build-agent"]); // what the loaded page matched: shown, never chosen
      expect(ops()).not.toContain(c.writes);
      expect(mock.issue("ENG-2")!.delegateId).toBeNull();
    });

    test(`${c.name}: a unique prefix is refused too, and so is a name with no match`, async () => {
      mock.flags.agentsTruncated = true;
      for (const name of ["build", "nobody"]) {
        const r = await lin(c.args(name));
        expect(r.exit, name).toBe(2);
        expect(errorOf(r.stderr).code, name).toBe("ambiguous");
      }
      expect(ops()).not.toContain(c.writes);
    });

    test(`${c.name}: a UUID goes through, with no lookup of agents`, async () => {
      mock.flags.agentsTruncated = true;
      const r = await lin(succeeding(c, UUID));
      expect(r.exit, r.stderr).toBe(0);
      expect(ops()).not.toContain("AgentNames");
    });
  }

  test("a truncated list that was cached is reloaded once; still truncated, it refuses", async () => {
    mock.flags.agentsTruncated = true;
    const first = await lin(["issue", "list", "--delegate", "build-agent", "--json"]);
    expect(errorOf(first.stderr).code).toBe("ambiguous");
    expect(ops().filter((o) => o === "AgentNames")).toHaveLength(1); // read fresh: no second look
    mock.requests.length = 0;
    const second = await lin(["issue", "list", "--delegate", "build-agent", "--json"]);
    expect(errorOf(second.stderr).code).toBe("ambiguous");
    expect(ops().filter((o) => o === "AgentNames")).toHaveLength(1); // from the cache, then one reload
    expect(ops()).not.toContain("IssueList");
  });

  test("a truncated list that was cached and is complete on the reload is used", async () => {
    mock.flags.agentsTruncated = true;
    await lin(["issue", "list", "--delegate", "build-agent", "--json"]);
    mock.flags.agentsTruncated = false;
    mock.requests.length = 0;
    const r = await lin(["issue", "list", "--delegate", "build-agent", "--json"]);
    expect(r.exit, r.stderr).toBe(0);
    expect(ops()).toEqual(["AgentNames", "IssueList"]);
    expect(mock.requests.at(-1)!.variables.filter).toEqual({ delegate: { id: { eq: "user-7" } } });
  });
});

describe("what still works", () => {
  test("a unique name, any case, and a unique prefix", async () => {
    for (const name of ["Build-Agent", "build", "build-agent@example.com"]) {
      mock.requests.length = 0;
      const r = await lin(["issue", "update", "ENG-2", "--delegate", name, "--dry-run"]);
      expect(r.exit, name).toBe(0);
      expect(JSON.parse(r.stdout).variables.input).toEqual({ delegateId: "user-7" });
    }
  });

  test("a UUID needs no lookup, on every command", async () => {
    for (const c of COMMANDS) {
      mock.requests.length = 0;
      const r = await lin(succeeding(c, UUID));
      expect(r.exit, `${c.name}: ${r.stderr}`).toBe(0);
      expect(ops(), c.name).not.toContain("AgentNames");
    }
  });

  test("an update with several refs names the team when the name is ambiguous, and writes nothing", async () => {
    mock.addAgent("Deploy Bot", "Deploy Bot", "deploy@example.com");
    mock.addAgent("Deploy Helper", "Deploy Helper", "helper@example.com");
    const r = await lin(["issue", "update", "ENG-1", "OPS-4", "--delegate", "deploy", "--json"]);
    expect(r.exit).toBe(2);
    expect(errorOf(r.stderr)).toMatchObject({ code: "ambiguous" });
    expect(ops()).not.toContain("IssueBatchUpdate");
  });
});
