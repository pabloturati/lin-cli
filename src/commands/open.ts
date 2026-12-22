import { spawnSync } from "node:child_process";
import { ISSUE_ID, VIEWER } from "../api/queries.ts";
import { HOUR } from "../cache.ts";
import { one, type Context, type Parsed } from "../context.ts";
import { EXIT, LinError } from "../errors.ts";
import { resolveRef } from "../branch.ts";
import { isUuid, issueRef } from "../refs.ts";

const URL_WORKSPACE = /linear\.app\/([^/?#]+)\/issue\//;

/** Runs the OS opener; true when it says it worked. Injected in tests so nothing is ever launched. */
export type Launcher = (target: string) => boolean;

export const systemLauncher: Launcher = (target) => {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "linux" ? "xdg-open" : undefined;
  if (!cmd) return false;
  // An argument vector, never a shell: the URL is built from validated parts, but stay strict anyway.
  return spawnSync(cmd, [target], { stdio: "ignore", timeout: 10_000 }).status === 0;
};

/** `https://linear.app/acme/issue/ENG-1` → `linear://linear.app/acme/issue/ENG-1` (research 13 §3). */
export const appUrl = (webUrl: string) => webUrl.replace(/^https:\/\//, "linear://");

/**
 * Desktop app first (macOS only: the app registers `linear://` at runtime), then the browser.
 * Returns where it opened, or null if nothing could be opened.
 */
export function openIssueUrl(
  webUrl: string,
  opts: { web: boolean; platform: NodeJS.Platform },
  launch: Launcher,
): "app" | "browser" | null {
  if (!opts.web && opts.platform === "darwin" && launch(appUrl(webUrl))) return "app";
  return launch(webUrl) ? "browser" : null;
}

/** The workspace url key, from the viewer query, cached for a day. */
async function workspaceKey(ctx: Context): Promise<string> {
  return ctx.cache.through("workspace", 24 * HOUR, async () => {
    const d = await ctx.client.request<{ viewer: { organization: { urlKey: string } } }>(VIEWER);
    return d.viewer.organization.urlKey;
  });
}

/**
 * Builds the web URL with no request for an issue URL, one cached lookup for ENG-123 or @branch (plus
 * issueVcsBranchSearch while the team key isn't cached), one request for a UUID.
 */
export async function issueWebUrl(ctx: Context, raw: string): Promise<string> {
  const fromUrl = raw.match(URL_WORKSPACE)?.[1];
  const ref = fromUrl ? issueRef(raw) : await resolveRef(ctx, raw);
  if (fromUrl) return `https://linear.app/${fromUrl}/issue/${ref}`;
  if (isUuid(ref)) {
    // No identifier to build from: ask Linear for the issue's own URL.
    const d = await ctx.client.request<{ issue: { identifier: string; url: string } | null }>(ISSUE_ID, { id: ref });
    if (!d.issue) throw new LinError("not_found", EXIT.notFound, `issue not found: ${raw}`);
    const ws = d.issue.url.match(URL_WORKSPACE)?.[1] ?? (await workspaceKey(ctx));
    return `https://linear.app/${ws}/issue/${d.issue.identifier}`;
  }
  return `https://linear.app/${await workspaceKey(ctx)}/issue/${ref}`;
}

/** `lin open`: flags and help are in src/commands/index.ts (open). */
export async function run(ctx: Context, args: Parsed): Promise<void> {
  const url = await issueWebUrl(ctx, one(args, "issue reference (ENG-123, a UUID, an issue URL or @branch)"));
  const show = (opened: "app" | "browser" | null) =>
    ctx.out.line(ctx.json ? JSON.stringify({ url, opened }) : url);
  if (args.values.print || !process.stdout.isTTY) return show(null);
  const opened = openIssueUrl(url, { web: Boolean(args.values.web), platform: process.platform }, systemLauncher);
  if (!opened) ctx.warn("browser_unavailable", "could not open a browser; here is the URL", { url });
  show(opened);
}
