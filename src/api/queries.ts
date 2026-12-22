/**
 * GraphQL documents. Each command sends one purpose-built query instead of walking the SDK's lazy getters
 * (research 02: 1 request / ~16 KB vs 152 requests / ~362 KB).
 *
 * Every graphql(`...`) call here is validated against schema/linear.graphql and typed by `npm run codegen`
 * (output in src/gql/, committed). The call returns a typed string, so `client.request` infers both the
 * variables and the result. Edit a document → run `npm run codegen` (tests fail until you do).
 *
 * Issue fields: one fragment, every non-trivial field behind an @include variable. Each operation gives the
 * variables its own defaults (its default field set); `--fields` overrides them so Linear resolves only what
 * was asked (proposal §3.5). Scalars are always selected: they cost nothing and are filtered client-side.
 */
import { graphql } from "../gql/gql.ts";
import type {
  CommentFieldsFragment,
  IssueFieldsFragment,
  SearchFieldsFragment,
  StateFieldsFragment,
  TeamFieldsFragment,
  UserFieldsFragment,
} from "../gql/graphql.ts";

export const ISSUE_FIELDS = graphql(`
  fragment IssueFields on Issue {
    id
    identifier
    title
    url
    branchName
    priority
    priorityLabel
    estimate
    dueDate
    createdAt
    updatedAt
    description @include(if: $withDescription)
    number
    previousIdentifiers
    labelIds
    startedAt
    completedAt
    canceledAt
    archivedAt
    triagedAt
    state @include(if: $withState) { id name type }
    assignee @include(if: $withAssignee) { id name displayName }
    delegate @include(if: $withDelegate) { id name displayName }
    creator @include(if: $withCreator) { id name displayName }
    team @include(if: $withTeam) { id key }
    labels(first: 20) @include(if: $withLabels) { nodes { name } pageInfo { hasNextPage endCursor } }
    project @include(if: $withProject) { id name }
    projectMilestone @include(if: $withMilestone) { id name }
    cycle @include(if: $withCycle) { id number name }
    parent @include(if: $withParent) { id identifier }
    relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
      nodes { id type relatedIssue { id identifier state { type } } }
      pageInfo { hasNextPage endCursor }
    }
    inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
      nodes { id type issue { id identifier state { type } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`);

/** searchIssues returns IssueSearchResult, which has the same fields: keep this selection identical (tested). */
export const SEARCH_FIELDS = graphql(`
  fragment SearchFields on IssueSearchResult {
    id
    identifier
    title
    url
    branchName
    priority
    priorityLabel
    estimate
    dueDate
    createdAt
    updatedAt
    description @include(if: $withDescription)
    number
    previousIdentifiers
    labelIds
    startedAt
    completedAt
    canceledAt
    archivedAt
    triagedAt
    state @include(if: $withState) { id name type }
    assignee @include(if: $withAssignee) { id name displayName }
    delegate @include(if: $withDelegate) { id name displayName }
    creator @include(if: $withCreator) { id name displayName }
    team @include(if: $withTeam) { id key }
    labels(first: 20) @include(if: $withLabels) { nodes { name } pageInfo { hasNextPage endCursor } }
    project @include(if: $withProject) { id name }
    projectMilestone @include(if: $withMilestone) { id name }
    cycle @include(if: $withCycle) { id number name }
    parent @include(if: $withParent) { id identifier }
    relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
      nodes { id type relatedIssue { id identifier state { type } } }
      pageInfo { hasNextPage endCursor }
    }
    inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
      nodes { id type issue { id identifier state { type } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`);

export const COMMENT_FIELDS = graphql(`
  fragment CommentFields on Comment { id body createdAt user { name displayName } }
`);

// Default field sets live in the variable defaults below. List: the compact set. View: everything.
// Mutations: everything but description and relations.

export const ISSUE_LIST = graphql(`
  query IssueList(
    $filter: IssueFilter, $first: Int!, $after: String, $includeArchived: Boolean,
    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,
    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,
    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,
    $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false
  ) {
    issues(filter: $filter, first: $first, after: $after, includeArchived: $includeArchived, orderBy: updatedAt) {
      nodes { ...IssueFields }
      pageInfo { hasNextPage endCursor }
    }
  }
`);

/** Hybrid text + semantic search. Linear allows 30 of these per minute. */
export const ISSUE_SEARCH = graphql(`
  query IssueSearch(
    $term: String!, $filter: IssueFilter, $first: Int!, $after: String, $includeArchived: Boolean,
    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,
    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,
    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,
    $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false
  ) {
    searchIssues(term: $term, filter: $filter, first: $first, after: $after, includeArchived: $includeArchived) {
      nodes { ...SearchFields }
      pageInfo { hasNextPage endCursor }
    }
  }
`);

export const ISSUE_VIEW = graphql(`
  query IssueView(
    $id: String!, $includeArchived: Boolean, $withComments: Boolean! = false, $commentsFirst: Int! = 20,
    $withDescription: Boolean! = true, $withState: Boolean! = true, $withAssignee: Boolean! = true,
    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,
    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,
    $withRelations: Boolean! = true, $withDelegate: Boolean! = true, $withCreator: Boolean! = false
  ) {
    issue(id: $id) {
      ...IssueFields
      comments(first: $commentsFirst) @include(if: $withComments) { nodes { ...CommentFields } }
    }
  }
`);

export const STATE_FIELDS = graphql(`
  fragment StateFields on WorkflowState { id name type position }
`);

/** What `--assignee <user>` matches on: display name, name or email. */
export const USER_FIELDS = graphql(`
  fragment UserFields on User { id name displayName email }
`);

/**
 * What writes need to turn names into ids for one team. Small page sizes keep it near 670 complexity
 * points per team [live: 547 without members, 672 with 50 members]. Team.labels includes workspace labels
 * (team: null) [live], groups included. Members are active users only (Linear's default).
 */
export const TEAM_FIELDS = graphql(`
  fragment TeamFields on Team {
    id
    key
    states(first: 50) { nodes { ...StateFields } }
    labels(first: 100) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }
    projects(first: 50, orderBy: updatedAt) { nodes { id name } pageInfo { hasNextPage } }
    activeCycle { id number name }
    cycles(first: 6, filter: { isPast: { eq: false } }) { nodes { id number name isActive isNext } }
    members(first: 50) { nodes { ...UserFields } pageInfo { hasNextPage } }
  }
`);

/**
 * A label, project or member that isn't in the team's first page (TeamFields lists 100 labels, the 50
 * most recently updated projects and 50 members): one targeted lookup by prefix before it counts as unknown.
 */
export const TEAM_NAME_LOOKUP = graphql(`
  query TeamNameLookup($key: String!, $name: String!, $labels: Boolean!, $projects: Boolean!, $members: Boolean!) {
    teams(first: 1, filter: { key: { eq: $key } }) {
      nodes {
        labels(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $labels) {
          nodes { id name isGroup parent { name } }
        }
        projects(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $projects) { nodes { id name } }
        members(
          first: 25
          filter: {
            or: [
              { displayName: { startsWithIgnoreCase: $name } }
              { name: { startsWithIgnoreCase: $name } }
              { email: { startsWithIgnoreCase: $name } }
            ]
          }
        ) @include(if: $members) { nodes { ...UserFields } }
      }
    }
  }
`);

/**
 * Workspace-wide names, for `issue list` filters without `--team`: the user's text is resolved with the same
 * exact-then-unique-prefix rules as writes, then filtered by the exact name. Only the asked kinds are fetched.
 */
export const WORKSPACE_NAMES = graphql(`
  query WorkspaceNames($states: Boolean!, $labels: Boolean!, $projects: Boolean!, $milestones: Boolean!, $users: Boolean!) {
    workflowStates(first: 250) @include(if: $states) { nodes { ...StateFields } pageInfo { hasNextPage } }
    issueLabels(first: 250) @include(if: $labels) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }
    projects(first: 250, orderBy: updatedAt) @include(if: $projects) { nodes { id name } pageInfo { hasNextPage } }
    projectMilestones(first: 250, orderBy: updatedAt) @include(if: $milestones) {
      nodes { id name project { name } }
      pageInfo { hasNextPage }
    }
    users(first: 250) @include(if: $users) { nodes { ...UserFields } pageInfo { hasNextPage } }
  }
`);

/**
 * The agents (app users: `User.app`) a `--delegate <name>` can mean. `delegateId` takes the UUID of an agent
 * user, so names are matched against these only, workspace-wide (one request, cached for an hour).
 */
export const AGENT_NAMES = graphql(`
  query AgentNames($filter: UserFilter) {
    users(first: 250, filter: $filter) { nodes { ...UserFields } pageInfo { hasNextPage } }
  }
`);

/** Team keys are upper case; `in` lets one request load several teams (multi-team batch updates). */
export const TEAM_CONTEXT = graphql(`
  query TeamContext($keys: [String!]!, $n: Int!) {
    viewer { id }
    teams(first: $n, filter: { key: { in: $keys } }) { nodes { ...TeamFields } }
  }
`);

/** For a UUID ref: the team comes from the issue itself. */
export const ISSUE_CONTEXT = graphql(`
  query IssueContext($id: String!) {
    viewer { id }
    issue(id: $id) { id identifier team { ...TeamFields } }
  }
`);

/** Identifiers or UUIDs → UUIDs and team keys, in one request (issueBatchUpdate takes UUIDs only). */
export const ISSUE_REFS = graphql(`
  query IssueRefs($refs: [ID!]!, $n: Int!) {
    issues(filter: { id: { in: $refs } }, first: $n) { nodes { id identifier previousIdentifiers team { key } } }
  }
`);

export const PROJECT_MILESTONES = graphql(`
  query ProjectMilestones($id: String!) {
    project(id: $id) { id name projectMilestones(first: 50) { nodes { id name } } }
  }
`);

/** `--milestone` on update without `--project`: the milestone belongs to the issue's current project. */
export const ISSUE_PROJECT = graphql(`
  query IssueProject($id: String!) {
    issue(id: $id) { project { id name projectMilestones(first: 50) { nodes { id name } } } }
  }
`);

export const ISSUE_BY_BRANCH = graphql(`
  query IssueByBranch($branchName: String!) {
    issueVcsBranchSearch(branchName: $branchName) { id identifier team { key } }
  }
`);

export const ISSUE_ID = graphql(`
  query IssueId($id: String!) { issue(id: $id) { id identifier url } }
`);

export const ISSUE_CREATE = graphql(`
  mutation IssueCreate(
    $input: IssueCreateInput!, $includeArchived: Boolean,
    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,
    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,
    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,
    $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false
  ) {
    issueCreate(input: $input) { success issue { ...IssueFields } }
  }
`);

export const ISSUE_UPDATE = graphql(`
  mutation IssueUpdate(
    $id: String!, $input: IssueUpdateInput!, $includeArchived: Boolean,
    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,
    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,
    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,
    $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false
  ) {
    issueUpdate(id: $id, input: $input) { success issue { ...IssueFields } }
  }
`);

/**
 * Not sent as is: the template for the aliased mutations built in src/api/compose.ts (batch groups,
 * relations), so codegen validates the field selections and types the payloads.
 */
export const ISSUE_BATCH_TEMPLATE = graphql(`
  mutation IssueBatchTemplate(
    $input: IssueUpdateInput!, $ids: [UUID!]!, $relation: IssueRelationCreateInput!, $includeArchived: Boolean,
    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,
    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,
    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,
    $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false
  ) {
    issueBatchUpdate(input: $input, ids: $ids) { success issues { ...IssueFields } }
    issueRelationCreate(input: $relation) { success issueRelation { id type issue { id identifier } relatedIssue { id identifier } } }
  }
`);

export const COMMENT_CREATE = graphql(`
  mutation CommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) { success comment { id url } }
  }
`);

/** `issue comment --id`: did an earlier attempt with this client-chosen id already create the comment? */
export const COMMENT_BY_ID = graphql(`
  query CommentById($id: String!) { comment(id: $id) { id url issue { id identifier } } }
`);

export const COMMENT_UPDATE = graphql(`
  mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {
    commentUpdate(id: $id, input: $input) { success comment { id url } }
  }
`);

export const TEAMS = graphql(`
  query Teams($after: String) {
    teams(first: 100, after: $after) { nodes { id key name } pageInfo { hasNextPage endCursor } }
  }
`);

/**
 * The rest of one issue's labels and relations, when the first page in the main request was not all of
 * them (src/collections.ts). Only the collections asked for are selected.
 */
export const ISSUE_COLLECTIONS = graphql(`
  query IssueCollections(
    $id: String!, $labelsAfter: String, $relationsAfter: String, $inverseAfter: String, $includeArchived: Boolean,
    $withLabels: Boolean! = false, $withRelations: Boolean! = false, $withInverse: Boolean! = false
  ) {
    issue(id: $id) {
      id
      labels(first: 250, after: $labelsAfter) @include(if: $withLabels) {
        nodes { name }
        pageInfo { hasNextPage endCursor }
      }
      relations(first: 250, after: $relationsAfter, includeArchived: $includeArchived) @include(if: $withRelations) {
        nodes { id type relatedIssue { id identifier state { type } } }
        pageInfo { hasNextPage endCursor }
      }
      inverseRelations(first: 250, after: $inverseAfter, includeArchived: $includeArchived) @include(if: $withInverse) {
        nodes { id type issue { id identifier state { type } } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`);

export const TEAM_DETAIL = graphql(`
  query TeamDetail($key: String!) {
    # first: 1 and tight page sizes keep this under Linear's 10,000-point query limit
    # (the default 50 per connection, nested, cost 14,815).
    teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {
      nodes {
        id key name
        states(first: 50) { nodes { id name type position } pageInfo { hasNextPage } }
        labels(first: 50) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }
        members(first: 50) { nodes { id name displayName } pageInfo { hasNextPage } }
      }
    }
  }
`);

export const VIEWER = graphql(`
  query Viewer { viewer { id name email organization { id name urlKey } } }
`);

export const AGENT_START = graphql(`
  query AgentStart($id: String!) { viewer { name } issue(id: $id) { id identifier } }
`);

// ---- Names the rest of the code (and other branches) import ----

/** An issue as any of the issue documents return it. Fields behind @include are optional. */
export type IssueNode = (IssueFieldsFragment | SearchFieldsFragment) & {
  comments?: { nodes: CommentNode[] };
  /** Set by src/collections.ts: the collections ("labels", "relations") that could not be read in full. */
  incomplete?: string[];
};
export type CommentNode = CommentFieldsFragment;
export type StateNode = StateFieldsFragment;
export type TeamNode = TeamFieldsFragment;
export type UserNode = UserFieldsFragment;

/** The variables that switch issue fields on and off, in the order the fragment uses them. */
export const INCLUDE_VARS = [
  "withDescription",
  "withState",
  "withAssignee",
  "withTeam",
  "withLabels",
  "withProject",
  "withMilestone",
  "withCycle",
  "withParent",
  "withRelations",
  "withDelegate",
  "withCreator",
] as const;
export type IncludeVar = (typeof INCLUDE_VARS)[number];
