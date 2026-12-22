# Tickets (tracker views)

The ticket list or board of the project's tracker (Jira, GitHub, ...) with a detail pane, from which the user starts work, moves, comments and runs workflows. Exists only with tracker views on.

## Sub-features

- `tix-toolbar` source menu (**All sources**, each board and view, **Add source...**), whose tickets (**Mine**, **Unassigned**, **Team**, with counts), tag chips, **View**, **Updated just now** with refresh.
- `tix-view` the **View** panel: person (Any person, You), grouping (By flow, To start, By status, By priority, By sprint, By assignee, By source, By epic or parent, No grouping), sort (priority, updated, age in status, key), **Current sprint**, **Detail**.
- `tix-filter` filter field (`/`): key, title, status, type, labels, assignee.
- `tix-groups` group headings (**Ready to start**, **Started**, **Blocked**, **Backlog**, **Done in the last 7 days**, **Above your limit**) with a help sentence.
- `tix-row` row: key, title, epic, PR, fields, tags, stage track (Ticket, Claude, PR, Merge, Done), days in status; **Blocked** badge.
- `tix-board` the project board: columns (To do, In progress, In review, Done) with counts and cards (key, work badge, title, assignee, priority, tags, age, `...` menu), drag to move a card; opening it scopes Tickets to the project and shows **{project} · Show all projects** (`scope-clear`).
- `tix-detail` the detail: status chip with its menu, assignee and priority menus, buttons **Start work** / **Resume**, **Move**, **Comment**, **Open PR**, **More**; latest comment, open question, Description, Acceptance, Notes, fields (Assignee, Priority, Sprint, Updated), Comments with **Add a comment**, **Refinement** proposal (**Post as comment**, **Copy**, **Discard**), linked PRs, sub-tasks, tags.
- `tix-start` **Start work on {key}**: shows unfinished work to finish first, **Start anyway**, **Don't ask again**, progress steps.
- `tix-batch` mark rows with B or X and **Start marked** (Meta+Enter). Meta+Enter starts the marks only from Tickets or the Queue; on Home it opens New work.
- `tix-move` **Move** menu and sheet: statuses, missing fields and choices before the move.
- `tix-comment` **Comment on {key}** (Markdown, Meta+Enter sends).
- `tix-workflow` **Run workflow on {key}**: lists workflows such as kelta-ticket-pass.
- `tix-assign` Assign me / unassign, tags menu, open in browser.
- `tix-empty` **Add a ticket source**, nothing assigned, no match, "Showing cached data", **Re-authenticate**, **Retry**.

## How to get to it (user POV)

- Meta+Shift+B, palette `Open tickets` or `Open project board`, or `#` in the palette for ticket verbs.
- Keys on the list: J K, Enter, S start (Shift+S now), M move, `/`, G detail, W workflow, Space split, Shift+Enter own pane, 1 2 3 who, X select, B batch, P PR, F then S current sprint, F then V source, A assign me, Shift+G group, C comment, T tags, O browser, Meta+R refresh.
- From a ticket key in Settings > Sources, a work item's **Open ticket**, or a Home or Queue row.

## Driving it with verify

Preconditions: `verify up`; tracker views on. Tour part `tickets`.

- **Open.** Meta+Shift+B: `tickets-pane`, `tickets-asof`, `filter-bar`, `ticket-detail` after selecting a row.
- **Tabs.** `role=tab` Mine, Unassigned, Team.
- **Menus.** Button `All sources` then menu items; button `View` opens a `View` dialog.
- **Sheets.** Focus `tickets-pane`, then C (`Comment on SHOP-151`), W (`Run workflow on SHOP-151`), S (`Start work on SHOP-151`), B then Meta+Enter (start marked).
- **Detail buttons.** `Move`, `More`; handles `ticket-latest`, `ticket-open`, `ticket-pr`, `ticket-refine`, `board`.
- **Add source.** `Add source...` opens the source picker sheet (`source-picker`, `source-search`).

## Gotchas

- M opened a menu, not a dialog, in the mock; the move sheet appears only when a status needs fields.
- Without a selected row, `ticket-detail` is hidden; click a row first.
- The board is the palette action `Open project board` (tour: `board`); the epic grouping and dragging a card were not driven.
- Start work on a ticket with unfinished work shows the finish-first list; Start anyway goes on.
- Mock tickets are fixtures: moving, commenting and assigning only record commands.
