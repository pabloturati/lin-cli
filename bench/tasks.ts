/**
 * Equivalent jobs for the lin-vs-MCP comparison (bench/compare-mcp.ts).
 *
 * Each task lists the calls an agent would make in each arm. An arm may need more calls than the
 * other (MCP's get_issue has no comments, so "view with comments" is two MCP calls). `equivalence`
 * documents where the two arms do not return the same information.
 *
 * Writes are allowed on ISSUE only: comments, and state or priority changes. compare-mcp.ts checks
 * every write step against that rule before it sends anything.
 */

export const ISSUE = "MYP-13";
export const TEAM = "MYP";
/** The state MYP-13 must be in when the run ends. */
export const FINAL_STATE = "In Progress";

export interface McpStep {
  tool: string;
  args: Record<string, unknown>;
}

export interface Task {
  id: string;
  description: string;
  write: boolean;
  /** One argv per lin invocation (without the leading `lin`). */
  lin: string[][];
  /** Also measure the same lin calls with `--json` (reads only). */
  linJson: boolean;
  /** MCP tool calls with default arguments, as an agent would make them from the tool descriptions. */
  mcp: McpStep[];
  /** Optional leaner MCP variant that uses the `fields` parameter to ask for what lin prints. */
  mcpFields?: McpStep[];
  /** Where the arms differ in what they return or do. */
  equivalence: string;
  /** Counts the items in the responses (issues, states), to show superset/subset mismatches. */
  count?: { lin: (stdout: string) => number; linJson: (stdout: string) => number; mcp: (texts: string[]) => number };
}

/** The fields lin's one-line issue format prints: identifier, state, priority, assignee, title, updated. */
const LIST_FIELDS = ["id", "title", "status", "priority", "assignee", "updatedAt"];
/** The fields lin's issue view block prints. */
const VIEW_FIELDS = [
  "id",
  "title",
  "description",
  "status",
  "statusType",
  "priority",
  "assignee",
  "team",
  "labels",
  "parentId",
  "gitBranchName",
  "url",
  "createdAt",
  "updatedAt",
];

const linIssueLines = (s: string) => s.split("\n").filter((l) => /^[A-Z][A-Z0-9]*-\d+ /.test(l)).length;
/** lin --json lists print one document: {"items":[...],"pageInfo":{...}} (JSON contract 2). */
const linJsonLines = (s: string) => {
  try {
    return (JSON.parse(s) as { items?: unknown[] }).items?.length ?? 0;
  } catch {
    return 0;
  }
};
const mcpIssues = (texts: string[]) =>
  texts.reduce((n, t) => {
    try {
      const j = JSON.parse(t) as { issues?: unknown[] };
      return n + (j.issues?.length ?? 0);
    } catch {
      return n;
    }
  }, 0);

export function tasks(stamp: string): Task[] {
  // Same length in both arms, so request bytes stay comparable.
  const body = (arm: "lin" | "mcp") => `compare-mcp run ${stamp}: comment via ${arm}`;
  return [
    {
      id: "my-open-issues",
      description: "List my open issues",
      write: false,
      lin: [["issue", "list", "--assignee", "me", "--state", "open"]],
      linJson: true,
      mcp: [{ tool: "list_issues", args: { assignee: "me" } }],
      mcpFields: [{ tool: "list_issues", args: { assignee: "me", fields: LIST_FIELDS } }],
      equivalence:
        'MCP list_issues has no "open" filter (state "open" returns an empty list; it takes one state type, name or ID). ' +
        "The one-call MCP equivalent is assignee=me with no state filter, so it returns all my issues, closed ones included, " +
        "and the agent filters them itself. Exact parity would take one MCP call per open state type (triage, backlog, unstarted, started). " +
        "The default MCP response also carries description, IDs, timestamps and SLA fields that lin's line format omits.",
      count: { lin: linIssueLines, linJson: linJsonLines, mcp: mcpIssues },
    },
    {
      id: "view-issue-comments",
      description: `View ${ISSUE} with its comments`,
      write: false,
      lin: [["issue", "view", ISSUE, "--comments"]],
      linJson: true,
      mcp: [
        { tool: "get_issue", args: { id: ISSUE } },
        { tool: "list_comments", args: { issueId: ISSUE } },
      ],
      mcpFields: [
        { tool: "get_issue", args: { id: ISSUE, fields: VIEW_FIELDS } },
        { tool: "list_comments", args: { issueId: ISSUE } },
      ],
      equivalence:
        "MCP get_issue does not include comments (its server instructions say so), so MCP needs get_issue + list_comments. " +
        "MCP's default get_issue also returns stateHistory, attachments, documents, creator and SLA fields; list_comments returns " +
        "attachments, updatedAt, resolvedAt, quotedText, author IDs. lin prints the description, core fields and comment bodies with author and date. " +
        "list_comments has no `fields` parameter, so the fields variant trims only get_issue.",
    },
    {
      id: "team-states",
      description: `Show team ${TEAM}'s workflow states`,
      write: false,
      lin: [["team", TEAM]],
      linJson: true,
      mcp: [{ tool: "list_issue_statuses", args: { team: TEAM } }],
      equivalence:
        `lin has no states-only command: \`lin team ${TEAM}\` also prints the team's labels and members (lin returns more). ` +
        "MCP list_issue_statuses returns each state's UUID, which lin omits; lin sorts states by workflow position.",
      count: {
        lin: (s) => (s.match(/^states: (.*)$/m)?.[1]?.split("), ").length ?? 0),
        linJson: (s) => {
          try {
            return (JSON.parse(s) as { states: unknown[] }).states.length;
          } catch {
            return 0;
          }
        },
        mcp: (t) => {
          try {
            return (JSON.parse(t[0] ?? "[]") as unknown[]).length;
          } catch {
            return 0;
          }
        },
      },
    },
    {
      id: "filter-team-done",
      description: `Find issues in team ${TEAM} in state Done`,
      write: false,
      lin: [["issue", "list", "--team", TEAM, "--state", "Done"]],
      linJson: true,
      mcp: [{ tool: "list_issues", args: { team: TEAM, state: "Done" } }],
      mcpFields: [{ tool: "list_issues", args: { team: TEAM, state: "Done", fields: LIST_FIELDS } }],
      equivalence:
        "Same filter and same issues. lin's default page is 25 and MCP's 50; both return every match here. " +
        "The default MCP response carries descriptions, IDs, timestamps and SLA fields that lin's line format omits.",
      count: { lin: linIssueLines, linJson: linJsonLines, mcp: mcpIssues },
    },
    {
      id: "comment",
      description: `Add a comment to ${ISSUE}`,
      write: true,
      lin: [["issue", "comment", ISSUE, "--body", body("lin")]],
      linJson: false,
      mcp: [{ tool: "save_comment", args: { issueId: ISSUE, body: body("mcp") } }],
      equivalence:
        "Same effect: one new top-level comment. lin prints the comment URL; MCP returns the comment object. " +
        "Each arm posts its own comment (two comments per run).",
    },
    {
      id: "change-state",
      description: `Move ${ISSUE} to Todo, then back to ${FINAL_STATE}`,
      write: true,
      lin: [
        ["issue", "update", ISSUE, "--state", "Todo"],
        ["issue", "update", ISSUE, "--state", FINAL_STATE],
      ],
      linJson: false,
      mcp: [
        { tool: "save_issue", args: { id: ISSUE, state: "Todo" } },
        { tool: "save_issue", args: { id: ISSUE, state: FINAL_STATE } },
      ],
      equivalence:
        "Same effect: two state changes by name. lin prints the updated issue block after each change (2 GraphQL requests per call: " +
        "it resolves the state name first); MCP returns the updated issue JSON.",
    },
  ];
}
