# Outside the window

What Kelta does beyond its main window: the macOS menu bar, notifications, quit, updates, the command line and the tools Claude calls.

## Sub-features

- `out-menu` macOS menu bar: Kelta (About, Hide, Hide Others, Show All, Quit Kelta Meta+Q), Edit (Undo, Redo, Cut, Copy, Paste, Select All), Window (Minimize, Maximize, Close Window).
- `out-quit` **Quit Kelta?**: Keep sessions running / Stop all sessions, **Don't ask again**; Dock > Quit does the same; closing the window can quit or go to the background depending on **Closing the window**.
- `out-detached` detached windows reopen at the next launch; closing one brings its tab back.
- `out-dock` Dock icon count of what needs you.
- `out-notify` desktop notifications: Claude needs input, Claude done, terminal bell in a background tab, review requested, CI failed on mine, PR approved, changes requested; respecting enabled, only when unfocused, quiet time; clicking lands on the item.
- `out-update` app updates: **Update ready · Restart** in the app header, **Restart Kelta?** dialog, Settings > General **Check now**, **What's new**.
- `out-mcp-offer` startup toast offering Kelta's ticket tools in Claude Code (Install / Never).
- `out-hooks-offer` offer to register the outside-session hooks so Claude sessions started elsewhere show in an **Elsewhere** band and on Home.
- `out-ctl` `kelta-ctl`: `toggle`, `palette`, `next`, `back`, `open <path>`, `focus-project <id>`, `start <ticket key|url> [--project <id>]`, `start --task <text> [--project <id>]`, `new --template <id> [--cwd <dir>] [--project <id>]`, `emit <custom.event> [--json ...]`, `trust <repo path>`, `editor-open <file>[:line]`, `plugin install <src>`, `version`, plus the internal `hook` and `statusline` relays.
- `out-mcp` MCP tools Claude calls inside a Kelta session: `get_ticket`, `transition_ticket`, `add_ticket_comment`, `open_in_editor`, `create_pr`, `list_review_requests`, `get_review_feedback`, `add_review_comment`, `notify`, `ask` (question with buttons on Home); board tools by key: `list_tickets`, `get_ticket_by_key`, `transition_ticket_by_key`, `comment_ticket_by_key`, `update_ticket_body`, `close_ticket`, `run_workflow`; background runs: `claim_ticket`, `report_progress`, `release_ticket`; setup: `get_setup`, `add_project`, `set_setting`, `test_account`, `request_token`.

## How to get to it (user POV)

- Menu bar: always present on macOS. Quit: Meta+Q, Dock > Quit, closing the last window when set to quit.
- Notifications: Settings > Notifications decides which; a click opens the matching view.
- Updates: automatic check, **Check now** in Settings > General.
- `kelta-ctl`: from a terminal or a compositor keybind; `toggle` is the global key.
- MCP tools: Claude calls them; needs **Install** in Settings > Claude (Kelta in Claude Code).

## Driving it with verify

Preconditions: `verify up`. Tour part `outside` covers the quit and update dialogs; the rest is proven by Rust tests.

- **Quit dialog.** `__keltaMock.emit({type: 'app.quit_requested', live: 2, busy: ['claude']})`: dialog `Quit Kelta?` with Keep sessions running, Stop all sessions, **Don't ask again**.
- **Restart dialog.** Set `__keltaMock.state.update` to a ready status and emit; `header-update` shows, click it for `Restart Kelta?`.
- **Notifications and ctl.** Not drivable from the mock. `verify rust kelta-ctl kelta-server` runs the ctl and hook tests; `verify rust kelta-core` the notifier and status rules.
- **MCP tools.** `verify rust kelta-server` covers the MCP routes against a fake core.

## Gotchas

- Never run `kelta-ctl` or call `mcp__kelta__*` from an agent shell: `KELTA_SOCK` points at the running app.
- The menu bar, Dock badge, desktop notifications and updater need the real desktop app and a window: not provable here.
- Notifications stay quiet while the window is focused and the setting says so.
- The `Elsewhere` band needs the hooks offer accepted in the real app.
