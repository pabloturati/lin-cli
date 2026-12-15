// Security review v1, H2 and M7: the reviewed `lin api` allowlist, argument checks and secret fields.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALLOW, policy } from "../scripts/gen-policy.ts";
import { classify } from "../src/api/policy.ts";
import { SAFE_MUTATIONS, SENSITIVE_FIELDS } from "../src/api/safe-mutations.gen.ts";

const SDL = readFileSync(join(import.meta.dir, "..", "schema", "linear.graphql"), "utf8");

describe("the allowlist is short and explicit", () => {
  test("exactly the reviewed mutations", () => {
    expect([...SAFE_MUTATIONS.keys()].sort()).toEqual(
      [
        "attachmentLinkGitHubPR",
        "attachmentLinkURL",
        "commentCreate",
        "commentResolve",
        "commentUnresolve",
        "issueAddLabel",
        "issueCreate",
        "issueRelationCreate",
        "issueSubscribe",
        "issueUpdate",
        "reactionCreate",
      ].sort(),
    );
  });

  test("workspace, access, template, workflow, agent-skill and notification mutations are destructive", () => {
    for (const f of [
      "issueBatchUpdate", "issueBatchCreate", "teamUpdate", "teamCreate", "userSettingsUpdate", "agentSkillCreate",
      "agentSkillUpdate", "pushSubscriptionCreate", "workflowStateCreate", "workflowStateUpdate", "templateCreate",
      "templateUpdate", "gitAutomationStateCreate", "gitAutomationStateUpdate", "gitAutomationTargetBranchCreate",
      "gitAutomationTargetBranchUpdate", "triageResponsibilityCreate", "releasePipelineCreate", "releaseStageUpdate",
      "emojiCreate", "workspacePinnedResourceCreate", "workspaceResourceSectionUpdate",
      "notificationCategoryChannelSubscriptionUpdate", "projectUpdate", "documentUpdate", "initiativeUpdate",
      "releaseUpdate", "issueLabelUpdate", "projectLabelUpdate", "initiativeLabelUpdate", "commentUpdate",
    ]) {
      expect(classify(`mutation { ${f}(input: {}) { success } }`).destructive).toEqual([f]);
    }
  });

  test("a schema that adds an argument to a listed mutation fails generation until reviewed", () => {
    const grown = SDL.replace(/input IssueUpdateInput \{/, "input IssueUpdateInput {\n  newDangerousField: Boolean");
    expect(grown).not.toBe(SDL);
    expect(() => policy(grown)).toThrow("issueUpdate: argument input.newDangerousField is new");
  });

  test("a listed argument the schema dropped fails generation", () => {
    const at = SDL.indexOf("input IssueUpdateInput {");
    const field = SDL.indexOf("  trashed: Boolean\n", at);
    const renamed = SDL.slice(0, field) + "  trashedV2: Boolean\n" + SDL.slice(field + "  trashed: Boolean\n".length);
    expect(() => policy(renamed)).toThrow("issueUpdate: argument input.trashed is gone");
  });

  test("every reviewed destructive argument has a reason", () => {
    for (const r of Object.values(ALLOW)) for (const why of Object.values(r.destructive)) expect(why.length).toBeGreaterThan(5);
  });
});

describe("argument checks (literal and variables)", () => {
  const destructive = (doc: string, vars?: Record<string, unknown>) => classify(doc, undefined, vars);

  test("ordinary issue writes are not destructive", () => {
    const c = destructive('mutation { issueUpdate(id: "ENG-1", input: {title: "x", stateId: "s", addedLabelIds: ["a"]}) { success } }');
    expect(c.destructive).toEqual([]);
    expect(c.destructiveArgs).toEqual([]);
    expect(destructive('mutation { issueCreate(input: {teamId: "t", title: "x"}) { success } }').destructive).toEqual([]);
    expect(destructive('mutation { commentCreate(input: {issueId: "i", body: "hi"}) { success } }').destructive).toEqual([]);
  });

  test("issueUpdate trashed / teamId / subscriberIds in the literal document", () => {
    for (const [arg, value] of [["trashed", "true"], ["trashed", "false"], ["teamId", '"t2"'], ["subscriberIds", '["u"]']]) {
      const c = destructive(`mutation { issueUpdate(id: "ENG-1", input: {${arg}: ${value}}) { success } }`);
      expect(c.destructive).toEqual(["issueUpdate"]);
      expect(c.destructiveArgs).toEqual([`issueUpdate: input.${arg}`]);
    }
  });

  test("the same through variables: a whole input object, or one field", () => {
    const whole = destructive("mutation M($i: IssueUpdateInput!) { issueUpdate(id: \"ENG-1\", input: $i) { success } }", {
      i: { title: "x", trashed: true },
    });
    expect(whole.destructiveArgs).toEqual(["issueUpdate: input.trashed"]);
    const one = destructive("mutation M($t: Boolean) { issueUpdate(id: \"ENG-1\", input: {trashed: $t}) { success } }", { t: true });
    expect(one.destructiveArgs).toEqual(["issueUpdate: input.trashed"]);
  });

  test("a variable that is not sent does not count; its default does", () => {
    const doc = (def: string) => `mutation M($t: Boolean${def}) { issueUpdate(id: "ENG-1", input: {title: "x", trashed: $t}) { success } }`;
    expect(destructive(doc(""), {}).destructive).toEqual([]);
    expect(destructive(doc(" = true"), {}).destructiveArgs).toEqual(["issueUpdate: input.trashed"]);
  });

  test("an unknown argument fails closed", () => {
    const c = destructive("mutation M($i: IssueCreateInput!) { issueCreate(input: $i) { success } }", { i: { teamId: "t", sneaky: 1 } });
    expect(c.destructiveArgs).toEqual(["issueCreate: input.sneaky (not on the reviewed list)"]);
  });

  test("aliases cannot hide a second, destructive call of an allowed field", () => {
    const c = destructive('mutation { a: issueUpdate(id: "1", input: {title: "x"}) { success } b: issueUpdate(id: "2", input: {trashed: true}) { success } }');
    expect(c.fields).toEqual(["issueUpdate"]);
    expect(c.destructive).toEqual(["issueUpdate"]);
  });

  test("impersonation, other people's subscriptions and Slack posts", () => {
    expect(destructive('mutation { commentCreate(input: {issueId: "i", body: "b", createAsUser: "CEO"}) { success } }').destructive).toEqual(["commentCreate"]);
    expect(destructive('mutation { commentCreate(input: {issueId: "i", body: "b", createOnSyncedSlackThread: true}) { success } }').destructive).toEqual([
      "commentCreate",
    ]);
    expect(destructive('mutation { issueSubscribe(id: "i") { success } }').destructive).toEqual([]);
    expect(destructive('mutation { issueSubscribe(id: "i", userId: "u") { success } }').destructive).toEqual(["issueSubscribe"]);
  });
});

describe("secret-bearing output fields (M7)", () => {
  test("the generated list", () => {
    expect([...SENSITIVE_FIELDS].sort()).toEqual(["clientSecret", "secret", "token", "webhookSecret"]);
  });
  test("selected at any depth, through fragments", () => {
    expect(classify("{ webhooks { nodes { url secret } } }").sensitive).toEqual(["secret"]);
    expect(classify("{ webhooks { nodes { ...W } } } fragment W on Webhook { id secret }").sensitive).toEqual(["secret"]);
    expect(classify("{ viewer { id name } }").sensitive).toEqual([]);
  });
});
