# Window frame

The parts of the window that are always there around a view: header, sessions column, view header, toasts, confirm dialogs and the keyboard helpers. The app opens on Home; there is no Terminals section.

## Sub-features

- `frame-header` header bar: Kelta mark (its upper branch turns amber while a decision waits), **Home** with the count of decisions, **Settings** label while Settings is open, **Find work** box, **New work** button, **Update ready · Restart** (icon only under 900px, named for assistive tech) and the Settings gear.
- `frame-row-menu` right-click on a column row: Close, Move to new window / Move back to main window (rows with a tab), Make this a work item, Stop, Stop and close, Close project. Middle click closes, drag out detaches.
- `frame-sidebar-sessions` beside any page (main window only) the sidebar is the sessions column: the open Claude sessions only, grouped by project, in the same order as Home. No workflow runs (nor a session Kelta started to host one), shells, editors, tools, tabs, waiting work items or sessions outside Kelta; those stay on Home. Current row marked (none on the page of something not listed), "No open sessions" when empty; right-click: Make this a work item, Stop, Stop and close, Close project. Under 1300px of window width it is hidden and the toggle opens it over the page.
- `frame-sidebar-footer` live Claude count (`Claude 3/4`) and **Restart needed**.
- `frame-sidebar-toggle` show or hide the sidebar; drag its right edge to resize.
- `frame-view-header` bar above the view: state icon and title, `ctx 42% · $1.20` usage, **Live status off** badge with **Fix**, **Info** button, **{project} · Show all projects** (tracker views only), and on Linux with a custom frame Minimize, Maximize, Close.
- `frame-toasts` toasts at the bottom with Undo or an action; a "needs you" toast while you are in another view; run the last toast action with its key. On Home the list stays beside the toasts, or above them in a window 700px wide or less.
- `frame-confirm` confirm and text prompts (rename, close pane, stop and close, Quit Kelta?, Restart Kelta?, Unlock secrets passphrase).
- `frame-jump` the Needs you bubble ("Needs you · ..., 1 of 3") when jumping to the next waiting item.
- `frame-prefix` the app prefix key: "Prefix: press a key" in the status area, then a which-key panel listing the next keys.
- `frame-footer` key hints along the bottom of each page.
- `frame-perf` the Performance overlay (switched on in Settings, Advanced).
- `frame-dock-badge` count on the Dock icon (macOS).

## How to get to it (user POV)

- Always visible: header, view header, footer hints; the column beside a page (except while hidden).
- Sidebar toggle: the toggle-sidebar key (Meta+B) or the palette action.
- Prefix: press the prefix key (default Control+Shift+Space), then one key.
- Jump bubble: Meta+J (next waiting) or Meta+Shift+J (previous). Only appears when something waits.
- Quit dialog: quit while sessions are live. Restart dialog: **Update ready · Restart** or the palette action `Restart Kelta`.
- Close pane or tab dialog: Meta+W, the pane menu Close, or a row's Close.
- Settings only show the Settings label in the header while open.

## Driving it with verify

Preconditions: `verify up`; tracker views on for the `{project} · Show all projects` entry.

- **Header and column.** `app-header`, `header-home`, `header-home-count`, `header-find`, `header-new`, `header-settings-open`, `header-update`, `sidebar` (only beside a page), `sidebar-usage`, `view-header`, `view-header-info` (only while panes are drawn). Tour part `frame` asserts them.
- **Row menu.** Right-click `sidebar-session` (the shop Claude after setting `hosts_run` false): menu items include Close, Move to new window, Close project; Stop appears on a live Claude row.
- **Toggle.** Meta+B hides `sidebar`, again shows it. Beside a page at 1440 it hides `sidebar` and brings the page's three columns back; at 1200 wide it opens `sidebar` over the page (focus on the current row), Escape closes it.
- **Sessions column.** Open a Home row (see Session page): `sidebar` has `aria-label` Sessions, `sidebar-session` rows (`data-id`, `data-state`, `aria-current="page"` on the page's row) and `sidebar-project` headings. The fixtures' shop and billing Claude host a run, so set `hosts_run` false (emit `session.updated`) to list them. Right-click a `sidebar-session`: Stop, Stop and close, Close project on a live Claude row.
- **Prefix.** Control+Shift+Space shows `status-prefix`; Escape clears it.
- **Quit dialog.** `window.__keltaMock.emit({type: 'app.quit_requested', live: 2, busy: ['claude']})` opens it (`Quit Kelta?`, Keep sessions running, Stop all sessions, a Don't ask again checkbox). The tour part `outside` does this.
- **Close pane dialog.** Meta+W on a live pane: dialog `Close "shell"?` with Cancel, Move to background, Kill process (tour part `terminals`).
- **Toasts.** `toasts` holds them (the answered-decision toast with Undo is in the Home recipe).

## Gotchas

- A jump bubble, hooks badge and update buttons depend on state the fixtures do not set: emit the event or set the state first, and say so in the report.
- Keys that need no modifier (J, K, Space, digits) do nothing inside a text field or a focused terminal.
- On Linux the modifier is Control+Shift, not Meta; `--platform linux`.
- Count badges (Home 7) come from fixtures and change if fixtures change; assert the structure, not the number, outside the tour.
