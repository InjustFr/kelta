# Terminals

Terminals is the workspace: the sidebar lists every tab, each tab is a split layout of panes (Claude, nvim, shell, tools). This is where the user works beside Claude.

## Sub-features

- `term-tabs` sidebar rows with state words; click opens a tab; project switching (Meta+Ctrl+] and [) and tab switching (Meta+Shift+] and [).
- `term-empty` **Nothing open in {project} yet** with **Start Claude and nvim**, **New session...**, **Tickets** (tracker views); **Nothing open on Home** with **Open a terminal**.
- `term-pane` a pane and its header (icon, title, state) when the tab has several; a tab with one pane has a **...** button (**Pane actions**) instead.
- `term-pane-menu` Split right, Split down, Zoom, Move to new window, Rename, Restart, Stop, Stop and close, Font size..., Lines kept..., Terminal settings, Close.
- `term-split` Meta+D and Meta+Shift+D; drag the bar between panes (`gutter`); drag a pane header to move a pane; the blue-print shows where it lands.
- `term-focus` focus pane left, down, up, right (Meta+Alt+arrows), zoom (Meta+Shift+Enter), close pane (Meta+W).
- `term-close-dialog` closing a live pane asks `Close "{name}"?`: Cancel, Move to background, Kill process.
- `term-empty-pane` **This pane is empty** with **Start a session here** and **Close pane**; **This pane crashed**, **Could not load this view**.
- `term-detached` **This tab is in its own window** with **Show window** and **Move back here**; Move to new window from the pane or row menu.
- `term-terminal` the terminal itself: output, keystrokes, file links, dropped files, theme, font.
- `term-search` Meta+F search box with previous, next, match case, close.
- `term-context` right-click: Copy, Paste, Search..., Clear screen; **Paste multiple lines?** confirm.
- `term-needs` strip on top when Claude asks, with the options.
- `term-banners` **Parked.** with **Resume**; **Finished.** or **Failed with exit code N** with **Restart** and **Close**; **Claude runs in tmux / an external terminal** with **Focus**; **This session is gone**; **Could not start this session** with **Open editor settings** and **Open diagnostics**; tickets held by this session's runs.
- `term-info` the info drawer (Meta+I): Tasks, Files touched, Workflow runs (phases, agents, transcript tail, result), Worktree and branch, Model, Spend; with tracker views also Ticket, Changes (files, **Review changes**, **Mark reviewed**, **Note to Claude**, **Review notes**, **Send {n} open notes to Claude**), Pull request; **Since you left** strip over the panes with **Review changes** and **Dismiss**.
- `term-work-menu` the work menu of a work tab: see Work menu and dialogs.

## How to get to it (user POV)

- The app opens on Terminals; **Terminals** in the header; a row in the sidebar; Meta+1 to 9 for the nth row.
- Right-click a pane header (several panes) or click the `...` (one pane) for the pane menu.
- Palette: `Split right`, `Zoom pane`, `Rename session`, `Restart session`, `Stop session`, `Move pane to new window`.
- Info drawer: Meta+I or the **Info** button in the view header.
- Needs-you strip appears by itself; banners appear with the session state.

## Driving it with verify

Preconditions: `verify up`; run with `--settings '{"terminal.renderer":"dom"}'` to read terminal text. Runnable: `steps/terminals.mjs`; tour parts `terminals`, `exited-terminal`.

- **Look.** Boot shows panes with `terminal-pane` `data-attached="true"`; `[data-session-id="0199a6b2-0000-7000-8000-000000000001"] .xterm-rows` contains `kelta mock session claude`.
- **Pane menu.** Right-click `pane-header`: menu items above.
- **Split.** `Meta+D`: `pane` count 3; layout saved (`layout_save` in `calls()`).
- **Zoom and close.** Meta+Shift+Enter toggles zoom; Meta+W opens the close dialog; Cancel.
- **Search.** Click a pane, Meta+F: `terminal-search`.
- **Info drawer.** Meta+I: `info-drawer`.
- **Exit banner.** reveal session `...0007`: `exit-banner` with Restart and Close.
- **Output.** `__keltaMock.output(sessionId, text)` writes into a pane; typing makes `session_write`.

## Gotchas

- On the macos default xterm draws on a canvas: no `.xterm-rows`; use the `terminal.renderer` setting above or `--platform linux`.
- A one-pane tab has no header: use `pane-menu-button`.
- The terminal is mock output; a real PTY, tmux host or Claude process is not exercised.
- The park, host (tmux), error and missing-session banners need a session state the fixtures lack; set it through `__keltaMock.state.sessions` and emit `session.updated`.
- Window moves (detach) create a second window in the real app; the mock only records `window_detach`.
