# Terminals

Terminals is the workspace: the sidebar lists every tab, each tab is a split layout of panes (Claude, nvim, shell). This is where the user works next to Claude.

## Sub-features

- `term-tabs` the sidebar rows (`sidebar-tab`) with state words; click opens a tab.
- `term-output` a pane shows the session's output and sends keystrokes.
- `term-split` right-click a pane header, then Split right or Split down.
- `term-persist` layout changes are saved (`layout_save`) and come back after switching views.
- `term-menu` pane menu: Zoom, Move to new window, Rename, Restart, Stop, Close.

## How to get to it (user POV)

- The app opens on Terminals; or click `Terminals` in the header (`header-terminals`).
- Click a row in the sidebar.

## Driving it with verify

Preconditions: `verify up` done. Runnable recipe: `steps/terminals.mjs`, run with `--settings '{"terminal.renderer":"dom"}'` so the text is readable in the DOM.

- **Look.** Boot shows two panes with `data-attached="true"` (`terminal-pane`). `[data-session-id="0199a6b2-0000-7000-8000-000000000001"] .xterm-rows` contains `kelta mock session claude`. Screenshot `1-before.png`.
- **Split.** Right-click the first `pane-header`, click the menu item `Split down`. Expect `pane` count 3 and a new shell pane (`2-split.png`).
- **Persist.** Click `header-home`, then `header-terminals`: still 3 panes, and `calls()` holds a `layout_save`.
- **Output.** `window.__keltaMock.output(sessionId, 'line one\r\n')` writes into a pane; typing in a focused pane produces `session_write`.

## Gotchas

- On the macos default xterm renders to a canvas: no `.xterm-rows`. Pass the `terminal.renderer` setting above or use `--platform linux`.
- A tab with one pane has no header: its menu is the `pane-menu-button` (the ellipsis) instead of a right-click.
- The terminal is mock output. A real PTY, tmux host, or Claude process is not exercised.
