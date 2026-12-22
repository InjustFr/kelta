# New work

New work turns a sentence into a Claude session in a new worktree. The same form is an overlay and a panel in Home's right column.

## Sub-features

- `new-open` the overlay opens with focus in **What should get done?**; Esc closes and gives focus and view back.
- `new-project` **Project** select; it follows the row you are on (Home) or the active project; Alt+Up and Alt+Down change it.
- `new-start` **Start** (Meta+Enter): Claude in a new worktree in that project.
- `new-open-page` Alt+Enter (overlay only): starts like **Start**, closes the overlay and opens the new work's session page.
- `new-select` after the overlay closes, Home's selected row is the newest work it started.
- `new-draft` Esc with unsent text keeps it for the next Meta+N (a `New work: {text}` palette line wins over it).
- `new-ticket` Meta+Shift+Enter files a ticket and hands it to a workflow (needs a ticket source; tracker views). The overlay's key hint reads "File ticket and run {workflow}" (plain "File ticket" when no workflow takes a ticket), and the Home row is named after the ticket title.
- `new-log` after Start the log lists what started: "Started Claude in Shop" with its state, or "Waiting for a Claude slot in Shop" with **Start now** (a click puts the focus back in the task field; if it goes away on its own while focused, Esc still closes), or a start failure.
- `new-queue` text typed while a start is running is queued, not lost; the field empties and keeps focus.
- `new-error` an error line with **Open sources** when no ticket source is set up for the ticket path.

## How to get to it (user POV)

- Meta+N (Meta+T is an alias), the **New work** button in the header, the palette action `New work`, the palette line `New work: {text}`, or N on Home or a session page.
- Home's right column **New work** panel (same form, ids `home-capture-*`).
- Per project: the + in Home's **Projects** list.
- From a terminal: `kelta-ctl start --task <text>` (see Outside the window).

## Driving it with verify

Preconditions: `verify up`. Runnable: `steps/new-work.mjs`; tour part `new-work`.

- **Open.** Press `Meta+N` or click `header-new`: `capture` visible, `#capture-text` focused, placeholder `What should get done?`.
- **Fill.** `#capture-project` `selectOption('shop')`, type in `#capture-text`.
- **Start.** `Meta+Enter`: one `capture-log-line` reading `Started Claude in Shop` and `Working`; `calls()` holds one `work_plan` with `source` `{kind: 'branch', task}` and one `work_start`. Handles: `capture-start`, `capture-log-line`.
- **Select.** Esc: the `home-row` with the new session id has `aria-selected="true"`.
- **Start and open.** `capture-keys` reads `Start and open`; type a task, `Alt+Enter`: `capture` hidden, `session-page` has `data-id` = the new session id.
- **Draft.** Type, Esc, `Meta+N`: `#capture-text` holds the text.
- **Ticket.** `Meta+Shift+Enter` in `shop`: `capture-keys` reads `File ticket and run kelta-ticket-pass`; the log reads `Filed SHOP-… in Shop` and `Started kelta-ticket-pass on SHOP-…`; on Home the `home-row` shows the key and the typed first line, not `kelta-ticket-pass · SHOP-…`.
- **Home panel.** `home-new-work-panel`, ids `#home-capture-text`, `#home-capture-project`.

## Gotchas

- `#capture-*` is the overlay, `#home-capture-*` the Home panel; use the one on screen.
- The mock answers `work_start` at once; a real worktree and Claude process are not proven (see SKILL.md for `verify rust`).
- With every Claude slot used the log reads `Waiting for a Claude slot in {project}`.
- Platform: Meta on macos; Control+Shift on linux.
