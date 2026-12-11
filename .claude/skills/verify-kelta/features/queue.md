# Queue (tracker views)

The Queue is one list of what waits on the user: work items, tickets and pull requests, each with the one next step. Counts at the top: "17 yours, 1 working, 1 waiting on others". It exists only with **Tickets and pull requests** switched on in Settings > General.

## Sub-features

- `queue-header` counts of yours, working, waiting on others; "as of" time.
- `queue-filter` filter field (`/`) with active filter chips.
- `queue-zones` zones **Yours** ("Answer, review, fix, ship or start: it waits on you.") and **Waiting on others**, plus folded sections.
- `queue-row` a row: key, title, state icon, detail line (next: note, tests, "Blocking: you're the last reviewer"), line track, next-step button (**Go to Claude**, **Review changes**, **Start work**, **Fix with Claude**, **Retry updating the ticket**, **Open review**, **Open PR**, **Ship**, **Finish...**), last change.
- `queue-order` Next up order; drag a row to reorder it.
- `queue-brief` the brief on the right: line, next step (primary button), more actions (`N more actions`), **Reply to Claude**, project, tasks (2 of 4), facts; Space shows or hides it.
- `queue-menus` row menus: work, queued, more actions (the work menu).
- `queue-keys` the `?` key panel and **All keys**: J K, Enter, S, `.`, `/`, V, O, M, C, E, Shift+R, G, B, Space, Meta+Enter (Start marked), refresh.
- `queue-first-run` **Your loop** first-run guide.
- `queue-empty` **Pick a board** (no source), **Nothing needs you right now**.
- `queue-banners` "Showing cached data", **Re-authenticate**, **Retry**.

## How to get to it (user POV)

- Meta+Shift+0, the palette action `Open Queue`, or the Queue entry in the sidebar when tracker views are on.
- Hidden when the setting is off (no key, no palette command).
- A "needs you" toast or notification can land on a Queue row.

## Driving it with verify

Preconditions: `verify up`; `--settings '{"app.tracker_views":true}'`. Tour part `queue`.

- **Open.** Meta+Shift+0: `inbox-pane`, `now-header` contains `yours`, `filter-bar`, `now-brief`, `now-reply`, `now-brief-progress`.
- **Keys panel.** `?`: `list-keys`; Esc closes.
- **Filter.** `/` focuses the `filter-bar` input.
- **Act.** Enter on a row runs its next step; `.` or the `N more actions` button opens the menu of that row.
- **Empty.** `now-no-source` appears when no source is set.

## Gotchas

- Rows are made from work items, tickets and PRs together; fixtures decide the order. Assert on a name from the screenshot.
- Keys are single letters: they do nothing while the filter or reply box has focus.
- The next-step button sends real commands in the app (start Claude, push, merge); the mock only records them.
- **Your loop** and **Pick a board** states are not in the fixtures and were not driven.
