/* eslint-disable */
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
/** Activity collection filtering options. */
export type ActivityCollectionFilter = {
  /** Compound filters, all of which need to be matched by the activity. */
  and?: Array<ActivityCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all activities. */
  every?: ActivityFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the collection length. */
  length?: NumberComparator | null | undefined;
  /** Compound filters, one of which need to be matched by the activity. */
  or?: Array<ActivityCollectionFilter> | null | undefined;
  /** Filters that needs to be matched by some activities. */
  some?: ActivityFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Filters that the activity's user must satisfy. */
  user?: UserFilter | null | undefined;
};

/** Activity filtering options. */
export type ActivityFilter = {
  /** Compound filters, all of which need to be matched by the activity. */
  and?: Array<ActivityFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Compound filters, one of which need to be matched by the activity. */
  or?: Array<ActivityFilter> | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Filters that the activity's user must satisfy. */
  user?: UserFilter | null | undefined;
};

/** Conditions on a collection of attachments. Use some to require a matching item, every to check the whole collection, or length to check its size. Direct attachment fields act as some only when no and, or, some, every, or length clause is supplied. */
export type AttachmentCollectionFilter = {
  /** Collection conditions that must all match. Different some branches can be satisfied by different attachments. */
  and?: Array<AttachmentCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the user who added the attachment. Use null: true when no user is recorded. */
  creator?: NullableUserFilter | null | undefined;
  /** Requires at least one related attachment and requires every related attachment to match these conditions. Use length: { eq: 0 } to find an empty collection. */
  every?: AttachmentFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the total number of related attachments, independent of some or every. Use eq: 0 to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Alternative collection conditions; at least one must match. Other collection clauses at this level still apply. An empty list adds no condition. */
  or?: Array<AttachmentCollectionFilter> | null | undefined;
  /** Requires at least one related attachment to match these conditions. An empty collection does not match. */
  some?: AttachmentFilter | null | undefined;
  /** Conditions on the integration or application that created the attachment, such as github or slack. This uses recorded source metadata rather than inferring a service from the URL. */
  sourceType?: SourceTypeComparator | null | undefined;
  /** Conditions on the attachment’s secondary display text. Use null: true for attachments without a subtitle. */
  subtitle?: NullableStringComparator | null | undefined;
  /** Conditions on the attachment’s display title, independent of the title at the linked URL. */
  title?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Conditions on the external URL attached to the issue. An exact URL comparison matches the stored value. */
  url?: StringComparator | null | undefined;
};

/** Conditions used to select attachments. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type AttachmentFilter = {
  /** Conditions that the attachment must all match. These are combined with the other fields in this filter. */
  and?: Array<AttachmentFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the user who added the attachment. Use null: true when no user is recorded. */
  creator?: NullableUserFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Alternative conditions; the attachment must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<AttachmentFilter> | null | undefined;
  /** Conditions on the integration or application that created the attachment, such as github or slack. This uses recorded source metadata rather than inferring a service from the URL. */
  sourceType?: SourceTypeComparator | null | undefined;
  /** Conditions on the attachment’s secondary display text. Use null: true for attachments without a subtitle. */
  subtitle?: NullableStringComparator | null | undefined;
  /** Conditions on the attachment’s display title, independent of the title at the linked URL. */
  title?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Conditions on the external URL attached to the issue. An exact URL comparison matches the stored value. */
  url?: StringComparator | null | undefined;
};

/** Filters a boolean field. Use `{ eq: true }` to require it to be enabled, or `{ eq: false }` to require it to be disabled. A missing value does not match either condition. */
export type BooleanComparator = {
  /** Matches this boolean value. */
  eq?: boolean | null | undefined;
  /** Matches the opposite boolean value. */
  neq?: boolean | null | undefined;
};

/** Conditions on a collection of comments. Use some to require a matching item, every to check the whole collection, or length to check its size. Direct comment fields act as some only when no and, or, some, every, or length clause is supplied. */
export type CommentCollectionFilter = {
  /** Collection conditions that must all match. Different some branches can be satisfied by different comments. */
  and?: Array<CommentCollectionFilter> | null | undefined;
  /** Conditions on the stored comment body text. This filters the comment itself, not its quoted text or replies. */
  body?: StringComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the rich-text content being discussed, such as a document body or issue description. Use its issue or document filter to choose the enclosing resource. */
  documentContent?: NullableDocumentContentFilter | null | undefined;
  /** Requires at least one related comment and requires every related comment to match these conditions. Use length: { eq: 0 } to find an empty collection. */
  every?: CommentFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Filters that the comment's initiative must satisfy. */
  initiative?: NullableInitiativeFilter | null | undefined;
  /** Conditions on the initiative update being discussed. Use null: false to select comments on initiative updates. */
  initiativeUpdate?: NullableInitiativeUpdateFilter | null | undefined;
  /** Conditions on the issue directly associated with the comment. Use documentContent to filter comments attached to an issue’s description content instead. */
  issue?: NullableIssueFilter | null | undefined;
  /** Conditions on the total number of related comments, independent of some or every. Use eq: 0 to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Conditions on customer requests linked to the comment. Use some to require a matching request or length to count linked requests. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Alternative collection conditions; at least one must match. Other collection clauses at this level still apply. An empty list adds no condition. */
  or?: Array<CommentCollectionFilter> | null | undefined;
  /** Conditions on the thread’s root comment. Use null: true to return root comments, or null: false to return replies. An ID condition selects replies in one thread. */
  parent?: NullableCommentFilter | null | undefined;
  /** Filters that the comment's project must satisfy. */
  project?: NullableProjectFilter | null | undefined;
  /** Conditions on the project update being discussed. Use null: false to select comments on project updates. */
  projectUpdate?: NullableProjectUpdateFilter | null | undefined;
  /** Conditions on the comment’s emoji reactions. Use some with an emoji condition to find comments that received that reaction, or length to test the total reaction count. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** Requires at least one related comment to match these conditions. An empty collection does not match. */
  some?: CommentFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Conditions on the user recorded as the comment’s author. This does not match an app’s separate display attribution. */
  user?: UserFilter | null | undefined;
};

/** The Markdown body and destination for a new comment. Supply exactly one parent resource, such as issueId or documentContentId. To reply, also set parentId to the thread’s root comment and use the same resource as that thread. */
export type CommentCreateInput = {
  /** The comment’s message in Markdown. Required for public API creation. User mentions are processed when the comment is saved and can notify or subscribe the mentioned users. */
  body?: string | null | undefined;
  /** Display name credited with creating the comment. Available only to OAuth applications using actor=app. */
  createAsUser?: string | null | undefined;
  /** Whether to add the comment as a reply to the issue’s oldest synced Slack thread, so the reply participates in that sync. Requires an issue with an existing synced Slack thread and cannot be combined with parentId. */
  createOnSyncedSlackThread?: boolean | null | undefined;
  /** Creation time for imported comments. Must be in the past. Defaults to the current time. */
  createdAt?: string | null | undefined;
  /** Avatar URL for createAsUser. Requires createAsUser and an OAuth application using actor=app. */
  displayIconUrl?: string | null | undefined;
  /** Skip automatically subscribing the author to the issue. Defaults to false. */
  doNotSubscribeToIssue?: boolean | null | undefined;
  /** The UUID of the DocumentContent to discuss, such as a document’s content or an issue description. Supply this instead of another parent resource; it is a content ID, not the enclosing document’s UUID. A new thread on document content must highlight text, so API clients can only reply to existing threads here by also setting parentId. */
  documentContentId?: string | null | undefined;
  /** The identifier in UUID v4 format. If none is provided, the backend will generate one. */
  id?: string | null | undefined;
  /** The initiative to associate the comment with. Can be a UUID or initiative identifier (e.g., 'I-12'). */
  initiativeId?: string | null | undefined;
  /** The UUID of the initiative update to discuss. An update has one root discussion thread; use its root comment as parentId when adding a reply to an existing thread. */
  initiativeUpdateId?: string | null | undefined;
  /** The issue to associate the comment with. Can be a UUID or issue identifier (e.g., 'LIN-123'). */
  issueId?: string | null | undefined;
  /** The UUID of the thread’s root comment when creating a reply. Use the root even when replying to another reply, and supply the same parent resource as the thread. Omit this to start a thread; it cannot be combined with createOnSyncedSlackThread. Synced Intercom threads cannot receive replies through this mutation. */
  parentId?: string | null | undefined;
  /** The UUID of the post to discuss. A post has one root discussion thread; use its root comment as parentId when adding a reply. */
  postId?: string | null | undefined;
  /** The project to associate the comment with. Can be a UUID or project identifier (e.g., 'P-LIN-123'). */
  projectId?: string | null | undefined;
  /** The UUID of the project update to discuss. An update has one root discussion thread; use its root comment as parentId when adding a reply to an existing thread. */
  projectUpdateId?: string | null | undefined;
  /** The text that this comment references. Only defined for inline comments. */
  quotedText?: string | null | undefined;
};

/** Conditions used to select comments. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type CommentFilter = {
  /** Conditions that the comment must all match. These are combined with the other fields in this filter. */
  and?: Array<CommentFilter> | null | undefined;
  /** Conditions on the stored comment body text. This filters the comment itself, not its quoted text or replies. */
  body?: StringComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the rich-text content being discussed, such as a document body or issue description. Use its issue or document filter to choose the enclosing resource. */
  documentContent?: NullableDocumentContentFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Filters that the comment's initiative must satisfy. */
  initiative?: NullableInitiativeFilter | null | undefined;
  /** Conditions on the initiative update being discussed. Use null: false to select comments on initiative updates. */
  initiativeUpdate?: NullableInitiativeUpdateFilter | null | undefined;
  /** Conditions on the issue directly associated with the comment. Use documentContent to filter comments attached to an issue’s description content instead. */
  issue?: NullableIssueFilter | null | undefined;
  /** Conditions on customer requests linked to the comment. Use some to require a matching request or length to count linked requests. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Alternative conditions; the comment must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<CommentFilter> | null | undefined;
  /** Conditions on the thread’s root comment. Use null: true to return root comments, or null: false to return replies. An ID condition selects replies in one thread. */
  parent?: NullableCommentFilter | null | undefined;
  /** Filters that the comment's project must satisfy. */
  project?: NullableProjectFilter | null | undefined;
  /** Conditions on the project update being discussed. Use null: false to select comments on project updates. */
  projectUpdate?: NullableProjectUpdateFilter | null | undefined;
  /** Conditions on the comment’s emoji reactions. Use some with an emoji condition to find comments that received that reaction, or length to test the total reaction count. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Conditions on the user recorded as the comment’s author. This does not match an app’s separate display attribution. */
  user?: UserFilter | null | undefined;
};

/** The replacement Markdown body for an existing comment. Omit body to leave the content unchanged. quotedText is accepted by this input but is not currently applied by commentUpdate. */
export type CommentUpdateInput = {
  /** The replacement message in Markdown. Send an empty string to clear the body or omit it to keep the current content; null is not accepted. Content edits normally update editedAt. */
  body?: string | null | undefined;
  /** The passage associated with an inline comment. This field is accepted but is not currently changed by commentUpdate. */
  quotedText?: string | null | undefined;
};

/** [Internal] Comparator for content. */
export type ContentComparator = {
  /** [Internal] Contains constraint. */
  contains?: string | null | undefined;
  /** [Internal] Not-contains constraint. */
  notContains?: string | null | undefined;
};

/** Filters a related collection of customer needs. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type CustomerNeedCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<CustomerNeedCollectionFilter> | null | undefined;
  /** Filters that the need's comment must satisfy. */
  comment?: NullableCommentFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the need's customer must satisfy. */
  customer?: NullableCustomerFilter | null | undefined;
  /** Filters that needs to be matched by all customer needs. */
  every?: CustomerNeedFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the issue linked to the need. Use { null: true } for needs without an issue. */
  issue?: NullableIssueFilter | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<CustomerNeedCollectionFilter> | null | undefined;
  /** The need’s importance: 0 for Not important or 1 for Important. */
  priority?: NumberComparator | null | undefined;
  /** Conditions on the project linked to the need. Use { null: true } for needs without a project. */
  project?: NullableProjectFilter | null | undefined;
  /** Filters that needs to be matched by some customer needs. */
  some?: CustomerNeedFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters customer needs by priority or the linked customer, issue, project, or comment. Supplied conditions must match together; use and and or to combine nested filters. */
export type CustomerNeedFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<CustomerNeedFilter> | null | undefined;
  /** Filters that the need's comment must satisfy. */
  comment?: NullableCommentFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the need's customer must satisfy. */
  customer?: NullableCustomerFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the issue linked to the need. Use { null: true } for needs without an issue. */
  issue?: NullableIssueFilter | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<CustomerNeedFilter> | null | undefined;
  /** The need’s importance: 0 for Not important or 1 for Important. */
  priority?: NumberComparator | null | undefined;
  /** Conditions on the project linked to the need. Use { null: true } for needs without a project. */
  project?: NullableProjectFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters customer statuses by name, type, display position, color, or description. Supplied conditions must match together; use and and or to combine nested filters. */
export type CustomerStatusFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<CustomerStatusFilter> | null | undefined;
  /** Comparator for the customer status color. */
  color?: StringComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the customer status description. */
  description?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the customer status name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<CustomerStatusFilter> | null | undefined;
  /** Comparator for the customer status position. */
  position?: NumberComparator | null | undefined;
  /** Comparator for the customer status type. */
  type?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters customer tiers by display name, position, color, or description. Supplied conditions must match together; use and and or to combine nested filters. */
export type CustomerTierFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<CustomerTierFilter> | null | undefined;
  /** Comparator for the customer tier color. */
  color?: StringComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the customer tier description. */
  description?: StringComparator | null | undefined;
  /** Comparator for the customer tier display name. */
  displayName?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<CustomerTierFilter> | null | undefined;
  /** Comparator for the customer tier position. */
  position?: NumberComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions used to select cycles. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type CycleFilter = {
  /** Conditions that the cycle must all match. These are combined with the other fields in this filter. */
  and?: Array<CycleFilter> | null | undefined;
  /** Conditions on the time the cycle was closed. This is distinct from its scheduled end time. */
  completedAt?: DateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the cycle’s end time, which can change when a cycle is completed early. */
  endsAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the inherited cycle ID. */
  inheritedFromId?: IdComparator | null | undefined;
  /** Whether the current time falls within the cycle’s start and end times. Use team to restrict the result to one team’s schedule. */
  isActive?: BooleanComparator | null | undefined;
  /** Whether the cycle’s start time is in the future. This can match several upcoming cycles; use isNext for only the next one per team. */
  isFuture?: BooleanComparator | null | undefined;
  /** Whether the cycle has completed and its next numbered cycle has not started yet. This identifies the completed cycle during the team’s gap between cycles. */
  isInCooldown?: BooleanComparator | null | undefined;
  /** Whether this is the team’s next upcoming, uncompleted and unarchived cycle. Combine with team to select one team’s next cycle. */
  isNext?: BooleanComparator | null | undefined;
  /** Whether the cycle’s end time has passed. This is independent of whether its completion step has run. */
  isPast?: BooleanComparator | null | undefined;
  /** Whether this is the team’s most recently completed, unarchived cycle. A past end time alone does not make a cycle the previous one. */
  isPrevious?: BooleanComparator | null | undefined;
  /** Filters that the cycles issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** Comparator for the cycle name. */
  name?: StringComparator | null | undefined;
  /** Conditions on the positive cycle number within a team. Combine with team when you need a specific cycle, since different teams can have the same number. */
  number?: NumberComparator | null | undefined;
  /** Alternative conditions; the cycle must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<CycleFilter> | null | undefined;
  /** Conditions on the cycle’s scheduled start time. */
  startsAt?: DateComparator | null | undefined;
  /** Filters that the cycles team must satisfy. */
  team?: TeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** When an issue was added relative to its cycle. */
export type CyclePeriod =
  /** Added at or after the cycle ended. */
  | 'after'
  /** Added before the cycle or during its first 24 hours. */
  | 'before'
  /** Added after the first 24 hours and before the cycle ended. */
  | 'during';

/** Conditions on when an issue joined its cycle relative to the cycle’s schedule. This uses the recorded cycle assignment time, not the issue’s creation time. */
export type CyclePeriodComparator = {
  /** Matches the given value. */
  eq?: CyclePeriod | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<CyclePeriod> | null | undefined;
  /** Excludes the given value. */
  neq?: CyclePeriod | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<CyclePeriod> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Compares timestamps at millisecond precision. Accepts ISO 8601 timestamps or durations relative to when the filter runs; `{ gte: "-P7D" }` includes times from seven days ago onward. Combine `gte` and `lt` for a time window. A YYYY-MM-DD value means midnight in `timezone`, or UTC by default, so equality with a date does not match the whole day. Use `today` to match the whole current day. */
export type DateComparator = {
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches values greater than the given value. */
  gt?: string | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: string | null | undefined;
  /** Values to include in the match. For scalar comparisons, matches any listed value. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Matches values less than the given value. */
  lt?: string | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: string | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Values to exclude from the match. For scalar comparisons, an empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Timezone for calendar dates. Saved views use one timezone for all date filters. */
  timezone?: string | null | undefined;
  /** Matches today's calendar day, or its complement when false. Uses timezone, defaulting to UTC. */
  today?: boolean | null | undefined;
};

/** Conditions used to select documents. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type DocumentFilter = {
  /** Conditions that the document must all match. These are combined with the other fields in this filter. */
  and?: Array<DocumentFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the user who created the document, independent of its current owner. */
  creator?: UserFilter | null | undefined;
  /** Conditions on the cycle that contains the document. */
  cycle?: CycleFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the initiative that contains the document. */
  initiative?: InitiativeFilter | null | undefined;
  /** Conditions on whether the document is at the workspace level. Use `eq: true` for workspace documents and `eq: false` to leave them out. */
  isWorkspaceLevel?: BooleanComparator | null | undefined;
  /** Conditions on the issue that contains the document. This selects attached documents, not the issue’s own description. */
  issue?: IssueFilter | null | undefined;
  /** Alternative conditions; the document must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<DocumentFilter> | null | undefined;
  /** Conditions on the document’s owner. Use null: true for documents without an owner; ownership is separate from the creator and most recent editor. */
  owner?: NullableUserFilter | null | undefined;
  /** Filters that the document's parent document must satisfy. Use `null: true` for documents that are not sub-documents. */
  parentDocument?: NullableDocumentFilter | null | undefined;
  /** Filters that the user owning the personal space of a personal document must satisfy. Use `null: false` for personal documents. */
  personalUser?: NullableUserFilter | null | undefined;
  /** Conditions on the project that contains the document. This selects documents directly associated with a project, not documents attached to that project’s issues. */
  project?: ProjectFilter | null | undefined;
  /** Conditions on the release that contains the document. */
  release?: ReleaseFilter | null | undefined;
  /** Comparator for the document's searchable content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Filters that the users the document is shared with must satisfy, at any role. The owner of a personal document is not one of them. */
  sharedWith?: UserCollectionFilter | null | undefined;
  /** Conditions on the document’s short URL identifier. This differs from its UUID and title. */
  slugId?: StringComparator | null | undefined;
  /** Conditions on the team directly associated with the document. Use null: true when no team is set on the document. */
  team?: NullableTeamFilter | null | undefined;
  /** Conditions on the document title. This does not search the document’s body. */
  title?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares project or initiative IDs. Accepts UUIDs, generated identifiers, and custom identifiers in the current workspace. Unresolved identifiers match nothing in `eq` or `in` and are ignored in `neq` or `nin`. All supplied conditions must match. */
export type EntityIdentifierIdComparator = {
  /** Matches the given value. */
  eq?: string | number | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string | number> | null | undefined;
  /** Excludes the given value. */
  neq?: string | number | null | undefined;
  /** Excludes every value in the list. An empty list adds no restriction. */
  nin?: Array<string | number> | null | undefined;
};

/** Compares numeric issue estimates, using the values from each issue's team estimate scale. Use `{ null: true }` to find issues without an estimate. Without `and` or `or`, all supplied comparisons must match. When supplied, `and` or `or` replaces the direct comparisons; `and` takes precedence if both are present. */
export type EstimateComparator = {
  /** Requires every listed estimate filter to match. Replaces direct comparisons and `or`; put the comparisons you need inside this list. An empty list adds no restriction. */
  and?: Array<NullableNumberComparator> | null | undefined;
  /** Matches the given value. */
  eq?: number | null | undefined;
  /** Matches values greater than the given value. */
  gt?: number | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: number | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<number> | null | undefined;
  /** Matches values less than the given value. */
  lt?: number | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: number | null | undefined;
  /** Excludes the given value. */
  neq?: number | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<number> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
  /** Requires at least one listed estimate filter to match. For example, combine `{ null: true }` and `{ gte: 5 }` to find unestimated issues or estimates of at least 5. Replaces direct comparisons and is ignored when `and` is supplied. An empty list adds no restriction. */
  or?: Array<NullableNumberComparator> | null | undefined;
};

/** Compares resource UUIDs by equality or list membership. All supplied conditions must match. Use `in` to fetch a known set of resources; an empty `in` list matches nothing. Human-readable identifiers are accepted only by the entity-specific ID comparators. */
export type IdComparator = {
  /** Matches the given value. */
  eq?: string | number | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string | number> | null | undefined;
  /** Excludes the given value. */
  neq?: string | number | null | undefined;
  /** Excludes every value in the list. An empty list adds no restriction. */
  nin?: Array<string | number> | null | undefined;
};

/** Filters a related collection of initiatives. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type InitiativeCollectionFilter = {
  /** Not supported. Initiative activity is not stored on the server, so filters that set this field are rejected. */
  activityType?: StringComparator | null | undefined;
  /** Conditions on this initiative’s parent initiatives and their ancestors. For example, some: { id: { eq: ID } } finds descendants of the specified initiative. */
  ancestors?: InitiativeCollectionFilter | null | undefined;
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<InitiativeCollectionFilter> | null | undefined;
  /** Comparator for the initiative canceled at date. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Comparator for the initiative completed at date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the initiative creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Comparator for the initiative's custom identifier. */
  customIdentifier?: NullableStringComparator | null | undefined;
  /** Filters that needs to be matched by all initiatives. */
  every?: InitiativeFilter | null | undefined;
  /** Comparator for the initiative health: onTrack, atRisk, offTrack */
  health?: StringComparator | null | undefined;
  /** The initiative’s health after accounting for the age of its latest update and its reminder schedule. Accepts onTrack, atRisk, offTrack, outdated, or noUpdate. */
  healthWithAge?: StringComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: EntityIdentifierIdComparator | null | undefined;
  /** Conditions on updates published directly to this initiative. Updates on sub-initiatives are not included in this collection. */
  initiativeUpdates?: InitiativeUpdatesCollectionFilter | null | undefined;
  /** Filters that the initiative labels must satisfy. */
  labels?: InitiativeLabelCollectionFilter | null | undefined;
  /** Conditions on the initiative’s own lead team. Use { null: true } to find workspace-level initiatives. */
  leadTeam?: NullableTeamFilter | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the initiative name. */
  name?: StringComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<InitiativeCollectionFilter> | null | undefined;
  /** Filters that the initiative owner must satisfy. */
  owner?: NullableUserFilter | null | undefined;
  /** Comparator for the initiative priority. */
  priority?: NullableNumberComparator | null | undefined;
  /** Conditions on distinct accessible projects linked to this initiative or its sub-initiatives. A project linked through several sub-initiatives is counted once. */
  projects?: ProjectCollectionFilter | null | undefined;
  /** Comparator for the initiative's name and summary. */
  searchableContent?: ContentComparator | null | undefined;
  /** Comparator for the initiative slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Filters that needs to be matched by some initiatives. */
  some?: InitiativeFilter | null | undefined;
  /** Comparator for the initiative started at date. */
  startedAt?: NullableDateComparator | null | undefined;
  /** Comparator for the initiative status: Proposed, Planned, Active, Completed, Canceled */
  status?: StringComparator | null | undefined;
  /** Comparator for the initiative target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Conditions on teams contributing through projects or lead-team associations. When team initiatives are available, this also accounts for sub-initiative projects and lead teams in the initiative hierarchy. Use leadTeam to filter only the initiative’s own lead team. */
  teams?: TeamCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters initiatives by status, health, dates, ownership, labels, hierarchy, or related projects. Supplied conditions must match together; use and and or to combine nested filters. */
export type InitiativeFilter = {
  /** Not supported. Initiative activity is not stored on the server, so filters that set this field are rejected. */
  activityType?: StringComparator | null | undefined;
  /** Conditions on this initiative’s parent initiatives and their ancestors. For example, some: { id: { eq: ID } } finds descendants of the specified initiative. */
  ancestors?: InitiativeCollectionFilter | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<InitiativeFilter> | null | undefined;
  /** Comparator for the initiative canceled at date. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Comparator for the initiative completed at date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the initiative creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Comparator for the initiative's custom identifier. */
  customIdentifier?: NullableStringComparator | null | undefined;
  /** Comparator for the initiative health: onTrack, atRisk, offTrack */
  health?: StringComparator | null | undefined;
  /** The initiative’s health after accounting for the age of its latest update and its reminder schedule. Accepts onTrack, atRisk, offTrack, outdated, or noUpdate. */
  healthWithAge?: StringComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: EntityIdentifierIdComparator | null | undefined;
  /** Conditions on updates published directly to this initiative. Updates on sub-initiatives are not included in this collection. */
  initiativeUpdates?: InitiativeUpdatesCollectionFilter | null | undefined;
  /** Filters that the initiative labels must satisfy. */
  labels?: InitiativeLabelCollectionFilter | null | undefined;
  /** Conditions on the initiative’s own lead team. Use { null: true } to find workspace-level initiatives. */
  leadTeam?: NullableTeamFilter | null | undefined;
  /** Comparator for the initiative name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<InitiativeFilter> | null | undefined;
  /** Filters that the initiative owner must satisfy. */
  owner?: NullableUserFilter | null | undefined;
  /** Comparator for the initiative priority. */
  priority?: NullableNumberComparator | null | undefined;
  /** Conditions on distinct accessible projects linked to this initiative or its sub-initiatives. A project linked through several sub-initiatives is counted once. */
  projects?: ProjectCollectionFilter | null | undefined;
  /** Comparator for the initiative's name and summary. */
  searchableContent?: ContentComparator | null | undefined;
  /** Comparator for the initiative slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Comparator for the initiative started at date. */
  startedAt?: NullableDateComparator | null | undefined;
  /** Comparator for the initiative status: Proposed, Planned, Active, Completed, Canceled */
  status?: StringComparator | null | undefined;
  /** Comparator for the initiative target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Conditions on teams contributing through projects or lead-team associations. When team initiatives are available, this also accounts for sub-initiative projects and lead teams in the initiative hierarchy. Use leadTeam to filter only the initiative’s own lead team. */
  teams?: TeamCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters a related collection of initiative labels. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type InitiativeLabelCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<InitiativeLabelCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the initiative labels creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Filters that needs to be matched by all initiative labels. */
  every?: InitiativeLabelFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for whether the label is a group label. */
  isGroup?: BooleanComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the name. */
  name?: StringComparator | null | undefined;
  /** True matches an unset label list, which is different from an empty list. Use length: { eq: 0 } to find initiatives without labels. */
  null?: boolean | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<InitiativeLabelCollectionFilter> | null | undefined;
  /** Conditions on the label group containing this label. This filters group properties, such as its name, rather than the child label itself. */
  parent?: InitiativeLabelFilter | null | undefined;
  /** Filters that needs to be matched by some initiative labels. */
  some?: InitiativeLabelCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters initiative labels by name, creator, or parent label group. Supplied conditions must match together; use and and or to combine nested filters. */
export type InitiativeLabelFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<InitiativeLabelFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the initiative labels creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for whether the label is a group label. */
  isGroup?: BooleanComparator | null | undefined;
  /** Comparator for the name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<InitiativeLabelFilter> | null | undefined;
  /** Conditions on the label group containing this label. This filters group properties, such as its name, rather than the child label itself. */
  parent?: InitiativeLabelFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters a related collection of initiative updates. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type InitiativeUpdatesCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<InitiativeUpdatesCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all initiative updates. */
  every?: InitiativeUpdatesFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<InitiativeUpdatesCollectionFilter> | null | undefined;
  /** Filters that needs to be matched by some initiative updates. */
  some?: InitiativeUpdatesFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters initiative updates by ID or creation and update timestamps. Supplied conditions must match together; use and and or to combine nested filters. */
export type InitiativeUpdatesFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<InitiativeUpdatesFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<InitiativeUpdatesFilter> | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions on a collection of issues. Use some to require a matching item, every to check the whole collection, or length to check its size. Direct issue fields act as some only when no and, or, some, every, or length clause is supplied. */
export type IssueCollectionFilter = {
  /** Comparator for the issue's accumulatedStateUpdatedAt date. */
  accumulatedStateUpdatedAt?: NullableDateComparator | null | undefined;
  /** Filters that the issue's activities must satisfy. */
  activity?: ActivityCollectionFilter | null | undefined;
  /** Conditions on when the issue joined its current cycle. Changing cycles resets this time; removing the cycle clears it. */
  addedToCycleAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue joined its cycle. before includes the cycle’s first 24 hours; during covers the remaining time before closure, and after covers times at or after closure. */
  addedToCyclePeriod?: CyclePeriodComparator | null | undefined;
  /** Conditions on when the issue joined its current project. Changing projects resets this time; removing the project clears it. Issues added to a project before this time was recorded have none. */
  addedToProjectAt?: NullableDateComparator | null | undefined;
  /** Compares the elapsed time from creation to the start of the query's database transaction. The duration is null for completed or canceled issues. Accepts ISO 8601 durations or milliseconds. */
  ageTime?: NullableDurationComparator | null | undefined;
  /** Collection conditions that must all match. Different some branches can be satisfied by different issues. */
  and?: Array<IssueCollectionFilter> | null | undefined;
  /** Conditions on when the issue was archived. Also set includeArchived on the query; a filter alone does not include records excluded by the query’s archive setting. */
  archivedAt?: NullableDateComparator | null | undefined;
  /** Conditions on the assigned user. For example, null: true finds unassigned issues, while id: { eq: "user-uuid" } selects one assignee. */
  assignee?: NullableUserFilter | null | undefined;
  /** Conditions on the issue’s external links. For example, some with a URL or sourceType condition finds issues with at least one matching attachment. */
  attachments?: AttachmentCollectionFilter | null | undefined;
  /** Conditions on when the issue was automatically archived. Include archived issues in the query to find them; restoring an issue clears this value. */
  autoArchivedAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue was automatically closed after inactivity. The value is cleared when its status changes. */
  autoClosedAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue entered a canceled or duplicate status. The value is cleared when the issue leaves those status types. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Conditions on direct sub-issues. Use some for a matching child, every for all children, or length to count them. This does not search all descendants recursively. */
  children?: IssueCollectionFilter | null | undefined;
  /** Conditions on comments linked directly to the issue, including replies. Inline comments on the issue description are linked through documentContent and are not included by this filter. */
  comments?: CommentCollectionFilter | null | undefined;
  /** Conditions on the recorded completion time. Use null: false to require a completion time, or a date range to find issues completed during that period. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the issues creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Conditions on the number of distinct customers with active requests linked to the issue. Requests without a customer record each count separately. Supply one comparison; to apply a range, put separate customerCount conditions in and. */
  customerCount?: NumberComparator | null | undefined;
  /** Conditions on the number of distinct customers with active, important requests linked to the issue. Important requests without a customer record each count separately. Supply one comparison; to apply a range, put separate customerImportantCount conditions in and. */
  customerImportantCount?: NumberComparator | null | undefined;
  /** Conditions on the assigned cycle. Use null: true for issues without a cycle or whose team has cycles disabled. Use null: false to require an assigned cycle on a team with cycles enabled. Other cycle comparisons do not require cycles to be enabled. */
  cycle?: NullableCycleFilter | null | undefined;
  /** Compares the elapsed time from work starting to completion. The duration is null if either timestamp is missing. Accepts ISO 8601 durations or milliseconds. */
  cycleTime?: NullableDurationComparator | null | undefined;
  /** Filters that the issue's delegated agent must satisfy. */
  delegate?: NullableUserFilter | null | undefined;
  /** Conditions on the issue’s stored description text. Use null to find issues without a stored description, or text comparisons to match its contents. */
  description?: NullableStringComparator | null | undefined;
  /** Conditions on the due date, without a time of day. Use null: true for issues without a due date. */
  dueDate?: NullableTimelessDateComparator | null | undefined;
  /** Conditions on the stored numeric estimate in the team’s scale. Use null to find unestimated issues; zero is a separate, explicit estimate. */
  estimate?: EstimateComparator | null | undefined;
  /** Requires at least one related issue and requires every related issue to match these conditions. Use length: { eq: 0 } to find an empty collection. */
  every?: IssueFilter | null | undefined;
  /** Comparator for filtering issues bucketed as having active agent sessions, no closed agent pull requests, and no merged agent pull requests. */
  hasActiveAgentSessions?: RelationExistsComparator | null | undefined;
  /** Whether another issue blocks this issue, with both issues still open. A link with a closed issue counts under hasRelatedRelations instead. */
  hasBlockedByRelations?: RelationExistsComparator | null | undefined;
  /** Whether this issue blocks another issue, with both issues still open. A link with a closed issue counts under hasRelatedRelations instead. */
  hasBlockingRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having all agent sessions dismissed or closed, and no merged agent pull requests. */
  hasDismissedAgentSessions?: RelationExistsComparator | null | undefined;
  /** Whether other issues have been marked as duplicates of this issue. This checks incoming duplicate links, not whether this issue is itself a duplicate. */
  hasDuplicateRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having an errored agent session, no active sessions, and no merged agent pull requests. */
  hasErroredAgentSessions?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have agent-session-linked pull requests that were merged. */
  hasMergedAgentPullRequests?: RelationExistsComparator | null | undefined;
  /** Whether the issue has a related link in either direction. Blocking links also count as related when either issue is closed; open blocking relationships are covered by hasBlockingRelations and hasBlockedByRelations. */
  hasRelatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have been shared with users outside of the team. */
  hasSharedUsers?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested assignees. */
  hasSuggestedAssignees?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested labels. */
  hasSuggestedLabels?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested projects. */
  hasSuggestedProjects?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested related issues. */
  hasSuggestedRelatedIssues?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested similar issues. */
  hasSuggestedSimilarIssues?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested teams. */
  hasSuggestedTeams?: RelationExistsComparator | null | undefined;
  /** Matches the issue UUID or human-readable identifier, such as ENG-123. Use number with a team filter when matching only the numeric portion. */
  id?: IssueIdComparator | null | undefined;
  /** Conditions on assigned labels. Use some for at least one matching label, every to constrain all labels, or length: { eq: 0 } for unlabeled issues. Separate some conditions in and can require different labels on the same issue. */
  labels?: IssueLabelCollectionFilter | null | undefined;
  /** Filters that the last applied template must satisfy. */
  lastAppliedTemplate?: NullableTemplateFilter | null | undefined;
  /** Compares the elapsed time from creation to completion. The duration is null for issues without a completion time. Accepts ISO 8601 durations or milliseconds. */
  leadTime?: NullableDurationComparator | null | undefined;
  /** Conditions on the total number of related issues, independent of some or every. Use eq: 0 to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Conditions on customer requests linked to the issue. Use some to require a matching request or length to count linked requests. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Matches the issue number within its team. Numbers are not unique across teams, so combine this with team when looking for a specific issue. */
  number?: NumberComparator | null | undefined;
  /** Alternative collection conditions; at least one must match. Other collection clauses at this level still apply. An empty list adds no condition. */
  or?: Array<IssueCollectionFilter> | null | undefined;
  /** Conditions on the immediate parent issue. Use null: true to find top-level issues, or an ID condition to find direct sub-issues of one parent. */
  parent?: NullableIssueFilter | null | undefined;
  /** Conditions on the numeric priority: 0 = No priority, 1 = Urgent, 2 = High, 3 = Medium, 4 = Low. Lower nonzero values mean higher priority. */
  priority?: NullableNumberComparator | null | undefined;
  /** Conditions on the assigned project. Use null: true for issues without a project; otherwise the project must match the supplied conditions. */
  project?: NullableProjectFilter | null | undefined;
  /** Filters that the issues project milestone must satisfy. */
  projectMilestone?: NullableProjectMilestoneFilter | null | undefined;
  /** Conditions on emoji reactions added directly to the issue. Reactions on its comments are filtered through comments.reactions. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** [ALPHA] Filters that the recurring issue template must satisfy. */
  recurringIssueTemplate?: NullableTemplateFilter | null | undefined;
  /** Conditions on releases linked to the issue. An issue can belong to several releases; use some to require a matching release or length to count them. */
  releases?: ReleaseCollectionFilter | null | undefined;
  /** Comparator for the issues content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Filters that users the issue has been shared with must satisfy. */
  sharedWith?: UserCollectionFilter | null | undefined;
  /** Conditions on the SLA deadline. A deadline before now does not by itself mean the SLA was missed; use slaStatus to distinguish unfinished breaches from completed outcomes. */
  slaBreachesAt?: NullableDateComparator | null | undefined;
  /** Conditions on the current SLA risk or outcome. Use null: true for issues without an SLA status, including canceled issues and issues without an SLA. */
  slaStatus?: SlaStatusComparator | null | undefined;
  /** Filters that the issues snoozer must satisfy. */
  snoozedBy?: NullableUserFilter | null | undefined;
  /** Conditions on when the issue’s triage snooze ends. Use null: true for issues without a recorded snooze time. */
  snoozedUntilAt?: NullableDateComparator | null | undefined;
  /** Requires at least one related issue to match these conditions. An empty collection does not match. */
  some?: IssueFilter | null | undefined;
  /** Filters that the source must satisfy. */
  sourceMetadata?: SourceMetadataComparator | null | undefined;
  /** Conditions on when work started. Use null: true for issues with no recorded start time; moving back to triage, backlog, or an unstarted status clears it. */
  startedAt?: NullableDateComparator | null | undefined;
  /** Conditions on the issue’s current status. Filter by type, such as started or completed, to match the same workflow category across teams with different status names and IDs. */
  state?: WorkflowStateFilter | null | undefined;
  /** Filters that issue subscribers must satisfy. */
  subscribers?: UserCollectionFilter | null | undefined;
  /** Filters that the issue's suggestions must satisfy. */
  suggestions?: IssueSuggestionCollectionFilter | null | undefined;
  /** Filters that the issues team must satisfy. */
  team?: TeamFilter | null | undefined;
  /** Conditions on the issue title. This does not search descriptions or comments. */
  title?: StringComparator | null | undefined;
  /** Compares the elapsed time from entering triage to leaving triage. The duration is null if either timestamp is missing. Accepts ISO 8601 durations or milliseconds. */
  triageTime?: NullableDurationComparator | null | undefined;
  /** Conditions on when the issue last left triage. The value is unset before triage is completed and after re-entering triage. */
  triagedAt?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** The details for a new issue. Choose a team and provide a title, or use templateId to take the title and other defaults from a template. A template can also create sub-issues; supplied field values override its defaults, while supplied labels are combined with the template’s labels. */
export type IssueCreateInput = {
  /** The UUID of the user responsible for the issue. Omit it to use the template’s assignee, if any, or pass null to leave that default unset. Team triage rules can still assign an unassigned issue. */
  assigneeId?: string | null | undefined;
  /** Completion time for an imported issue. Requires createdAt and a completed status; must be in the past and not before createdAt. */
  completedAt?: string | null | undefined;
  /** Display name credited with creating the issue. Available only to OAuth applications using actor=app. */
  createAsUser?: string | null | undefined;
  /** Creation time for imported issues. Must be in the past. Defaults to the current time. */
  createdAt?: string | null | undefined;
  /** The UUID of a cycle in the issue’s team. When a cycle is supplied without a status, the issue starts in the team’s default unstarted status. Team cycle settings can also assign a cycle automatically when you leave this unset. */
  cycleId?: string | null | undefined;
  /** The UUID of an agent user to delegate work to. Delegation can start an agent session on the issue and requires permission to invoke that agent. */
  delegateId?: string | null | undefined;
  /** The issue’s description in Markdown. Use it for the context, requirements, and links that do not belong in the title. When creating from a template, a supplied description replaces the template’s description. */
  description?: string | null | undefined;
  /** Avatar URL for createAsUser. Requires createAsUser and an OAuth application using actor=app. */
  displayIconUrl?: string | null | undefined;
  /** Due date in YYYY-MM-DD format, without a time or time zone. */
  dueDate?: string | null | undefined;
  /** The numeric estimate, from 0 to 64. Linear maps it to the nearest value in the team’s configured scale; use numeric values even for T-shirt sizes. Zero is accepted only when the team allows it. Omit to use the template’s estimate, if any, or pass null for no estimate. */
  estimate?: number | null | undefined;
  /** The identifier in UUID v4 format. If none is provided, the backend will generate one. */
  id?: string | null | undefined;
  /** The UUIDs of labels to apply. Labels must be available to the issue’s team, and a single-select group can contribute at most one label. When using a template, these labels are combined with its labels, with your choice taking precedence within a single-select group. */
  labelIds?: Array<string> | null | undefined;
  /** UUID of the template to record as last applied. Use templateId to apply its values. */
  lastAppliedTemplateId?: string | null | undefined;
  /** The UUID or identifier of an existing parent issue, such as ENG-123. Setting this makes the new issue a sub-issue; the parent can belong to another team if you can access it. */
  parentId?: string | null | undefined;
  /** Keep the supplied sortOrder instead of placing the issue first in its status. Defaults to false. */
  preserveSortOrderOnCreate?: boolean | null | undefined;
  /** The priority of the issue. 0 = No priority, 1 = Urgent, 2 = High, 3 = Medium, 4 = Low. */
  priority?: number | null | undefined;
  /** Position among issues with the same priority. Lower values appear first. */
  prioritySortOrder?: number | null | undefined;
  /** UUID or identifier of the project, such as P-LIN-123. The project must include the issue’s team. If omitted for a sub-issue, the parent’s project is used when it includes that team; null leaves the issue without a project. */
  projectId?: string | null | undefined;
  /** The UUID of a milestone in the project supplied in projectId. A milestone cannot be assigned without its project. */
  projectMilestoneId?: string | null | undefined;
  /** The UUID of a comment whose issue should be linked to the new issue. If the comment belongs to an issue, Linear creates a related-issue relation between that issue and the new one. */
  referenceCommentId?: string | null | undefined;
  /** The UUIDs of releases to associate with the new issue. Requires release management to be available in the workspace; the releases must exist and be accessible to you. */
  releaseIds?: Array<string> | null | undefined;
  /** The time at which the issue will breach its SLA. Requires SLA access on the workspace, an open issue status, and a time after slaStartedAt (or the current time if slaStartedAt is omitted). Setting an SLA clears dueDate. */
  slaBreachesAt?: string | null | undefined;
  /** The time at which the issue’s SLA started. Requires slaBreachesAt to be set on the same request, cannot be in the future, and must be before slaBreachesAt. Defaults to the current time when slaBreachesAt is provided without slaStartedAt. */
  slaStartedAt?: string | null | undefined;
  /** The SLA day count type for the issue. Whether SLA should be business days only or calendar days (default). */
  slaType?: SlaDayCountType | null | undefined;
  /** Position in manually sorted lists. Lower values appear first. Set preserveSortOrderOnCreate to keep this position. */
  sortOrder?: number | null | undefined;
  /** The UUID of the comment from which this issue was created. Records the source comment on the issue; use referenceCommentId to also link to the comment’s issue. */
  sourceCommentId?: string | null | undefined;
  /** UUID of a status in the issue’s team. Defaults to the team’s initial status, or an unstarted status when cycleId is set. */
  stateId?: string | null | undefined;
  /** The position among the parent’s direct sub-issues, with lower values first. Requires parentId. If omitted, the new sub-issue is placed last; conflicting positions are adjusted. */
  subIssueSortOrder?: number | null | undefined;
  /** The UUIDs of users to subscribe to issue updates. Linear may also subscribe people involved in the issue, such as its assignee and users mentioned in the description. */
  subscriberIds?: Array<string> | null | undefined;
  /** UUID of the team that will own the issue. */
  teamId: string;
  /** The UUID of an issue template to use. Linear applies its defaults and creates any sub-issues it defines, returning the root issue. Supplied values override the template’s defaults; labelIds are combined with its labels. */
  templateId?: string | null | undefined;
  /** The title shown in issue lists and at the top of the issue. Required unless templateId is provided; when supplied with a template, it replaces the template’s title. */
  title?: string | null | undefined;
  /** Whether to apply the team’s default template. Linear selects the member or non-member default based on your team membership; if no matching default is set, creation proceeds without a template. Cannot be combined with templateId. */
  useDefaultTemplate?: boolean | null | undefined;
};

/** Conditions used to select issues. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type IssueFilter = {
  /** Comparator for the issue's accumulatedStateUpdatedAt date. */
  accumulatedStateUpdatedAt?: NullableDateComparator | null | undefined;
  /** Filters that the issue's activities must satisfy. */
  activity?: ActivityCollectionFilter | null | undefined;
  /** Conditions on when the issue joined its current cycle. Changing cycles resets this time; removing the cycle clears it. */
  addedToCycleAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue joined its cycle. before includes the cycle’s first 24 hours; during covers the remaining time before closure, and after covers times at or after closure. */
  addedToCyclePeriod?: CyclePeriodComparator | null | undefined;
  /** Conditions on when the issue joined its current project. Changing projects resets this time; removing the project clears it. Issues added to a project before this time was recorded have none. */
  addedToProjectAt?: NullableDateComparator | null | undefined;
  /** Compares the elapsed time from creation to the start of the query's database transaction. The duration is null for completed or canceled issues. Accepts ISO 8601 durations or milliseconds. */
  ageTime?: NullableDurationComparator | null | undefined;
  /** Conditions that the issue must all match. These are combined with the other fields in this filter. */
  and?: Array<IssueFilter> | null | undefined;
  /** Conditions on when the issue was archived. Also set includeArchived on the query; a filter alone does not include records excluded by the query’s archive setting. */
  archivedAt?: NullableDateComparator | null | undefined;
  /** Conditions on the assigned user. For example, null: true finds unassigned issues, while id: { eq: "user-uuid" } selects one assignee. */
  assignee?: NullableUserFilter | null | undefined;
  /** Conditions on the issue’s external links. For example, some with a URL or sourceType condition finds issues with at least one matching attachment. */
  attachments?: AttachmentCollectionFilter | null | undefined;
  /** Conditions on when the issue was automatically archived. Include archived issues in the query to find them; restoring an issue clears this value. */
  autoArchivedAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue was automatically closed after inactivity. The value is cleared when its status changes. */
  autoClosedAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue entered a canceled or duplicate status. The value is cleared when the issue leaves those status types. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Conditions on direct sub-issues. Use some for a matching child, every for all children, or length to count them. This does not search all descendants recursively. */
  children?: IssueCollectionFilter | null | undefined;
  /** Conditions on comments linked directly to the issue, including replies. Inline comments on the issue description are linked through documentContent and are not included by this filter. */
  comments?: CommentCollectionFilter | null | undefined;
  /** Conditions on the recorded completion time. Use null: false to require a completion time, or a date range to find issues completed during that period. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the issues creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Conditions on the number of distinct customers with active requests linked to the issue. Requests without a customer record each count separately. Supply one comparison; to apply a range, put separate customerCount conditions in and. */
  customerCount?: NumberComparator | null | undefined;
  /** Conditions on the number of distinct customers with active, important requests linked to the issue. Important requests without a customer record each count separately. Supply one comparison; to apply a range, put separate customerImportantCount conditions in and. */
  customerImportantCount?: NumberComparator | null | undefined;
  /** Conditions on the assigned cycle. Use null: true for issues without a cycle or whose team has cycles disabled. Use null: false to require an assigned cycle on a team with cycles enabled. Other cycle comparisons do not require cycles to be enabled. */
  cycle?: NullableCycleFilter | null | undefined;
  /** Compares the elapsed time from work starting to completion. The duration is null if either timestamp is missing. Accepts ISO 8601 durations or milliseconds. */
  cycleTime?: NullableDurationComparator | null | undefined;
  /** Filters that the issue's delegated agent must satisfy. */
  delegate?: NullableUserFilter | null | undefined;
  /** Conditions on the issue’s stored description text. Use null to find issues without a stored description, or text comparisons to match its contents. */
  description?: NullableStringComparator | null | undefined;
  /** Conditions on the due date, without a time of day. Use null: true for issues without a due date. */
  dueDate?: NullableTimelessDateComparator | null | undefined;
  /** Conditions on the stored numeric estimate in the team’s scale. Use null to find unestimated issues; zero is a separate, explicit estimate. */
  estimate?: EstimateComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having active agent sessions, no closed agent pull requests, and no merged agent pull requests. */
  hasActiveAgentSessions?: RelationExistsComparator | null | undefined;
  /** Whether another issue blocks this issue, with both issues still open. A link with a closed issue counts under hasRelatedRelations instead. */
  hasBlockedByRelations?: RelationExistsComparator | null | undefined;
  /** Whether this issue blocks another issue, with both issues still open. A link with a closed issue counts under hasRelatedRelations instead. */
  hasBlockingRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having all agent sessions dismissed or closed, and no merged agent pull requests. */
  hasDismissedAgentSessions?: RelationExistsComparator | null | undefined;
  /** Whether other issues have been marked as duplicates of this issue. This checks incoming duplicate links, not whether this issue is itself a duplicate. */
  hasDuplicateRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having an errored agent session, no active sessions, and no merged agent pull requests. */
  hasErroredAgentSessions?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have agent-session-linked pull requests that were merged. */
  hasMergedAgentPullRequests?: RelationExistsComparator | null | undefined;
  /** Whether the issue has a related link in either direction. Blocking links also count as related when either issue is closed; open blocking relationships are covered by hasBlockingRelations and hasBlockedByRelations. */
  hasRelatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have been shared with users outside of the team. */
  hasSharedUsers?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested assignees. */
  hasSuggestedAssignees?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested labels. */
  hasSuggestedLabels?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested projects. */
  hasSuggestedProjects?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested related issues. */
  hasSuggestedRelatedIssues?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested similar issues. */
  hasSuggestedSimilarIssues?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested teams. */
  hasSuggestedTeams?: RelationExistsComparator | null | undefined;
  /** Matches the issue UUID or human-readable identifier, such as ENG-123. Use number with a team filter when matching only the numeric portion. */
  id?: IssueIdComparator | null | undefined;
  /** Conditions on assigned labels. Use some for at least one matching label, every to constrain all labels, or length: { eq: 0 } for unlabeled issues. Separate some conditions in and can require different labels on the same issue. */
  labels?: IssueLabelCollectionFilter | null | undefined;
  /** Filters that the last applied template must satisfy. */
  lastAppliedTemplate?: NullableTemplateFilter | null | undefined;
  /** Compares the elapsed time from creation to completion. The duration is null for issues without a completion time. Accepts ISO 8601 durations or milliseconds. */
  leadTime?: NullableDurationComparator | null | undefined;
  /** Conditions on customer requests linked to the issue. Use some to require a matching request or length to count linked requests. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Matches the issue number within its team. Numbers are not unique across teams, so combine this with team when looking for a specific issue. */
  number?: NumberComparator | null | undefined;
  /** Alternative conditions; the issue must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<IssueFilter> | null | undefined;
  /** Conditions on the immediate parent issue. Use null: true to find top-level issues, or an ID condition to find direct sub-issues of one parent. */
  parent?: NullableIssueFilter | null | undefined;
  /** Conditions on the numeric priority: 0 = No priority, 1 = Urgent, 2 = High, 3 = Medium, 4 = Low. Lower nonzero values mean higher priority. */
  priority?: NullableNumberComparator | null | undefined;
  /** Conditions on the assigned project. Use null: true for issues without a project; otherwise the project must match the supplied conditions. */
  project?: NullableProjectFilter | null | undefined;
  /** Filters that the issues project milestone must satisfy. */
  projectMilestone?: NullableProjectMilestoneFilter | null | undefined;
  /** Conditions on emoji reactions added directly to the issue. Reactions on its comments are filtered through comments.reactions. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** [ALPHA] Filters that the recurring issue template must satisfy. */
  recurringIssueTemplate?: NullableTemplateFilter | null | undefined;
  /** Conditions on releases linked to the issue. An issue can belong to several releases; use some to require a matching release or length to count them. */
  releases?: ReleaseCollectionFilter | null | undefined;
  /** Comparator for the issues content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Filters that users the issue has been shared with must satisfy. */
  sharedWith?: UserCollectionFilter | null | undefined;
  /** Conditions on the SLA deadline. A deadline before now does not by itself mean the SLA was missed; use slaStatus to distinguish unfinished breaches from completed outcomes. */
  slaBreachesAt?: NullableDateComparator | null | undefined;
  /** Conditions on the current SLA risk or outcome. Use null: true for issues without an SLA status, including canceled issues and issues without an SLA. */
  slaStatus?: SlaStatusComparator | null | undefined;
  /** Filters that the issues snoozer must satisfy. */
  snoozedBy?: NullableUserFilter | null | undefined;
  /** Conditions on when the issue’s triage snooze ends. Use null: true for issues without a recorded snooze time. */
  snoozedUntilAt?: NullableDateComparator | null | undefined;
  /** Filters that the source must satisfy. */
  sourceMetadata?: SourceMetadataComparator | null | undefined;
  /** Conditions on when work started. Use null: true for issues with no recorded start time; moving back to triage, backlog, or an unstarted status clears it. */
  startedAt?: NullableDateComparator | null | undefined;
  /** Conditions on the issue’s current status. Filter by type, such as started or completed, to match the same workflow category across teams with different status names and IDs. */
  state?: WorkflowStateFilter | null | undefined;
  /** Filters that issue subscribers must satisfy. */
  subscribers?: UserCollectionFilter | null | undefined;
  /** Filters that the issue's suggestions must satisfy. */
  suggestions?: IssueSuggestionCollectionFilter | null | undefined;
  /** Filters that the issues team must satisfy. */
  team?: TeamFilter | null | undefined;
  /** Conditions on the issue title. This does not search descriptions or comments. */
  title?: StringComparator | null | undefined;
  /** Compares the elapsed time from entering triage to leaving triage. The duration is null if either timestamp is missing. Accepts ISO 8601 durations or milliseconds. */
  triageTime?: NullableDurationComparator | null | undefined;
  /** Conditions on when the issue last left triage. The value is unset before triage is completed and after re-entering triage. */
  triagedAt?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares issue UUIDs or full identifiers such as `ENG-123` in the current workspace. Use the complete team prefix and number, not the number alone. Unresolved identifiers match nothing in `eq` or `in` and are ignored in `neq` or `nin`. All supplied conditions must match. */
export type IssueIdComparator = {
  /** Matches the given value. */
  eq?: string | number | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string | number> | null | undefined;
  /** Excludes the given value. */
  neq?: string | number | null | undefined;
  /** Excludes every value in the list. An empty list adds no restriction. */
  nin?: Array<string | number> | null | undefined;
};

/** Conditions on a collection of labels. Use some to require a matching item, every to check the whole collection, or length to check its size. Direct label fields act as some only when no and, or, some, every, or length clause is supplied. */
export type IssueLabelCollectionFilter = {
  /** Collection conditions that must all match. Different some branches can be satisfied by different labels. */
  and?: Array<IssueLabelCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the user who created the label. Use null: true for labels without a recorded creator. */
  creator?: NullableUserFilter | null | undefined;
  /** Requires all assigned labels to match these conditions. A filter made only of exclusions, such as id.nin, also matches an empty label list; a positive condition normally requires labels. Use length to make any nonempty requirement explicit. */
  every?: IssueLabelFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Whether the label is a group rather than an assignable child or standalone label. Group records organize their child labels and define the selection mode. */
  isGroup?: BooleanComparator | null | undefined;
  /** Conditions on the total number of related labels, independent of some or every. Use eq: 0 to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Conditions on the label or label-group name. */
  name?: StringComparator | null | undefined;
  /** Tests whether the stored label-ID list is null. An empty list is not null; use length: { eq: 0 } to find issues without labels. */
  null?: boolean | null | undefined;
  /** Alternative collection conditions; at least one must match. Other collection clauses at this level still apply. An empty list adds no condition. */
  or?: Array<IssueLabelCollectionFilter> | null | undefined;
  /** Conditions on the label group that contains this label. For example, parent: { id: { eq: "group-uuid" } } selects the group’s child labels. */
  parent?: IssueLabelFilter | null | undefined;
  /** Matches at least one assigned label against these conditions. A filter made only of exclusions, such as id.nin, also matches an empty label list. Add length: { gt: 0 } when a label must be present. */
  some?: IssueLabelFilter | null | undefined;
  /** Conditions on the team that owns the label. Use null: true for workspace labels, or a team ID to find labels scoped to that team. */
  team?: NullableTeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions used to select labels. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type IssueLabelFilter = {
  /** Conditions that the label must all match. These are combined with the other fields in this filter. */
  and?: Array<IssueLabelFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the user who created the label. Use null: true for labels without a recorded creator. */
  creator?: NullableUserFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Whether the label is a group rather than an assignable child or standalone label. Group records organize their child labels and define the selection mode. */
  isGroup?: BooleanComparator | null | undefined;
  /** Conditions on the label or label-group name. */
  name?: StringComparator | null | undefined;
  /** Alternative conditions; the label must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<IssueLabelFilter> | null | undefined;
  /** Conditions on the label group that contains this label. For example, parent: { id: { eq: "group-uuid" } } selects the group’s child labels. */
  parent?: IssueLabelFilter | null | undefined;
  /** Conditions on the team that owns the label. Use null: true for workspace labels, or a team ID to find labels scoped to that team. */
  team?: NullableTeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** The relationship to establish between two distinct issues. Both ends accept issue UUIDs or human-readable identifiers. Creating a relation replaces a conflicting relation between the pair; an identical relation is reused. A duplicate relation also merges the source issue into the target. */
export type IssueRelationCreateInput = {
  /** The identifier in UUID v4 format. If none is provided, the backend will generate one. */
  id?: string | null | undefined;
  /** UUID or identifier of the source issue, such as ENG-123. For duplicate, this is the duplicate issue. */
  issueId: string;
  /** UUID or identifier of the target issue. Must differ from issueId. For duplicate, this is the original issue. */
  relatedIssueId: string;
  /** How issueId relates to relatedIssueId: blocks, duplicate, related, or the deprecated similar. */
  type: IssueRelationType;
};

/** The type of the issue relation. */
export type IssueRelationType =
  | 'blocks'
  | 'duplicate'
  | 'related'
  | 'similar';

/** IssueSuggestion collection filtering options. */
export type IssueSuggestionCollectionFilter = {
  /** Compound filters, all of which need to be matched by the suggestion. */
  and?: Array<IssueSuggestionCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all suggestions. */
  every?: IssueSuggestionFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the collection length. */
  length?: NumberComparator | null | undefined;
  /** Compound filters, one of which need to be matched by the suggestion. */
  or?: Array<IssueSuggestionCollectionFilter> | null | undefined;
  /** Filters that needs to be matched by some suggestions. */
  some?: IssueSuggestionFilter | null | undefined;
  /** Comparator for the suggestion state. */
  state?: StringComparator | null | undefined;
  /** Filters that the suggested label must satisfy. */
  suggestedLabel?: IssueLabelFilter | null | undefined;
  /** Filters that the suggested project must satisfy. */
  suggestedProject?: NullableProjectFilter | null | undefined;
  /** Filters that the suggested team must satisfy. */
  suggestedTeam?: NullableTeamFilter | null | undefined;
  /** Filters that the suggested user must satisfy. */
  suggestedUser?: NullableUserFilter | null | undefined;
  /** Comparator for the suggestion type. */
  type?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** IssueSuggestion filtering options. */
export type IssueSuggestionFilter = {
  /** Compound filters, all of which need to be matched by the suggestion. */
  and?: Array<IssueSuggestionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Compound filters, one of which need to be matched by the suggestion. */
  or?: Array<IssueSuggestionFilter> | null | undefined;
  /** Comparator for the suggestion state. */
  state?: StringComparator | null | undefined;
  /** Filters that the suggested label must satisfy. */
  suggestedLabel?: IssueLabelFilter | null | undefined;
  /** Filters that the suggested project must satisfy. */
  suggestedProject?: NullableProjectFilter | null | undefined;
  /** Filters that the suggested team must satisfy. */
  suggestedTeam?: NullableTeamFilter | null | undefined;
  /** Filters that the suggested user must satisfy. */
  suggestedUser?: NullableUserFilter | null | undefined;
  /** Comparator for the suggestion type. */
  type?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** The changes to make to an existing issue. Omit a field to keep its current value; each nullable field describes how to clear it. Lists such as labelIds and subscriberIds replace existing assignments, while addedLabelIds and removedLabelIds change only the specified labels. */
export type IssueUpdateInput = {
  /** Label UUIDs to add without replacing the full list. Cannot be combined with labelIds. */
  addedLabelIds?: Array<string> | null | undefined;
  /** Release UUIDs to add without replacing the full list. Cannot be combined with releaseIds. */
  addedReleaseIds?: Array<string> | null | undefined;
  /** UUID of the new assignee. Null unassigns the issue. */
  assigneeId?: string | null | undefined;
  /** Record that this status change was caused by closing the parent issue. Requires stateId. */
  autoClosedByParentClosing?: boolean | null | undefined;
  /** UUID of a cycle in the issue’s team. Null removes the cycle, subject to the team’s automatic cycle assignment settings. */
  cycleId?: string | null | undefined;
  /** The UUID of the agent to delegate work to. Changing the delegate can start an agent session; pass null to remove the delegate, or omit this field to keep the current one. */
  delegateId?: string | null | undefined;
  /** The replacement issue description in Markdown. Send an empty string to clear it, or omit this field to keep the current description. Null also leaves it unchanged. This replaces the full description rather than appending to it. */
  description?: string | null | undefined;
  /** Due date in YYYY-MM-DD format, without a time or time zone. Null clears it. */
  dueDate?: string | null | undefined;
  /** The numeric estimate, from 0 to 64, mapped to the nearest value in the team’s configured scale. Zero is accepted only when the team allows it. Pass null to clear the estimate, or omit it to keep the current value. */
  estimate?: number | null | undefined;
  /** Whether people with shared access to the parent also receive access to this issue. Setting true requires a parent issue. Omit this field to keep the current setting. */
  inheritsSharedAccess?: boolean | null | undefined;
  /** Replacement list of label UUIDs. An empty list removes all labels. Cannot be combined with addedLabelIds or removedLabelIds. */
  labelIds?: Array<string> | null | undefined;
  /** UUID of the template to record as last applied. Does not apply template values. Pass null to clear the recorded template, or omit to keep it. */
  lastAppliedTemplateId?: string | null | undefined;
  /** The UUID or identifier of the new parent issue, such as ENG-123. Pass null to make this a top-level issue, or omit it to keep the current parent. An issue cannot be its own ancestor. */
  parentId?: string | null | undefined;
  /** The priority of the issue. 0 = No priority, 1 = Urgent, 2 = High, 3 = Medium, 4 = Low. */
  priority?: number | null | undefined;
  /** Position among issues with the same priority. Lower values appear first. */
  prioritySortOrder?: number | null | undefined;
  /** UUID or identifier of a project that includes the issue’s team. Null removes the project and milestone. */
  projectId?: string | null | undefined;
  /** UUID of a milestone in the issue’s project. Null removes the milestone. */
  projectMilestoneId?: string | null | undefined;
  /** Replacement list of release UUIDs. An empty list removes all release links. Cannot be combined with addedReleaseIds or removedReleaseIds. */
  releaseIds?: Array<string> | null | undefined;
  /** Label UUIDs to remove without replacing the full list. Cannot be combined with labelIds. */
  removedLabelIds?: Array<string> | null | undefined;
  /** Release UUIDs to remove without replacing the full list. Cannot be combined with releaseIds. */
  removedReleaseIds?: Array<string> | null | undefined;
  /** The time at which the issue will breach its SLA. Pass null to remove the SLA (also clears slaStartedAt and risk thresholds, even on closed issues). Setting a non-null time requires SLA access on the workspace, an open issue status, and a time after the SLA start time. Setting an SLA clears dueDate. */
  slaBreachesAt?: string | null | undefined;
  /** The time at which the issue’s SLA started. Requires the issue to have an SLA (either already set or provided via slaBreachesAt in the same update), cannot be in the future, and must be before the SLA breach time. Omit when changing slaBreachesAt to reset the start time to the current time, or pass null together with slaBreachesAt: null to clear the SLA. */
  slaStartedAt?: string | null | undefined;
  /** How to count time for the issue’s SLA: all for calendar days, or onlyBusinessDays for the team’s working days. Omit it to keep the current setting. Changing it recalculates the risk thresholds for an existing SLA. */
  slaType?: SlaDayCountType | null | undefined;
  /** The UUID of the user recorded as snoozing the issue. For API requests, Linear sets this from the acting user when snoozedUntilAt changes; you cannot change it independently. */
  snoozedById?: string | null | undefined;
  /** The time until which to hide the issue from triage. Pass null to clear the snooze. Linear records the acting user as snoozedBy when a snooze is set. */
  snoozedUntilAt?: string | null | undefined;
  /** Position in manually sorted lists. Lower values appear first. */
  sortOrder?: number | null | undefined;
  /** UUID of a status in the issue’s team. A status change updates lifecycle times and may change cycle membership. Moving to the reserved duplicate status requires an existing duplicate relation; use issueRelationCreate to mark an issue as a duplicate. */
  stateId?: string | null | undefined;
  /** Position among the parent’s sub-issues. Lower values appear first. */
  subIssueSortOrder?: number | null | undefined;
  /** The complete replacement list of subscriber UUIDs. An empty list removes the current subscribers; omitting the field keeps them. Assignee, delegate, or mention changes can add subscribers as part of the same update. */
  subscriberIds?: Array<string> | null | undefined;
  /** The UUID of the destination team. Moving an issue gives it a new team identifier and maps team-specific values, such as status and labels, to the destination team. Its UUID and previous identifiers are preserved. */
  teamId?: string | null | undefined;
  /** The replacement issue title. Omit to keep the current title; an empty string or null is not accepted. */
  title?: string | null | undefined;
  /** The trash marker for an already archived issue. Set true to mark it as trashed, or null to remove that marker while keeping it archived. Use issueDelete to trash an active issue and issueUnarchive to restore it to normal issue lists. */
  trashed?: boolean | null | undefined;
};

/** Conditions on an optional comment relation. Use null to test whether the relation is set, or supply comment fields to filter the related record. Combine conditions with `and` or `or`. */
export type NullableCommentFilter = {
  /** Conditions that the comment must all match. These are combined with the other fields in this filter. */
  and?: Array<NullableCommentFilter> | null | undefined;
  /** Conditions on the stored comment body text. This filters the comment itself, not its quoted text or replies. */
  body?: StringComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the rich-text content being discussed, such as a document body or issue description. Use its issue or document filter to choose the enclosing resource. */
  documentContent?: NullableDocumentContentFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Filters that the comment's initiative must satisfy. */
  initiative?: NullableInitiativeFilter | null | undefined;
  /** Conditions on the initiative update being discussed. Use null: false to select comments on initiative updates. */
  initiativeUpdate?: NullableInitiativeUpdateFilter | null | undefined;
  /** Conditions on the issue directly associated with the comment. Use documentContent to filter comments attached to an issue’s description content instead. */
  issue?: NullableIssueFilter | null | undefined;
  /** Conditions on customer requests linked to the comment. Use some to require a matching request or length to count linked requests. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Use true to match an unset comment relation, or false to require it to be set. Omit this field when you only want to test the related record’s properties. */
  null?: boolean | null | undefined;
  /** Alternative conditions; the comment must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<NullableCommentFilter> | null | undefined;
  /** Conditions on the thread’s root comment. Use null: true to return root comments, or null: false to return replies. An ID condition selects replies in one thread. */
  parent?: NullableCommentFilter | null | undefined;
  /** Filters that the comment's project must satisfy. */
  project?: NullableProjectFilter | null | undefined;
  /** Conditions on the project update being discussed. Use null: false to select comments on project updates. */
  projectUpdate?: NullableProjectUpdateFilter | null | undefined;
  /** Conditions on the comment’s emoji reactions. Use some with an emoji condition to find comments that received that reaction, or length to test the total reaction count. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Conditions on the user recorded as the comment’s author. This does not match an app’s separate display attribution. */
  user?: UserFilter | null | undefined;
};

/** Filters an optional relation to customers. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableCustomerFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableCustomerFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the customer's domains. */
  domains?: StringArrayComparator | null | undefined;
  /** Comparator for the customer's external IDs. */
  externalIds?: StringArrayComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the customer name. */
  name?: StringComparator | null | undefined;
  /** Filters that the customer's needs must satisfy. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableCustomerFilter> | null | undefined;
  /** Filters that the customer owner must satisfy. */
  owner?: NullableUserFilter | null | undefined;
  /** Comparator for the customer generated revenue. */
  revenue?: NumberComparator | null | undefined;
  /** Comparator for the customer size. */
  size?: NumberComparator | null | undefined;
  /** Comparator for the customer slack channel ID. */
  slackChannelId?: StringComparator | null | undefined;
  /** Filters that the customer's status must satisfy. */
  status?: CustomerStatusFilter | null | undefined;
  /** Filters that the customer's tier must satisfy. */
  tier?: CustomerTierFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions on an optional cycle relation. Use null to test whether the relation is set, or supply cycle fields to filter the related record. Combine conditions with `and` or `or`. */
export type NullableCycleFilter = {
  /** Conditions that the cycle must all match. These are combined with the other fields in this filter. */
  and?: Array<NullableCycleFilter> | null | undefined;
  /** Conditions on the time the cycle was closed. This is distinct from its scheduled end time. */
  completedAt?: DateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the cycle’s end time, which can change when a cycle is completed early. */
  endsAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the inherited cycle ID. */
  inheritedFromId?: IdComparator | null | undefined;
  /** Whether the current time falls within the cycle’s start and end times. Use team to restrict the result to one team’s schedule. */
  isActive?: BooleanComparator | null | undefined;
  /** Whether the cycle’s start time is in the future. This can match several upcoming cycles; use isNext for only the next one per team. */
  isFuture?: BooleanComparator | null | undefined;
  /** Whether the cycle has completed and its next numbered cycle has not started yet. This identifies the completed cycle during the team’s gap between cycles. */
  isInCooldown?: BooleanComparator | null | undefined;
  /** Whether this is the team’s next upcoming, uncompleted and unarchived cycle. Combine with team to select one team’s next cycle. */
  isNext?: BooleanComparator | null | undefined;
  /** Whether the cycle’s end time has passed. This is independent of whether its completion step has run. */
  isPast?: BooleanComparator | null | undefined;
  /** Whether this is the team’s most recently completed, unarchived cycle. A past end time alone does not make a cycle the previous one. */
  isPrevious?: BooleanComparator | null | undefined;
  /** Filters that the cycles issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** Comparator for the cycle name. */
  name?: StringComparator | null | undefined;
  /** Use true to match an unset cycle relation, or false to require it to be set. Omit this field when you only want to test the related record’s properties. */
  null?: boolean | null | undefined;
  /** Conditions on the positive cycle number within a team. Combine with team when you need a specific cycle, since different teams can have the same number. */
  number?: NumberComparator | null | undefined;
  /** Alternative conditions; the cycle must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<NullableCycleFilter> | null | undefined;
  /** Conditions on the cycle’s scheduled start time. */
  startsAt?: DateComparator | null | undefined;
  /** Filters that the cycles team must satisfy. */
  team?: TeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares optional timestamps at millisecond precision. Accepts ISO 8601 timestamps or durations relative to when the filter runs, such as `-P7D`. Combine `gte` and `lt` for a time window. Use `{ null: true }` for missing timestamps; `nin` also includes missing values, while `neq` and range comparisons do not. */
export type NullableDateComparator = {
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches values greater than the given value. */
  gt?: string | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: string | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Matches values less than the given value. */
  lt?: string | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: string | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
  /** Timezone for calendar dates. Saved views use one timezone for all date filters. */
  timezone?: string | null | undefined;
  /** Matches today's calendar day, or its complement when false. Uses timezone, defaulting to UTC. */
  today?: boolean | null | undefined;
};

/** Conditions on an optional document content relation. Use null to test whether the relation is set, or supply document content fields to filter the related record. Combine conditions with `and` or `or`. */
export type NullableDocumentContentFilter = {
  /** Conditions that the document content must all match. These are combined with the other fields in this filter. */
  and?: Array<NullableDocumentContentFilter> | null | undefined;
  /** Conditions on the stored document text, such as a document body or issue description. This does not search titles or comments. */
  content?: NullableStringComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the document whose body this content stores. */
  document?: DocumentFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the initiative whose description this content stores. */
  initiative?: InitiativeFilter | null | undefined;
  /** Conditions on the issue whose description this content stores. */
  issue?: IssueFilter | null | undefined;
  /** Use true to match an unset document content relation, or false to require it to be set. Omit this field when you only want to test the related record’s properties. */
  null?: boolean | null | undefined;
  /** Alternative conditions; the document content must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<NullableDocumentContentFilter> | null | undefined;
  /** Conditions on the project whose description this content stores. */
  project?: ProjectFilter | null | undefined;
  /** Conditions on the project milestone whose description this content stores. */
  projectMilestone?: ProjectMilestoneFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions on an optional document relation. Use null to test whether the relation is set, or supply document fields to filter the related record. Combine conditions with `and` or `or`. */
export type NullableDocumentFilter = {
  /** Conditions that the document must all match. These are combined with the other fields in this filter. */
  and?: Array<NullableDocumentFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the user who created the document, independent of its current owner. */
  creator?: UserFilter | null | undefined;
  /** Conditions on the cycle that contains the document. */
  cycle?: CycleFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the initiative that contains the document. */
  initiative?: InitiativeFilter | null | undefined;
  /** Conditions on whether the document is at the workspace level. Use `eq: true` for workspace documents and `eq: false` to leave them out. */
  isWorkspaceLevel?: BooleanComparator | null | undefined;
  /** Conditions on the issue that contains the document. This selects attached documents, not the issue’s own description. */
  issue?: IssueFilter | null | undefined;
  /** Use true to match an unset document relation, or false to require it to be set. Omit this field when you only want to test the related record’s properties. */
  null?: boolean | null | undefined;
  /** Alternative conditions; the document must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<NullableDocumentFilter> | null | undefined;
  /** Conditions on the document’s owner. Use null: true for documents without an owner; ownership is separate from the creator and most recent editor. */
  owner?: NullableUserFilter | null | undefined;
  /** Filters that the document's parent document must satisfy. Use `null: true` for documents that are not sub-documents. */
  parentDocument?: NullableDocumentFilter | null | undefined;
  /** Filters that the user owning the personal space of a personal document must satisfy. Use `null: false` for personal documents. */
  personalUser?: NullableUserFilter | null | undefined;
  /** Conditions on the project that contains the document. This selects documents directly associated with a project, not documents attached to that project’s issues. */
  project?: ProjectFilter | null | undefined;
  /** Conditions on the release that contains the document. */
  release?: ReleaseFilter | null | undefined;
  /** Comparator for the document's searchable content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Filters that the users the document is shared with must satisfy, at any role. The owner of a personal document is not one of them. */
  sharedWith?: UserCollectionFilter | null | undefined;
  /** Conditions on the document’s short URL identifier. This differs from its UUID and title. */
  slugId?: StringComparator | null | undefined;
  /** Conditions on the team directly associated with the document. Use null: true when no team is set on the document. */
  team?: NullableTeamFilter | null | undefined;
  /** Conditions on the document title. This does not search the document’s body. */
  title?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares optional elapsed durations using ISO 8601 duration strings or numbers in milliseconds. All supplied conditions must match. Use `{ null: true }` for missing durations; `nin` also includes missing values, while `neq` and range comparisons do not. */
export type NullableDurationComparator = {
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches values greater than the given value. */
  gt?: string | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: string | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Matches values less than the given value. */
  lt?: string | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: string | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Filters an optional relation to initiatives. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableInitiativeFilter = {
  /** Not supported. Initiative activity is not stored on the server, so filters that set this field are rejected. */
  activityType?: StringComparator | null | undefined;
  /** Conditions on this initiative’s parent initiatives and their ancestors. For example, some: { id: { eq: ID } } finds descendants of the specified initiative. */
  ancestors?: InitiativeCollectionFilter | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableInitiativeFilter> | null | undefined;
  /** Comparator for the initiative canceled at date. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Comparator for the initiative completed at date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the initiative creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Comparator for the initiative's custom identifier. */
  customIdentifier?: NullableStringComparator | null | undefined;
  /** Comparator for the initiative health: onTrack, atRisk, offTrack */
  health?: StringComparator | null | undefined;
  /** The initiative’s health after accounting for the age of its latest update and its reminder schedule. Accepts onTrack, atRisk, offTrack, outdated, or noUpdate. */
  healthWithAge?: StringComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: EntityIdentifierIdComparator | null | undefined;
  /** Conditions on updates published directly to this initiative. Updates on sub-initiatives are not included in this collection. */
  initiativeUpdates?: InitiativeUpdatesCollectionFilter | null | undefined;
  /** Filters that the initiative labels must satisfy. */
  labels?: InitiativeLabelCollectionFilter | null | undefined;
  /** Conditions on the initiative’s own lead team. Use { null: true } to find workspace-level initiatives. */
  leadTeam?: NullableTeamFilter | null | undefined;
  /** Comparator for the initiative name. */
  name?: StringComparator | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableInitiativeFilter> | null | undefined;
  /** Filters that the initiative owner must satisfy. */
  owner?: NullableUserFilter | null | undefined;
  /** Comparator for the initiative priority. */
  priority?: NullableNumberComparator | null | undefined;
  /** Conditions on distinct accessible projects linked to this initiative or its sub-initiatives. A project linked through several sub-initiatives is counted once. */
  projects?: ProjectCollectionFilter | null | undefined;
  /** Comparator for the initiative's name and summary. */
  searchableContent?: ContentComparator | null | undefined;
  /** Comparator for the initiative slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Comparator for the initiative started at date. */
  startedAt?: NullableDateComparator | null | undefined;
  /** Comparator for the initiative status: Proposed, Planned, Active, Completed, Canceled */
  status?: StringComparator | null | undefined;
  /** Comparator for the initiative target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Conditions on teams contributing through projects or lead-team associations. When team initiatives are available, this also accounts for sub-initiative projects and lead teams in the initiative hierarchy. Use leadTeam to filter only the initiative’s own lead team. */
  teams?: TeamCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters an optional relation to initiative updates. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableInitiativeUpdateFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableInitiativeUpdateFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Filters that the initiative update initiative must satisfy. */
  initiative?: InitiativeFilter | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableInitiativeUpdateFilter> | null | undefined;
  /** Filters that the initiative updates reactions must satisfy. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Filters that the initiative update creator must satisfy. */
  user?: UserFilter | null | undefined;
};

/** Conditions on an optional issue relation. Use null to test whether the relation is set, or supply issue fields to filter the related record. Combine conditions with `and` or `or`. */
export type NullableIssueFilter = {
  /** Comparator for the issue's accumulatedStateUpdatedAt date. */
  accumulatedStateUpdatedAt?: NullableDateComparator | null | undefined;
  /** Filters that the issue's activities must satisfy. */
  activity?: ActivityCollectionFilter | null | undefined;
  /** Conditions on when the issue joined its current cycle. Changing cycles resets this time; removing the cycle clears it. */
  addedToCycleAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue joined its cycle. before includes the cycle’s first 24 hours; during covers the remaining time before closure, and after covers times at or after closure. */
  addedToCyclePeriod?: CyclePeriodComparator | null | undefined;
  /** Conditions on when the issue joined its current project. Changing projects resets this time; removing the project clears it. Issues added to a project before this time was recorded have none. */
  addedToProjectAt?: NullableDateComparator | null | undefined;
  /** Compares the elapsed time from creation to the start of the query's database transaction. The duration is null for completed or canceled issues. Accepts ISO 8601 durations or milliseconds. */
  ageTime?: NullableDurationComparator | null | undefined;
  /** Conditions that the issue must all match. These are combined with the other fields in this filter. */
  and?: Array<NullableIssueFilter> | null | undefined;
  /** Conditions on when the issue was archived. Also set includeArchived on the query; a filter alone does not include records excluded by the query’s archive setting. */
  archivedAt?: NullableDateComparator | null | undefined;
  /** Conditions on the assigned user. For example, null: true finds unassigned issues, while id: { eq: "user-uuid" } selects one assignee. */
  assignee?: NullableUserFilter | null | undefined;
  /** Conditions on the issue’s external links. For example, some with a URL or sourceType condition finds issues with at least one matching attachment. */
  attachments?: AttachmentCollectionFilter | null | undefined;
  /** Conditions on when the issue was automatically archived. Include archived issues in the query to find them; restoring an issue clears this value. */
  autoArchivedAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue was automatically closed after inactivity. The value is cleared when its status changes. */
  autoClosedAt?: NullableDateComparator | null | undefined;
  /** Conditions on when the issue entered a canceled or duplicate status. The value is cleared when the issue leaves those status types. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Conditions on direct sub-issues. Use some for a matching child, every for all children, or length to count them. This does not search all descendants recursively. */
  children?: IssueCollectionFilter | null | undefined;
  /** Conditions on comments linked directly to the issue, including replies. Inline comments on the issue description are linked through documentContent and are not included by this filter. */
  comments?: CommentCollectionFilter | null | undefined;
  /** Conditions on the recorded completion time. Use null: false to require a completion time, or a date range to find issues completed during that period. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the issues creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Conditions on the number of distinct customers with active requests linked to the issue. Requests without a customer record each count separately. Supply one comparison; to apply a range, put separate customerCount conditions in and. */
  customerCount?: NumberComparator | null | undefined;
  /** Conditions on the number of distinct customers with active, important requests linked to the issue. Important requests without a customer record each count separately. Supply one comparison; to apply a range, put separate customerImportantCount conditions in and. */
  customerImportantCount?: NumberComparator | null | undefined;
  /** Conditions on the assigned cycle. Use null: true for issues without a cycle or whose team has cycles disabled. Use null: false to require an assigned cycle on a team with cycles enabled. Other cycle comparisons do not require cycles to be enabled. */
  cycle?: NullableCycleFilter | null | undefined;
  /** Compares the elapsed time from work starting to completion. The duration is null if either timestamp is missing. Accepts ISO 8601 durations or milliseconds. */
  cycleTime?: NullableDurationComparator | null | undefined;
  /** Filters that the issue's delegated agent must satisfy. */
  delegate?: NullableUserFilter | null | undefined;
  /** Conditions on the issue’s stored description text. Use null to find issues without a stored description, or text comparisons to match its contents. */
  description?: NullableStringComparator | null | undefined;
  /** Conditions on the due date, without a time of day. Use null: true for issues without a due date. */
  dueDate?: NullableTimelessDateComparator | null | undefined;
  /** Conditions on the stored numeric estimate in the team’s scale. Use null to find unestimated issues; zero is a separate, explicit estimate. */
  estimate?: EstimateComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having active agent sessions, no closed agent pull requests, and no merged agent pull requests. */
  hasActiveAgentSessions?: RelationExistsComparator | null | undefined;
  /** Whether another issue blocks this issue, with both issues still open. A link with a closed issue counts under hasRelatedRelations instead. */
  hasBlockedByRelations?: RelationExistsComparator | null | undefined;
  /** Whether this issue blocks another issue, with both issues still open. A link with a closed issue counts under hasRelatedRelations instead. */
  hasBlockingRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having all agent sessions dismissed or closed, and no merged agent pull requests. */
  hasDismissedAgentSessions?: RelationExistsComparator | null | undefined;
  /** Whether other issues have been marked as duplicates of this issue. This checks incoming duplicate links, not whether this issue is itself a duplicate. */
  hasDuplicateRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues bucketed as having an errored agent session, no active sessions, and no merged agent pull requests. */
  hasErroredAgentSessions?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have agent-session-linked pull requests that were merged. */
  hasMergedAgentPullRequests?: RelationExistsComparator | null | undefined;
  /** Whether the issue has a related link in either direction. Blocking links also count as related when either issue is closed; open blocking relationships are covered by hasBlockingRelations and hasBlockedByRelations. */
  hasRelatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have been shared with users outside of the team. */
  hasSharedUsers?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested assignees. */
  hasSuggestedAssignees?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested labels. */
  hasSuggestedLabels?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested projects. */
  hasSuggestedProjects?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested related issues. */
  hasSuggestedRelatedIssues?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested similar issues. */
  hasSuggestedSimilarIssues?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering issues which have suggested teams. */
  hasSuggestedTeams?: RelationExistsComparator | null | undefined;
  /** Matches the issue UUID or human-readable identifier, such as ENG-123. Use number with a team filter when matching only the numeric portion. */
  id?: IssueIdComparator | null | undefined;
  /** Conditions on assigned labels. Use some for at least one matching label, every to constrain all labels, or length: { eq: 0 } for unlabeled issues. Separate some conditions in and can require different labels on the same issue. */
  labels?: IssueLabelCollectionFilter | null | undefined;
  /** Filters that the last applied template must satisfy. */
  lastAppliedTemplate?: NullableTemplateFilter | null | undefined;
  /** Compares the elapsed time from creation to completion. The duration is null for issues without a completion time. Accepts ISO 8601 durations or milliseconds. */
  leadTime?: NullableDurationComparator | null | undefined;
  /** Conditions on customer requests linked to the issue. Use some to require a matching request or length to count linked requests. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Use true to match an unset issue relation, or false to require it to be set. Omit this field when you only want to test the related record’s properties. */
  null?: boolean | null | undefined;
  /** Matches the issue number within its team. Numbers are not unique across teams, so combine this with team when looking for a specific issue. */
  number?: NumberComparator | null | undefined;
  /** Alternative conditions; the issue must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<NullableIssueFilter> | null | undefined;
  /** Conditions on the immediate parent issue. Use null: true to find top-level issues, or an ID condition to find direct sub-issues of one parent. */
  parent?: NullableIssueFilter | null | undefined;
  /** Conditions on the numeric priority: 0 = No priority, 1 = Urgent, 2 = High, 3 = Medium, 4 = Low. Lower nonzero values mean higher priority. */
  priority?: NullableNumberComparator | null | undefined;
  /** Conditions on the assigned project. Use null: true for issues without a project; otherwise the project must match the supplied conditions. */
  project?: NullableProjectFilter | null | undefined;
  /** Filters that the issues project milestone must satisfy. */
  projectMilestone?: NullableProjectMilestoneFilter | null | undefined;
  /** Conditions on emoji reactions added directly to the issue. Reactions on its comments are filtered through comments.reactions. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** [ALPHA] Filters that the recurring issue template must satisfy. */
  recurringIssueTemplate?: NullableTemplateFilter | null | undefined;
  /** Conditions on releases linked to the issue. An issue can belong to several releases; use some to require a matching release or length to count them. */
  releases?: ReleaseCollectionFilter | null | undefined;
  /** Comparator for the issues content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Filters that users the issue has been shared with must satisfy. */
  sharedWith?: UserCollectionFilter | null | undefined;
  /** Conditions on the SLA deadline. A deadline before now does not by itself mean the SLA was missed; use slaStatus to distinguish unfinished breaches from completed outcomes. */
  slaBreachesAt?: NullableDateComparator | null | undefined;
  /** Conditions on the current SLA risk or outcome. Use null: true for issues without an SLA status, including canceled issues and issues without an SLA. */
  slaStatus?: SlaStatusComparator | null | undefined;
  /** Filters that the issues snoozer must satisfy. */
  snoozedBy?: NullableUserFilter | null | undefined;
  /** Conditions on when the issue’s triage snooze ends. Use null: true for issues without a recorded snooze time. */
  snoozedUntilAt?: NullableDateComparator | null | undefined;
  /** Filters that the source must satisfy. */
  sourceMetadata?: SourceMetadataComparator | null | undefined;
  /** Conditions on when work started. Use null: true for issues with no recorded start time; moving back to triage, backlog, or an unstarted status clears it. */
  startedAt?: NullableDateComparator | null | undefined;
  /** Conditions on the issue’s current status. Filter by type, such as started or completed, to match the same workflow category across teams with different status names and IDs. */
  state?: WorkflowStateFilter | null | undefined;
  /** Filters that issue subscribers must satisfy. */
  subscribers?: UserCollectionFilter | null | undefined;
  /** Filters that the issue's suggestions must satisfy. */
  suggestions?: IssueSuggestionCollectionFilter | null | undefined;
  /** Filters that the issues team must satisfy. */
  team?: TeamFilter | null | undefined;
  /** Conditions on the issue title. This does not search descriptions or comments. */
  title?: StringComparator | null | undefined;
  /** Compares the elapsed time from entering triage to leaving triage. The duration is null if either timestamp is missing. Accepts ISO 8601 durations or milliseconds. */
  triageTime?: NullableDurationComparator | null | undefined;
  /** Conditions on when the issue last left triage. The value is unset before triage is completed and after re-entering triage. */
  triagedAt?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares optional numbers by equality, list membership, or range, with values between -2147483648 and 2147483647. Supplied conditions are combined with AND. Use `{ null: true }` for missing values or `{ null: false }` to require a value. `nin` includes missing values; `neq` and range comparisons do not. */
export type NullableNumberComparator = {
  /** Matches the given value. */
  eq?: number | null | undefined;
  /** Matches values greater than the given value. */
  gt?: number | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: number | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<number> | null | undefined;
  /** Matches values less than the given value. */
  lt?: number | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: number | null | undefined;
  /** Excludes the given value. */
  neq?: number | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<number> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Filters an optional relation to projects. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableProjectFilter = {
  /** Conditions on the project’s associated teams that you can access. This can match any associated team, not just the lead team. */
  accessibleTeams?: TeamCollectionFilter | null | undefined;
  /** [ALPHA] Comparator for the project activity type: buzzin, active, some, none */
  activityType?: StringComparator | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableProjectFilter> | null | undefined;
  /** Comparator for the project cancelation date. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Comparator for the project completion date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Conditions on milestones with at least one unarchived issue and no open, non-triage issues. Canceled and completed issues do not keep a milestone open. */
  completedProjectMilestones?: ProjectMilestoneCollectionFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the projects creator must satisfy. */
  creator?: UserFilter | null | undefined;
  /** Comparator for the project's custom identifier. */
  customIdentifier?: NullableStringComparator | null | undefined;
  /** The number of distinct customers with unarchived needs associated with this project. Several needs from the same customer count once. */
  customerCount?: NumberComparator | null | undefined;
  /** The number of distinct customers with unarchived needs associated with this project and priority of at least 1. Several qualifying needs from one customer count once. */
  customerImportantCount?: NumberComparator | null | undefined;
  /** Comparator for filtering projects which are blocked. */
  hasBlockedByRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects which are blocking. */
  hasBlockingRelations?: RelationExistsComparator | null | undefined;
  /** [Deprecated] Comparator for filtering projects which this is depended on by. */
  hasDependedOnByRelations?: RelationExistsComparator | null | undefined;
  /** [Deprecated]Comparator for filtering projects which this depends on. */
  hasDependsOnRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects with relations. */
  hasRelatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects with violated dependencies. */
  hasViolatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for the project health: onTrack, atRisk, offTrack */
  health?: StringComparator | null | undefined;
  /** The project’s health after accounting for the age of its latest update and its reminder schedule. Accepts onTrack, atRisk, offTrack, outdated, or noUpdate. */
  healthWithAge?: StringComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: EntityIdentifierIdComparator | null | undefined;
  /** Filters that the projects initiatives must satisfy. */
  initiatives?: InitiativeCollectionFilter | null | undefined;
  /** Filters that the projects issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** Filters that project labels must satisfy. */
  labels?: ProjectLabelCollectionFilter | null | undefined;
  /** Filters that the last applied template must satisfy. */
  lastAppliedTemplate?: NullableTemplateFilter | null | undefined;
  /** Filters that the projects lead must satisfy. */
  lead?: NullableUserFilter | null | undefined;
  /** [ALPHA] Filters that the project's lead team must satisfy. */
  leadTeam?: NullableTeamFilter | null | undefined;
  /** Filters that the projects members must satisfy. */
  members?: UserCollectionFilter | null | undefined;
  /** Comparator for the project name. */
  name?: StringComparator | null | undefined;
  /** Filters that the project's customer needs must satisfy. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Filters that the project's next milestone must satisfy. */
  nextProjectMilestone?: ProjectMilestoneFilter | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableProjectFilter> | null | undefined;
  /** The project priority: 0 for no priority, 1 for Urgent, 2 for High, 3 for Medium, or 4 for Low. */
  priority?: NullableNumberComparator | null | undefined;
  /** Filters that the project's milestones must satisfy. */
  projectMilestones?: ProjectMilestoneCollectionFilter | null | undefined;
  /** Conditions on updates published directly to this project. Use some to find a matching update or length to test whether updates exist. */
  projectUpdates?: ProjectUpdatesCollectionFilter | null | undefined;
  /** Filters that the projects roadmaps must satisfy. */
  roadmaps?: RoadmapCollectionFilter | null | undefined;
  /** Comparator for the project's content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Comparator for the project slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Comparator for the project start date. */
  startDate?: NullableDateComparator | null | undefined;
  /** Comparator for the project started date (when it was moved to an "In Progress" status). */
  startedAt?: NullableDateComparator | null | undefined;
  /** [DEPRECATED] Comparator for the project state. */
  state?: StringComparator | null | undefined;
  /** Filters that the project status must satisfy. */
  status?: ProjectStatusFilter | null | undefined;
  /** Comparator for the project target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters an optional relation to project milestones. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableProjectMilestoneFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableProjectMilestoneFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the project milestone name. */
  name?: NullableStringComparator | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableProjectMilestoneFilter> | null | undefined;
  /** Filters that the project milestone's project must satisfy. */
  project?: NullableProjectFilter | null | undefined;
  /** Comparator for the project milestone target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters an optional relation to project updates. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableProjectUpdateFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableProjectUpdateFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableProjectUpdateFilter> | null | undefined;
  /** Filters that the project update project must satisfy. */
  project?: ProjectFilter | null | undefined;
  /** Filters that the project updates reactions must satisfy. */
  reactions?: ReactionCollectionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Filters that the project update creator must satisfy. */
  user?: UserFilter | null | undefined;
};

/** Compares optional text, with all supplied conditions combined with AND. Text is literal and case-sensitive unless the operator says otherwise. Use `{ null: true }` for missing values; an empty string is a set value. `nin` includes missing values, while other exclusions do not. Prefix, suffix, substring, and case-insensitive operators ignore empty strings. */
export type NullableStringComparator = {
  /** Matches strings containing this text. Case-sensitive. */
  contains?: string | null | undefined;
  /** Matches strings containing this text, ignoring case. */
  containsIgnoreCase?: string | null | undefined;
  /** Matches strings containing this text, ignoring case and accents. */
  containsIgnoreCaseAndAccent?: string | null | undefined;
  /** Matches strings ending with this text. Case-sensitive. */
  endsWith?: string | null | undefined;
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches the full string, ignoring case. */
  eqIgnoreCase?: string | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes the full string, ignoring case. */
  neqIgnoreCase?: string | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Excludes strings containing this text. Case-sensitive. */
  notContains?: string | null | undefined;
  /** Excludes strings containing this text, ignoring case. */
  notContainsIgnoreCase?: string | null | undefined;
  /** Excludes strings ending with this text. Case-sensitive. */
  notEndsWith?: string | null | undefined;
  /** Excludes strings starting with this text. Case-sensitive. */
  notStartsWith?: string | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
  /** Matches strings starting with this text, with case preserved. */
  startsWith?: string | null | undefined;
  /** Matches strings starting with this text, ignoring case. */
  startsWithIgnoreCase?: string | null | undefined;
};

/** Filters an optional relation to teams. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableTeamFilter = {
  /** Conditions on the parent team and all teams above it in the hierarchy. The team itself is excluded. */
  ancestors?: TeamCollectionFilter | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableTeamFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the team description. */
  description?: NullableStringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Filters that the team's issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** The team key used as the prefix of its issue identifiers, such as ENG in ENG-123. */
  key?: StringComparator | null | undefined;
  /** Filters that the team's members must satisfy. */
  members?: UserCollectionFilter | null | undefined;
  /** Comparator for the team name. */
  name?: StringComparator | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableTeamFilter> | null | undefined;
  /** Conditions on users who own this team. Team ownership is separate from the workspace owner role. */
  owners?: UserCollectionFilter | null | undefined;
  /** Conditions on the immediate parent team. Use { null: true } to find top-level teams. */
  parent?: NullableTeamFilter | null | undefined;
  /** [DEPRECATED] Comparator for the team privacy. */
  private?: BooleanComparator | null | undefined;
  /** Conditions on release pipelines associated with the team. To combine tests, put each in a separate and entry: at one level, and takes precedence over or, then length, then every, then some or direct properties. */
  releasePipelines?: ReleasePipelineCollectionFilter | null | undefined;
  /** Filters that the private team forming this team's visibility boundary must satisfy. Only relevant for non-public teams. */
  restrictedBy?: NullableTeamFilter | null | undefined;
  /** The time the team was retired. Use { null: true } for teams that are not retired; retirement is separate from archiving for deletion. */
  retiredAt?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Filters that the team's members must satisfy. Alias of `members` matching the filter shape produced by the app; prefer `members`. */
  users?: UserCollectionFilter | null | undefined;
  /** Comparator for the team visibility. */
  visibility?: TeamVisibilityComparator | null | undefined;
};

/** Conditions on an optional template relation. Use null to test whether the relation is set, or supply template fields to filter the related record. Combine conditions with `and` or `or`. */
export type NullableTemplateFilter = {
  /** Conditions that the template must all match. These are combined with the other fields in this filter. */
  and?: Array<NullableTemplateFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the UUID of the template inherited from a parent team. This matches the immediate source template. */
  inheritedFromId?: IdComparator | null | undefined;
  /** Conditions on the template’s name, not the titles of resources created from it. */
  name?: StringComparator | null | undefined;
  /** Use true to match an unset template relation, or false to require it to be set. Omit this field when you only want to test the related record’s properties. */
  null?: boolean | null | undefined;
  /** Alternative conditions; the template must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<NullableTemplateFilter> | null | undefined;
  /** Conditions on the team that owns the template. Use null: true for templates without a team, including workspace and pipeline-scoped release-note templates. */
  team?: NullableTeamFilter | null | undefined;
  /** Conditions on the template’s type, such as issue, project, or document. This selects what the template creates, not the scope where the template is available. */
  type?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares optional calendar dates using YYYY-MM-DD strings or durations relative to the day the filter runs, such as `-P7D`. All supplied conditions must match. Use `{ null: true }` for missing dates; `nin` also includes missing values, while `neq` and range comparisons do not. */
export type NullableTimelessDateComparator = {
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches values greater than the given value. */
  gt?: string | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: string | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Matches values less than the given value. */
  lt?: string | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: string | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
  /** Timezone for calendar dates. Saved views use one timezone for all date filters. */
  timezone?: string | null | undefined;
  /** Matches today's calendar day, or its complement when false. Uses timezone, defaulting to UTC. */
  today?: boolean | null | undefined;
};

/** Filters an optional relation to users. Use null to test whether the relation is set, or supply property conditions to filter the related object. */
export type NullableUserFilter = {
  /** Whether the user is active in the workspace. This is account membership state, not whether the user is currently online. */
  active?: BooleanComparator | null | undefined;
  /** Whether the user has the workspace admin role. Workspace owners have a separate role; use owner to test for them. */
  admin?: BooleanComparator | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<NullableUserFilter> | null | undefined;
  /** Whether the user represents an installed application rather than a person. */
  app?: BooleanComparator | null | undefined;
  /** Conditions on issues assigned to the user. Use some to find a user with a matching issue, or length to test the number of assigned issues. */
  assignedIssues?: IssueCollectionFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the user's display name. */
  displayName?: StringComparator | null | undefined;
  /** Comparator for the user's email. */
  email?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the user's invited status. */
  invited?: BooleanComparator | null | undefined;
  /** Comparator for the user's invited status. */
  isInvited?: BooleanComparator | null | undefined;
  /** Use { eq: true } for the authenticated user or { eq: false } for other users. The value is a BooleanComparator, not a bare boolean. */
  isMe?: BooleanComparator | null | undefined;
  /** Comparator for the user's name. */
  name?: StringComparator | null | undefined;
  /** True matches a missing relation; false requires a relation to be set. A direct null: true condition takes precedence over other property conditions in this filter. */
  null?: boolean | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<NullableUserFilter> | null | undefined;
  /** Whether the user has the workspace owner role. This does not test ownership of a team. */
  owner?: BooleanComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Compares numbers by equality, list membership, or range. Values must be between -2147483648 and 2147483647; fields representing counts may require integers. For a numeric field, combine bounds such as `{ gte: 1, lt: 5 }` to include 1 through values below 5. Collection aggregates may accept only one comparison; see the aggregate field's description. */
export type NumberComparator = {
  /** Matches the given value. */
  eq?: number | null | undefined;
  /** Matches values greater than the given value. */
  gt?: number | null | undefined;
  /** Matches values greater than or equal to the given value. */
  gte?: number | null | undefined;
  /** Values to include in the match. For scalar comparisons, matches any listed value. An empty list matches nothing. */
  in?: Array<number> | null | undefined;
  /** Matches values less than the given value. */
  lt?: number | null | undefined;
  /** Matches values less than or equal to the given value. */
  lte?: number | null | undefined;
  /** Excludes the given value. */
  neq?: number | null | undefined;
  /** Values to exclude from the match. For scalar comparisons, an empty list adds no restriction. */
  nin?: Array<number> | null | undefined;
};

/** Filters a related collection of projects. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type ProjectCollectionFilter = {
  /** Conditions on the project’s associated teams that you can access. This can match any associated team, not just the lead team. */
  accessibleTeams?: TeamCollectionFilter | null | undefined;
  /** [ALPHA] Comparator for the project activity type: buzzin, active, some, none */
  activityType?: StringComparator | null | undefined;
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<ProjectCollectionFilter> | null | undefined;
  /** Comparator for the project cancelation date. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Comparator for the project completion date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Conditions on milestones with at least one unarchived issue and no open, non-triage issues. Canceled and completed issues do not keep a milestone open. */
  completedProjectMilestones?: ProjectMilestoneCollectionFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the projects creator must satisfy. */
  creator?: UserFilter | null | undefined;
  /** Comparator for the project's custom identifier. */
  customIdentifier?: NullableStringComparator | null | undefined;
  /** The number of distinct customers with unarchived needs associated with this project. Several needs from the same customer count once. */
  customerCount?: NumberComparator | null | undefined;
  /** The number of distinct customers with unarchived needs associated with this project and priority of at least 1. Several qualifying needs from one customer count once. */
  customerImportantCount?: NumberComparator | null | undefined;
  /** Filters that needs to be matched by all projects. */
  every?: ProjectFilter | null | undefined;
  /** Comparator for filtering projects which are blocked. */
  hasBlockedByRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects which are blocking. */
  hasBlockingRelations?: RelationExistsComparator | null | undefined;
  /** [Deprecated] Comparator for filtering projects which this is depended on by. */
  hasDependedOnByRelations?: RelationExistsComparator | null | undefined;
  /** [Deprecated]Comparator for filtering projects which this depends on. */
  hasDependsOnRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects with relations. */
  hasRelatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects with violated dependencies. */
  hasViolatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for the project health: onTrack, atRisk, offTrack */
  health?: StringComparator | null | undefined;
  /** The project’s health after accounting for the age of its latest update and its reminder schedule. Accepts onTrack, atRisk, offTrack, outdated, or noUpdate. */
  healthWithAge?: StringComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: EntityIdentifierIdComparator | null | undefined;
  /** Filters that the projects initiatives must satisfy. */
  initiatives?: InitiativeCollectionFilter | null | undefined;
  /** Filters that the projects issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** Filters that project labels must satisfy. */
  labels?: ProjectLabelCollectionFilter | null | undefined;
  /** Filters that the last applied template must satisfy. */
  lastAppliedTemplate?: NullableTemplateFilter | null | undefined;
  /** Filters that the projects lead must satisfy. */
  lead?: NullableUserFilter | null | undefined;
  /** [ALPHA] Filters that the project's lead team must satisfy. */
  leadTeam?: NullableTeamFilter | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Filters that the projects members must satisfy. */
  members?: UserCollectionFilter | null | undefined;
  /** Comparator for the project name. */
  name?: StringComparator | null | undefined;
  /** Filters that the project's customer needs must satisfy. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Filters that the project's next milestone must satisfy. */
  nextProjectMilestone?: ProjectMilestoneFilter | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<ProjectCollectionFilter> | null | undefined;
  /** The project priority: 0 for no priority, 1 for Urgent, 2 for High, 3 for Medium, or 4 for Low. */
  priority?: NullableNumberComparator | null | undefined;
  /** Filters that the project's milestones must satisfy. */
  projectMilestones?: ProjectMilestoneCollectionFilter | null | undefined;
  /** Conditions on updates published directly to this project. Use some to find a matching update or length to test whether updates exist. */
  projectUpdates?: ProjectUpdatesCollectionFilter | null | undefined;
  /** Filters that the projects roadmaps must satisfy. */
  roadmaps?: RoadmapCollectionFilter | null | undefined;
  /** Comparator for the project's content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Comparator for the project slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Filters that needs to be matched by some projects. */
  some?: ProjectFilter | null | undefined;
  /** Comparator for the project start date. */
  startDate?: NullableDateComparator | null | undefined;
  /** Comparator for the project started date (when it was moved to an "In Progress" status). */
  startedAt?: NullableDateComparator | null | undefined;
  /** [DEPRECATED] Comparator for the project state. */
  state?: StringComparator | null | undefined;
  /** Filters that the project status must satisfy. */
  status?: ProjectStatusFilter | null | undefined;
  /** Comparator for the project target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters projects by status, health, dates, people, teams, milestones, dependencies, or customer needs. Supplied conditions must match together; use and and or to combine nested filters. */
export type ProjectFilter = {
  /** Conditions on the project’s associated teams that you can access. This can match any associated team, not just the lead team. */
  accessibleTeams?: TeamCollectionFilter | null | undefined;
  /** [ALPHA] Comparator for the project activity type: buzzin, active, some, none */
  activityType?: StringComparator | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ProjectFilter> | null | undefined;
  /** Comparator for the project cancelation date. */
  canceledAt?: NullableDateComparator | null | undefined;
  /** Comparator for the project completion date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Conditions on milestones with at least one unarchived issue and no open, non-triage issues. Canceled and completed issues do not keep a milestone open. */
  completedProjectMilestones?: ProjectMilestoneCollectionFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the projects creator must satisfy. */
  creator?: UserFilter | null | undefined;
  /** Comparator for the project's custom identifier. */
  customIdentifier?: NullableStringComparator | null | undefined;
  /** The number of distinct customers with unarchived needs associated with this project. Several needs from the same customer count once. */
  customerCount?: NumberComparator | null | undefined;
  /** The number of distinct customers with unarchived needs associated with this project and priority of at least 1. Several qualifying needs from one customer count once. */
  customerImportantCount?: NumberComparator | null | undefined;
  /** Comparator for filtering projects which are blocked. */
  hasBlockedByRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects which are blocking. */
  hasBlockingRelations?: RelationExistsComparator | null | undefined;
  /** [Deprecated] Comparator for filtering projects which this is depended on by. */
  hasDependedOnByRelations?: RelationExistsComparator | null | undefined;
  /** [Deprecated]Comparator for filtering projects which this depends on. */
  hasDependsOnRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects with relations. */
  hasRelatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for filtering projects with violated dependencies. */
  hasViolatedRelations?: RelationExistsComparator | null | undefined;
  /** Comparator for the project health: onTrack, atRisk, offTrack */
  health?: StringComparator | null | undefined;
  /** The project’s health after accounting for the age of its latest update and its reminder schedule. Accepts onTrack, atRisk, offTrack, outdated, or noUpdate. */
  healthWithAge?: StringComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: EntityIdentifierIdComparator | null | undefined;
  /** Filters that the projects initiatives must satisfy. */
  initiatives?: InitiativeCollectionFilter | null | undefined;
  /** Filters that the projects issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** Filters that project labels must satisfy. */
  labels?: ProjectLabelCollectionFilter | null | undefined;
  /** Filters that the last applied template must satisfy. */
  lastAppliedTemplate?: NullableTemplateFilter | null | undefined;
  /** Filters that the projects lead must satisfy. */
  lead?: NullableUserFilter | null | undefined;
  /** [ALPHA] Filters that the project's lead team must satisfy. */
  leadTeam?: NullableTeamFilter | null | undefined;
  /** Filters that the projects members must satisfy. */
  members?: UserCollectionFilter | null | undefined;
  /** Comparator for the project name. */
  name?: StringComparator | null | undefined;
  /** Filters that the project's customer needs must satisfy. */
  needs?: CustomerNeedCollectionFilter | null | undefined;
  /** Filters that the project's next milestone must satisfy. */
  nextProjectMilestone?: ProjectMilestoneFilter | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ProjectFilter> | null | undefined;
  /** The project priority: 0 for no priority, 1 for Urgent, 2 for High, 3 for Medium, or 4 for Low. */
  priority?: NullableNumberComparator | null | undefined;
  /** Filters that the project's milestones must satisfy. */
  projectMilestones?: ProjectMilestoneCollectionFilter | null | undefined;
  /** Conditions on updates published directly to this project. Use some to find a matching update or length to test whether updates exist. */
  projectUpdates?: ProjectUpdatesCollectionFilter | null | undefined;
  /** Filters that the projects roadmaps must satisfy. */
  roadmaps?: RoadmapCollectionFilter | null | undefined;
  /** Comparator for the project's content. */
  searchableContent?: ContentComparator | null | undefined;
  /** Comparator for the project slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Comparator for the project start date. */
  startDate?: NullableDateComparator | null | undefined;
  /** Comparator for the project started date (when it was moved to an "In Progress" status). */
  startedAt?: NullableDateComparator | null | undefined;
  /** [DEPRECATED] Comparator for the project state. */
  state?: StringComparator | null | undefined;
  /** Filters that the project status must satisfy. */
  status?: ProjectStatusFilter | null | undefined;
  /** Comparator for the project target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters a related collection of project labels. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type ProjectLabelCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<ProjectLabelCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the project labels creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Filters that needs to be matched by all project labels. */
  every?: ProjectLabelFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for whether the label is a group label. */
  isGroup?: BooleanComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the name. */
  name?: StringComparator | null | undefined;
  /** True matches an unset label list, which is different from an empty list. Use length: { eq: 0 } to find projects without labels. */
  null?: boolean | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<ProjectLabelCollectionFilter> | null | undefined;
  /** Conditions on the label group containing this label. This filters group properties, such as its name, rather than the child label itself. */
  parent?: ProjectLabelFilter | null | undefined;
  /** Filters that needs to be matched by some project labels. */
  some?: ProjectLabelCollectionFilter | null | undefined;
  /** Filters that the project label's team must satisfy. Use `{ null: true }` to filter workspace-level labels. */
  team?: NullableTeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters project labels by name, creator, team, or parent label group. Supplied conditions must match together; use and and or to combine nested filters. */
export type ProjectLabelFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ProjectLabelFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the project labels creator must satisfy. */
  creator?: NullableUserFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for whether the label is a group label. */
  isGroup?: BooleanComparator | null | undefined;
  /** Comparator for the name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ProjectLabelFilter> | null | undefined;
  /** Conditions on the label group containing this label. This filters group properties, such as its name, rather than the child label itself. */
  parent?: ProjectLabelFilter | null | undefined;
  /** Filters that the project label's team must satisfy. Use `{ null: true }` to filter workspace-level labels. */
  team?: NullableTeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters a related collection of project milestones. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type ProjectMilestoneCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<ProjectMilestoneCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all milestones. */
  every?: ProjectMilestoneFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the project milestone name. */
  name?: NullableStringComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<ProjectMilestoneCollectionFilter> | null | undefined;
  /** Filters that the project milestone's project must satisfy. */
  project?: NullableProjectFilter | null | undefined;
  /** Filters that needs to be matched by some milestones. */
  some?: ProjectMilestoneFilter | null | undefined;
  /** Comparator for the project milestone target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters project milestones by name, target date, or project. Supplied conditions must match together; use and and or to combine nested filters. */
export type ProjectMilestoneFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ProjectMilestoneFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the project milestone name. */
  name?: NullableStringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ProjectMilestoneFilter> | null | undefined;
  /** Filters that the project milestone's project must satisfy. */
  project?: NullableProjectFilter | null | undefined;
  /** Comparator for the project milestone target date. */
  targetDate?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters project statuses by name, lifecycle type, team, or projects using the status. Supplied conditions must match together; use and and or to combine nested filters. */
export type ProjectStatusFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ProjectStatusFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the project status description. */
  description?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the project status name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ProjectStatusFilter> | null | undefined;
  /** Comparator for the project status position. */
  position?: NumberComparator | null | undefined;
  /** Filters that the project status projects must satisfy. */
  projects?: ProjectCollectionFilter | null | undefined;
  /** Filters that the project status's team must satisfy. Use `{ null: true }` to filter workspace-level statuses. */
  team?: NullableTeamFilter | null | undefined;
  /** The lifecycle category: backlog, planned, started, paused, completed, or canceled. This is separate from the status name. */
  type?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters a related collection of project updates. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type ProjectUpdatesCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<ProjectUpdatesCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all updates. */
  every?: ProjectUpdatesFilter | null | undefined;
  /** Comparator for the project update health. */
  health?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<ProjectUpdatesCollectionFilter> | null | undefined;
  /** Filters that needs to be matched by some updates. */
  some?: ProjectUpdatesFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters project updates by health, ID, or creation and update timestamps. Supplied conditions must match together; use and and or to combine nested filters. */
export type ProjectUpdatesFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ProjectUpdatesFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the project update health. */
  health?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ProjectUpdatesFilter> | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions on a collection of reactions. Use some to require a matching item, every to check the whole collection, or length to check its size. Direct reaction fields act as some only when no and, or, some, every, or length clause is supplied. */
export type ReactionCollectionFilter = {
  /** Collection conditions that must all match. Different some branches can be satisfied by different reactions. */
  and?: Array<ReactionCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the custom Emoji record’s UUID. Standard Unicode emoji do not have a custom emoji ID. */
  customEmojiId?: IdComparator | null | undefined;
  /** Conditions on the normalized emoji name stored on the reaction, such as +1. Custom workspace emoji use their names. */
  emoji?: StringComparator | null | undefined;
  /** Requires at least one related reaction and requires every related reaction to match these conditions. Use length: { eq: 0 } to find an empty collection. */
  every?: ReactionFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on the total number of related reactions, independent of some or every. Use eq: 0 to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Alternative collection conditions; at least one must match. Other collection clauses at this level still apply. An empty list adds no condition. */
  or?: Array<ReactionCollectionFilter> | null | undefined;
  /** Requires at least one related reaction to match these conditions. An empty collection does not match. */
  some?: ReactionFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Conditions used to select reactions. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type ReactionFilter = {
  /** Conditions that the reaction must all match. These are combined with the other fields in this filter. */
  and?: Array<ReactionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the custom Emoji record’s UUID. Standard Unicode emoji do not have a custom emoji ID. */
  customEmojiId?: IdComparator | null | undefined;
  /** Conditions on the normalized emoji name stored on the reaction, such as +1. Custom workspace emoji use their names. */
  emoji?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Alternative conditions; the reaction must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<ReactionFilter> | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Tests whether any related records exist. */
export type RelationExistsComparator = {
  /** True requires at least one related record; false requires none. */
  eq?: boolean | null | undefined;
  /** True requires no related records; false requires at least one. */
  neq?: boolean | null | undefined;
};

/** Filters a related collection of releases. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type ReleaseCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<ReleaseCollectionFilter> | null | undefined;
  /** Comparator for the release completion date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all releases. */
  every?: ReleaseFilter | null | undefined;
  /** Comparator for whether the release is covered by any (non-archived) release note. Filter with `{ eq: false }` to retrieve releases that do not yet have release notes attached. */
  hasReleaseNotes?: BooleanComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: IdComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the release name. */
  name?: StringComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<ReleaseCollectionFilter> | null | undefined;
  /** Filters that the release's pipeline must satisfy. */
  pipeline?: ReleasePipelineFilter | null | undefined;
  /** Filters that needs to be matched by some releases. */
  some?: ReleaseFilter | null | undefined;
  /** Filters that the release's stage must satisfy. */
  stage?: ReleaseStageFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Comparator for the release version. */
  version?: StringComparator | null | undefined;
};

/** Filters releases by name, version, pipeline, stage, completion date, or release-note coverage. Supplied conditions must match together; use and and or to combine nested filters. */
export type ReleaseFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ReleaseFilter> | null | undefined;
  /** Comparator for the release completion date. */
  completedAt?: NullableDateComparator | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for whether the release is covered by any (non-archived) release note. Filter with `{ eq: false }` to retrieve releases that do not yet have release notes attached. */
  hasReleaseNotes?: BooleanComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: IdComparator | null | undefined;
  /** Comparator for the release name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ReleaseFilter> | null | undefined;
  /** Filters that the release's pipeline must satisfy. */
  pipeline?: ReleasePipelineFilter | null | undefined;
  /** Filters that the release's stage must satisfy. */
  stage?: ReleaseStageFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Comparator for the release version. */
  version?: StringComparator | null | undefined;
};

/** Filters pipelines related to a team. Use some or every to test pipeline properties, or length to test how many pipelines are associated. Combine separate tests as entries in and; at one level, and takes precedence over or, then length, then every, then some or direct properties. */
export type ReleasePipelineCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<ReleasePipelineCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all release pipelines. */
  every?: ReleasePipelineFilter | null | undefined;
  /** Comparator for the identifier. */
  id?: IdComparator | null | undefined;
  /** Comparator for the pipeline production flag. */
  isProduction?: BooleanComparator | null | undefined;
  /** The number of pipelines associated with the team. Use { eq: 0 } for no pipelines. To combine this with other collection tests, place each test in a separate and entry. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the pipeline name. */
  name?: StringComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<ReleasePipelineCollectionFilter> | null | undefined;
  /** Filters that needs to be matched by some release pipelines. */
  some?: ReleasePipelineFilter | null | undefined;
  /** Filters that the release pipeline's teams must satisfy. */
  teams?: TeamCollectionFilter | null | undefined;
  /** Comparator for the pipeline type. */
  type?: ReleasePipelineTypeComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters release pipelines by name, production status, pipeline type, or teams. Supplied conditions must match together; use and and or to combine nested filters. */
export type ReleasePipelineFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ReleasePipelineFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: IdComparator | null | undefined;
  /** Comparator for the pipeline production flag. */
  isProduction?: BooleanComparator | null | undefined;
  /** Comparator for the pipeline name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ReleasePipelineFilter> | null | undefined;
  /** Filters that the release pipeline's teams must satisfy. */
  teams?: TeamCollectionFilter | null | undefined;
  /** Comparator for the pipeline type. */
  type?: ReleasePipelineTypeComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** How a pipeline creates and manages releases. Continuous pipelines create completed releases and reuse matching version and commit SHA pairs on repeated syncs. Scheduled pipelines accumulate issues into a started release that is explicitly completed. */
export type ReleasePipelineType =
  | 'continuous'
  | 'scheduled';

/** Comparator for release pipeline type. */
export type ReleasePipelineTypeComparator = {
  /** Matches the given value. */
  eq?: ReleasePipelineType | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<ReleasePipelineType> | null | undefined;
  /** Excludes the given value. */
  neq?: ReleasePipelineType | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<ReleasePipelineType> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Filters release stages by name or lifecycle type. Supplied conditions must match together; use and and or to combine nested filters. */
export type ReleaseStageFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<ReleaseStageFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the identifier. */
  id?: IdComparator | null | undefined;
  /** Comparator for the stage name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<ReleaseStageFilter> | null | undefined;
  /** Comparator for the stage type. */
  type?: ReleaseStageTypeComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** The type of a release stage, which determines the release's lifecycle state. Types include planned, started, completed, and canceled. Each pipeline must have at least one stage of each type, though only started stages may have multiple instances. */
export type ReleaseStageType =
  | 'canceled'
  | 'completed'
  | 'planned'
  | 'started';

/** Comparator for release stage type. */
export type ReleaseStageTypeComparator = {
  /** Matches the given value. */
  eq?: ReleaseStageType | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<ReleaseStageType> | null | undefined;
  /** Excludes the given value. */
  neq?: ReleaseStageType | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<ReleaseStageType> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Filters a related collection of legacy roadmaps. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type RoadmapCollectionFilter = {
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<RoadmapCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the roadmap creator must satisfy. */
  creator?: UserFilter | null | undefined;
  /** Filters that needs to be matched by all roadmaps. */
  every?: RoadmapFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the roadmap name. */
  name?: StringComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<RoadmapCollectionFilter> | null | undefined;
  /** Comparator for the roadmap slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Filters that needs to be matched by some roadmaps. */
  some?: RoadmapFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters legacy roadmaps by name, slug, or creator. Supplied conditions must match together; use and and or to combine nested filters. */
export type RoadmapFilter = {
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<RoadmapFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that the roadmap creator must satisfy. */
  creator?: UserFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the roadmap name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<RoadmapFilter> | null | undefined;
  /** Comparator for the roadmap slug ID. */
  slugId?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Which day count to use for SLA calculations. */
export type SlaDayCountType =
  | 'all'
  | 'onlyBusinessDays';

/** An issue's SLA risk or outcome. Canceled issues and issues without an SLA have no status. */
export type SlaStatus =
  /** The issue is unfinished and its SLA deadline has passed. */
  | 'Breached'
  /** The issue was completed before its SLA deadline. */
  | 'Completed'
  /** The issue was completed at or after its SLA deadline. */
  | 'Failed'
  /** The issue is unfinished and has reached its high-risk threshold. */
  | 'HighRisk'
  /** The issue is unfinished and has not reached a risk threshold. */
  | 'LowRisk'
  /** The issue is unfinished and has reached its medium-risk threshold. */
  | 'MediumRisk';

/** Conditions on an issue’s SLA state, such as whether it is at risk or has breached. Use the SlaStatus values rather than comparing the display text. */
export type SlaStatusComparator = {
  /** Matches the given value. */
  eq?: SlaStatus | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<SlaStatus> | null | undefined;
  /** Excludes the given value. */
  neq?: SlaStatus | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<SlaStatus> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Filters how an issue was created. Match an integration or intake service through `subType`, or a creating workflow through `workflowDefinitionId`. Supplied conditions are combined with AND. The `null` condition tests for an external integration or intake source, so API-created and workflow-created issues can match `{ null: true }`. */
export type SourceMetadataComparator = {
  /** Null constraint. When true, matches issues without an external source: issues with no source metadata and issues created through the API, an OAuth application, or a loop. When false, matches issues created by an integration or an intake source such as email. */
  null?: boolean | null | undefined;
  /** Filters the integration or intake service that created the issue, using its service identifier, such as `github` or `email`. */
  subType?: SubTypeComparator | null | undefined;
  /** Filters the workflow definition that created the issue. Use its UUID; this does not match workflows that only modified the issue later. */
  workflowDefinitionId?: WorkflowDefinitionIdComparator | null | undefined;
};

/** Filters an attachment's source using literal string comparisons. Matches its stored source type and, for API queries, the linked URL's domain or hostname. For example, a domain filter can match links even when no integration source type is stored. Matching is case-sensitive unless the operator says otherwise. */
export type SourceTypeComparator = {
  /** Matches strings containing this text. Case-sensitive. */
  contains?: string | null | undefined;
  /** Matches strings containing this text, ignoring case. */
  containsIgnoreCase?: string | null | undefined;
  /** Matches strings containing this text, ignoring case and accents. */
  containsIgnoreCaseAndAccent?: string | null | undefined;
  /** Matches strings ending with this text. Case-sensitive. */
  endsWith?: string | null | undefined;
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches the full string, ignoring case. */
  eqIgnoreCase?: string | null | undefined;
  /** Values to include in the match. For scalar comparisons, matches any listed value. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes the full string, ignoring case. */
  neqIgnoreCase?: string | null | undefined;
  /** Values to exclude from the match. For scalar comparisons, an empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Excludes strings containing this text. Case-sensitive. */
  notContains?: string | null | undefined;
  /** Excludes strings containing this text, ignoring case. */
  notContainsIgnoreCase?: string | null | undefined;
  /** Excludes strings ending with this text. Case-sensitive. */
  notEndsWith?: string | null | undefined;
  /** Excludes strings starting with this text. Case-sensitive. */
  notStartsWith?: string | null | undefined;
  /** Matches strings starting with this text, with case preserved. */
  startsWith?: string | null | undefined;
  /** Matches strings starting with this text, ignoring case. */
  startsWithIgnoreCase?: string | null | undefined;
};

/** Filters an array of strings by its length and contents. Combine `length` with either `some` or `every`; those two cannot be used together. Use `{ length: { eq: 0 } }` to find empty or missing arrays. See `StringItemComparator` for the set-based behavior of `in` and `nin`. */
export type StringArrayComparator = {
  /** Applies each string condition to every item. For example, `{ startsWith: "ENG" }` requires a nonempty array whose items all start with `ENG`. The `in` and `nin` operators compare whole sets of values. Cannot be combined with `some`. */
  every?: StringItemComparator | null | undefined;
  /** Compares the number of items using nonnegative integers. Empty and missing arrays both have length zero. This condition must match alongside any `some` or `every` condition. */
  length?: NumberComparator | null | undefined;
  /** Requires a matching item for each supplied string condition; different items may satisfy different conditions. For example, `{ eq: "ENG" }` requires an item equal to `ENG`. Use `nin` to exclude arrays containing any value from a list. Cannot be combined with `every`. */
  some?: StringItemComparator | null | undefined;
};

/** Compares text literally, with all supplied conditions combined with AND. Matching is case-sensitive unless the operator says otherwise; `%` and `_` are ordinary characters, not wildcards. Use `eq` to match a full string or `containsIgnoreCase` to find text anywhere in it. Prefix, suffix, substring, and case-insensitive operators ignore empty strings. */
export type StringComparator = {
  /** Matches strings containing this text. Case-sensitive. */
  contains?: string | null | undefined;
  /** Matches strings containing this text, ignoring case. */
  containsIgnoreCase?: string | null | undefined;
  /** Matches strings containing this text, ignoring case and accents. */
  containsIgnoreCaseAndAccent?: string | null | undefined;
  /** Matches strings ending with this text. Case-sensitive. */
  endsWith?: string | null | undefined;
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches the full string, ignoring case. */
  eqIgnoreCase?: string | null | undefined;
  /** Values to include in the match. For scalar comparisons, matches any listed value. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes the full string, ignoring case. */
  neqIgnoreCase?: string | null | undefined;
  /** Values to exclude from the match. For scalar comparisons, an empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Excludes strings containing this text. Case-sensitive. */
  notContains?: string | null | undefined;
  /** Excludes strings containing this text, ignoring case. */
  notContainsIgnoreCase?: string | null | undefined;
  /** Excludes strings ending with this text. Case-sensitive. */
  notEndsWith?: string | null | undefined;
  /** Excludes strings starting with this text. Case-sensitive. */
  notStartsWith?: string | null | undefined;
  /** Matches strings starting with this text, with case preserved. */
  startsWith?: string | null | undefined;
  /** Matches strings starting with this text, ignoring case. */
  startsWithIgnoreCase?: string | null | undefined;
};

/** String conditions for array items. All conditions must pass, but `some` can match a different item for each. `some.in` tests overlap and `some.nin` requires none; `every.in` compares sets, ignoring order and duplicates, and `every.nin` rejects that set. Empty `in` or `nin` lists match nothing. Single-value conditions ignore empty strings. Empty arrays match `neq`, but no other equality or text condition. `containsIgnoreCaseAndAccent` has no effect on array items. */
export type StringItemComparator = {
  /** Matches strings containing this text. Case-sensitive. */
  contains?: string | null | undefined;
  /** Matches strings containing this text, ignoring case. */
  containsIgnoreCase?: string | null | undefined;
  /** Matches strings containing this text, ignoring case and accents. */
  containsIgnoreCaseAndAccent?: string | null | undefined;
  /** Matches strings ending with this text. Case-sensitive. */
  endsWith?: string | null | undefined;
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches the full string, ignoring case. */
  eqIgnoreCase?: string | null | undefined;
  /** Values to include in the match. For scalar comparisons, matches any listed value. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes the full string, ignoring case. */
  neqIgnoreCase?: string | null | undefined;
  /** Values to exclude from the match. For scalar comparisons, an empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Excludes strings containing this text. Case-sensitive. */
  notContains?: string | null | undefined;
  /** Excludes strings containing this text, ignoring case. */
  notContainsIgnoreCase?: string | null | undefined;
  /** Excludes strings ending with this text. Case-sensitive. */
  notEndsWith?: string | null | undefined;
  /** Excludes strings starting with this text. Case-sensitive. */
  notStartsWith?: string | null | undefined;
  /** Matches strings starting with this text, with case preserved. */
  startsWith?: string | null | undefined;
  /** Matches strings starting with this text, ignoring case. */
  startsWithIgnoreCase?: string | null | undefined;
};

/** Compares the integration or intake source recorded on an issue, such as `github`, `slack`, or `email`. Values are service identifiers, not display names. Use `{ null: true }` to find issues without an integration or intake subtype. */
export type SubTypeComparator = {
  /** Matches the given value. */
  eq?: string | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string> | null | undefined;
  /** Excludes the given value. */
  neq?: string | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<string> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Filters a related collection of teams. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type TeamCollectionFilter = {
  /** Filters that the team's ancestors must satisfy. */
  ancestors?: TeamCollectionFilter | null | undefined;
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<TeamCollectionFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Filters that needs to be matched by all teams. */
  every?: TeamFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<TeamCollectionFilter> | null | undefined;
  /** Conditions on a team’s immediate parent. Use { null: true } to require a top-level team. */
  parent?: NullableTeamFilter | null | undefined;
  /** Filters that needs to be matched by some teams. */
  some?: TeamFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters teams by name, key, visibility, retirement, people, hierarchy, issues, or release pipelines. Supplied conditions must match together; use and and or to combine nested filters. */
export type TeamFilter = {
  /** Conditions on the parent team and all teams above it in the hierarchy. The team itself is excluded. */
  ancestors?: TeamCollectionFilter | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<TeamFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the team description. */
  description?: NullableStringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Filters that the team's issues must satisfy. */
  issues?: IssueCollectionFilter | null | undefined;
  /** The team key used as the prefix of its issue identifiers, such as ENG in ENG-123. */
  key?: StringComparator | null | undefined;
  /** Filters that the team's members must satisfy. */
  members?: UserCollectionFilter | null | undefined;
  /** Comparator for the team name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<TeamFilter> | null | undefined;
  /** Conditions on users who own this team. Team ownership is separate from the workspace owner role. */
  owners?: UserCollectionFilter | null | undefined;
  /** Conditions on the immediate parent team. Use { null: true } to find top-level teams. */
  parent?: NullableTeamFilter | null | undefined;
  /** [DEPRECATED] Comparator for the team privacy. */
  private?: BooleanComparator | null | undefined;
  /** Conditions on release pipelines associated with the team. To combine tests, put each in a separate and entry: at one level, and takes precedence over or, then length, then every, then some or direct properties. */
  releasePipelines?: ReleasePipelineCollectionFilter | null | undefined;
  /** Filters that the private team forming this team's visibility boundary must satisfy. Only relevant for non-public teams. */
  restrictedBy?: NullableTeamFilter | null | undefined;
  /** The time the team was retired. Use { null: true } for teams that are not retired; retirement is separate from archiving for deletion. */
  retiredAt?: NullableDateComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
  /** Filters that the team's members must satisfy. Alias of `members` matching the filter shape produced by the app; prefer `members`. */
  users?: UserCollectionFilter | null | undefined;
  /** Comparator for the team visibility. */
  visibility?: TeamVisibilityComparator | null | undefined;
};

/** The visibility of a team. A team can be public, private, or restricted within an enclosing private-team boundary. */
export type TeamVisibility =
  | 'private'
  | 'public'
  | 'restricted';

/** Filters teams by visibility: `public` teams have no private-team boundary, `restricted` teams inherit one from a parent, and `private` teams define their own. All supplied conditions must match. Filtering does not grant access to teams you cannot view. */
export type TeamVisibilityComparator = {
  /** Matches teams with this visibility. */
  eq?: TeamVisibility | null | undefined;
  /** Matches any visibility in the list. An empty list matches no teams. */
  in?: Array<TeamVisibility> | null | undefined;
  /** Excludes teams with this visibility. */
  neq?: TeamVisibility | null | undefined;
  /** Excludes every visibility in the list. An empty list adds no restriction. */
  nin?: Array<TeamVisibility> | null | undefined;
};

/** Filters a related collection of users. Use some or every to test its members and length to test its size, for example length: { eq: 0 } for an empty collection. Direct property filters act as some only when no collection clause is supplied. */
export type UserCollectionFilter = {
  /** Whether the user is active in the workspace. This is account membership state, not whether the user is currently online. */
  active?: BooleanComparator | null | undefined;
  /** Whether the user has the workspace admin role. Workspace owners have a separate role; use owner to test for them. */
  admin?: BooleanComparator | null | undefined;
  /** All of these collection conditions must match. Each can test a different member of the collection. */
  and?: Array<UserCollectionFilter> | null | undefined;
  /** Whether the user represents an installed application rather than a person. */
  app?: BooleanComparator | null | undefined;
  /** Conditions on issues assigned to the user. Use some to find a user with a matching issue, or length to test the number of assigned issues. */
  assignedIssues?: IssueCollectionFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the user's display name. */
  displayName?: StringComparator | null | undefined;
  /** Comparator for the user's email. */
  email?: StringComparator | null | undefined;
  /** Filters that needs to be matched by all users. */
  every?: UserFilter | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the user's invited status. */
  invited?: BooleanComparator | null | undefined;
  /** Comparator for the user's invited status. */
  isInvited?: BooleanComparator | null | undefined;
  /** Use { eq: true } for the authenticated user or { eq: false } for other users. The value is a BooleanComparator, not a bare boolean. */
  isMe?: BooleanComparator | null | undefined;
  /** The number of related objects, before applying some or every. Use { eq: 0 } to find an empty collection. */
  length?: NumberComparator | null | undefined;
  /** Comparator for the user's name. */
  name?: StringComparator | null | undefined;
  /** At least one of these collection conditions must match. */
  or?: Array<UserCollectionFilter> | null | undefined;
  /** Whether the user has the workspace owner role. This does not test ownership of a team. */
  owner?: BooleanComparator | null | undefined;
  /** Filters that needs to be matched by some users. */
  some?: UserFilter | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters users by identity, workspace role, active or invited state, or assigned issues. Supplied conditions must match together; use and and or to combine nested filters. */
export type UserFilter = {
  /** Whether the user is active in the workspace. This is account membership state, not whether the user is currently online. */
  active?: BooleanComparator | null | undefined;
  /** Whether the user has the workspace admin role. Workspace owners have a separate role; use owner to test for them. */
  admin?: BooleanComparator | null | undefined;
  /** All of these nested filters must match, in addition to the other conditions on this filter. */
  and?: Array<UserFilter> | null | undefined;
  /** Whether the user represents an installed application rather than a person. */
  app?: BooleanComparator | null | undefined;
  /** Conditions on issues assigned to the user. Use some to find a user with a matching issue, or length to test the number of assigned issues. */
  assignedIssues?: IssueCollectionFilter | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Comparator for the user's display name. */
  displayName?: StringComparator | null | undefined;
  /** Comparator for the user's email. */
  email?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Comparator for the user's invited status. */
  invited?: BooleanComparator | null | undefined;
  /** Comparator for the user's invited status. */
  isInvited?: BooleanComparator | null | undefined;
  /** Use { eq: true } for the authenticated user or { eq: false } for other users. The value is a BooleanComparator, not a bare boolean. */
  isMe?: BooleanComparator | null | undefined;
  /** Comparator for the user's name. */
  name?: StringComparator | null | undefined;
  /** At least one of these nested filters must match, in addition to the other conditions on this filter. An empty list is ignored. */
  or?: Array<UserFilter> | null | undefined;
  /** Whether the user has the workspace owner role. This does not test ownership of a team. */
  owner?: BooleanComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

/** Filters the workflow that created an issue, using its workflow definition ID. This describes creation provenance, not workflows that later updated the issue. `neq` and `nin` also match issues without a workflow source; use `{ null: false }` to require one. */
export type WorkflowDefinitionIdComparator = {
  /** Matches the given value. */
  eq?: string | number | null | undefined;
  /** Matches any value in the list. An empty list matches nothing. */
  in?: Array<string | number> | null | undefined;
  /** Excludes the given value. */
  neq?: string | number | null | undefined;
  /** Excludes every value in the list, and includes null. An empty list adds no restriction. */
  nin?: Array<string | number> | null | undefined;
  /** Set to true to match resources with no value, or false to require a value. For example, `{ null: true }` finds unset values; `{ eq: null }` is not a substitute. */
  null?: boolean | null | undefined;
};

/** Conditions used to select issue statuses. Supplied fields are combined with AND; use `or` to accept alternatives and `and` to group conditions. */
export type WorkflowStateFilter = {
  /** Conditions that the issue status must all match. These are combined with the other fields in this filter. */
  and?: Array<WorkflowStateFilter> | null | undefined;
  /** Filters by creation time. Use a fixed timestamp or a relative duration, such as `{ gte: "-P7D" }` for resources created in the last seven days. */
  createdAt?: DateComparator | null | undefined;
  /** Conditions on the status’s explanatory text. */
  description?: StringComparator | null | undefined;
  /** Filters by the resource's stable UUID. Use `eq` for one ID or `in` for a list of IDs. */
  id?: IdComparator | null | undefined;
  /** Conditions on issues currently in this status. For example, length: { eq: 0 } selects statuses with no issues included by the query’s archive settings. */
  issues?: IssueCollectionFilter | null | undefined;
  /** Conditions on the status name shown in Linear. Use type when you want the same workflow category across teams with different names. */
  name?: StringComparator | null | undefined;
  /** Alternative conditions; the issue status must match at least one. Other fields at this level must still match. An empty list adds no condition. */
  or?: Array<WorkflowStateFilter> | null | undefined;
  /** Conditions on the status’s order within its workflow category. Lower values appear earlier. */
  position?: NumberComparator | null | undefined;
  /** Conditions on the team that owns the status. */
  team?: TeamFilter | null | undefined;
  /** Comparator for the workflow state type. Possible values are "triage", "backlog", "unstarted", "started", "completed", "canceled", "duplicate". */
  type?: StringComparator | null | undefined;
  /** Filters by the last meaningful update time. Some background changes do not advance it. Use `gte` and `lt` together to select a time window. */
  updatedAt?: DateComparator | null | undefined;
};

export type IssueFieldsFragment = { id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } };

export type SearchFieldsFragment = { id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } };

export type CommentFieldsFragment = { id: string, body: string, createdAt: string, user: { name: string, displayName: string } | null };

export type IssueListQueryVariables = Exact<{
  filter?: IssueFilter | null | undefined;
  first: number;
  after?: string | null | undefined;
  includeArchived?: boolean | null | undefined;
  withDescription?: boolean;
  withState?: boolean;
  withAssignee?: boolean;
  withTeam?: boolean;
  withLabels?: boolean;
  withProject?: boolean;
  withMilestone?: boolean;
  withCycle?: boolean;
  withParent?: boolean;
  withRelations?: boolean;
  withDelegate?: boolean;
  withCreator?: boolean;
}>;


export type IssueListQuery = { issues: { nodes: Array<{ id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } };

export type IssueSearchQueryVariables = Exact<{
  term: string;
  filter?: IssueFilter | null | undefined;
  first: number;
  after?: string | null | undefined;
  includeArchived?: boolean | null | undefined;
  withDescription?: boolean;
  withState?: boolean;
  withAssignee?: boolean;
  withTeam?: boolean;
  withLabels?: boolean;
  withProject?: boolean;
  withMilestone?: boolean;
  withCycle?: boolean;
  withParent?: boolean;
  withRelations?: boolean;
  withDelegate?: boolean;
  withCreator?: boolean;
}>;


export type IssueSearchQuery = { searchIssues: { nodes: Array<{ id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } };

export type IssueViewQueryVariables = Exact<{
  id: string;
  includeArchived?: boolean | null | undefined;
  withComments?: boolean;
  commentsFirst?: number;
  withDescription?: boolean;
  withState?: boolean;
  withAssignee?: boolean;
  withTeam?: boolean;
  withLabels?: boolean;
  withProject?: boolean;
  withMilestone?: boolean;
  withCycle?: boolean;
  withParent?: boolean;
  withRelations?: boolean;
  withDelegate?: boolean;
  withCreator?: boolean;
}>;


export type IssueViewQuery = { issue: { id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, comments?: { nodes: Array<{ id: string, body: string, createdAt: string, user: { name: string, displayName: string } | null }> }, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } } };

export type StateFieldsFragment = { id: string, name: string, type: string, position: number };

export type UserFieldsFragment = { id: string, name: string, displayName: string, email: string };

export type TeamFieldsFragment = { id: string, key: string, states: { nodes: Array<{ id: string, name: string, type: string, position: number }> }, labels: { nodes: Array<{ id: string, name: string, isGroup: boolean, parent: { name: string } | null }>, pageInfo: { hasNextPage: boolean } }, projects: { nodes: Array<{ id: string, name: string }>, pageInfo: { hasNextPage: boolean } }, activeCycle: { id: string, number: number, name: string | null } | null, cycles: { nodes: Array<{ id: string, number: number, name: string | null, isActive: boolean, isNext: boolean }> }, members: { nodes: Array<{ id: string, name: string, displayName: string, email: string }>, pageInfo: { hasNextPage: boolean } } };

export type TeamNameLookupQueryVariables = Exact<{
  key: string;
  name: string;
  labels: boolean;
  projects: boolean;
  members: boolean;
}>;


export type TeamNameLookupQuery = { teams: { nodes: Array<{ labels?: { nodes: Array<{ id: string, name: string, isGroup: boolean, parent: { name: string } | null }> }, projects?: { nodes: Array<{ id: string, name: string }> }, members?: { nodes: Array<{ id: string, name: string, displayName: string, email: string }> } }> } };

export type WorkspaceNamesQueryVariables = Exact<{
  states: boolean;
  labels: boolean;
  projects: boolean;
  milestones: boolean;
  users: boolean;
}>;


export type WorkspaceNamesQuery = { workflowStates?: { nodes: Array<{ id: string, name: string, type: string, position: number }>, pageInfo: { hasNextPage: boolean } }, issueLabels?: { nodes: Array<{ id: string, name: string, isGroup: boolean, parent: { name: string } | null }>, pageInfo: { hasNextPage: boolean } }, projects?: { nodes: Array<{ id: string, name: string }>, pageInfo: { hasNextPage: boolean } }, projectMilestones?: { nodes: Array<{ id: string, name: string, project: { name: string } }>, pageInfo: { hasNextPage: boolean } }, users?: { nodes: Array<{ id: string, name: string, displayName: string, email: string }>, pageInfo: { hasNextPage: boolean } } };

export type AgentNamesQueryVariables = Exact<{
  filter?: UserFilter | null | undefined;
}>;


export type AgentNamesQuery = { users: { nodes: Array<{ id: string, name: string, displayName: string, email: string }>, pageInfo: { hasNextPage: boolean } } };

export type TeamContextQueryVariables = Exact<{
  keys: Array<string> | string;
  n: number;
}>;


export type TeamContextQuery = { viewer: { id: string }, teams: { nodes: Array<{ id: string, key: string, states: { nodes: Array<{ id: string, name: string, type: string, position: number }> }, labels: { nodes: Array<{ id: string, name: string, isGroup: boolean, parent: { name: string } | null }>, pageInfo: { hasNextPage: boolean } }, projects: { nodes: Array<{ id: string, name: string }>, pageInfo: { hasNextPage: boolean } }, activeCycle: { id: string, number: number, name: string | null } | null, cycles: { nodes: Array<{ id: string, number: number, name: string | null, isActive: boolean, isNext: boolean }> }, members: { nodes: Array<{ id: string, name: string, displayName: string, email: string }>, pageInfo: { hasNextPage: boolean } } }> } };

export type IssueContextQueryVariables = Exact<{
  id: string;
}>;


export type IssueContextQuery = { viewer: { id: string }, issue: { id: string, identifier: string, team: { id: string, key: string, states: { nodes: Array<{ id: string, name: string, type: string, position: number }> }, labels: { nodes: Array<{ id: string, name: string, isGroup: boolean, parent: { name: string } | null }>, pageInfo: { hasNextPage: boolean } }, projects: { nodes: Array<{ id: string, name: string }>, pageInfo: { hasNextPage: boolean } }, activeCycle: { id: string, number: number, name: string | null } | null, cycles: { nodes: Array<{ id: string, number: number, name: string | null, isActive: boolean, isNext: boolean }> }, members: { nodes: Array<{ id: string, name: string, displayName: string, email: string }>, pageInfo: { hasNextPage: boolean } } } } };

export type IssueRefsQueryVariables = Exact<{
  refs: Array<string | number> | string | number;
  n: number;
}>;


export type IssueRefsQuery = { issues: { nodes: Array<{ id: string, identifier: string, previousIdentifiers: Array<string>, team: { key: string } }> } };

export type ProjectMilestonesQueryVariables = Exact<{
  id: string;
}>;


export type ProjectMilestonesQuery = { project: { id: string, name: string, projectMilestones: { nodes: Array<{ id: string, name: string }> } } };

export type IssueProjectQueryVariables = Exact<{
  id: string;
}>;


export type IssueProjectQuery = { issue: { project: { id: string, name: string, projectMilestones: { nodes: Array<{ id: string, name: string }> } } | null } };

export type IssueByBranchQueryVariables = Exact<{
  branchName: string;
}>;


export type IssueByBranchQuery = { issueVcsBranchSearch: { id: string, identifier: string, team: { key: string } } | null };

export type IssueIdQueryVariables = Exact<{
  id: string;
}>;


export type IssueIdQuery = { issue: { id: string, identifier: string, url: string } };

export type IssueCreateMutationVariables = Exact<{
  input: IssueCreateInput;
  includeArchived?: boolean | null | undefined;
  withDescription?: boolean;
  withState?: boolean;
  withAssignee?: boolean;
  withTeam?: boolean;
  withLabels?: boolean;
  withProject?: boolean;
  withMilestone?: boolean;
  withCycle?: boolean;
  withParent?: boolean;
  withRelations?: boolean;
  withDelegate?: boolean;
  withCreator?: boolean;
}>;


export type IssueCreateMutation = { issueCreate: { success: boolean, issue: { id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } } | null } };

export type IssueUpdateMutationVariables = Exact<{
  id: string;
  input: IssueUpdateInput;
  includeArchived?: boolean | null | undefined;
  withDescription?: boolean;
  withState?: boolean;
  withAssignee?: boolean;
  withTeam?: boolean;
  withLabels?: boolean;
  withProject?: boolean;
  withMilestone?: boolean;
  withCycle?: boolean;
  withParent?: boolean;
  withRelations?: boolean;
  withDelegate?: boolean;
  withCreator?: boolean;
}>;


export type IssueUpdateMutation = { issueUpdate: { success: boolean, issue: { id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } } | null } };

export type IssueBatchTemplateMutationVariables = Exact<{
  input: IssueUpdateInput;
  ids: Array<string> | string;
  relation: IssueRelationCreateInput;
  includeArchived?: boolean | null | undefined;
  withDescription?: boolean;
  withState?: boolean;
  withAssignee?: boolean;
  withTeam?: boolean;
  withLabels?: boolean;
  withProject?: boolean;
  withMilestone?: boolean;
  withCycle?: boolean;
  withParent?: boolean;
  withRelations?: boolean;
  withDelegate?: boolean;
  withCreator?: boolean;
}>;


export type IssueBatchTemplateMutation = { issueBatchUpdate: { success: boolean, issues: Array<{ id: string, identifier: string, title: string, url: string, branchName: string, priority: number, priorityLabel: string, estimate: number | null, dueDate: string | null, createdAt: string, updatedAt: string, description?: string | null, number: number, previousIdentifiers: Array<string>, labelIds: Array<string>, startedAt: string | null, completedAt: string | null, canceledAt: string | null, archivedAt: string | null, triagedAt: string | null, state?: { id: string, name: string, type: string }, assignee?: { id: string, name: string, displayName: string } | null, delegate?: { id: string, name: string, displayName: string } | null, creator?: { id: string, name: string, displayName: string } | null, team?: { id: string, key: string }, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, project?: { id: string, name: string } | null, projectMilestone?: { id: string, name: string } | null, cycle?: { id: string, number: number, name: string | null } | null, parent?: { id: string, identifier: string } | null, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } }> }, issueRelationCreate: { success: boolean, issueRelation: { id: string, type: string, issue: { id: string, identifier: string }, relatedIssue: { id: string, identifier: string } } } };

export type CommentCreateMutationVariables = Exact<{
  input: CommentCreateInput;
}>;


export type CommentCreateMutation = { commentCreate: { success: boolean, comment: { id: string, url: string } } };

export type CommentByIdQueryVariables = Exact<{
  id: string;
}>;


export type CommentByIdQuery = { comment: { id: string, url: string, issue: { id: string, identifier: string } | null } };

export type CommentUpdateMutationVariables = Exact<{
  id: string;
  input: CommentUpdateInput;
}>;


export type CommentUpdateMutation = { commentUpdate: { success: boolean, comment: { id: string, url: string } } };

export type TeamsQueryVariables = Exact<{
  after?: string | null | undefined;
}>;


export type TeamsQuery = { teams: { nodes: Array<{ id: string, key: string, name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } };

export type IssueCollectionsQueryVariables = Exact<{
  id: string;
  labelsAfter?: string | null | undefined;
  relationsAfter?: string | null | undefined;
  inverseAfter?: string | null | undefined;
  includeArchived?: boolean | null | undefined;
  withLabels?: boolean;
  withRelations?: boolean;
  withInverse?: boolean;
}>;


export type IssueCollectionsQuery = { issue: { id: string, labels?: { nodes: Array<{ name: string }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, relations?: { nodes: Array<{ id: string, type: string, relatedIssue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } }, inverseRelations?: { nodes: Array<{ id: string, type: string, issue: { id: string, identifier: string, state: { type: string } } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } } };

export type TeamDetailQueryVariables = Exact<{
  key: string;
}>;


export type TeamDetailQuery = { teams: { nodes: Array<{ id: string, key: string, name: string, states: { nodes: Array<{ id: string, name: string, type: string, position: number }>, pageInfo: { hasNextPage: boolean } }, labels: { nodes: Array<{ id: string, name: string, isGroup: boolean, parent: { name: string } | null }>, pageInfo: { hasNextPage: boolean } }, members: { nodes: Array<{ id: string, name: string, displayName: string }>, pageInfo: { hasNextPage: boolean } } }> } };

export type ViewerQueryVariables = Exact<{ [key: string]: never; }>;


export type ViewerQuery = { viewer: { id: string, name: string, email: string, organization: { id: string, name: string, urlKey: string } } };

export type AgentStartQueryVariables = Exact<{
  id: string;
}>;


export type AgentStartQuery = { viewer: { name: string }, issue: { id: string, identifier: string } };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}
export const IssueFieldsFragmentDoc = new TypedDocumentString(`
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
    `, {"fragmentName":"IssueFields"}) as unknown as TypedDocumentString<IssueFieldsFragment, unknown>;
export const SearchFieldsFragmentDoc = new TypedDocumentString(`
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
    `, {"fragmentName":"SearchFields"}) as unknown as TypedDocumentString<SearchFieldsFragment, unknown>;
export const CommentFieldsFragmentDoc = new TypedDocumentString(`
    fragment CommentFields on Comment {
  id
  body
  createdAt
  user {
    name
    displayName
  }
}
    `, {"fragmentName":"CommentFields"}) as unknown as TypedDocumentString<CommentFieldsFragment, unknown>;
export const StateFieldsFragmentDoc = new TypedDocumentString(`
    fragment StateFields on WorkflowState {
  id
  name
  type
  position
}
    `, {"fragmentName":"StateFields"}) as unknown as TypedDocumentString<StateFieldsFragment, unknown>;
export const UserFieldsFragmentDoc = new TypedDocumentString(`
    fragment UserFields on User {
  id
  name
  displayName
  email
}
    `, {"fragmentName":"UserFields"}) as unknown as TypedDocumentString<UserFieldsFragment, unknown>;
export const TeamFieldsFragmentDoc = new TypedDocumentString(`
    fragment TeamFields on Team {
  id
  key
  states(first: 50) {
    nodes {
      ...StateFields
    }
  }
  labels(first: 100) {
    nodes {
      id
      name
      isGroup
      parent {
        name
      }
    }
    pageInfo {
      hasNextPage
    }
  }
  projects(first: 50, orderBy: updatedAt) {
    nodes {
      id
      name
    }
    pageInfo {
      hasNextPage
    }
  }
  activeCycle {
    id
    number
    name
  }
  cycles(first: 6, filter: { isPast: { eq: false } }) {
    nodes {
      id
      number
      name
      isActive
      isNext
    }
  }
  members(first: 50) {
    nodes {
      ...UserFields
    }
    pageInfo {
      hasNextPage
    }
  }
}
    fragment StateFields on WorkflowState {
  id
  name
  type
  position
}
fragment UserFields on User {
  id
  name
  displayName
  email
}`, {"fragmentName":"TeamFields"}) as unknown as TypedDocumentString<TeamFieldsFragment, unknown>;
export const IssueListDocument = new TypedDocumentString(`
    query IssueList($filter: IssueFilter, $first: Int!, $after: String, $includeArchived: Boolean, $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true, $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false, $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false, $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false) {
  issues(
    filter: $filter
    first: $first
    after: $after
    includeArchived: $includeArchived
    orderBy: updatedAt
  ) {
    nodes {
      ...IssueFields
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`) as unknown as TypedDocumentString<IssueListQuery, IssueListQueryVariables>;
export const IssueSearchDocument = new TypedDocumentString(`
    query IssueSearch($term: String!, $filter: IssueFilter, $first: Int!, $after: String, $includeArchived: Boolean, $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true, $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = false, $withMilestone: Boolean! = false, $withCycle: Boolean! = false, $withParent: Boolean! = false, $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false) {
  searchIssues(
    term: $term
    filter: $filter
    first: $first
    after: $after
    includeArchived: $includeArchived
  ) {
    nodes {
      ...SearchFields
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`) as unknown as TypedDocumentString<IssueSearchQuery, IssueSearchQueryVariables>;
export const IssueViewDocument = new TypedDocumentString(`
    query IssueView($id: String!, $includeArchived: Boolean, $withComments: Boolean! = false, $commentsFirst: Int! = 20, $withDescription: Boolean! = true, $withState: Boolean! = true, $withAssignee: Boolean! = true, $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true, $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true, $withRelations: Boolean! = true, $withDelegate: Boolean! = true, $withCreator: Boolean! = false) {
  issue(id: $id) {
    ...IssueFields
    comments(first: $commentsFirst) @include(if: $withComments) {
      nodes {
        ...CommentFields
      }
    }
  }
}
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
fragment CommentFields on Comment {
  id
  body
  createdAt
  user {
    name
    displayName
  }
}`) as unknown as TypedDocumentString<IssueViewQuery, IssueViewQueryVariables>;
export const TeamNameLookupDocument = new TypedDocumentString(`
    query TeamNameLookup($key: String!, $name: String!, $labels: Boolean!, $projects: Boolean!, $members: Boolean!) {
  teams(first: 1, filter: { key: { eq: $key } }) {
    nodes {
      labels(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $labels) {
        nodes {
          id
          name
          isGroup
          parent {
            name
          }
        }
      }
      projects(first: 25, filter: { name: { startsWithIgnoreCase: $name } }) @include(if: $projects) {
        nodes {
          id
          name
        }
      }
      members(
        first: 25
        filter: {
          or: [
            { displayName: { startsWithIgnoreCase: $name } }
            { name: { startsWithIgnoreCase: $name } }
            { email: { startsWithIgnoreCase: $name } }
          ]
        }
      ) @include(if: $members) {
        nodes {
          ...UserFields
        }
      }
    }
  }
}
    fragment UserFields on User {
  id
  name
  displayName
  email
}`) as unknown as TypedDocumentString<TeamNameLookupQuery, TeamNameLookupQueryVariables>;
export const WorkspaceNamesDocument = new TypedDocumentString(`
    query WorkspaceNames($states: Boolean!, $labels: Boolean!, $projects: Boolean!, $milestones: Boolean!, $users: Boolean!) {
  workflowStates(first: 250) @include(if: $states) {
    nodes {
      ...StateFields
    }
    pageInfo {
      hasNextPage
    }
  }
  issueLabels(first: 250) @include(if: $labels) {
    nodes {
      id
      name
      isGroup
      parent {
        name
      }
    }
    pageInfo {
      hasNextPage
    }
  }
  projects(first: 250, orderBy: updatedAt) @include(if: $projects) {
    nodes {
      id
      name
    }
    pageInfo {
      hasNextPage
    }
  }
  projectMilestones(first: 250, orderBy: updatedAt) @include(if: $milestones) {
    nodes {
      id
      name
      project {
        name
      }
    }
    pageInfo {
      hasNextPage
    }
  }
  users(first: 250) @include(if: $users) {
    nodes {
      ...UserFields
    }
    pageInfo {
      hasNextPage
    }
  }
}
    fragment StateFields on WorkflowState {
  id
  name
  type
  position
}
fragment UserFields on User {
  id
  name
  displayName
  email
}`) as unknown as TypedDocumentString<WorkspaceNamesQuery, WorkspaceNamesQueryVariables>;
export const AgentNamesDocument = new TypedDocumentString(`
    query AgentNames($filter: UserFilter) {
  users(first: 250, filter: $filter) {
    nodes {
      ...UserFields
    }
    pageInfo {
      hasNextPage
    }
  }
}
    fragment UserFields on User {
  id
  name
  displayName
  email
}`) as unknown as TypedDocumentString<AgentNamesQuery, AgentNamesQueryVariables>;
export const TeamContextDocument = new TypedDocumentString(`
    query TeamContext($keys: [String!]!, $n: Int!) {
  viewer {
    id
  }
  teams(first: $n, filter: { key: { in: $keys } }) {
    nodes {
      ...TeamFields
    }
  }
}
    fragment StateFields on WorkflowState {
  id
  name
  type
  position
}
fragment UserFields on User {
  id
  name
  displayName
  email
}
fragment TeamFields on Team {
  id
  key
  states(first: 50) {
    nodes {
      ...StateFields
    }
  }
  labels(first: 100) {
    nodes {
      id
      name
      isGroup
      parent {
        name
      }
    }
    pageInfo {
      hasNextPage
    }
  }
  projects(first: 50, orderBy: updatedAt) {
    nodes {
      id
      name
    }
    pageInfo {
      hasNextPage
    }
  }
  activeCycle {
    id
    number
    name
  }
  cycles(first: 6, filter: { isPast: { eq: false } }) {
    nodes {
      id
      number
      name
      isActive
      isNext
    }
  }
  members(first: 50) {
    nodes {
      ...UserFields
    }
    pageInfo {
      hasNextPage
    }
  }
}`) as unknown as TypedDocumentString<TeamContextQuery, TeamContextQueryVariables>;
export const IssueContextDocument = new TypedDocumentString(`
    query IssueContext($id: String!) {
  viewer {
    id
  }
  issue(id: $id) {
    id
    identifier
    team {
      ...TeamFields
    }
  }
}
    fragment StateFields on WorkflowState {
  id
  name
  type
  position
}
fragment UserFields on User {
  id
  name
  displayName
  email
}
fragment TeamFields on Team {
  id
  key
  states(first: 50) {
    nodes {
      ...StateFields
    }
  }
  labels(first: 100) {
    nodes {
      id
      name
      isGroup
      parent {
        name
      }
    }
    pageInfo {
      hasNextPage
    }
  }
  projects(first: 50, orderBy: updatedAt) {
    nodes {
      id
      name
    }
    pageInfo {
      hasNextPage
    }
  }
  activeCycle {
    id
    number
    name
  }
  cycles(first: 6, filter: { isPast: { eq: false } }) {
    nodes {
      id
      number
      name
      isActive
      isNext
    }
  }
  members(first: 50) {
    nodes {
      ...UserFields
    }
    pageInfo {
      hasNextPage
    }
  }
}`) as unknown as TypedDocumentString<IssueContextQuery, IssueContextQueryVariables>;
export const IssueRefsDocument = new TypedDocumentString(`
    query IssueRefs($refs: [ID!]!, $n: Int!) {
  issues(filter: { id: { in: $refs } }, first: $n) {
    nodes {
      id
      identifier
      previousIdentifiers
      team {
        key
      }
    }
  }
}
    `) as unknown as TypedDocumentString<IssueRefsQuery, IssueRefsQueryVariables>;
export const ProjectMilestonesDocument = new TypedDocumentString(`
    query ProjectMilestones($id: String!) {
  project(id: $id) {
    id
    name
    projectMilestones(first: 50) {
      nodes {
        id
        name
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ProjectMilestonesQuery, ProjectMilestonesQueryVariables>;
export const IssueProjectDocument = new TypedDocumentString(`
    query IssueProject($id: String!) {
  issue(id: $id) {
    project {
      id
      name
      projectMilestones(first: 50) {
        nodes {
          id
          name
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<IssueProjectQuery, IssueProjectQueryVariables>;
export const IssueByBranchDocument = new TypedDocumentString(`
    query IssueByBranch($branchName: String!) {
  issueVcsBranchSearch(branchName: $branchName) {
    id
    identifier
    team {
      key
    }
  }
}
    `) as unknown as TypedDocumentString<IssueByBranchQuery, IssueByBranchQueryVariables>;
export const IssueIdDocument = new TypedDocumentString(`
    query IssueId($id: String!) {
  issue(id: $id) {
    id
    identifier
    url
  }
}
    `) as unknown as TypedDocumentString<IssueIdQuery, IssueIdQueryVariables>;
export const IssueCreateDocument = new TypedDocumentString(`
    mutation IssueCreate($input: IssueCreateInput!, $includeArchived: Boolean, $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true, $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true, $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true, $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false) {
  issueCreate(input: $input) {
    success
    issue {
      ...IssueFields
    }
  }
}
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`) as unknown as TypedDocumentString<IssueCreateMutation, IssueCreateMutationVariables>;
export const IssueUpdateDocument = new TypedDocumentString(`
    mutation IssueUpdate($id: String!, $input: IssueUpdateInput!, $includeArchived: Boolean, $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true, $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true, $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true, $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false) {
  issueUpdate(id: $id, input: $input) {
    success
    issue {
      ...IssueFields
    }
  }
}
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`) as unknown as TypedDocumentString<IssueUpdateMutation, IssueUpdateMutationVariables>;
export const IssueBatchTemplateDocument = new TypedDocumentString(`
    mutation IssueBatchTemplate($input: IssueUpdateInput!, $ids: [UUID!]!, $relation: IssueRelationCreateInput!, $includeArchived: Boolean, $withDescription: Boolean! = false, $withState: Boolean! = true, $withAssignee: Boolean! = true, $withTeam: Boolean! = true, $withLabels: Boolean! = true, $withProject: Boolean! = true, $withMilestone: Boolean! = true, $withCycle: Boolean! = true, $withParent: Boolean! = true, $withRelations: Boolean! = false, $withDelegate: Boolean! = false, $withCreator: Boolean! = false) {
  issueBatchUpdate(input: $input, ids: $ids) {
    success
    issues {
      ...IssueFields
    }
  }
  issueRelationCreate(input: $relation) {
    success
    issueRelation {
      id
      type
      issue {
        id
        identifier
      }
      relatedIssue {
        id
        identifier
      }
    }
  }
}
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
  state @include(if: $withState) {
    id
    name
    type
  }
  assignee @include(if: $withAssignee) {
    id
    name
    displayName
  }
  delegate @include(if: $withDelegate) {
    id
    name
    displayName
  }
  creator @include(if: $withCreator) {
    id
    name
    displayName
  }
  team @include(if: $withTeam) {
    id
    key
  }
  labels(first: 20) @include(if: $withLabels) {
    nodes {
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  project @include(if: $withProject) {
    id
    name
  }
  projectMilestone @include(if: $withMilestone) {
    id
    name
  }
  cycle @include(if: $withCycle) {
    id
    number
    name
  }
  parent @include(if: $withParent) {
    id
    identifier
  }
  relations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      relatedIssue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
  inverseRelations(first: 25, includeArchived: $includeArchived) @include(if: $withRelations) {
    nodes {
      id
      type
      issue {
        id
        identifier
        state {
          type
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`) as unknown as TypedDocumentString<IssueBatchTemplateMutation, IssueBatchTemplateMutationVariables>;
export const CommentCreateDocument = new TypedDocumentString(`
    mutation CommentCreate($input: CommentCreateInput!) {
  commentCreate(input: $input) {
    success
    comment {
      id
      url
    }
  }
}
    `) as unknown as TypedDocumentString<CommentCreateMutation, CommentCreateMutationVariables>;
export const CommentByIdDocument = new TypedDocumentString(`
    query CommentById($id: String!) {
  comment(id: $id) {
    id
    url
    issue {
      id
      identifier
    }
  }
}
    `) as unknown as TypedDocumentString<CommentByIdQuery, CommentByIdQueryVariables>;
export const CommentUpdateDocument = new TypedDocumentString(`
    mutation CommentUpdate($id: String!, $input: CommentUpdateInput!) {
  commentUpdate(id: $id, input: $input) {
    success
    comment {
      id
      url
    }
  }
}
    `) as unknown as TypedDocumentString<CommentUpdateMutation, CommentUpdateMutationVariables>;
export const TeamsDocument = new TypedDocumentString(`
    query Teams($after: String) {
  teams(first: 100, after: $after) {
    nodes {
      id
      key
      name
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
    `) as unknown as TypedDocumentString<TeamsQuery, TeamsQueryVariables>;
export const IssueCollectionsDocument = new TypedDocumentString(`
    query IssueCollections($id: String!, $labelsAfter: String, $relationsAfter: String, $inverseAfter: String, $includeArchived: Boolean, $withLabels: Boolean! = false, $withRelations: Boolean! = false, $withInverse: Boolean! = false) {
  issue(id: $id) {
    id
    labels(first: 250, after: $labelsAfter) @include(if: $withLabels) {
      nodes {
        name
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    relations(first: 250, after: $relationsAfter, includeArchived: $includeArchived) @include(if: $withRelations) {
      nodes {
        id
        type
        relatedIssue {
          id
          identifier
          state {
            type
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    inverseRelations(
      first: 250
      after: $inverseAfter
      includeArchived: $includeArchived
    ) @include(if: $withInverse) {
      nodes {
        id
        type
        issue {
          id
          identifier
          state {
            type
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
}
    `) as unknown as TypedDocumentString<IssueCollectionsQuery, IssueCollectionsQueryVariables>;
export const TeamDetailDocument = new TypedDocumentString(`
    query TeamDetail($key: String!) {
  teams(first: 1, filter: { key: { eqIgnoreCase: $key } }) {
    nodes {
      id
      key
      name
      states(first: 50) {
        nodes {
          id
          name
          type
          position
        }
        pageInfo {
          hasNextPage
        }
      }
      labels(first: 50) {
        nodes {
          id
          name
          isGroup
          parent {
            name
          }
        }
        pageInfo {
          hasNextPage
        }
      }
      members(first: 50) {
        nodes {
          id
          name
          displayName
        }
        pageInfo {
          hasNextPage
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<TeamDetailQuery, TeamDetailQueryVariables>;
export const ViewerDocument = new TypedDocumentString(`
    query Viewer {
  viewer {
    id
    name
    email
    organization {
      id
      name
      urlKey
    }
  }
}
    `) as unknown as TypedDocumentString<ViewerQuery, ViewerQueryVariables>;
export const AgentStartDocument = new TypedDocumentString(`
    query AgentStart($id: String!) {
  viewer {
    name
  }
  issue(id: $id) {
    id
    identifier
  }
}
    `) as unknown as TypedDocumentString<AgentStartQuery, AgentStartQueryVariables>;