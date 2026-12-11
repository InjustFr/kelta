# Find work

The palette (Meta+K, or `header-find`) finds work items, sessions, projects, actions and, with the tracker views on, tickets; Enter jumps to the choice.

## Sub-features

- `find-open` Meta+K opens `palette` with the first row selected; Esc closes.
- `find-search` fuzzy text over groups Recent, Work, Actions.
- `find-jump` Enter on a session row opens its session page; on an editor row focuses its pane.
- `find-actions` the `>` prefix lists commands (Split right, Open tool, Run workflow, New work: text).

## How to get to it (user POV)

- Press Meta+K, or click the **Find work** box in the header.

## Driving it with verify

Preconditions: `verify up` done. Runnable recipe: `steps/palette.mjs`.

- **Open.** Press `Meta+K`; `palette` appears, `palette-input` focused.
- **Search.** Fill `palette-input` with `billing claude`. The first `palette-item` contains `Billing` and `Asks you` (`1-results.png`).
- **Jump.** Press Enter. The palette closes and `session-page` has `data-id="0199a6b2-0000-7000-8000-000000000005"` (`2-session-page.png`).
- **Back.** Press Esc: `home-pane` is visible.

## Gotchas

- Ticket groups (`#`, Start work on...) exist only with `--settings '{"app.tracker_views":true}'`.
- On `--platform linux` the shortcut is Control+Shift+K.
- Which rows appear depends on the fixtures; assert on a name you saw in the screenshot, not on a count.
