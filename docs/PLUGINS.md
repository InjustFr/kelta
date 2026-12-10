# Kelta — Extensibility: tools, triggers, plugins

Three tiers, none of which keeps a background runtime alive (zero memory when unused):

1. **Tools** — declarative PTY commands (lazydocker, lazygit, k9s) or web tools (sl web / ISL, dashboards).
2. **Triggers** — declarative `event → match → actions` rules (Kelta's hooks), including reactions to Claude Code hooks.
3. **Plugins** — a directory with `kelta-plugin.toml` contributing tools, triggers, commands, keybindings, session templates, settings and **custom screens** (sandboxed iframes talking to a permission-checked host API).

Tools, triggers, commands and session templates use the **same schema** in `config.toml`, project files, repo-local `.kelta/config.toml` (trust-gated) and plugin manifests. Types live in `kelta-proto::ext` (`ToolDef`, `TriggerDef`, `ActionDef`, `CommandDef`, `PluginManifest`, `ScreenDef`, `PluginMethod`, `Permission`), JSON Schemas in `schema/tool.schema.json`, `schema/trigger.schema.json`, `schema/plugin-manifest.schema.json` (generated, CI drift-checked).

**Provider plugins (KPP, §9):** a plugin can also ship a process speaking JSON-RPC 2.0 over stdio that serves **tracker or code-host accounts** through the same `Tracker`/`CodeHost` traits as the built-in providers, spawned on first use only. Not built: WASM logic plugins.

---

## 1. Placeholders

As in SETTINGS.md §6: `{project.id|name|root}`, `{repo.id|path|name}`, `{worktree}`, `{branch}`, `{base}`, `{ticket.key|title|url|file}`, `{pr.url|number|head|base|title}`, `{session.id|name|cwd}`, `{work.id|port}` (the work item), `{sid8}`, `{run}`, `{port}`, `{config_dir}`, `{data_dir}`, `{plugin.dir}`, `{settings.<key>}` (plugin's own namespace), `{event.<path>}`, `{payload.<path>}` (triggers). Filters `|slug`, `|shell`, `|json`; fallback `{a|b}`. Unknown placeholders are load-time errors. Values are substituted **per argv element** (no shell parsing).

## 2. Tools

```rust
pub struct ToolDef {
  pub id: String,                      // [a-z0-9-]; plugin tools are namespaced "<plugin>/<id>"
  pub label: String, pub icon: Option<String>, pub description: Option<String>,
  pub kind: ToolKind,                  // pty (default) | web | external (detached launch, never tracked or killed; no pane)
  // pty
  pub command: Option<String>, pub args: Vec<String>, pub cwd: Option<String>, pub env: BTreeMap<String, String>,
  pub close_on_exit: CloseOnExit,      // never | on_success | always (default never → exit banner + Relaunch)
  pub scrollback: Option<u32>,
  // web
  pub url: Option<String>,             // static URL (no server)
  pub start: Option<WebStart>,         // server launcher
  pub embed: EmbedMode,                // auto | iframe | proxy | external (default: web.embed_default)
  pub url_is_secret: bool,             // never logged / shown in chrome (default true when start is set)
  pub lifecycle: WebLifecycle,         // on_close (default) | on_project_close | never
  pub keep_alive: Option<bool>,        // keep iframe while its pane is mounted but hidden (None = web.keep_alive)
  // common
  pub check: Option<Vec<String>>,      // argv run by tool_check; exit 0 = installed
  pub install_hint: Option<String>,
  pub placement: Placement,            // split_right (default) | split_down | new_tab | replace_focused | focused
  pub scope: ToolScope,                // work (default: one per work item, else per project) | project (one tab per project) | user (one tab on Home); SETTINGS [[tools]]
  pub keybinding: Option<Chord>,
  pub autostart: bool,                 // open when its project opens (default false)
  pub enabled: bool,                   // default true
}
pub struct WebStart { pub command: String, pub args: Vec<String>, pub cwd: Option<String>, pub env: BTreeMap<String,String>,
  pub ready: Ready,                    // { stdout_json = "url" } | { stdout_regex = "http://\\S+" } | { port_open = true }
  pub ready_timeout_ms: u64,           // default 10000
  pub stop: StopSpec }                 // { signal = "TERM", grace_ms = 3000 } | { command = [...] }
```

Behaviour (kelta-plugins `tools`):
- **PTY tool** → `CoreApi::session_spawn(kind = Tool{tool_id})`, cwd/args/env expanded; a normal session (attention, restore = Relaunch).
- **Web tool** → server spawned with `tokio::process` (not a PTY; stdout/stderr captured into a 64 KiB ring for the log view); readiness read from the stdout stream (no polling; `port_open` tries `connect()` after each stdout line and on backoff 100/200/400 ms … ≤ `ready_timeout_ms`); `{port}` is a free loopback port reserved by Kelta. Then `embed`:
  - `auto`: HEAD probe; no `X-Frame-Options` and no `frame-ancestors` → `iframe`, else `proxy`.
  - `proxy`: `http://127.0.0.1:<listener-port>/proxy/<128-bit instance>/…` reverse proxy to the tool's loopback origin, served by kelta-plugins on its own loopback listener per instance (a distinct origin per web tool; started on first open, stopped with the instance); strips `X-Frame-Options` and CSP `frame-ancestors`; passes WebSocket upgrades; rewrites `Location` headers to the proxy prefix.
  - `external`: opens the system browser (url via `open_external`).
- **Plugin web tools** need `sessions.spawn` (+ `exec:<cmd>` for `start`), and their rendered URL needs `net:<host>` (§5) unless it is loopback: checked before Kelta opens it or sends the `auto` HEAD probe, so a non-granted host is `PermissionDenied` with no request sent. Tools from settings are not gated.
- Server process killed per `lifecycle` (process group, `stop` spec). Exit → pane shows exit code + log tail + **Relaunch**.

### 2.1 Example: lazydocker (PTY)
```toml
[[tools]]
id = "lazydocker"
label = "Docker"
icon = "container"
kind = "pty"
command = "lazydocker"
cwd = "{repo.path|project.root}"
check = ["lazydocker", "--version"]
install_hint = "brew install lazydocker  |  go install github.com/jesseduffield/lazydocker@latest"
close_on_exit = "never"
scrollback = 500
placement = "split_down"
```

### 2.2 Example: lazygit opening files in the tab's nvim
```toml
[[tools]]
id = "lazygit"
label = "Git"
kind = "pty"
command = "lazygit"
cwd = "{worktree|repo.path}"
env = { LG_CONFIG_FILE = "{data_dir}/lazygit-kelta.yml" }   # Kelta generates it: os.editAtLine → "kelta-ctl editor-open {{filename}}:{{line}}"
check = ["lazygit", "--version"]
```

### 2.3 Example: Sapling ISL (`sl web`, web tool)
```toml
[[tools]]
id = "isl"
label = "Sapling ISL"
icon = "git-branch"
kind = "web"
start = { command = "sl", args = ["web", "--no-open", "--foreground", "--json", "--port", "{port}", "--cwd", "{repo.path}"],
          ready = { stdout_json = "url" }, ready_timeout_ms = 10000, stop = { signal = "TERM", grace_ms = 3000 } }
embed = "auto"
url_is_secret = true          # the URL carries ISL's token
lifecycle = "on_close"
check = ["sl", "--version"]
install_hint = "https://sapling-scm.com/docs/introduction/installation"
```

### 2.4 Example: static dashboard
```toml
[[tools]]
id = "grafana"
kind = "web"
url = "http://localhost:3000/d/abc"
embed = "auto"
```

---

## 3. Triggers (hooks)

```rust
pub struct TriggerDef {
  pub id: String, pub description: Option<String>,
  pub on: String,                       // event name or glob ("pr.*", "custom.*")
  pub r#match: BTreeMap<String, Matcher>, // dotted path into {event, payload, project, session, ticket, pr, app}
  pub r#do: Vec<ActionDef>,             // run in order; trigger stops on first failing action unless continue_on_error
  pub blocking: bool,                   // only honoured on *.before_* events (30 s cap)
  pub debounce_ms: Option<u64>,         // one-shot, armed by the event
  pub continue_on_error: bool,
  pub allow_send_keys: bool,            // required for send_keys actions
  pub enabled: bool,
}
pub enum Matcher { Str(String) /* exact; "glob:…" ; "re:…" ; "!…" negation */, Bool(bool), Num(f64), AnyOf(Vec<Matcher>) }
```

- No expression language: a payload path matches if its value equals / globs / regexes the matcher; a list = any-of; `!` prefix negates. Missing path → no match.
- Triggers run in parallel; actions within a trigger sequentially (async). Each run is logged (`trigger_log`, last 1000) with depth and outcome.
- **Guards:** chain depth ≤ 4 (events emitted by actions carry `chain`); a trigger never fires twice within one chain; rate limit 10 runs / 60 s per trigger (excess logged as `rate_limited`); `send_keys` needs `allow_send_keys = true` and is limited to 1 per 2 s per session.
- **Blocking pre-events** (`ticket.before_start`, `work.before_finish`, `pr.before_create`): a `run` action with non-zero exit or stdout JSON `{"veto": "reason"}` aborts the operation with that reason; `{"patch": {...}}` may patch the plan (only `branch`, `template_id`, `claude.prompt`).
- Origins: global, project, repo-local (trusted only), plugin (`<plugin>/<id>`, needs the plugin's permissions for its actions).

### 3.1 Action types (`ActionDef`, tag `action`)

| Action | Fields | Effect | Plugin permission |
|---|---|---|---|
| `notify` | `title`, `body?`, `urgency? (low\|normal\|critical)` | desktop notification (respects quiet hours) | `notify` |
| `toast` | `text`, `level?` | in-app toast | — |
| `run` | `command`, `args?`, `cwd?`, `env?`, `stdin? = "event"\|"none"`, `timeout_ms? = 60000`, `show? = none\|toast_on_error\|pane` | background exec (no shell; `sh -c` must be explicit) with the login shell's `PATH` (a Dock-launched Kelta finds `kubectl`, `gh`, Homebrew tools; a plugin's `env` cannot set `PATH`, `DYLD_*` or `LD_*`); output to trigger log; `pane` runs it in a visible session instead | `exec:<command>` |
| `spawn_session` | `template? \| command+args`, `cwd?`, `placement?`, `focus? = false` | new session in the event's project; use `template` for a Claude session (hooks, status, its own MCP), `command = "claude"` is a plain command with none of them | `sessions.spawn` |
| `send_keys` | `session = "{event.session_id}"\|"claude"\|"editor"`, `text`, `bracketed? = true` | writes into a PTY | `terminal.write` |
| `open_tool` | `tool`, `placement?` (default: the tool's) | `tool_open` | `sessions.spawn` |
| `open_screen` | `plugin?`, `screen`, `params?`, `placement?` | opens a plugin screen in the run's project (Home without one); every string in `params` is a template, delivered expanded in `kelta:init.params` (e.g. `params = { ticket = "{ticket.key}", work = "{work.id}" }`) | `ui.open` |
| `start_work` | `ticket = "{ticket.key}"`, `project?` | opens StartWorkPlan (preview unless `work.plan_preview=false`) | `tickets.read`,`sessions.spawn` |
| `transition_ticket` | `to_category?` \| `to_name?` | via provider transitions | `tickets.write` |
| `comment_ticket` | `body` | Markdown comment | `tickets.write` |
| `assign_ticket` | `to = "me"\|"none"` | | `tickets.write` |
| `http` | `url`, `method? = POST`, `headers?`, `body? (Template; default event JSON)`, `secret_headers? = {Header = <secret>}` (§5.1), `timeout_ms? = 10000` | outbound request | `net:<host>` |
| `focus` | `project?`, `session?` | focuses window/project/session | `ui.open` |
| `set_attention` | `session`, `level` | | `sessions.write` |
| `prompt` | `text`, `yes = [ActionDef]`, `no? = [ActionDef]` | in-app confirm toast with buttons | — |
| `command` | `id` | run a contributed command | (that command's) |
| `fix_checks` | — | on a `pr.*` event: sends the PR's failed checks to its work item's Claude, as Enter on Checks failed does (held until a busy Claude stops). Once per head SHA and failed-check set; skipped (debug log) without an open work item, a Claude, or its status hooks; over the item's `claude.budget_usd`, a toast instead. Opt-in: nothing is sent without a key press unless a trigger says so | `terminal.write` |
| `run_workflow` | `workflow`, `ticket?` (template, e.g. `"{ticket.key}"`) | starts a workflow run as `w` / "Run <label>" do: with `ticket`, `workflow_run` on it (claims it, phase on its row, `ask` buttons; a run live on it is returned, not started twice), else the `on = "global"` `[[workflows]]` entry in the event's project (`kelta-ctl emit --project` sets it on `custom.*` events). MCP `run_workflow` starts the same runs from a Claude (FLOW §4.8). The trigger log records the run's session | `sessions.spawn`, `terminal.write` (+ `tickets.read` with `ticket`) |

A command's `when` decides where the palette offers it: `terminal` with a focused terminal pane; `ticket` /
`review` with a ticket / review detail pane focused, run with that ticket / PR; `work` with a focused work
item tab, run with that item (as a work action, §4); `always` (or none) everywhere. Ticket, review and work
commands are hidden on list panes and while the Queue or another global view is shown (no single subject).

### 3.2 Examples

Triggers that run and follow orchestrators: [Orchestrators](user/orchestrators.md#trigger-recipes).

```toml
# Notify when Claude needs me in a background project
[[triggers]]
id = "claude-needs-me"
on = "session.status_changed"
match = { "payload.status" = ["needs_input", "waiting_user"], "session.visible" = false }
do = [ { action = "notify", title = "{project.name}: {session.name}", body = "{payload.preview}", urgency = "critical" } ]

# Start the DB when work starts on a shop ticket, then show lazydocker
[[triggers]]
id = "start-db"
on = "ticket.started"
match = { "project.id" = "shop" }
do = [
  { action = "run", command = "docker", args = ["compose", "up", "-d", "db"], cwd = "{worktree}", show = "toast_on_error" },
  { action = "open_tool", tool = "lazydocker", placement = "split_down" },
]

# Veto starting work when the main checkout is dirty
[[triggers]]
id = "guard-dirty-main"
on = "ticket.before_start"
blocking = true
do = [ { action = "run", command = "sh", args = ["-c", "git -C {repo.path|shell} diff --quiet || echo '{\"veto\":\"main checkout is dirty\"}'"] } ]

# React to a raw Claude Code hook: run clippy after Claude edits Rust files
[[triggers]]
id = "clippy-after-edit"
on = "claude.file_edited"
match = { "payload.path" = "glob:*.rs" }
debounce_ms = 1500
do = [ { action = "run", command = "cargo", args = ["clippy", "-q"], cwd = "{session.cwd}", show = "toast_on_error" } ]

# Red CI on my PR (an errored rollup too); Enter on its Checks failed row sends the failures to Claude
[[triggers]]
id = "red-ci"
on = "pr.ci_changed"
match = { "payload.state" = ["failure", "error"] }
do = [ { action = "notify", title = "Checks failed: {payload.review.title}", body = "{payload.review.url}", urgency = "critical" } ]

# No key at all: every red CI run on my PR goes to the owning Claude by itself
[[triggers]]
id = "fix-red-ci"
on = "pr.ci_changed"
match = { "payload.state" = "failure" }
do = [{ action = "fix_checks" }]

# Keep one prepared ticket ahead: when a ticket moves to In Review, run a global workflow (a guard first)
[[triggers]]
id = "prepare-next-ticket"
on = "ticket.transitioned"
match = { "payload.to.name" = "In Review" }
do = [
  { action = "run", command = "/path/to/buffer-not-full" },
  { action = "run_workflow", workflow = "next-ticket" },
]

# A run is blocked or failed: tell me once (work.updated fires on every later update)
[[triggers]]
id = "run-needs-me"
on = "run.state_changed"
match = { "payload.state" = ["blocked", "failed"] }
do = [{ action = "notify", title = "{ticket.key}: run {payload.state}", body = "{payload.note}", urgency = "critical" }]

# A run handed its item over (`report_progress state=done`, or `release_ticket`)
[[triggers]]
id = "run-done"
on = "run.state_changed"
match = { "payload.state" = "done" }
do = [{ action = "notify", title = "{ticket.key} handed over", body = "{payload.phase}" }]

# Chain the next run when one is done (a guard first, as above)
[[triggers]]
id = "next-on-done"
on = "run.state_changed"
match = { "payload.state" = "done" }
do = [
  { action = "run", command = "/path/to/buffer-not-full" },
  { action = "run_workflow", workflow = "next-ticket" },
]

# Merge → done + offer cleanup
[[triggers]]
id = "done-on-merge"
on = "pr.merged"
match = { "payload.linked_tickets" = "re:.+" }
do = [
  { action = "transition_ticket", to_category = "done" },
  { action = "prompt", text = "Remove worktree for {ticket.key}?", yes = [ { action = "command", id = "kelta.work.finish" } ] },
]

# Deploy hook with a token from Settings (plugin trigger; `qa_token` is an `x-kelta-secret` setting, §5.1)
[[contributes.triggers]]
id = "deploy-qa"
on = "custom.deploy_finished"
do = [ { action = "http", url = "https://qa.example.com/run", secret_headers = { Authorization = { setting = "qa_token", format = "Bearer {secret}" } } } ]
```

```toml
# Global run from cron: `0 8 * * 1-5  kelta-ctl emit custom.morning --project shop`
[[triggers]]
id = "morning-prepare"
on = "custom.morning"
do = [{ action = "run_workflow", workflow = "next-ticket" }]
```

External events: `kelta-ctl emit custom.deploy_finished --json '{"env":"staging"}' [--project shop]` publishes `custom.deploy_finished` (only `custom.*` names accepted from the CLI); `--project` (an unknown id is refused) sets the event's project, so project triggers and `run_workflow`'s global run resolve in it.

---

## 4. Plugin manifest (`kelta-plugin.toml`; `.json` accepted)

Location: `<data>/plugins/<id>/` (Linux `~/.local/share/kelta/plugins`, macOS `~/Library/Application Support/dev.kelta.Kelta/plugins`), plus `plugins.dev_paths` (global settings only). Install: Settings → Plugins → Install (dir, git URL + optional tag, `.tar.gz`), or `kelta-ctl plugin install <src>`; both go through `plugin_inspect` → permission dialog (plain-language permissions, manifest SHA-256, warnings such as "this plugin can run `kubectl`") → `plugin_install` (copies into the data dir; git → shallow clone of the tag). No registry or marketplace.

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | str `[a-z0-9-]{3,40}`, not starting with `kelta` | yes | |
| `name`, `version` (semver), `description`, `author`, `license` | str | yes | |
| `homepage` | str | no | |
| `kelta_api` | semver req | yes | host API `0.1.0`; incompatible → not loaded, shown with reason |
| `platforms` | list(`macos`\|`linux`) | no (all) | |
| `permissions` | list<Permission> | no | §5 |
| `activation` | list(`onStartup`\|`onCommand:<id>`\|`onScreen:<id>`\|`onEvent:<glob>`\|`onProjectOpen`) | no | controls when triggers subscribe and screens are offered; nothing runs before activation |
| `[[contributes.tools]]` | ToolDef | | namespaced `<plugin>/<id>` |
| `[[contributes.triggers]]` | TriggerDef | | namespaced |
| `[[contributes.commands]]` | `{id, title, do: [ActionDef], when?: "terminal"\|"ticket"\|"review"\|"work"\|"always", keybinding?: Chord, enabled? = true}` | | palette entries (§3.1) |
| `[[contributes.keybindings]]` | `{command, key: Chord}` | | user bindings win; conflicts reported |
| `[[contributes.session_templates]]` | session template `{id, label, layout, options, enabled, claude_host?}` (SETTINGS) | | `claude_host` = `builtin` \| `terminal` \| `multiplexer`: where its Claude runs (ARCHITECTURE §2, #347) |
| `[[contributes.screens]]` | ScreenDef | | §4.1; each gets an `Open <title>` palette entry (command `<plugin>/open:<screen>`, no `ui.open` needed: the user opens it), project screens in the active project, global ones on Home, that project shown first |
| `[[contributes.ticket_actions]]`, `[[contributes.review_actions]]`, `[[contributes.work_actions]]` | `{id, title, do: [ActionDef]}` | | commands `<plugin>/<id>` with `when = ticket\|review\|work` (also in the palette, §3.1). Ticket/review actions come after the built-ins of the ticket detail action bar / the review detail buttons (one ghost button, or a `Plugins ▾` menu when there are several; no key); work actions after a separator at the end of the work menu (⌘., no letters), with the work item (`{branch}`, `{worktree}`, `{work.*}`) in its project. Ticket actions get the ticket and its work item (`{branch}`, `{worktree}`, `{work.*}`); review actions get `{pr.*}`. They run in the ticket's work item's project, else the ticket's or PR's first project, the pane's, then the active project; an action with an `open_screen`, `open_tool` or `spawn_session` step shows that project first |
| `[contributes.settings]` | `{schema = "settings.schema.json"}` | | flat JSON Schema mounted at `plugins.<id>`, validated, rendered in Settings |
| `[provider]` | ProviderDef | | process (KPP) tracker / code-host provider, §9; needs the `provider` permission |

Walkthrough of the actions and a screen acting on their subject: [plugins-guide/acting-on-work.md](plugins-guide/acting-on-work.md) (example `examples/plugins/branch-script`).

### 4.1 ScreenDef
`{ id, title, icon?, entry: "dist/index.html", scope: "project"|"global", placement: ["tab","pane"], keep_alive = false, min_width? }`. Served at `kelta-plugin://<plugin-id>/<entry>`.

### 4.2 Full example: custom screen plugin

```
sprint-burndown/
├─ kelta-plugin.toml
├─ settings.schema.json
└─ dist/index.html, dist/app.js, dist/style.css
```
```toml
id = "sprint-burndown"
name = "Sprint Burndown"
version = "0.2.0"
kelta_api = "^0.1"
description = "Burndown chart of the active sprint for the current project"
author = "Jane Doe"
license = "MIT"
platforms = ["macos", "linux"]
permissions = ["tickets.read", "settings.read", "events:ticket.*", "notify"]
activation = ["onScreen:burndown", "onCommand:sprint-burndown.open"]

[[contributes.screens]]
id = "burndown"
title = "Burndown"
icon = "chart"
entry = "dist/index.html"
scope = "project"
placement = ["tab", "pane"]

[[contributes.commands]]
id = "sprint-burndown.open"
title = "Burndown: open"
do = [ { action = "open_screen", screen = "burndown", placement = "new_tab" } ]

[[contributes.keybindings]]
command = "sprint-burndown.open"
key = "mod+b"               # macOS Cmd+B; Linux Ctrl+Shift+B

[[contributes.triggers]]
id = "sprint-done-toast"
on = "ticket.transitioned"
match = { "payload.to.category" = "done" }
do = [ { action = "toast", text = "{ticket.key} done" } ]

[contributes.settings]
schema = "settings.schema.json"   # e.g. { "type":"object", "properties": { "view_id": { "type":"string", "default":"sprint" } } }
```
`dist/app.js`:
```js
import { connect } from './kelta-sdk.js';            // vendored copy of @kelta/plugin-sdk (≈3 KB ESM)
const kelta = await connect();                        // waits for kelta:init, receives the MessagePort
const { view_id } = await kelta.settings.get();
const page = await kelta.tickets.list({ scope: 'project', view_id });
render(page.items, kelta.theme);                      // theme tokens as CSS variables
kelta.events.on('ticket.transitioned', () => refresh());
```

### 4.3 Example: tools-pack plugin (declarative only, no screen)
```toml
id = "tools-pack"
name = "Tools pack"
version = "0.1.0"
kelta_api = "^0.1"
description = "k9s and btop as Kelta tools"
author = "Kelta contributors"
license = "MIT"
permissions = ["sessions.spawn", "exec:k9s", "exec:btop"]

[[contributes.tools]]
id = "k9s"
label = "Kubernetes"
kind = "pty"
command = "k9s"
args = ["--readonly"]
check = ["k9s", "version"]

[[contributes.tools]]
id = "btop"
label = "btop"
kind = "pty"
command = "btop"
```

---

## 5. Permissions

Checked in Rust for every `plugin_call` (screens) and every action of a plugin-contributed trigger/command/tool. Grants live in SQLite `plugin_grants` keyed by manifest hash; a manifest update adding permissions disables the new capabilities until re-granted.

| Permission | Grants |
|---|---|
| `projects.read` | project list/info of the screen's project (or all for `scope = global`) |
| `tickets.read` / `tickets.write` | list/get/columns/transitions / transition, comment, assign |
| `prs.read` / `prs.write` | review list/get / approve, comment, request changes |
| `sessions.read` / `sessions.spawn` / `sessions.write` | list sessions / spawn sessions & tools / set attention |
| `terminal.write` | send text into sessions (`send_keys`) |
| `work.read` | list/get work items: branches, worktrees, linked tickets and PRs (separate from `sessions.read`: it exposes paths and branch names) |
| `events:<glob>` | receive bus events matching the glob (e.g. `events:ticket.*`); a plugin trigger's `on` must be covered by a declared `events:` permission, and it only runs once that permission is granted |
| `settings.read` | read own namespace always allowed; this adds non-secret effective settings |
| `ui.open` | open panes/screens, focus |
| `notify` | desktop notifications |
| `clipboard.write` | write clipboard |
| `storage` | own key-value store (`kv.*`, §7): JSON values, 64 KiB per value, 1 MiB per plugin |
| `exec:<command>` | run that argv[0] in `run` / `spawn_session` actions, `sessions.spawn`, plugin tools and `exec.run`. The grant is compared with argv[0] exactly, as written: `exec:kubectl` allows `kubectl` (run from the login shell's `PATH`) but not `/usr/local/bin/kubectl` or `./kubectl`; a path grant (`exec:./bin/deploy.sh`) allows that path only and always runs the plugin's own file (resolved in the plugin directory, whatever the `cwd`; `..`, absolute paths and symlinks leaving it are refused). Plugin-supplied `env` never sets `PATH`, `DYLD_*` or `LD_*`. The grant means that program **with any arguments and any other environment**: options such as `git -c core.sshCommand=…`, `kubectl --kubeconfig`, or variables such as `GIT_SSH_COMMAND` and `NODE_OPTIONS` are not filtered, so granting `exec:git` grants what git can run |
| `net:<host>` | `http_fetch` / `http` action to that host (exact or `*.domain`), https only; `net:127.0.0.1` / `net:localhost` explicit |
| `provider` | run the `[provider]` program for the accounts that name the plugin, handing it their settings and secret (§9); its own network access is its business |

Secrets are never readable by plugins (no `secret.get`; `secret_headers`, §5.1, injects them host-side). Plugin screens have no direct network (`connect-src 'none'`), no browser storage (use `kv.*`), no Tauri IPC.

### 5.1 Secret settings (`secret_headers`)

A plugin that calls a token-protected API marks a property of its settings schema `"x-kelta-secret": true`. The user fills it in Settings → Plugins with the SecretRef picker (`keyring:`, `env:`, `command:`, …); config files only ever hold the SecretRef (a raw token there is a settings issue). The `http` action and `net.fetch` name that setting in `secret_headers`; Kelta resolves it host-side and injects the header, so the plugin never receives the value:

- `{ Authorization = { setting = "qa_token", format = "Bearer {secret}" } }`, or the shorthand `{ "X-Token" = "qa_token" }` (format `{secret}`).
- The setting must be an `x-kelta-secret` property of the plugin's own schema; anything else (another setting, a raw ref such as `gh-cli`) is `invalid_argument`. Unset: the call fails with `needs_auth` and the toast `<plugin>: set "<title>" in Settings → Plugins`.
- `settings.set` refuses secret keys; `settings.get` returns `"***"` for a set one and omits an unset one. Kelta records what a plugin wrote through `settings.set` (reserved `kv` keys `$kelta/settings.set/<key>`, kept across uninstall so a reinstall cannot clear them), so a key that later becomes secret is `permission_denied` while it still holds the plugin's value; a different value set by the user resolves (the same value stays refused: user writes do not clear the mark).
- `net:<host>` still governs the destination. A 401 drops the cached secret.
- In user-config triggers (no plugin) a `secret_headers` string is a SecretRef (`{ Authorization = "env:CI_TOKEN" }`); the `{setting, …}` form is rejected.

## 6. Events catalogue (BusEvent names; payload JSON)

Every event carries `{name, ts, project_id?, session_id?, work_item_id?, payload, chain}`. Matcher roots: `event.*` (the envelope), `payload.*`, plus resolved context `project.{id,name}`, `session.{id,name,kind,cwd,visible,status}`, `ticket.{key,title,url,provider}`, `pr.{url,number,repo,head,base}`, `app.{focused}`.

| Event | Payload |
|---|---|
| `app.started` | `{version}` |
| `app.focus_changed` | `{focused: bool}` |
| `project.opened` / `project.activated` / `project.closed` | `{project_id}` |
| `session.spawned` | `{session: SessionInfo}` |
| `session.status_changed` | `{status, previous, source: "hook"\|"heuristic", preview?}` |
| `session.exited` | `{code?, signal?}` |
| `session.bell` | `{}` |
| `session.title_changed` | `{title}` |
| `claude.hook` | `{event: "<hook_event_name>", matcher_value?, payload: <raw Claude hook JSON minus transcript contents>}` |
| `claude.file_edited` | `{path, tool: "Edit"\|"Write"\|"MultiEdit"}` |
| `ticket.before_start` (blocking) | `{plan: StartWorkPlan}` |
| `ticket.started` | `{ticket: TicketRef, worktree, branch, work_item_id}` |
| `ticket.transitioned` | `{ticket, from: Status, to: Status}` |
| `ticket.commented` / `ticket.assigned` | `{ticket, ...}` |
| `worktree.created` / `worktree.removed` | `{path, branch, repo_id}` |
| `work.before_finish` (blocking) / `work.finished` | `{work_item_id, opts}` |
| `work.updated` | `{work: WorkItem}` (any item or saga step change; core relays it to the UI) |
| `run.state_changed` | `{work: WorkItem, ticket, state, previous, phase, note}` (a claimed run changed state, once per change: `claim_ticket` → `running` (`previous: null`, or the state of the claim it takes over), `report_progress` with a new `state`, `release_ticket` of a claim not already `done` → `done`. A report that repeats the state or only changes the phase publishes nothing; published with the item's project, so `run_workflow` without `ticket` runs from it) |
| `pr.before_create` (blocking) / `pr.created` | `{draft}` / `{review: Review}` |
| `pr.review_requested` | `{review: Review}` (new key only) |
| `pr.updated` | `{review, changes: ["ci","decision","head","draft","reviewers"]}` |
| `pr.ci_changed` | `{review, state, previous}` |
| `pr.approved` / `pr.changes_requested` / `pr.merged` / `pr.closed` | `{review, linked_tickets}` (`pr.merged` / `pr.closed`: an authored PR left the open list, seen live or by the startup / Queue-open check; `pr.closed` = closed without merge; once per PR) |
| `tool.opened` / `tool.exited` | `{tool_id, instance_id, code?}` |
| `settings.changed` | `{paths, layers}` |
| `custom.*` | arbitrary (from `kelta-ctl emit`, project from `--project`) |

## 7. Host API for custom screens

Transport: the SDK's `connect()` posts `{type:"kelta:ready"}` to the parent; the host answers with `postMessage({type:"kelta:init", api:"0.1", instance, plugin, project, params, theme}, "*", [port2])`, only if `event.source === iframe.contentWindow` (answering `kelta:ready` instead of the iframe `load` event avoids racing the screen's listener). Each iframe creation opens a fresh screen instance (`plugin_screen_open`), closed when the iframe is destroyed. Over the port: request `{id, method, params}` → response `{id, result}` | `{id, error: {code, message}}`; host-pushed `{type:"event", name, payload}`, `{type:"theme", tokens}`, `{type:"params", params}`, `{type:"visibility", visible}`.

`PluginMethod` (enum in proto; method → required permission):

| Method | Params → Result | Permission |
|---|---|---|
| `app.info` | `{}` → `{version, platform, theme}` | — |
| `projects.current` / `projects.list` | `{}` → `ProjectInfo` / `[ProjectInfo]`; `color` is the stored value, `theme:<slot>` (e.g. `theme:green`, resolved against the theme by the UI only) or a `#rrggbb` hex | `projects.read` |
| `tickets.list` | `{scope: "project"\|"all", view_id?, cursor?}` → `TicketPage`: Kelta's Tickets list (union of the project's views, or `view_id`), items with `work_item_id`, `prs`, `caps`. `"all"` only for `scope = global` screens; a project screen always gets its project | `tickets.read` |
| `tickets.get` / `tickets.transitions` / `tickets.columns` | `{ticket}` → `TicketDetail` (with `prs`, `caps`) / `{ticket}` / `{}` | `tickets.read` |
| `tickets.transition` / `tickets.comment` / `tickets.assign` | `{ticket, transition_id}` / `{ticket, markdown}` / `{ticket, assignee}`; through core: Kelta's Tickets list refreshes, `ticket.transitioned` / `ticket.commented` / `ticket.assigned` fire | `tickets.write` |
| `reviews.list` / `reviews.get` | `{scope, kind: "review_requested"\|"authored"}` (`authored` = your own PRs) / `{review}` | `prs.read` |
| `reviews.approve` / `reviews.comment` / `reviews.request_changes` | | `prs.write` |
| `sessions.list` | `{project?}` → `[SessionInfo]` | `sessions.read` |
| `sessions.spawn` | `{template? \| command, args?, cwd?, placement?}` → `SessionInfo` | `sessions.spawn` (+ `exec:<cmd>` for command) |
| `sessions.send_text` | `{session_id, text, bracketed?}` | `terminal.write` |
| `work.list` / `work.get` | `{project?}` → `[WorkItem]` (default the screen's project; `project: null` = all, global screens only) / `{id}` → `WorkItem` (`NotFound` for another project's item on a project screen). Without `claude_uuid`, `nvim_socket`, `claude_message`, `next_note`, `sent_threads`. A ticket's item: match `item.ticket.key`, or `work_item_id` from `tickets.list` | `work.read` |
| `tools.open` | `{tool_id, placement?}` | `sessions.spawn` |
| `exec.run` | `{command, args?, cwd?, env?, stdin?, timeout_ms?}` → `{code, stdout, stderr}`. Headless, no shell (argv only), login-shell `PATH`. `command` without `/` is looked up on that PATH; a path (`./scripts/deploy.sh`) must be a file inside the plugin directory (`..`, absolute paths and symlinks leaving it → `InvalidArgument`). `cwd` default the plugin directory (any absolute path, e.g. a worktree from `work.get`); `env` literal (`PATH`, `DYLD_*` and `LD_*` are dropped); `stdin` UTF-8 text; `timeout_ms` default 60000, max 600000, then the process group is killed and the call fails with `Timeout`; stdout/stderr capped at 64 KiB each (`…` marks the cut). A non-zero exit is a result, not an error. Not tied to the screen: closing it drops the result, the process runs on | `exec:<command>` (exact) |
| `events.subscribe` / `events.unsubscribe` | `{names: [glob]}` | `events:<glob>` covering each |
| `settings.get` | `{}` → own namespace values (+ effective non-secret settings with `settings.read`) | — / `settings.read` |
| `settings.set` | `{key, value}` (own namespace, Global layer) | — |
| `net.fetch` | `{url, method?, headers?, body?, secret_headers?}` (§5.1) → `{status, headers, body (text or base64)}`; 5 MB cap | `net:<host>` |
| `ui.toast` / `ui.open_screen` / `ui.focus` | | — / `ui.open` / `ui.open` |
| `notify.send` | `{title, body}` | `notify` |
| `clipboard.write` | `{text}` | `clipboard.write` |
| `kv.get` / `kv.set` / `kv.delete` / `kv.list` | `{key}` → JSON or `null` / `{key, value}` / `{key}` / `{}` → `[key]` (sorted) | `storage` |

`kv.*` is the plugin's own store in SQLite `plugin_kv`, namespaced by the calling screen's plugin id (a plugin can never name another's), shared by all its screens and projects, kept across updates and deleted on uninstall (except Kelta's reserved `$kelta/settings.set/*` marks, §5.1, which survive it, are hidden from `kv.list`, refused to `kv.get`/`set`/`delete` and count toward the 1 MiB cap). Keys are 1–256 bytes; a value is any JSON up to 64 KiB serialized; keys + values of one plugin are capped at 1 MiB. Over a cap → `InvalidArgument` and nothing is written.

Error codes = `ErrorCode` (ARCHITECTURE §4); denied → `PermissionDenied` with the missing permission in `detail`.

SDK (`packages/plugin-sdk`, published as `@kelta/plugin-sdk`, MIT, ≈3 KB ESM, no deps): `connect(): Promise<Kelta>`; `kelta.call(method, params)`; typed helpers `kelta.tickets.*`, `kelta.reviews.*`, `kelta.sessions.*`, `kelta.work.list/get`, `kelta.tools.open`, `kelta.events.on(name, cb)`, `kelta.settings.get/set`, `kelta.kv.get/set/delete/list`, `kelta.fetch(url, init)`, `kelta.exec(command, args?, {cwd, env, stdin, timeout_ms}?)`, `kelta.ui.*`, `kelta.notify`, `kelta.clipboard.write`, `kelta.params` (the current params), `kelta.theme` (CSS variable map, also applied to `:root`), `kelta.onVisibility(cb)`, `kelta.onParams(cb)`, `kelta.onTheme(cb)` (each returns an unsubscribe function).

Lifecycle: iframe created when the screen pane becomes visible, destroyed when hidden (unless `keep_alive`, which is listed with its memory cost in Settings → Performance). `keep_alive` holds while the pane stays mounted (zoomed away, inbox overlay); switching tab or project unmounts the pane and destroys the iframe. A screen that blocks the UI thread is detected by the core's ack watchdog (ARCHITECTURE §12.4) → webview reloaded in safe mode, screen closed, toast names the plugin.

## 8. Claude Code hooks generated by Kelta

Per Claude session, Kelta writes `<runtime>/s/<sid8>/claude-settings.json` (0600; work-item sessions use kelta-work's own run dir, ARCHITECTURE §2.1) and passes it with `--settings` (it **adds** to the user's hooks). The document is built by `kelta_proto::hooks::claude_settings(hook_command, &ClaudeSettings, http)`, shared by kelta-work and kelta-server's end-to-end test:

```json
{ "hooks": {
  "SessionStart":      [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "UserPromptSubmit":  [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "PermissionRequest": [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "Notification":      [ { "matcher": "permission_prompt|idle_prompt|elicitation_dialog|agent_needs_input",
                           "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "PreToolUse":        [ { "matcher": "*",
                           "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "PostToolUse":       [ { "matcher": "*",
                           "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "PostToolUseFailure": [ { "matcher": "*",
                           "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "Stop":              [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "StopFailure":       [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "SessionEnd":        [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "timeout": 5 } ] } ],
  "SubagentStart":     [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ],
  "SubagentStop":      [ { "hooks": [ { "type": "command", "command": "'<data>/bin/current/kelta-ctl' hook", "async": true, "timeout": 5 } ] } ]
},
  "statusLine": { "type": "command", "command": "'<data>/bin/current/kelta-ctl' statusline" } }
```
- The path is POSIX single-quoted (macOS data dir contains a space). `claude.hook_transport = "http"` replaces every event except SessionStart with `{"type":"http","url":"http://127.0.0.1:<port>/hook/<sid>","headers":{"Authorization":"Bearer ${KELTA_HOOK_TOKEN}"},"allowedEnvVars":["KELTA_HOOK_TOKEN"],"timeout":2}`.
- `kelta-ctl hook` reads stdin (cap 1 MiB), reads `KELTA_SESSION_ID`, `KELTA_HOOK_TOKEN`, `KELTA_SOCK`, writes one line `{"v":1,"cmd":"hook","session":…,"token":…,"payload":{…}}` to the ctl socket, **always exits 0**, < 5 ms.
- `kelta-ctl statusline` (ticket #135) relays Claude's statusline JSON as a `hook` frame named `Status` without reading the answer (50 ms write timeout), then runs the user's own `statusLine.command` (read at spawn from Claude's user, project and local settings into `KELTA_USER_STATUSLINE`, since `--settings` overrides it) on the same stdin and passes its stdout through. Core keeps the last snapshot per session (`ClaudeMeta.usage`: context %, `cost.total_cost_usd`, lines, `rate_limits.five_hour/seven_day`) in memory, no bus event; the growth of the cost is moved to `WorkItem.cost_usd` on SessionEnd and quit (the first snapshot of a process is its baseline, so a resumed Claude's restored cost is not counted twice).
- `claude.extra_hooks` is merged in. A user's `disableAllHooks` disables these too → hooks-inactive heuristics (ARCHITECTURE §7.6).
- `mcp.json`: `{"mcpServers":{"kelta":{"type":"http","url":"http://127.0.0.1:<port>/mcp/<sid>","headers":{"Authorization":"Bearer ${KELTA_MCP_TOKEN}"}}}}`. MCP tools: `get_ticket()`, `transition_ticket({to})`, `add_ticket_comment({markdown})`, `open_in_editor({path, line?})`, `create_pr({title?, body?, draft?})`, `list_review_requests()`, `get_review_feedback()`, `add_review_comment({path, line, body})`, `notify({message})`, `ask({question, options, body_md?})`; ticket tools return an error text "no ticket linked" for unlinked sessions. `add_review_comment` adds a line comment (new-side `line` of `path`) to the pending review of the PR under review in the session's review-kind work item (`CodeHost::add_pending_comment`); nothing is published until the user submits in Kelta (`a` / `c` / `m`); error text "no pull request under review in this session" otherwise. `transition_ticket` and `add_ticket_comment` go through `CoreApi::ticket_transition` / `ticket_comment` (core invalidates the tickets cache and publishes `ticket.transitioned` / `ticket.commented` with the session as context). `ask` (#356, `/mcp/<sid>` only) → `CoreApi::session_ask`. Limits, checked before anything is shown (else `InvalidArgument: …`): `question` (trimmed) ≤ 500 characters, details go in `body_md`; `options` 1 to 9 strings, each trimmed, non-empty, ≤ 100 characters and one line (no control characters), since each is typed into the terminal. Core renders `body_md` with `kelta_http::markdown::to_html`, keeps `ClaudeMeta.question` in memory, asks for attention (needs input, notification; it holds through Stop) and clears it on the next typed input that reached the PTY (`session_write` succeeded and does not start with ESC; a failed write keeps the question, #367). The UI shows one button per option on Home (and in the Queue with tickets on); a button sends the option as a bracketed paste then Enter, disabled while the session's status is `needs_input` (a prompt Enter would answer). The tool returns at once: the prompt ends its turn and gets the answer as the next message. `/mcp/<sid>` also serves the board tools (`list_tickets`, `get_ticket_by_key`, the by-key writes behind `claude.mcp_board_writes`), the background-run tools (`claim_ticket`, `report_progress`, `release_ticket`), `link_pr` and the setup tools (`get_setup`, `add_project`, `set_setting`, `test_account`, `request_token`); the global `/mcp` that Claude sessions Kelta did not start reach serves all of them but the session tools listed above (ARCHITECTURE §2).
- **Gate C1 (verified with `claude` 2.1.295, macOS):** `KELTA_REAL_CLAUDE=1 cargo test -p kelta-core --test it real_claude:: -- --nocapture` runs the launcher through a real `Core` (PTY, ctl socket, installed `kelta-ctl`, loopback MCP) in a Kelta worktree, in print mode via `claude.extra_args = ["-p"]`, haiku/low effort, two model runs: SessionStart → UserPromptSubmit → PermissionRequest (fires in print mode too) → Stop → SessionEnd gives Running → Working → NeedsInput → Done → Exited; `--session-id` is honoured; `mcp__kelta__notify` is callable; `session_restart` on the same session id rebuilds the work item's restore argv (`--resume <uuid>`, files regenerated) and resumes the conversation in the worktree (`source: "resume"`), with `mcp__kelta__notify` still reaching that session; a project `.claude/settings.json` hook still runs next to Kelta's (`--settings` adds) and `~/.claude/settings.json` is untouched. Interactive sessions in a repo Claude does not trust stop at its workspace-trust dialog and hooks start only once it is accepted (a worktree inherits the trust of its main repository); the hooks-inactive fallback covers the gap and the first SessionStart switches back to hooks. Shift+Enter: Claude's own `/terminal-setup` binds it to ESC CR (`\u001b\r`), what Kelta sends for Claude sessions; the live keystroke is checked by hand.

## 9. Provider plugins (KPP)

A plugin with a `[provider]` table serves tracker **or** code-host accounts from its own process. Kelta talks to it through `kelta_plugins::kpp` (`KppTracker` / `KppCodeHost`), which implement the same `Tracker` / `CodeHost` traits as the built-in providers, so the inbox, boards, work saga, MCP tools and reviews work unchanged. Example: `examples/plugins/json-tracker` (a Node script, tickets in a JSON file).

```toml
permissions = ["provider"]

[provider]
kind = "tracker"                         # tracker | codehost
command = "node"                         # program name (login-shell PATH) or a path inside the plugin dir
args = ["tracker.cjs"]                   # runs with the plugin dir as cwd
timeout_ms = 30000                       # per call (default)
caps = { comment = true, assign = true } # TrackerCaps (board_columns, assign, comment, transitions_need_fetch, projects_v2)
browser_url = "{web_url}/browse/{key}"   # tracker browser_url (default "{web_url}/{key}")
branch_key = "{key}"                     # tracker branch_key (default "{key}")
fetch_refspec = "pull/{number}/head:{branch}" # code host (this default)
```

The synchronous trait methods (`kind`, `caps`, `browser_url`, `branch_key`, `fetch_refspec`) are answered from these fields without a round trip. Placeholders: `{base_url}`, `{web_url}` (falls back to `base_url`), `{key}`, `{id}` (tickets), `{repo}`, `{number}`, `{branch}` (reviews). `kind()` is `plugin` for both. `repo_from_remote` returns nothing (no core caller).

**Accounts** point at the plugin (SETTINGS §2): `[accounts.demo] kind = "plugin_tracker" | "plugin_codehost", plugin = "json-tracker"`, plus any `base_url`, `web_url`, `user`, `email`, `secret`… the plugin wants. `TrackerFactory` / `CodeHostFactory` are wrapped by `KppFactory`, which builds plugin accounts and passes every other kind through.

### 9.1 Transport

JSON-RPC 2.0 over the process's stdin/stdout, **one message per line** (UTF-8 JSON, `\n`-terminated, no embedded newlines; a JSON encoder never emits a raw newline inside a string, so no escaping rule is needed). Chosen over LSP-style `Content-Length` framing because every language reads lines with its standard library (`readline`, `sys.stdin`, `bufio.Scanner`) and a human can drive a provider from a terminal. Kelta sends requests with integer ids and may have several in flight; the plugin answers each with the same id, in any order. Lines without an id (notifications) are ignored. stderr is free-form logging: Kelta keeps the last 64 KiB and attaches its tail to crash errors.

A line that is not JSON or exceeds 8 MiB is a protocol violation: Kelta kills the process and fails the pending calls (`upstream`).

### 9.2 Lifecycle

- One process per plugin, spawned on the **first call** (nothing runs at startup or for unused accounts), in its own process group, with the plugin dir as cwd and a minimal environment (`PATH` of the login shell, `HOME`, `USER`, `LANG`, `TMPDIR`; nothing else is inherited).
- Every call requires the plugin to be installed, enabled and granted `provider`; otherwise `permission_denied` / `not_found` / `invalid_argument`, and no process is started.
- Per-call timeout (`timeout_ms`) → `timeout`; the process is kept if it sent any line during the call (one slow call does not kill the others). A process silent for the whole call is hung: it is killed and handled like a crash.
- Crash (stdout closed) → the in-flight calls fail with `upstream`; the next call respawns it, at once after a first crash, then after 0.5 s, 1 s, 2 s … ≤ 30 s while it keeps crashing (calls in that window fail with `retry_after_ms`); one successful call resets the backoff. No timer is armed: the restart is driven by the next call.
- Killed (process group, SIGKILL) on disable, uninstall, grant change, manifest update (the next call starts the new version) and quit.
- No idle exit: an idle provider costs its own memory only, and an idle timer would break the "no timers" rule (ARCHITECTURE D11). Keep providers small. A provider may exit by itself when idle: the next call respawns it at once (only exits with no successful call in between back off).

### 9.3 Methods

Every request's `params` carries, besides the method's own fields:

| Field | Value |
|---|---|
| `account_id` | the Kelta account id (`"demo"`) |
| `account` | the account table (`AccountConfig` JSON: `kind`, `plugin`, `base_url`, `web_url`, `user`, `email`, `auth`, `secret` (the reference, not the value), …) |
| `secret` | the secret resolved by Kelta's secret chain (keychain, encrypted file, `env:`, `command:`, `gh-cli` …), or `null` when the account has none. The plugin never reads Kelta's secret store. |

Methods mirror the trait methods; shapes are the generated types (`ui/src/lib/gen/*.ts`, fixtures in `crates/kelta-proto/fixtures/*.json`):

| Method | Params | Result |
|---|---|---|
| `tracker.me` | `{}` | `User` |
| `tracker.list` | `{view: TrackerView, cursor: Cursor \| null}` | `{items: [Ticket], next: Cursor \| null}` |
| `tracker.get` | `{ticket: TicketRef}` | `TicketDetail` (`body_html` may be `""`: Kelta renders `body_md`) |
| `tracker.columns` | `{binding: TrackerBinding}` | `[Column]` (`order` = 0..n) |
| `tracker.transitions` | `{ticket}` | `[Transition]` |
| `tracker.transition` | `{ticket, transition_id, fields: JSON \| null}` | `Ticket` |
| `tracker.comment` | `{ticket, markdown}` | `null` (not called unless `caps.comment`) |
| `tracker.assign` | `{ticket, who: Assignee}` | `Ticket` (not called unless `caps.assign`) |
| `codehost.me` | `{}` | `User` |
| `codehost.changed_since_last` | `{}` | `bool` (optional: method not found = `true`) |
| `codehost.list_reviews` | `{query: ReviewQuery}` | `[Review]` |
| `codehost.list_open` | `{repos: [string], include_drafts: bool}` | `[Review]` with `kind: "team"`: every open PR of those repos (optional: method not found = an account error "can't list team PRs" on the Reviews Team tab, never the `list_reviews` result) |
| `codehost.get` | `{review: ReviewRef}` | `ReviewDetail` |
| `codehost.approve` | `{review, head_sha}` | `null` |
| `codehost.comment` / `codehost.request_changes` | `{review, body}` | `null` |
| `codehost.add_pending_comment` | `{review, path, line, body}` | `null` (optional) |
| `codehost.create` | `{pr: PrCreate}` | `Review` |
| `codehost.find_for_branch` | `{repo, branch}` | `Review \| null` |

Kelta does not trust the results: every `TicketRef` / `ReviewRef` it gets back is rewritten to the calling account, HTML (`body_html`, comments) is sanitized again in Rust (D12), comments are capped at 20, and a result that does not match the type fails the call (`upstream`, "bad result").

### 9.4 Errors

A JSON-RPC `error` maps to `ErrorCode` (ARCHITECTURE §4): `data.code` (an `ErrorCode` string such as `"needs_auth"`, `"not_found"`, `"conflict"`) wins; else `data.status` (the upstream HTTP status) is mapped like the built-in providers (401 → `needs_auth`, 403 → `permission_denied`, 404 → `not_found`, 409 → `conflict`, 422 → `invalid_argument`, 429 → `rate_limited`, …); else `-32601` (method not found) → `unsupported`; anything else → `upstream`. `message` (≤ 300 chars kept) is shown to the user. `needs_auth` also drops Kelta's cached secret, as for built-in providers.

### 9.5 Conformance suite

`cargo run -p xtask -- kpp-check <plugin dir> [--account '<json>'] [--secret <value>]` starts the provider and runs the **same contract** the built-in providers pass in their tests (`kelta_proto_testing::conformance`: identity, list shape and unique keys, account on every ref, sanitized detail, discovered transitions, column order, writes per caps; for code hosts both review lists, detail, approve / comment / request changes, create, find, refspec). The contract writes, so point the provider at test data (`--account '{"base_url":"/tmp/tickets.json"}'`). On failure it prints the broken rule and the provider's stderr tail. `xtask`'s own test runs it on a copy of `examples/plugins/json-tracker`.
