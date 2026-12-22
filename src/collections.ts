/**
 * Completeness of the collections inside an issue (docs/CONTRACT.md §5). The main request reads a first
 * page of each requested collection (20 labels, 25 relations each way). When Linear says there is more,
 * this reads the rest of that one issue's collection with follow-up requests, until it is all there or the
 * cap is reached. A collection that stays cut is named in the node's `incomplete` list and warned about,
 * so nothing is ever cut short silently.
 */
import { ISSUE_COLLECTIONS, type IssueNode } from "./api/queries.ts";
import { LinError } from "./errors.ts";

/** Entries read per collection per issue before giving up. */
export const COLLECTION_CAP = 2000;

/** The part of the client this needs: tests give it a stub. */
export interface Requester {
  request: (doc: typeof ISSUE_COLLECTIONS, variables: Record<string, unknown>) => Promise<{
    issue: {
      labels?: Page<{ name: string }>;
      relations?: Page<NonNullable<IssueNode["relations"]>["nodes"][number]>;
      inverseRelations?: Page<NonNullable<IssueNode["inverseRelations"]>["nodes"][number]>;
    } | null;
  }>;
}

interface Page<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor?: string | null };
}

type Warn = (code: string, message: string, extra?: Record<string, unknown>) => void;

export interface CompleteOptions {
  cap?: number;
  warn: Warn;
  /**
   * After a write: a failed follow-up must not turn a write that landed into an error, so the collection
   * is reported as incomplete instead.
   */
  soft?: boolean;
  /**
   * `issue list --include-archived`: the follow-up asks for archived relations too, as the main request did (the
   * pages must come from the same set). Linear's exact behaviour for archived relations is not documented.
   */
  includeArchived?: boolean;
}

const hasMore = (c: { pageInfo: { hasNextPage: boolean } } | undefined) => Boolean(c?.pageInfo.hasNextPage);

/** Completes `nodes` in place. Only collections that were requested (present on the node) are followed up. */
export async function completeIssues(client: Requester, nodes: IssueNode[], opts: CompleteOptions): Promise<void> {
  const cap = opts.cap ?? COLLECTION_CAP;
  for (const node of nodes) {
    if (!hasMore(node.labels) && !hasMore(node.relations) && !hasMore(node.inverseRelations)) continue;
    const cut = new Set<string>();
    try {
      await completeOne(client, node, cap, cut, opts.includeArchived === true);
    } catch (e) {
      if (!opts.soft || !(e instanceof LinError)) throw e;
      if (hasMore(node.labels)) cut.add("labels");
      if (hasMore(node.relations) || hasMore(node.inverseRelations)) cut.add("relations");
    }
    if (cut.size) {
      node.incomplete = [...cut];
      opts.warn("incomplete_collection", `${node.identifier}: ${[...cut].join(", ")} could not be read in full`, {
        identifier: node.identifier,
        collections: [...cut],
      });
    }
  }
}

async function completeOne(client: Requester, node: IssueNode, cap: number, cut: Set<string>, includeArchived: boolean): Promise<void> {
  const cursors = {
    labels: node.labels?.pageInfo.endCursor ?? null,
    relations: node.relations?.pageInfo.endCursor ?? null,
    inverse: node.inverseRelations?.pageInfo.endCursor ?? null,
  };
  // A collection whose next page gave nothing to follow (no cursor, or no entries) is left as it is: stop, don't loop.
  const stuck = new Set<string>();
  // Linear says there is more but gave no cursor to continue from: asking again would read page one a second
  // time and duplicate its entries. Leave it cut, without a request.
  if (hasMore(node.labels) && !cursors.labels) stuck.add("labels");
  if (hasMore(node.relations) && !cursors.relations) stuck.add("relations");
  if (hasMore(node.inverseRelations) && !cursors.inverse) stuck.add("inverse");
  // The three collections move together: one request reads the next page of each that has one.
  for (;;) {
    const more = {
      labels: hasMore(node.labels) && node.labels!.nodes.length < cap && !stuck.has("labels"),
      relations: hasMore(node.relations) && node.relations!.nodes.length < cap && !stuck.has("relations"),
      inverse: hasMore(node.inverseRelations) && node.inverseRelations!.nodes.length < cap && !stuck.has("inverse"),
    };
    if (!more.labels && !more.relations && !more.inverse) break;
    const d = await client.request(ISSUE_COLLECTIONS, {
      id: node.id,
      labelsAfter: cursors.labels,
      relationsAfter: cursors.relations,
      inverseAfter: cursors.inverse,
      withLabels: more.labels,
      withRelations: more.relations,
      withInverse: more.inverse,
      ...(includeArchived ? { includeArchived: true } : {}),
    });
    const got = d.issue;
    if (!got) throw new LinError("not_found", 3, `issue not found: ${node.identifier}`);
    const take = <T,>(key: keyof typeof cursors, into: Page<T> | undefined, page: Page<T> | undefined) => {
      if (!page || !into) return stuck.add(key);
      cursors[key] = append(into, page);
      if (!page.nodes.length || (page.pageInfo.hasNextPage && !cursors[key])) stuck.add(key);
    };
    if (more.labels) take("labels", node.labels, got.labels);
    if (more.relations) take("relations", node.relations, got.relations);
    if (more.inverse) take("inverse", node.inverseRelations, got.inverseRelations);
  }
  if (hasMore(node.labels)) cut.add("labels");
  if (hasMore(node.relations) || hasMore(node.inverseRelations)) cut.add("relations");
}

/** Adds a page to a collection; returns the cursor for the next one. */
function append<T>(into: Page<T>, page: Page<T>): string | null {
  into.nodes.push(...page.nodes);
  into.pageInfo.hasNextPage = page.pageInfo.hasNextPage;
  into.pageInfo.endCursor = page.pageInfo.endCursor ?? null;
  return page.pageInfo.endCursor ?? null;
}
