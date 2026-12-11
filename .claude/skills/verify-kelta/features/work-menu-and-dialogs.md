# Work menu and dialogs

The work menu is the list of things you can do with a work item (a branch with its Claude, editor and shell), and the sheets and dialogs it and other places open. Entries that need a ticket or pull request exist only with tracker views on.

## Sub-features

- `wm-menu` the menu: Retry, Open PR, Review changes since last look, Review the whole diff in nvim, Ship / Push / Force push..., Mark reviewed, Fix with Claude, Rebase onto {base}, Continue rebase, Abort rebase, Open conflicts in nvim, Ask Claude to resolve, Skip step, Recreate, Add next: note..., Go to Claude, Start Claude, Park, Finish..., Start now (over the cap), Move to front, Link to ticket..., Create ticket..., Open ticket, Start another PR, Merge when ready..., Mark ready / Convert to draft, Re-request review, Resolve sent threads. A greyed entry says why it is off ("Nothing to review").
- `wm-finish` **Finish {branch}** / **Worktree has changes**: sessions of this work item, uncommitted work warning, Cancel / Finish.
- `wm-finish-merged` **Finish all merged**: lists merged items, skipped ones with the reason.
- `wm-next-note` **Next step**: a note Claude gets next; Cancel / Save.
- `wm-fix` **Fix with Claude**: prompt built from unresolved threads and failed checks, Send to Claude.
- `wm-link` **Link to ticket**: search by key or words (needs tickets).
- `wm-create-ticket` **Create ticket**: title, description; the branch stays as it is.
- `wm-ship` **Ship {name}**: push, open PR, with a dirty-tree warning.
- `wm-merge` **Merge {name} when ready**: the code host merges once approvals and checks pass.
- `wm-resume` **Resume {key}** when a work item already exists for the ticket (choose Resume or start another).
- `wm-work-dialog` one-sentence dialogs: rebase refused, fetch failed, force push.
- `wm-make-work` **Make this a work item** for a plain Claude session: ticket, branch.
- `wm-start-work` **Start work** on a ticket: form, unfinished work first (**FinishFirst**), progress steps (tracker views).
- `wm-batch` **Start {n}** marked tickets (tracker views).
- `wm-groom` **Groom**: step through backlog tickets one by one (tracker views).
- `wm-new-project` **New project**: folder, **Browse...**, **Scan folder**, repos found, colour, ticket source, Create (see Settings > Projects).
- `wm-tool-picker` **Open tool** project choice.

## How to get to it (user POV)

- Work menu: the palette action `Work menu`, the work menu key after the prefix (`.`), a Queue or Tickets row's `.` or More actions, a work tab. Each entry also has a palette action `Work: ...` and, for the common ones, a letter key shown in the menu.
- **Finish...**, **Add next: note...**, **Fix with Claude**, **Start another PR**, **Link to ticket...**, **Create ticket...**, **Ship**, **Merge when ready...**: the menu entries of the same name.
- **Finish all merged**: palette action. **Groom**: palette action `Groom tickets`.
- **Make this a work item**: right-click a plain Claude row in the sidebar, or palette `Make this a work item`.
- **Add project...**: Home's Projects list, palette `Add project`, empty Home, Settings > Projects **Create project from folder**.
- **Start work**, batch, link (from a ticket): Tickets and Queue rows.

## Driving it with verify

Preconditions: `verify up`, tracker views on. Tour parts `work-dialogs`, `sheets-from-palette`, `make-work`.

- **Open the menu.** Reveal the session (`__kelta.actions.dispatch('session.reveal', {session_id})`), then palette `Work menu`: `role=menuitem` entries. Item set depends on the item: `...05` (failed, PR #42) offers Finish, Add next, Fix with Claude, Start another PR; `...12` (no ticket) offers Link to ticket and Create ticket; `...08` (open PR) offers Merge when ready and Convert to draft.
- **Dialogs.** Each is a `role=dialog` with the title above: `Finish fix/4567-invoice-rounding`, `Next step`, `Fix with Claude`, `Resume 4567`, `Link to ticket`, `Create ticket`, `Ship ...`, `Merge #12 when ready`, `New project`, `Groom`, `Finish all merged`, `Make this a work item`. Esc closes.
- **Make work item.** Unlink session `...0012` (set its `work_item_id` null, empty the work item's `session_ids`, emit `session.updated` and `work.updated`), right-click its sidebar row, choose the entry.

## Gotchas

- Tracker-only entries do not exist with the setting off.
- Esc inside a freshly opened sheet can miss if pressed in the same frame: wait for `role=dialog` first.
- Clicking a palette row while a sheet is open fails (backdrop); close the sheet first.
- Resume (not Start) shows for an existing work item; Start work for a new one.
- Work dialogs for rebase refused, fetch failed and force push are listed from the code, not driven.
- The mock never merges, pushes or creates tickets: the dialogs prove the UI sends `work_*` or `tracker_*` commands, not their effect.
