/**
 * The command registry: every command's id, path, summary, flags and help, and nothing else. The code that
 * runs a command lives in its module (src/commands/<group>.ts) and is imported only when that command is
 * dispatched (review v1 L15), so `lin --version`, `--help` and `lin skill` never load the GraphQL
 * documents, the `lin api` policy parser or the install content. Keep this file free of heavy imports:
 * types and src/context.ts only.
 *
 * `bun build --compile --bytecode` emits CommonJS, so no top-level await: modules load inside `run`.
 */
import { FIELDS_OPTION, type Command } from "../context.ts";

/** Wraps a run function that lives in a module loaded on first use. */
function lazy<M>(module: () => Promise<M>, pick: (m: M) => Command["run"]): Command["run"] {
  return async (ctx, args) => pick(await module())(ctx, args);
}

/** Literal paths, so the bundler includes each module (evaluated on first import, not at startup). */
const load = {
  issue: () => import("./issue.ts"),
  team: () => import("./team.ts"),
  api: () => import("./api.ts"),
  open: () => import("./open.ts"),
  agent: () => import("./agent.ts"),
  skill: () => import("./skill.ts"),
  auth: () => import("./auth.ts"),
  contract: () => import("./contract.ts"),
};

/** `issue list --limit` and `issue view --comments-limit`. */
export const MAX_LIMIT = 250;

/** The plan `lin agent start` posts without --plan: keep in step with PHASES in src/run.ts (tested). */
export const DEFAULT_PLAN_TEXT = "Understand the issue; Make changes; Verify; Open PR";

/** Field flags shared by issue create and update. */
const FIELD_OPTIONS = {
  state: { type: "string" },
  assignee: { type: "string" },
  delegate: { type: "string" },
  priority: { type: "string" },
  label: { type: "string", multiple: true },
  project: { type: "string" },
  milestone: { type: "string" },
  cycle: { type: "string" },
  estimate: { type: "string" },
  due: { type: "string" },
  parent: { type: "string" },
  blocks: { type: "string", multiple: true },
  "blocked-by": { type: "string", multiple: true },
  "related-to": { type: "string", multiple: true },
  "dry-run": { type: "boolean" },
} as const;

const DRY_RUN = { "dry-run": { type: "boolean" } } as const;

/** `lin skill install` (uninstall takes two of them). */
const INSTALL_FLAGS = {
  global: { type: "boolean" },
  "no-hooks": { type: "boolean" },
  permissions: { type: "boolean" },
  "hooks-in-settings": { type: "boolean" },
  "agents-md": { type: "boolean" },
  force: { type: "boolean" },
  "dry-run": { type: "boolean" },
} as const;

// ---------------------------------------------------------------------------------------------------------
// issue
export const issueList: Command = {
  id: "issue.list",
  path: ["issue", "list"],
  summary: "List issues, newest activity first",
  noPositionals: true,
  options: {
    ...FIELDS_OPTION,
    ndjson: { type: "boolean" },
    assignee: { type: "string" },
    delegate: { type: "string" },
    blocked: { type: "boolean" },
    "not-blocked": { type: "boolean" },
    blocking: { type: "boolean" },
    "include-archived": { type: "boolean" },
    "include-similar": { type: "boolean" },
    state: { type: "string" },
    team: { type: "string" },
    label: { type: "string", multiple: true },
    project: { type: "string" },
    milestone: { type: "string" },
    cycle: { type: "string" },
    priority: { type: "string" },
    parent: { type: "string" },
    "due-before": { type: "string" },
    "due-after": { type: "string" },
    "updated-since": { type: "string" },
    search: { type: "string" },
    limit: { type: "string" },
    after: { type: "string" },
  },
  help: `Examples:
  lin issue list --assignee me --state open
  lin issue list --team ENG --label bug --priority urgent,high --cycle current
  lin issue list --search "login redirect" --state open --json --fields identifier,title,state

Flags:
  --assignee me|none|<user>  (display name, name or email)    --state open|closed|<type>|<name>
  --delegate me|none|<agent>|<uuid>  (the agent the issue is delegated to; <agent> = an app user by name)
  --blocked | --not-blocked  (an open blocker)    --blocking  (blocks an open issue)
  --team <key>    --label <name> (repeat = all of them; none = no labels)
  --project <name>|none    --milestone <name>    --cycle current|next|none|<n> (needs --team)
  --priority urgent,high (names or 0-4)    --parent <ref>|none (none = top-level)
  --due-before / --due-after  YYYY-MM-DD, today, 7d, 2w (exclusive: the day itself is left out)
  --updated-since  24h, 7d, 2w, YYYY-MM-DD or ISO timestamp
  --search <text>  text + semantic search (Linear allows 30 per minute)
  --include-archived  also archived issues, and archived relations (JSON: relationsIncludeArchived says so)
  --include-similar   also relations.similar (a deprecated Linear type; never affects blocked)
  --limit 1-${MAX_LIMIT} (default 25)    --after <cursor> (pageInfo.endCursor)
  --json  {items, pageInfo}    --ndjson  one issue per line (more: has_next_page warning)
  --fields a,b,c  only these JSON fields (ids = every id)

Names (state, label, project, milestone, user) match exactly or by unique prefix, any case, as in writes.
A user is one of the team's members with --team, else any user in the workspace.`,
  run: lazy(load.issue, (m) => m.runList),
};

export const issueView: Command = {
  id: "issue.view",
  path: ["issue", "view"],
  summary: "Show one issue: description, relations, project, cycle",
  options: {
    ...FIELDS_OPTION,
    comments: { type: "boolean" },
    "comments-limit": { type: "string" },
    "include-archived": { type: "boolean" },
    "include-similar": { type: "boolean" },
  },
  help: `Examples:
  lin issue view ENG-123
  lin issue view @branch                    the issue of the current git branch
  lin issue view ENG-123 --comments --json
  lin issue view ENG-123 --fields identifier,state,relations

Flags:
  --comments          include comments (newest 20)
  --comments-limit N  how many comments
  --include-archived  ask Linear for archived relations too (JSON: relationsIncludeArchived says so)
  --include-similar   also relations.similar (a deprecated Linear type; never affects blocked)
  --json              one JSON object
  --fields a,b,c      only these JSON fields (also: comments, ids)`,
  run: lazy(load.issue, (m) => m.runView),
};

export const issueCreate: Command = {
  id: "issue.create",
  path: ["issue", "create"],
  summary: "Create an issue",
  noPositionals: true,
  options: {
    ...FIELDS_OPTION,
    team: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    "description-file": { type: "string" },
    id: { type: "string" },
    ...FIELD_OPTIONS,
  },
  help: `Examples:
  lin issue create --team ENG --title "Fix login loop" --assignee me --priority high --label bug
  echo "Steps..." | lin issue create --team ENG --title "Crash on save" --description-file -
  lin issue create --team ENG --title "Crash on save" --description-file - <<'EOF'
  Steps to reproduce...
  EOF
  lin issue create --team ENG --title "Follow-up" --parent ENG-12 --blocked-by ENG-12 --due 7d

Flags:
  --team <key> --title <text>   required
  --description <md>|-          markdown, or - for stdin
  --description-file <path>|-   the markdown from a file, or - for stdin (not with --description).
                                Read from a file or stdin, the text never appears in the process list
  --state <name|type>  --assignee me|<user>  --delegate <agent>|<uuid>  --priority urgent|high|medium|low|0-4
  --label <name> (repeat)  --project <name>  --milestone <name> (needs --project)
  --cycle current|next|<n>  --estimate <n>  --due YYYY-MM-DD|7d  --parent <ref>
  --blocks <ref>  --blocked-by <ref>  --related-to <ref>   (repeatable, same request)
  --id <uuid>   retry a create that may have landed: the id from the failed attempt's error
  --dry-run (print the mutation, send nothing)`,
  run: lazy(load.issue, (m) => m.runCreate),
};

export const issueUpdate: Command = {
  id: "issue.update",
  path: ["issue", "update"],
  summary: "Change one or more issues (state, assignee, labels, project, cycle, relations...)",
  options: {
    ...FIELDS_OPTION,
    title: { type: "string" },
    description: { type: "string" },
    "description-file": { type: "string" },
    "add-label": { type: "string", multiple: true },
    "remove-label": { type: "string", multiple: true },
    ...FIELD_OPTIONS,
  },
  help: `Examples:
  lin issue update ENG-123 --state "In Progress" --assignee me
  lin issue update ENG-123 --add-label bug --due none --blocks ENG-124
  lin issue update ENG-1 ENG-2 OPS-7 --state completed     several issues, several teams
  lin issue update ENG-123 --description-file - <<'EOF'
  New description...
  EOF

Flags:
  --state <name|type>  --assignee me|none|<user>  --delegate <agent>|<uuid>|none
  --priority urgent|high|medium|low|0-4
  --title <text>  --description <md>|-   (one issue only)
  --description-file <path>|-   the markdown from a file, or - for stdin (not with --description; one issue only).
                                Read from a file or stdin, the text never appears in the process list
  --label <name> (repeat; replaces all; none clears)  --add-label  --remove-label
  --project <name>|none  --milestone <name>|none  --cycle current|next|<n>|none
  --estimate <n>|none  --due YYYY-MM-DD|7d|none  --parent <ref>|none
  --blocks <ref>  --blocked-by <ref>  --related-to <ref>   (one issue only)
  --dry-run

A <user> is a member of the issue's team: display name, name or email (exact or unique prefix).
Prints one line per updated issue (--json: {items, pageInfo}), however many refs.
Several refs: grouped by team, every name checked before any write, one request.
Exit 8 (partial_failure) lists what landed if only some groups were applied.`,
  run: lazy(load.issue, (m) => m.runUpdate),
};

export const issueStart: Command = {
  id: "issue.start",
  path: ["issue", "start"],
  summary: "Assign an issue to me, move it to started, print its branch",
  options: { ...FIELDS_OPTION, checkout: { type: "boolean" }, "dry-run": { type: "boolean" } },
  help: `Examples:
  lin issue start ENG-123              prints the branch name
  lin issue start ENG-123 --checkout   also creates or switches to that git branch
  git switch -c "$(lin issue start ENG-123)"

Assigns you and moves the issue to the team's first "started" state (e.g. In Progress).
One request when the team is cached.

Flags:
  --checkout   git switch (creating the branch from HEAD if needed); no shell involved
  --json       the issue plus the branch    --dry-run`,
  run: lazy(load.issue, (m) => m.runStart),
};

export const issueComment: Command = {
  id: "issue.comment",
  path: ["issue", "comment"],
  summary: "Add a comment to an issue",
  options: { body: { type: "string" }, "body-file": { type: "string" }, id: { type: "string" }, "dry-run": { type: "boolean" } },
  help: `Examples:
  lin issue comment ENG-123 --body "Fixed in #42"
  lin issue comment ENG-123 --body-file - <<'EOF'
  Fixed in #42. Long text, quotes and $signs are safe here.
  EOF
  git log -1 --format=%B | lin issue comment @branch --body-file -

Flags:
  --body <md>|-       the text; - reads stdin. Exactly one of --body and --body-file is required
  --body-file <path>|-  the text from a file, or - for stdin. Read from a file or stdin, the text never
                      appears in the process list
  --id <uuid>     retry a comment that may have landed: the id from the failed attempt's error
  --dry-run`,
  run: lazy(load.issue, (m) => m.runComment),
};

// ---------------------------------------------------------------------------------------------------------
// team
export const team: Command = {
  id: "team",
  path: ["team"],
  summary: "List teams, or show one team's states, labels and members",
  options: {},
  help: `Examples:
  lin team            list teams (key, name)
  lin team ENG        workflow states with types, labels, members
  lin team ENG --json   ids too: states, labels, members

Labels inside a group print as Group/Label (what --label takes); groups themselves can't be assigned.
At most 50 states, labels and members are shown; "(more not shown)" says when there are more
(--json: "incomplete" lists them). Without a key, every team is listed.`,
  run: lazy(load.team, (m) => m.run),
};

// ---------------------------------------------------------------------------------------------------------
// contract
export const contract: Command = {
  id: "contract",
  path: ["contract"],
  noPositionals: true,
  summary: "Show the JSON contract number, its schemas, and every command and flag",
  options: { schema: { type: "string" } },
  help: `Examples:
  lin contract                   the contract number and the schema names
  lin contract --json            {contract, version, schemas, globalFlags, commands}
  lin contract --schema issue    the JSON Schema of an issue object (also: error, warning, ...)

A program that reads lin's JSON output should check "contract" once at start-up and refuse to run on a
number it does not know. It changes only when a change breaks callers (docs/CONTRACT.md).

Flags:
  --schema <name>   print that schema as JSON; an unknown name is exit 2 with the valid names`,
  run: lazy(load.contract, (m) => m.run),
};

// ---------------------------------------------------------------------------------------------------------
// api
export const api: Command = {
  id: "api",
  path: ["api"],
  summary: "Send raw GraphQL (read-only unless --allow-mutation)",
  options: {
    var: { type: "string", multiple: true },
    "vars-json": { type: "string" },
    operation: { type: "string" },
    "allow-mutation": { type: "boolean" },
    "dry-run": { type: "boolean" },
  },
  help: `Examples:
  lin api '{ viewer { name email } }'
  lin api 'query($id: String!) { issue(id: $id) { title } }' --var id=ENG-123
  lin api - --vars-json '{"first": 5}' < query.graphql
  lin api 'mutation { commentCreate(input: {issueId: "…", body: "hi"}) { success } }' --allow-mutation
  lin api "$DOC" --operation Mine --dry-run     classify only, send nothing

Prints the response's data object as JSON (indented on a terminal).

Flags:
  --var k=v          repeatable; the value is JSON if it parses (5, true, ["a"]), else a string
  --vars-json JSON   an object of variables; --var wins on the same key
  --operation NAME   which operation to run when the document has several
  --allow-mutation   needed for any mutation
  --dry-run          print the classification and send nothing

Policy (from a real GraphQL parse; aliases, fragments and variables don't hide anything):
  queries run; subscriptions are refused; mutations need --allow-mutation (else exit 2).
  Only a short reviewed list of mutations is non-destructive (issueCreate, issueUpdate,
  commentCreate, issueRelationCreate, attachmentLinkURL, …; see docs/AUTH.md), and only without
  destructive arguments (trashed, teamId on an update, subscriberIds, createAsUser, …).
  Anything else, and selecting a secret field (Webhook.secret, …), needs a person to type the
  operation name at an interactive terminal. Without one: exit 4 confirmation_required.
This is a speed bump, not a security boundary (a fake terminal passes it): your key's scopes are.`,
  run: lazy(load.api, (m) => m.run),
};

// ---------------------------------------------------------------------------------------------------------
// open
export const open: Command = {
  id: "open",
  path: ["open"],
  summary: "Open an issue in the Linear app or the browser",
  options: {
    web: { type: "boolean" },
    print: { type: "boolean" },
  },
  help: `Examples:
  lin open ENG-123            the Linear desktop app if installed, else the browser
  lin open ENG-123 --web      always the browser
  lin open ENG-123 --print    print the URL, open nothing
  lin open https://linear.app/acme/issue/ENG-123/title
  lin open @branch            the issue of the current git branch

Without a terminal (agents, pipes) it only prints the URL: opening windows from an agent is a surprise.
The URL is built locally (the workspace key is cached for a day), so a typo'd ID is not checked.
With --json: {"url": "...", "opened": "app"|"browser"|null}.`,
  run: lazy(load.open, (m) => m.run),
};

// ---------------------------------------------------------------------------------------------------------
// agent
export const agentStart: Command = {
  id: "agent.start",
  path: ["agent", "start"],
  summary: "Show this coding run on the issue as one live comment",
  options: { plan: { type: "string" }, agent: { type: "string" }, ...DRY_RUN },
  help: `Examples:
  lin agent start ENG-123
  lin agent start ENG-123 --plan "Reproduce; Fix; Add test" --agent "Claude Code"

Posts one comment on the issue and keeps editing it: plan, status, notes, summary.
One run per git worktree. Running start again for the same issue reuses the comment,
including one that lin's harness hooks started.

Flags:
  --plan "a; b; c"   steps (default: ${DEFAULT_PLAN_TEXT})
  --agent <name>     shown in the comment (default: $LIN_AGENT_NAME or the detected harness)
  --dry-run          print the comment it would post; change nothing`,
  run: lazy(load.agent, (m) => m.runStart),
};

export const agentPlan: Command = {
  id: "agent.plan",
  path: ["agent", "plan"],
  summary: "Replace the plan, tick steps or add a note",
  options: {
    done: { type: "string", multiple: true },
    active: { type: "string" },
    note: { type: "string" },
    ...DRY_RUN,
  },
  help: `Examples:
  lin agent plan "Reproduce" "Fix" "Add test"     replace the plan
  lin agent plan --done 1 --active 2               tick step 1, work on step 2
  lin agent plan --note "Root cause: stale token"  add a short note

Steps are numbered from 1. Updates the run's comment in place (--dry-run: print it instead).
Your plan wins over the automatic one from hooks and harness task lists.`,
  run: lazy(load.agent, (m) => m.runPlan),
};

export const agentEnd: Command = {
  id: "agent.end",
  path: ["agent", "end"],
  noPositionals: true,
  summary: "Finish the run with a summary (or an error)",
  options: { summary: { type: "string" }, error: { type: "string" }, pr: { type: "string" }, ...DRY_RUN },
  help: `Examples:
  lin agent end --summary "Fixed the redirect loop; added a regression test" --pr https://github.com/o/r/pull/42
  lin agent end --error "Could not reproduce on main"

Flags:
  --summary <md>|-   what was done (ticks every step; at most 4000 characters)
  --error <text>     why the run stopped
  --pr <url>         link a pull request
  --dry-run          print the final comment; change nothing

Only end finishes a run: when the harness session closes, hooks mark it Paused instead.`,
  run: lazy(load.agent, (m) => m.runEnd),
};

// ---------------------------------------------------------------------------------------------------------
// skill
export const skill: Command = {
  id: "skill",
  path: ["skill"],
  noPositionals: true,
  summary: "Print the short guide for agents",
  options: { topic: { type: "string" } },
  help: `Examples:
  lin skill                        print the primer (paste it into CLAUDE.md or AGENTS.md)
  lin skill --topic agent          showing a coding run on its issue, and what the hooks do
  lin skill --topic permissions    allow/ask/deny recipes for Claude Code, Codex and OpenCode
  lin skill install claude-code --global    install the skill (and hooks) for a harness`,
  run: lazy(load.skill, (m) => m.runShow),
};

export const skillInstall: Command = {
  id: "skill.install",
  path: ["skill", "install"],
  summary: "Install the linear-cli skill (and hooks) for a coding agent",
  options: INSTALL_FLAGS,
  help: `Examples:
  lin skill install claude-code --global          skill + hooks for your user account
  lin skill install codex --global --dry-run      show every change as a diff, write nothing
  lin skill install opencode                       project skill in this repo (no hooks)

Then, in each repo whose runs should show on Linear: lin agent hook enable

Flags:
  --global              user level (~/.claude, ~/.codex + ~/.agents, ~/.config/opencode); default: this repo
  --no-hooks            skill and instructions only
  --permissions         Claude Code: merge the allow/ask/deny recipe into settings
  --hooks-in-settings   Claude Code: hooks in ~/.claude/settings.json instead of a skills-dir plugin
  --agents-md           Codex project install: add the lin block to the repo's AGENTS.md
  --force               overwrite files lin wrote that someone has since edited
  --dry-run             print diffs, change nothing

Re-running is safe: unchanged files stay untouched. For humans: agents should not run this.`,
  run: lazy(load.skill, (m) => m.runInstall),
};

export const skillUninstall: Command = {
  id: "skill.uninstall",
  path: ["skill", "uninstall"],
  summary: "Remove what lin skill install wrote",
  options: { global: INSTALL_FLAGS.global, "dry-run": INSTALL_FLAGS["dry-run"] },
  help: `Examples:
  lin skill uninstall claude-code --global
  lin skill uninstall codex --global --dry-run

Removes lin's files, its entries in shared config and its AGENTS.md block. Files you edited are kept
(and listed). Shared files are never deleted. Running it twice is a no-op.`,
  run: lazy(load.skill, (m) => m.runUninstall),
};

// ---------------------------------------------------------------------------------------------------------
// auth
export const authLogin: Command = {
  id: "auth.login",
  path: ["auth", "login"],
  noPositionals: true,
  summary: "Log in: browser (OAuth), or an API key on stdin (humans only)",
  options: {
    "with-token": { type: "boolean" },
    start: { type: "boolean" },
    complete: { type: "string" },
    session: { type: "string" },
    scopes: { type: "string" },
    "no-browser": { type: "boolean" },
  },
  help: `Examples:
  lin auth login                          # browser, OAuth with PKCE; waits up to 5 minutes
  lin auth login --scopes read            # read-only login
  pbpaste | lin auth login --with-token   # a personal API key instead

Without a local browser (SSH, agents):
  lin auth login --start --json           # prints {url, session}; open the URL anywhere
  lin auth login --complete -             # paste the address the browser ends on (stdin)
  lin auth login --complete '<url>' [--session <id>]

Scopes default to read,issues:create,comments:create; --scopes overrides (write,
timeSchedule:write also allowed; never admin). Tokens go to the keychain and
refresh themselves. A personal API key: Settings > Account > Security & access.
For agents, prefer a key limited to Read, Create issues and Create comments.`,
  run: lazy(load.auth, (m) => m.runLogin),
};

export const authStatus: Command = {
  id: "auth.status",
  path: ["auth", "status"],
  noPositionals: true,
  summary: "Show who you are logged in as, the credential type, scopes and expiry",
  options: {},
  help: `Examples:
  lin auth status
  lin auth status --json`,
  run: lazy(load.auth, (m) => m.runStatus),
};

export const authLogout: Command = {
  id: "auth.logout",
  path: ["auth", "logout"],
  noPositionals: true,
  summary: "Revoke the stored login at Linear and remove it from the keychain",
  options: { "local-only": { type: "boolean" } },
  help: `Examples:
  lin auth logout
  lin auth logout --local-only     # remove here, do not contact Linear

OAuth logins are revoked at Linear (refresh token, then access token), then deleted.
If Linear does not confirm, the login is still deleted here, and lin exits 8 with revoked:false.
API keys cannot be revoked by lin: delete them in Settings > Account > Security & access.`,
  run: lazy(load.auth, (m) => m.runLogout),
};

