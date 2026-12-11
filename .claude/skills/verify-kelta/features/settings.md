# Settings

One screen with a navigation list on the left and a page on the right. Most rows are generated from the settings schema; a row shows its label, help text, a badge for where the value comes from (default, global, project, repo) and a reset arrow when changed.

## Sub-features

- `set-search` **Search settings**: results by words, and the words `changed` for **Changed by you**.
- `set-changed` **Changed by you** list with a reset arrow per row.
- `set-toml` **Edit settings file** / **Back to form**: the raw file editor with **Open in editor**, **Revert**, **Save**, errors and warnings.
- `set-layer` **Changes here apply to {project} only** with **Back to All projects**; rows that a project overrides show **{project} uses ... →**; list rows have **Edit**, **Disable here**, **Override here**.
- `set-restart` **Restart Kelta to apply** banner.
- `set-trust` **Review & trust** a repo's `.kelta/config.toml`, **Revoke trust**.
- `set-general` **General**: Workspace (**Tickets and pull requests**: turns on Queue, Tickets, Pull requests, and the Sources, Reviews, Tags pages); Appearance (Light or dark, Language, Animations, Window frame); Startup & quit (Reopen sessions on launch, Reopen the window where you left it, Sessions on quit, Ask before quitting, Closing the window); Updates (**Check now**, **What's new**, **Restart**).
- `set-projects` **Projects**: **Your projects** with **Create project from folder**; a card per project (edit name, colour, icon; **Override settings** menu; **Remove**; board link); **Fed by** (tracker views). Under it **Work items**: Starting, Branch folder, Pull request (tracker views), After merge, Limits, stage links.
- `set-claude` **Claude**: Sessions & cost, Profiles (permission mode, profile list), Kelta in Claude Code (**Install** ticket tools, **Install** outside-session hooks), allowed tools list.
- `set-terminal` **Terminal**: live preview; Text, Cursor, Clipboard, Keyboard, Scrollback & history, Shell, Sound; Colours with the theme picker and **Import theme...**, **Edit TOML**.
- `set-keys` **Keys**: Prefix key, "Show the next keys after" milliseconds, the bindings table (All / Changed / Unassigned / Conflicts chips, filter field, **Press keys** to find an action by pressing it, **Record**, **Unbind**, reset arrow, After-prefix key per action, conflict warnings), global toggle snippets.
- `set-template` template fields (branch folder, stage links) show an example and an **Insert** menu of the words they accept.
- `set-notifications` **Notifications**: Tell me when, Quiet time, **Send a test notification**, a warning when no notification daemon runs.
- `set-integrations` **Integrations**, **Advanced**, **Sources**, **Reviews**, **Tags**: see Settings: integrations and advanced.

## How to get to it (user POV)

- Meta+, , the gear in the sidebar footer, the palette action `Open settings`, or the `,` prefix in the palette.
- Esc closes Settings and returns to the previous view.
- Tracker pages (Sources, Reviews, Tags) appear only with **Tickets and pull requests** on.
- **Restart needed** in the sidebar, **Set up with Claude** (Home empty state, palette), a toast offering Kelta's ticket tools in Claude Code.

## Driving it with verify

Preconditions: `verify up`; `--settings '{"app.tracker_views":true}'`. Tour parts `settings`, `settings-extras`, `integrations-dialogs`.

- **Open.** `Meta+,`: `settings-pane`. Pressing it again closes it.
- **Pages.** Click inside `navigation "Settings sections"` the button named General, Projects, Claude, Terminal, Keys, Notifications, Integrations, Advanced (badge shows problem count), Sources, Reviews, Tags. Handles: General `updates`, `update-check`; Projects `project-list`, `project-row`; Claude `claude-permission-mode`, `claude-mcp`, `claude-hooks`; Terminal `terminal-preview`, `theme-picker`; Keys `bindings`, `keys-filter`, `press-keys`; Notifications `notification-test`; Integrations `accounts-section`, `add-account`; Advanced `perf`, `health-count`; Sources `source-card`, `add-source`.
- **Search.** `getByPlaceholder('Search settings')`: `search-results`; `changed` shows `changed-settings`.
- **File editor.** `Edit settings file`: `edit-toml`.
- **Project layer.** Projects page, `Override settings` menu, first entry: `layer-help`, `layer-back`.
- **Write path.** Changing a row sends `settings_set` (see `calls()`); the mock keeps it until reload.

## Gotchas

- Esc closes the whole Settings view, not just a field or wizard: reopen with Meta+, afterwards.
- The Keys page in the mock shows many "Changed" rows because of its fixture defaults.
- Rows come from the schema: a new setting appears without a UI change; search by its key (`app.theme`).
- Closing without Save in the file editor leaves the file untouched; Save validates it first.
- Restart-needed rows only set the banner in the mock.
