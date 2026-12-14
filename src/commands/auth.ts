import { VIEWER } from "../api/queries.ts";
import { loadCredentials, profileName, resolveEndpoint } from "../auth/credentials.ts";
import { keychainDelete, keychainSet } from "../auth/keychain.ts";
import type { Command } from "../context.ts";
import { EXIT, LinError, usage } from "../errors.ts";

interface Viewer {
  viewer: { id: string; name: string; email: string; organization: { name: string; urlKey: string } };
}

export const authLogin: Command = {
  id: "auth.login",
  path: ["auth", "login"],
  summary: "Store a Linear API key in the macOS keychain (humans only)",
  options: { "with-token": { type: "boolean" } },
  help: `Examples:
  pbpaste | lin auth login --with-token
  lin auth login --with-token < key.txt

Create a personal API key in Linear: Settings > Account > Security & access.
For agents, prefer a key limited to Read, Create issues and Create comments.
Browser (OAuth) login is planned; this proof of concept takes a key on stdin.`,
  async run(ctx, args) {
    if (!args.values["with-token"]) throw usage("only --with-token is supported", "pbpaste | lin auth login --with-token");
    if (process.stdin.isTTY) throw usage("pipe the key on stdin", "pbpaste | lin auth login --with-token");
    const token = (await new Response(Bun.stdin.stream()).text()).trim();
    if (!token) throw usage("no key on stdin");
    if (/\s/.test(token)) throw usage("the key contains whitespace");
    // Verify before storing, so a typo never lands in the keychain.
    process.env.LINEAR_API_KEY = token;
    const me = await ctx.client.request<Viewer>(VIEWER);
    delete process.env.LINEAR_API_KEY;
    keychainSet(profileName(), token);
    const v = me.viewer;
    if (ctx.json) ctx.out.json({ loggedIn: true, user: v.name, workspace: v.organization.urlKey });
    else ctx.out.line(`Logged in as ${v.name} in ${v.organization.name}. Key stored in the macOS keychain.`);
  },
};

export const authStatus: Command = {
  id: "auth.status",
  path: ["auth", "status"],
  summary: "Show who you are logged in as and where the key comes from",
  options: {},
  help: `Examples:
  lin auth status
  lin auth status --json`,
  async run(ctx) {
    const endpoint = resolveEndpoint();
    let source: string;
    try {
      source = loadCredentials().source;
    } catch (e) {
      if (e instanceof LinError && e.exit === EXIT.auth) {
        if (ctx.json) ctx.out.json({ loggedIn: false, endpoint });
        else ctx.out.line("Not logged in. A human runs: pbpaste | lin auth login --with-token");
        throw new LinError("auth_required", EXIT.auth, "not logged in", undefined, { quiet: true });
      }
      throw e;
    }
    const me = await ctx.client.request<Viewer>(VIEWER);
    const v = me.viewer;
    const out = {
      loggedIn: true,
      user: v.name,
      workspace: v.organization.urlKey,
      source: source === "env" ? "LINEAR_API_KEY" : `keychain (profile ${profileName()})`,
      endpoint,
      requestsRemaining: ctx.stats.rateRemaining ?? null,
      complexityRemaining: ctx.stats.complexityRemaining ?? null,
    };
    if (ctx.json) ctx.out.json(out);
    else {
      ctx.out.line(`Logged in as ${out.user} in ${v.organization.name} (${out.workspace})`);
      ctx.out.line(`key: ${out.source}`);
      ctx.out.line(`endpoint: ${endpoint}`);
      if (out.requestsRemaining !== null) ctx.out.line(`quota left this hour: ${out.requestsRemaining} requests, ${out.complexityRemaining} points`);
    }
  },
};

export const authLogout: Command = {
  id: "auth.logout",
  path: ["auth", "logout"],
  summary: "Remove the stored key from the keychain",
  options: {},
  help: `Examples:
  lin auth logout

Removes the key from the keychain only. To revoke it, delete it in Linear: Settings > Account > Security & access.`,
  async run(ctx) {
    const removed = keychainDelete(profileName());
    if (ctx.json) ctx.out.json({ removed });
    else ctx.out.line(removed ? "Key removed from the keychain." : "No stored key.");
  },
};
