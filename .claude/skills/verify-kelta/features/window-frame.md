# Window frame

The parts of the window that are always there around a view: header, sidebar, view header, toasts, confirm dialogs and the keyboard helpers. The app opens on Terminals.

## Sub-features

- `frame-header` header bar: Kelta mark (its upper branch turns amber while a decision waits), **Home** with the count of decisions, **Terminals** with the count of tabs, **Settings** label while Settings is open, **Find work** box, **New work** button.
- `frame-sidebar` the Terminals list: one row per tab with a colour swatch, title, status word (Working, Needs you...) and the project name when two rows share a title.
- `frame-row-menu` right-click on a row: Close, Move to new window / Move back to main window, Make this a work item, Stop, Stop and close, Close project. Middle click closes, drag out detaches.
- `frame-sidebar-sessions` beside a session page, run page or work item page opened over Home (main window only) the sidebar is the sessions column: Home's open rows grouped by project, current row marked, "No open sessions" when empty; right-click: Make this a work item, Stop, Stop and close, Close project (a run: Close project only). Under 1300px of window width it is hidden and the toggle opens it over the page.
- `frame-sidebar-footer` live Claude count (`Claude 3/4`), **Restart needed**, **Update ready · Restart**, Settings gear.
- `frame-sidebar-toggle` show or hide the sidebar; drag its right edge to resize.
- `frame-view-header` bar above the view: state icon and title, project name with colour, branch, `ctx 42% · $1.20` usage, **Live status off** badge with **Fix**, **Info** button, **{project} · Show all projects** (tracker views only), and on Linux with a custom frame Minimize, Maximize, Close.
- `frame-toasts` toasts at the bottom with Undo or an action; a "needs you" toast while you are in another view; run the last toast action with its key.
- `frame-confirm` confirm and text prompts (rename, close pane, stop and close, Quit Kelta?, Restart Kelta?, Unlock secrets passphrase).
- `frame-jump` the Needs you bubble ("Needs you · ..., 1 of 3") when jumping to the next waiting item.
- `frame-prefix` the app prefix key: "Prefix: press a key" in the status area, then a which-key panel listing the next keys.
- `frame-footer` key hints along the bottom of each page.
- `frame-perf` the Performance overlay (switched on in Settings, Advanced).
- `frame-no-project` the **No project open** state.
- `frame-dock-badge` count on the Dock icon (macOS).

## How to get to it (user POV)

- Always visible: header, sidebar (except while hidden), view header, footer hints.
- Sidebar toggle: the toggle-sidebar key (Meta+B) or the palette action.
- Prefix: press the prefix key (default Control+Shift+Space), then one key.
- Jump bubble: Meta+J (next waiting) or Meta+Shift+J (previous). Only appears when something waits.
- Quit dialog: quit while sessions are live. Restart dialog: **Update ready · Restart** or the palette action `Restart Kelta`.
- Close pane or tab dialog: Meta+W, the pane menu Close, or a row's Close.
- Settings only show the Settings label in the header while open.

## Driving it with verify

Preconditions: `verify up`; tracker views on for the `{project} · Show all projects` entry.

- **Header and sidebar.** `app-header`, `header-home`, `header-home-count`, `header-terminals`, `header-find`, `header-new`, `sidebar`, `sidebar-tab` (9 rows on the fixtures), `sidebar-usage`, `sidebar-settings`, `view-header`, `view-header-info`. Tour part `frame` asserts them.
- **Row menu.** Right-click `sidebar-tab`: menu items include Close, Move to new window, Close project; Stop appears on a live Claude row.
- **Toggle.** Meta+B hides `sidebar`, again shows it. Beside a page at 1440 it hides `sidebar` and brings the page's three columns back; at 1200 wide it opens `sidebar` over the page (focus on the current row), Escape closes it.
- **Sessions column.** Open a Home row (see Session page): `sidebar` has `aria-label` Sessions, `sidebar-session` rows (`data-id`, `data-state`, one has `aria-current="page"`), `sidebar-project` headings, no `sidebar-tab`. Right-click a `sidebar-session`: Stop, Stop and close, Close project on a live Claude row.
- **Prefix.** Control+Shift+Space shows `status-prefix`; Escape clears it.
- **Quit dialog.** `window.__keltaMock.emit({type: 'app.quit_requested', live: 2, busy: ['claude']})` opens it (`Quit Kelta?`, Keep sessions running, Stop all sessions, a Don't ask again checkbox). The tour part `outside` does this.
- **Close pane dialog.** Meta+W on a live pane: dialog `Close "shell"?` with Cancel, Move to background, Kill process (tour part `terminals`).
- **Toasts.** `toasts` holds them (the answered-decision toast with Undo is in the Home recipe).

## Gotchas

- A jump bubble, hooks badge and update buttons depend on state the fixtures do not set: emit the event or set the state first, and say so in the report.
- Keys that need no modifier (J, K, Space, digits) do nothing inside a text field or a focused terminal.
- On Linux the modifier is Control+Shift, not Meta; `--platform linux`.
- Count badges (Home 7, Terminals 9) come from fixtures and change if fixtures change; assert the structure, not the number, outside the tour.
