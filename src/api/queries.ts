/**
 * Hand-written GraphQL documents. Each command sends one purpose-built query instead of walking
 * the SDK's lazy getters (research 02: 1 request / ~16 KB vs 152 requests / ~362 KB).
 */

export const ISSUE_FIELDS = /* GraphQL */ `
  fragment IssueFields on Issue {
    id
    identifier
    title
    url
    branchName
    priority
    priorityLabel
    createdAt
    updatedAt
    state { name type }
    assignee { name displayName }
    team { key }
    labels { nodes { name } }
  }
`;

export const ISSUE_LIST = /* GraphQL */ `
  query IssueList($filter: IssueFilter, $first: Int!, $after: String) {
    issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) {
      nodes { ...IssueFields }
      pageInfo { hasNextPage endCursor }
    }
  }
  ${ISSUE_FIELDS}
`;

export const ISSUE_VIEW = /* GraphQL */ `
  query IssueView($id: String!, $withComments: Boolean!, $commentsFirst: Int!) {
    issue(id: $id) {
      ...IssueFields
      description
      parent { identifier }
      comments(first: $commentsFirst) @include(if: $withComments) {
        nodes { id body createdAt user { name displayName } }
      }
    }
  }
  ${ISSUE_FIELDS}
`;

/** Everything `issue create` needs to turn names into ids, in one round trip. */
export const TEAM_CONTEXT = /* GraphQL */ `
  query TeamContext($key: String!) {
    viewer { id }
    teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {
      nodes { id key name states(first: 50) { nodes { id name type position } } }
    }
  }
`;

/** Everything `issue update` needs, keyed off the issue itself. */
export const ISSUE_CONTEXT = /* GraphQL */ `
  query IssueContext($id: String!) {
    viewer { id }
    issue(id: $id) {
      id
      identifier
      team { id key states(first: 50) { nodes { id name type position } } }
    }
  }
`;

export const ISSUE_ID = /* GraphQL */ `
  query IssueId($id: String!) { issue(id: $id) { id identifier url } }
`;

export const ISSUE_CREATE = /* GraphQL */ `
  mutation IssueCreate($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { ...IssueFields } }
  }
  ${ISSUE_FIELDS}
`;

export const ISSUE_UPDATE = /* GraphQL */ `
  mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) { success issue { ...IssueFields } }
  }
  ${ISSUE_FIELDS}
`;

export const COMMENT_CREATE = /* GraphQL */ `
  mutation CommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) { success comment { id url } }
  }
`;

export const COMMENT_UPDATE = /* GraphQL */ `
  mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {
    commentUpdate(id: $id, input: $input) { success comment { id url } }
  }
`;

export const TEAMS = /* GraphQL */ `
  query Teams { teams(first: 100) { nodes { id key name } } }
`;

export const TEAM_DETAIL = /* GraphQL */ `
  query TeamDetail($key: String!) {
    # first: 1 and tight page sizes keep this under Linear's 10,000-point query limit
    # (the default 50 per connection, nested, cost 14,815).
    teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {
      nodes {
        id key name
        states(first: 50) { nodes { name type position } }
        labels(first: 50) { nodes { name } }
        members(first: 50) { nodes { name displayName } }
      }
    }
  }
`;

export const VIEWER = /* GraphQL */ `
  query Viewer { viewer { id name email organization { id name urlKey } } }
`;

// ---- Response types (kept minimal; codegen from the schema is the M1 plan) ----

export interface IssueNode {
  id: string;
  identifier: string;
  title: string;
  url: string;
  branchName: string;
  priority: number;
  priorityLabel: string;
  createdAt: string;
  updatedAt: string;
  state: { name: string; type: string };
  assignee: { name: string; displayName: string } | null;
  team: { key: string };
  labels: { nodes: { name: string }[] };
  description?: string | null;
  parent?: { identifier: string } | null;
  comments?: { nodes: CommentNode[] };
}

export interface CommentNode {
  id: string;
  body: string;
  createdAt: string;
  user: { name: string; displayName: string } | null;
}

export interface StateNode {
  id: string;
  name: string;
  type: string;
  position: number;
}
