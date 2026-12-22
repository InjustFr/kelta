# Keys and commands

Every command has an id, a label, a default key (macOS shown; Linux uses Control+Shift in place of Meta unless noted) and an optional key after the app prefix. Keys can be changed in Settings > Keys. This file is the catalogue.

## Sub-features

- `key-global` always active: Find work Meta+K, Switch project Meta+P, Home Meta+0, Open Queue Meta+Shift+0, Open tickets Meta+Shift+B, Open pull requests Meta+Shift+R, Open Workflows Meta+E (opens Home), Refresh Meta+R, Next/Previous project Meta+Ctrl+] and [, Next/Previous session Meta+Shift+] and [, Session 1 to 9 Meta+1 to 9, Open tool 1 to 9 Meta+Alt+1 to 9, Next/Previous waiting Meta+J and Meta+Shift+J, Go back / forward Meta+Ctrl+Left and Right, New work Meta+N, New session Meta+T, Open settings Meta+, , Toggle sidebar Meta+B, Run last toast action Meta+Shift+O, Info Meta+I, Start or continue work Meta+Enter.
- `key-panes` Split right Meta+D, Split down Meta+Shift+D, Focus pane left, down, up, right Meta+Alt+arrows, Zoom pane Meta+Shift+Enter, Close pane Meta+W, Stop session Meta+. , Move pane to new window, Rename session, Restart session, Make this a work item.
- `key-terminal` only in a terminal: Search terminal Meta+F, Copy Meta+C, Paste Meta+V, Leave the terminal Meta+Escape.
- `key-editor` in nvim: Send selection to Claude Meta+Shift+L, Quickfix: files Claude touched.
- `key-page` single keys on Home, Session page, Queue, Tickets, Pull requests: J K or arrows, Enter, T, D, A, R, N, P, Shift+P, U, Esc, Space, 1 to 9, `[` `]` `,` `.` C V on a diff, Meta+Backspace drop.
- `key-help` `?` on Home, the Session page, Tickets and Pull requests opens the list of that page's keys.
- `key-prefix` the app prefix key (default Control+Shift+Space) then one key: `:` find, `p` project, `0` home, `1`-`9` terminal, `c` new session, `w` new work, `%` and `"` splits, `h j k l` focus, `z` zoom, `x` close, `q` stop, `n` / `N` tabs, `)` `(` projects, `t` tickets, `r` pull requests, `W` workflows, `u` / `U` waiting, `-` `=` back and forward, `s` start work, `o` last toast, `b` sidebar, `i` info, `.` work menu, `g` go to Claude, `v` review changes, `,` settings, `/` search, `[` `]` copy paste.
- `key-work` the `Work: ...` commands (Next action, Review diff, Ship / Push, Mark reviewed, Edit next: note, Fix with Claude, Rebase, Continue rebase, Abort rebase, Open conflicts in nvim, Skip step, Go to Claude, Start Claude, Link to ticket, Create ticket, Open ticket, Open PR, Park, Force push..., Ask Claude to resolve conflicts, Re-request review, Resolve sent threads, Finish worktree, Finish all merged): palette entries, most with a letter in the work menu.
- `key-external` Toggle window (`kelta-ctl toggle`), global key set up from the snippets in Settings > Keys.
- `key-other` Restart Kelta, Set up with Claude, Add project, Open project..., Show all projects (tracker views), Open project board, Groom tickets, Open tickets and pull requests side by side.

## How to get to it (user POV)

- Press the key; or find the label in the palette (`>`), which shows its key.
- Single keys act on the page that registered them and only when no text field or terminal has focus.
- Change or look up a key: Settings > Keys (filter, **Press keys**, **Record**, **Unbind**); the table lists all ids.

## Driving it with verify

Preconditions: `verify up`.

- **Press.** `page.keyboard.press('Meta+K')` and similar; assert the handle the key opens (see each feature file). Tour parts use Meta+B, Meta+N, Meta+K, Meta+D, Meta+Shift+Enter, Meta+W, Meta+F, Meta+I, Meta+Alt+3, Meta+, , Meta+Shift+0/B/R, Control+Shift+Space.
- **Look up.** Settings > Keys: `bindings` rows, `keys-filter`, `press-keys`.
- **Programmatic.** `__kelta.actions.dispatch(id, args)` runs a command without the key (use for setup only).

## Gotchas

- On Linux a focused terminal keeps plain Ctrl+letter; Kelta's keys are Ctrl+Shift+letter there.
- Chords are matched on physical keys; shifted symbols (`?`, `:`) use their physical key.
- Keys for tracker features do nothing with the setting off.
- This catalogue was compared with the action list in the code on the day it was written; Settings > Keys is the live truth.
