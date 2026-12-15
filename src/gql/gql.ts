/* eslint-disable */
import * as types from './graphql';



/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  fragment IssueFields on Issue {\n    id\n    identifier\n    title\n    url\n    branchName\n    priority\n    priorityLabel\n    estimate\n    dueDate\n    createdAt\n    updatedAt\n    description @include(if: $withDescription)\n    state @include(if: $withState) { name type }\n    assignee @include(if: $withAssignee) { name displayName }\n    team @include(if: $withTeam) { key }\n    labels(first: 20) @include(if: $withLabels) { nodes { name } }\n    project @include(if: $withProject) { name }\n    projectMilestone @include(if: $withMilestone) { name }\n    cycle @include(if: $withCycle) { number name }\n    parent @include(if: $withParent) { identifier }\n    relations(first: 25) @include(if: $withRelations) { nodes { type relatedIssue { identifier } } }\n    inverseRelations(first: 25) @include(if: $withRelations) { nodes { type issue { identifier } } }\n  }\n": typeof types.IssueFieldsFragmentDoc,
    "\n  fragment SearchFields on IssueSearchResult {\n    id\n    identifier\n    title\n    url\n    branchName\n    priority\n    priorityLabel\n    estimate\n    dueDate\n    createdAt\n    updatedAt\n    description @include(if: $withDescription)\n    state @include(if: $withState) { name type }\n    assignee @include(if: $withAssignee) { name displayName }\n    team @include(if: $withTeam) { key }\n    labels(first: 20) @include(if: $withLabels) { nodes { name } }\n    project @include(if: $withProject) { name }\n    projectMilestone @include(if: $withMilestone) { name }\n    cycle @include(if: $withCycle) { number name }\n    parent @include(if: $withParent) { identifier }\n    relations(first: 25) @include(if: $withRelations) { nodes { type relatedIssue { identifier } } }\n    inverseRelations(first: 25) @include(if: $withRelations) { nodes { type issue { identifier } } }\n  }\n": typeof types.SearchFieldsFragmentDoc,
    "\n  fragment CommentFields on Comment { id body createdAt user { name displayName } }\n": typeof types.CommentFieldsFragmentDoc,
    "\n  query IssueList(\n    $filter: IssueFilter, $first: Int!, $after: String,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,\n    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,\n    $withRelations: Boolean! = false\n  ) {\n    issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) {\n      nodes { ...IssueFields }\n      pageInfo { hasNextPage endCursor }\n    }\n  }\n": typeof types.IssueListDocument,
    "\n  query IssueSearch(\n    $term: String!, $filter: IssueFilter, $first: Int!, $after: String,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,\n    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,\n    $withRelations: Boolean! = false\n  ) {\n    searchIssues(term: $term, filter: $filter, first: $first, after: $after) {\n      nodes { ...SearchFields }\n      pageInfo { hasNextPage endCursor }\n    }\n  }\n": typeof types.IssueSearchDocument,
    "\n  query IssueView(\n    $id: String!, $withComments: Boolean! = false, $commentsFirst: Int! = 20,\n    $withDescription: Boolean! = true, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = true\n  ) {\n    issue(id: $id) {\n      ...IssueFields\n      comments(first: $commentsFirst) @include(if: $withComments) { nodes { ...CommentFields } }\n    }\n  }\n": typeof types.IssueViewDocument,
    "\n  fragment StateFields on WorkflowState { id name type position }\n": typeof types.StateFieldsFragmentDoc,
    "\n  fragment UserFields on User { id name displayName email }\n": typeof types.UserFieldsFragmentDoc,
    "\n  fragment TeamFields on Team {\n    id\n    key\n    states(first: 50) { nodes { ...StateFields } }\n    labels(first: 100) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }\n    projects(first: 50, orderBy: updatedAt) { nodes { id name } pageInfo { hasNextPage } }\n    activeCycle { id number name }\n    cycles(first: 6, filter: { isPast: { eq: false } }) { nodes { id number name isActive isNext } }\n    members(first: 50) { nodes { ...UserFields } pageInfo { hasNextPage } }\n  }\n": typeof types.TeamFieldsFragmentDoc,
    "\n  query TeamNameLookup($key: String!, $name: String!, $labels: Boolean!, $projects: Boolean!, $members: Boolean!) {\n    teams(first: 1, filter: { key: { eq: $key } }) {\n      nodes {\n        labels(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $labels) {\n          nodes { id name isGroup parent { name } }\n        }\n        projects(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $projects) { nodes { id name } }\n        members(\n          first: 25\n          filter: {\n            or: [\n              { displayName: { startsWithIgnoreCase: $name } }\n              { name: { startsWithIgnoreCase: $name } }\n              { email: { startsWithIgnoreCase: $name } }\n            ]\n          }\n        ) @include(if: $members) { nodes { ...UserFields } }\n      }\n    }\n  }\n": typeof types.TeamNameLookupDocument,
    "\n  query WorkspaceNames($states: Boolean!, $labels: Boolean!, $projects: Boolean!, $milestones: Boolean!, $users: Boolean!) {\n    workflowStates(first: 250) @include(if: $states) { nodes { ...StateFields } pageInfo { hasNextPage } }\n    issueLabels(first: 250) @include(if: $labels) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }\n    projects(first: 250, orderBy: updatedAt) @include(if: $projects) { nodes { id name } pageInfo { hasNextPage } }\n    projectMilestones(first: 250, orderBy: updatedAt) @include(if: $milestones) {\n      nodes { id name project { name } }\n      pageInfo { hasNextPage }\n    }\n    users(first: 250) @include(if: $users) { nodes { ...UserFields } pageInfo { hasNextPage } }\n  }\n": typeof types.WorkspaceNamesDocument,
    "\n  query TeamContext($keys: [String!]!, $n: Int!) {\n    viewer { id }\n    teams(first: $n, filter: { key: { in: $keys } }) { nodes { ...TeamFields } }\n  }\n": typeof types.TeamContextDocument,
    "\n  query IssueContext($id: String!) {\n    viewer { id }\n    issue(id: $id) { id identifier team { ...TeamFields } }\n  }\n": typeof types.IssueContextDocument,
    "\n  query IssueRefs($refs: [ID!]!, $n: Int!) {\n    issues(filter: { id: { in: $refs } }, first: $n) { nodes { id identifier previousIdentifiers team { key } } }\n  }\n": typeof types.IssueRefsDocument,
    "\n  query ProjectMilestones($id: String!) {\n    project(id: $id) { id name projectMilestones(first: 50) { nodes { id name } } }\n  }\n": typeof types.ProjectMilestonesDocument,
    "\n  query IssueProject($id: String!) {\n    issue(id: $id) { project { id name projectMilestones(first: 50) { nodes { id name } } } }\n  }\n": typeof types.IssueProjectDocument,
    "\n  query IssueByBranch($branchName: String!) {\n    issueVcsBranchSearch(branchName: $branchName) { id identifier team { key } }\n  }\n": typeof types.IssueByBranchDocument,
    "\n  query IssueId($id: String!) { issue(id: $id) { id identifier url } }\n": typeof types.IssueIdDocument,
    "\n  mutation IssueCreate(\n    $input: IssueCreateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueCreate(input: $input) { success issue { ...IssueFields } }\n  }\n": typeof types.IssueCreateDocument,
    "\n  mutation IssueUpdate(\n    $id: String!, $input: IssueUpdateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueUpdate(id: $id, input: $input) { success issue { ...IssueFields } }\n  }\n": typeof types.IssueUpdateDocument,
    "\n  mutation IssueBatchTemplate(\n    $input: IssueUpdateInput!, $ids: [UUID!]!, $relation: IssueRelationCreateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueBatchUpdate(input: $input, ids: $ids) { success issues { ...IssueFields } }\n    issueRelationCreate(input: $relation) { success issueRelation { type issue { identifier } relatedIssue { identifier } } }\n  }\n": typeof types.IssueBatchTemplateDocument,
    "\n  mutation CommentCreate($input: CommentCreateInput!) {\n    commentCreate(input: $input) { success comment { id url } }\n  }\n": typeof types.CommentCreateDocument,
    "\n  query CommentById($id: String!) { comment(id: $id) { id url issue { id identifier } } }\n": typeof types.CommentByIdDocument,
    "\n  mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {\n    commentUpdate(id: $id, input: $input) { success comment { id url } }\n  }\n": typeof types.CommentUpdateDocument,
    "\n  query Teams { teams(first: 100) { nodes { id key name } } }\n": typeof types.TeamsDocument,
    "\n  query TeamDetail($key: String!) {\n    # first: 1 and tight page sizes keep this under Linear's 10,000-point query limit\n    # (the default 50 per connection, nested, cost 14,815).\n    teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {\n      nodes {\n        id key name\n        states(first: 50) { nodes { name type position } }\n        labels(first: 50) { nodes { name isGroup parent { name } } pageInfo { hasNextPage } }\n        members(first: 50) { nodes { name displayName } pageInfo { hasNextPage } }\n      }\n    }\n  }\n": typeof types.TeamDetailDocument,
    "\n  query Viewer { viewer { id name email organization { id name urlKey } } }\n": typeof types.ViewerDocument,
    "\n  query AgentStart($id: String!) { viewer { name } issue(id: $id) { id identifier } }\n": typeof types.AgentStartDocument,
};
const documents: Documents = {
    "\n  fragment IssueFields on Issue {\n    id\n    identifier\n    title\n    url\n    branchName\n    priority\n    priorityLabel\n    estimate\n    dueDate\n    createdAt\n    updatedAt\n    description @include(if: $withDescription)\n    state @include(if: $withState) { name type }\n    assignee @include(if: $withAssignee) { name displayName }\n    team @include(if: $withTeam) { key }\n    labels(first: 20) @include(if: $withLabels) { nodes { name } }\n    project @include(if: $withProject) { name }\n    projectMilestone @include(if: $withMilestone) { name }\n    cycle @include(if: $withCycle) { number name }\n    parent @include(if: $withParent) { identifier }\n    relations(first: 25) @include(if: $withRelations) { nodes { type relatedIssue { identifier } } }\n    inverseRelations(first: 25) @include(if: $withRelations) { nodes { type issue { identifier } } }\n  }\n": types.IssueFieldsFragmentDoc,
    "\n  fragment SearchFields on IssueSearchResult {\n    id\n    identifier\n    title\n    url\n    branchName\n    priority\n    priorityLabel\n    estimate\n    dueDate\n    createdAt\n    updatedAt\n    description @include(if: $withDescription)\n    state @include(if: $withState) { name type }\n    assignee @include(if: $withAssignee) { name displayName }\n    team @include(if: $withTeam) { key }\n    labels(first: 20) @include(if: $withLabels) { nodes { name } }\n    project @include(if: $withProject) { name }\n    projectMilestone @include(if: $withMilestone) { name }\n    cycle @include(if: $withCycle) { number name }\n    parent @include(if: $withParent) { identifier }\n    relations(first: 25) @include(if: $withRelations) { nodes { type relatedIssue { identifier } } }\n    inverseRelations(first: 25) @include(if: $withRelations) { nodes { type issue { identifier } } }\n  }\n": types.SearchFieldsFragmentDoc,
    "\n  fragment CommentFields on Comment { id body createdAt user { name displayName } }\n": types.CommentFieldsFragmentDoc,
    "\n  query IssueList(\n    $filter: IssueFilter, $first: Int!, $after: String,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,\n    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,\n    $withRelations: Boolean! = false\n  ) {\n    issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) {\n      nodes { ...IssueFields }\n      pageInfo { hasNextPage endCursor }\n    }\n  }\n": types.IssueListDocument,
    "\n  query IssueSearch(\n    $term: String!, $filter: IssueFilter, $first: Int!, $after: String,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,\n    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,\n    $withRelations: Boolean! = false\n  ) {\n    searchIssues(term: $term, filter: $filter, first: $first, after: $after) {\n      nodes { ...SearchFields }\n      pageInfo { hasNextPage endCursor }\n    }\n  }\n": types.IssueSearchDocument,
    "\n  query IssueView(\n    $id: String!, $withComments: Boolean! = false, $commentsFirst: Int! = 20,\n    $withDescription: Boolean! = true, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = true\n  ) {\n    issue(id: $id) {\n      ...IssueFields\n      comments(first: $commentsFirst) @include(if: $withComments) { nodes { ...CommentFields } }\n    }\n  }\n": types.IssueViewDocument,
    "\n  fragment StateFields on WorkflowState { id name type position }\n": types.StateFieldsFragmentDoc,
    "\n  fragment UserFields on User { id name displayName email }\n": types.UserFieldsFragmentDoc,
    "\n  fragment TeamFields on Team {\n    id\n    key\n    states(first: 50) { nodes { ...StateFields } }\n    labels(first: 100) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }\n    projects(first: 50, orderBy: updatedAt) { nodes { id name } pageInfo { hasNextPage } }\n    activeCycle { id number name }\n    cycles(first: 6, filter: { isPast: { eq: false } }) { nodes { id number name isActive isNext } }\n    members(first: 50) { nodes { ...UserFields } pageInfo { hasNextPage } }\n  }\n": types.TeamFieldsFragmentDoc,
    "\n  query TeamNameLookup($key: String!, $name: String!, $labels: Boolean!, $projects: Boolean!, $members: Boolean!) {\n    teams(first: 1, filter: { key: { eq: $key } }) {\n      nodes {\n        labels(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $labels) {\n          nodes { id name isGroup parent { name } }\n        }\n        projects(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $projects) { nodes { id name } }\n        members(\n          first: 25\n          filter: {\n            or: [\n              { displayName: { startsWithIgnoreCase: $name } }\n              { name: { startsWithIgnoreCase: $name } }\n              { email: { startsWithIgnoreCase: $name } }\n            ]\n          }\n        ) @include(if: $members) { nodes { ...UserFields } }\n      }\n    }\n  }\n": types.TeamNameLookupDocument,
    "\n  query WorkspaceNames($states: Boolean!, $labels: Boolean!, $projects: Boolean!, $milestones: Boolean!, $users: Boolean!) {\n    workflowStates(first: 250) @include(if: $states) { nodes { ...StateFields } pageInfo { hasNextPage } }\n    issueLabels(first: 250) @include(if: $labels) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }\n    projects(first: 250, orderBy: updatedAt) @include(if: $projects) { nodes { id name } pageInfo { hasNextPage } }\n    projectMilestones(first: 250, orderBy: updatedAt) @include(if: $milestones) {\n      nodes { id name project { name } }\n      pageInfo { hasNextPage }\n    }\n    users(first: 250) @include(if: $users) { nodes { ...UserFields } pageInfo { hasNextPage } }\n  }\n": types.WorkspaceNamesDocument,
    "\n  query TeamContext($keys: [String!]!, $n: Int!) {\n    viewer { id }\n    teams(first: $n, filter: { key: { in: $keys } }) { nodes { ...TeamFields } }\n  }\n": types.TeamContextDocument,
    "\n  query IssueContext($id: String!) {\n    viewer { id }\n    issue(id: $id) { id identifier team { ...TeamFields } }\n  }\n": types.IssueContextDocument,
    "\n  query IssueRefs($refs: [ID!]!, $n: Int!) {\n    issues(filter: { id: { in: $refs } }, first: $n) { nodes { id identifier previousIdentifiers team { key } } }\n  }\n": types.IssueRefsDocument,
    "\n  query ProjectMilestones($id: String!) {\n    project(id: $id) { id name projectMilestones(first: 50) { nodes { id name } } }\n  }\n": types.ProjectMilestonesDocument,
    "\n  query IssueProject($id: String!) {\n    issue(id: $id) { project { id name projectMilestones(first: 50) { nodes { id name } } } }\n  }\n": types.IssueProjectDocument,
    "\n  query IssueByBranch($branchName: String!) {\n    issueVcsBranchSearch(branchName: $branchName) { id identifier team { key } }\n  }\n": types.IssueByBranchDocument,
    "\n  query IssueId($id: String!) { issue(id: $id) { id identifier url } }\n": types.IssueIdDocument,
    "\n  mutation IssueCreate(\n    $input: IssueCreateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueCreate(input: $input) { success issue { ...IssueFields } }\n  }\n": types.IssueCreateDocument,
    "\n  mutation IssueUpdate(\n    $id: String!, $input: IssueUpdateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueUpdate(id: $id, input: $input) { success issue { ...IssueFields } }\n  }\n": types.IssueUpdateDocument,
    "\n  mutation IssueBatchTemplate(\n    $input: IssueUpdateInput!, $ids: [UUID!]!, $relation: IssueRelationCreateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueBatchUpdate(input: $input, ids: $ids) { success issues { ...IssueFields } }\n    issueRelationCreate(input: $relation) { success issueRelation { type issue { identifier } relatedIssue { identifier } } }\n  }\n": types.IssueBatchTemplateDocument,
    "\n  mutation CommentCreate($input: CommentCreateInput!) {\n    commentCreate(input: $input) { success comment { id url } }\n  }\n": types.CommentCreateDocument,
    "\n  query CommentById($id: String!) { comment(id: $id) { id url issue { id identifier } } }\n": types.CommentByIdDocument,
    "\n  mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {\n    commentUpdate(id: $id, input: $input) { success comment { id url } }\n  }\n": types.CommentUpdateDocument,
    "\n  query Teams { teams(first: 100) { nodes { id key name } } }\n": types.TeamsDocument,
    "\n  query TeamDetail($key: String!) {\n    # first: 1 and tight page sizes keep this under Linear's 10,000-point query limit\n    # (the default 50 per connection, nested, cost 14,815).\n    teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {\n      nodes {\n        id key name\n        states(first: 50) { nodes { name type position } }\n        labels(first: 50) { nodes { name isGroup parent { name } } pageInfo { hasNextPage } }\n        members(first: 50) { nodes { name displayName } pageInfo { hasNextPage } }\n      }\n    }\n  }\n": types.TeamDetailDocument,
    "\n  query Viewer { viewer { id name email organization { id name urlKey } } }\n": types.ViewerDocument,
    "\n  query AgentStart($id: String!) { viewer { name } issue(id: $id) { id identifier } }\n": types.AgentStartDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment IssueFields on Issue {\n    id\n    identifier\n    title\n    url\n    branchName\n    priority\n    priorityLabel\n    estimate\n    dueDate\n    createdAt\n    updatedAt\n    description @include(if: $withDescription)\n    state @include(if: $withState) { name type }\n    assignee @include(if: $withAssignee) { name displayName }\n    team @include(if: $withTeam) { key }\n    labels(first: 20) @include(if: $withLabels) { nodes { name } }\n    project @include(if: $withProject) { name }\n    projectMilestone @include(if: $withMilestone) { name }\n    cycle @include(if: $withCycle) { number name }\n    parent @include(if: $withParent) { identifier }\n    relations(first: 25) @include(if: $withRelations) { nodes { type relatedIssue { identifier } } }\n    inverseRelations(first: 25) @include(if: $withRelations) { nodes { type issue { identifier } } }\n  }\n"): typeof import('./graphql').IssueFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment SearchFields on IssueSearchResult {\n    id\n    identifier\n    title\n    url\n    branchName\n    priority\n    priorityLabel\n    estimate\n    dueDate\n    createdAt\n    updatedAt\n    description @include(if: $withDescription)\n    state @include(if: $withState) { name type }\n    assignee @include(if: $withAssignee) { name displayName }\n    team @include(if: $withTeam) { key }\n    labels(first: 20) @include(if: $withLabels) { nodes { name } }\n    project @include(if: $withProject) { name }\n    projectMilestone @include(if: $withMilestone) { name }\n    cycle @include(if: $withCycle) { number name }\n    parent @include(if: $withParent) { identifier }\n    relations(first: 25) @include(if: $withRelations) { nodes { type relatedIssue { identifier } } }\n    inverseRelations(first: 25) @include(if: $withRelations) { nodes { type issue { identifier } } }\n  }\n"): typeof import('./graphql').SearchFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment CommentFields on Comment { id body createdAt user { name displayName } }\n"): typeof import('./graphql').CommentFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueList(\n    $filter: IssueFilter, $first: Int!, $after: String,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,\n    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,\n    $withRelations: Boolean! = false\n  ) {\n    issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) {\n      nodes { ...IssueFields }\n      pageInfo { hasNextPage endCursor }\n    }\n  }\n"): typeof import('./graphql').IssueListDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueSearch(\n    $term: String!, $filter: IssueFilter, $first: Int!, $after: String,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false,\n    $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false,\n    $withRelations: Boolean! = false\n  ) {\n    searchIssues(term: $term, filter: $filter, first: $first, after: $after) {\n      nodes { ...SearchFields }\n      pageInfo { hasNextPage endCursor }\n    }\n  }\n"): typeof import('./graphql').IssueSearchDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueView(\n    $id: String!, $withComments: Boolean! = false, $commentsFirst: Int! = 20,\n    $withDescription: Boolean! = true, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = true\n  ) {\n    issue(id: $id) {\n      ...IssueFields\n      comments(first: $commentsFirst) @include(if: $withComments) { nodes { ...CommentFields } }\n    }\n  }\n"): typeof import('./graphql').IssueViewDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment StateFields on WorkflowState { id name type position }\n"): typeof import('./graphql').StateFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment UserFields on User { id name displayName email }\n"): typeof import('./graphql').UserFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment TeamFields on Team {\n    id\n    key\n    states(first: 50) { nodes { ...StateFields } }\n    labels(first: 100) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }\n    projects(first: 50, orderBy: updatedAt) { nodes { id name } pageInfo { hasNextPage } }\n    activeCycle { id number name }\n    cycles(first: 6, filter: { isPast: { eq: false } }) { nodes { id number name isActive isNext } }\n    members(first: 50) { nodes { ...UserFields } pageInfo { hasNextPage } }\n  }\n"): typeof import('./graphql').TeamFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TeamNameLookup($key: String!, $name: String!, $labels: Boolean!, $projects: Boolean!, $members: Boolean!) {\n    teams(first: 1, filter: { key: { eq: $key } }) {\n      nodes {\n        labels(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $labels) {\n          nodes { id name isGroup parent { name } }\n        }\n        projects(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $projects) { nodes { id name } }\n        members(\n          first: 25\n          filter: {\n            or: [\n              { displayName: { startsWithIgnoreCase: $name } }\n              { name: { startsWithIgnoreCase: $name } }\n              { email: { startsWithIgnoreCase: $name } }\n            ]\n          }\n        ) @include(if: $members) { nodes { ...UserFields } }\n      }\n    }\n  }\n"): typeof import('./graphql').TeamNameLookupDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query WorkspaceNames($states: Boolean!, $labels: Boolean!, $projects: Boolean!, $milestones: Boolean!, $users: Boolean!) {\n    workflowStates(first: 250) @include(if: $states) { nodes { ...StateFields } pageInfo { hasNextPage } }\n    issueLabels(first: 250) @include(if: $labels) { nodes { id name isGroup parent { name } } pageInfo { hasNextPage } }\n    projects(first: 250, orderBy: updatedAt) @include(if: $projects) { nodes { id name } pageInfo { hasNextPage } }\n    projectMilestones(first: 250, orderBy: updatedAt) @include(if: $milestones) {\n      nodes { id name project { name } }\n      pageInfo { hasNextPage }\n    }\n    users(first: 250) @include(if: $users) { nodes { ...UserFields } pageInfo { hasNextPage } }\n  }\n"): typeof import('./graphql').WorkspaceNamesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TeamContext($keys: [String!]!, $n: Int!) {\n    viewer { id }\n    teams(first: $n, filter: { key: { in: $keys } }) { nodes { ...TeamFields } }\n  }\n"): typeof import('./graphql').TeamContextDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueContext($id: String!) {\n    viewer { id }\n    issue(id: $id) { id identifier team { ...TeamFields } }\n  }\n"): typeof import('./graphql').IssueContextDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueRefs($refs: [ID!]!, $n: Int!) {\n    issues(filter: { id: { in: $refs } }, first: $n) { nodes { id identifier previousIdentifiers team { key } } }\n  }\n"): typeof import('./graphql').IssueRefsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ProjectMilestones($id: String!) {\n    project(id: $id) { id name projectMilestones(first: 50) { nodes { id name } } }\n  }\n"): typeof import('./graphql').ProjectMilestonesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueProject($id: String!) {\n    issue(id: $id) { project { id name projectMilestones(first: 50) { nodes { id name } } } }\n  }\n"): typeof import('./graphql').IssueProjectDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueByBranch($branchName: String!) {\n    issueVcsBranchSearch(branchName: $branchName) { id identifier team { key } }\n  }\n"): typeof import('./graphql').IssueByBranchDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IssueId($id: String!) { issue(id: $id) { id identifier url } }\n"): typeof import('./graphql').IssueIdDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation IssueCreate(\n    $input: IssueCreateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueCreate(input: $input) { success issue { ...IssueFields } }\n  }\n"): typeof import('./graphql').IssueCreateDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation IssueUpdate(\n    $id: String!, $input: IssueUpdateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueUpdate(id: $id, input: $input) { success issue { ...IssueFields } }\n  }\n"): typeof import('./graphql').IssueUpdateDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation IssueBatchTemplate(\n    $input: IssueUpdateInput!, $ids: [UUID!]!, $relation: IssueRelationCreateInput!,\n    $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true,\n    $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true,\n    $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true,\n    $withRelations: Boolean! = false\n  ) {\n    issueBatchUpdate(input: $input, ids: $ids) { success issues { ...IssueFields } }\n    issueRelationCreate(input: $relation) { success issueRelation { type issue { identifier } relatedIssue { identifier } } }\n  }\n"): typeof import('./graphql').IssueBatchTemplateDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CommentCreate($input: CommentCreateInput!) {\n    commentCreate(input: $input) { success comment { id url } }\n  }\n"): typeof import('./graphql').CommentCreateDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query CommentById($id: String!) { comment(id: $id) { id url issue { id identifier } } }\n"): typeof import('./graphql').CommentByIdDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {\n    commentUpdate(id: $id, input: $input) { success comment { id url } }\n  }\n"): typeof import('./graphql').CommentUpdateDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Teams { teams(first: 100) { nodes { id key name } } }\n"): typeof import('./graphql').TeamsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TeamDetail($key: String!) {\n    # first: 1 and tight page sizes keep this under Linear's 10,000-point query limit\n    # (the default 50 per connection, nested, cost 14,815).\n    teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {\n      nodes {\n        id key name\n        states(first: 50) { nodes { name type position } }\n        labels(first: 50) { nodes { name isGroup parent { name } } pageInfo { hasNextPage } }\n        members(first: 50) { nodes { name displayName } pageInfo { hasNextPage } }\n      }\n    }\n  }\n"): typeof import('./graphql').TeamDetailDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Viewer { viewer { id name email organization { id name urlKey } } }\n"): typeof import('./graphql').ViewerDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query AgentStart($id: String!) { viewer { name } issue(id: $id) { id identifier } }\n"): typeof import('./graphql').AgentStartDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
