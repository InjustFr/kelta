# Kelta verification map

Recipes for every user-facing part of Kelta. Find the word you have for a part of the UI in the list below, then read that file. All recipes run on the mock backend through `verify run` (see `../SKILL.md` for what that proves and what it does not).

## Baseline

- `verify up`, then `verify doctor` must pass.
- The mock starts from fixtures on every page load: projects **Shop** (open, branch `main`), **Billing**, **Kelta tools**, a built-in **Home**; a Claude session on `SHOP-142 Rate-limit login attempts` (session `0199a6b2-0000-7000-8000-000000000001`, working), Billing's `4567 Invoice rounding differs from ledger` (`...0005`, needs you, failed work item with PR #42), a review-ready `#12 Add --json output to kt status` (`...0008`), a ticketless `retry spike` (`...0012`); 9 terminal tabs; workflow runs `wf_r3a7b8c9d` (needs a decision), `wf_f6a7b8c9` (failed).
- Ticket and pull request views are hidden unless `app.tracker_views` is on: pass `--settings '{"app.tracker_views":true}'`. The tour does.
- Default platform is macos: shortcuts are Meta+key. The app boots on Terminals.
- Single-letter keys do nothing while a text field or terminal has focus.

## Features

- [Window frame](./window-frame.md): header bar, Home and Terminals counts, sidebar and its row menu, sidebar footer (Claude count, Restart needed, Update ready), view header (usage, Live status off, Info), toasts and Undo, confirm dialogs, jump bubble (needs you), prefix key panel (which-key), key footer, performance overlay, no project open.
- [Home](./home.md): headline counts, project lanes, rows, workflow groups, folded done work, waiting for a Claude slot, Drop, decision panel (question, permission, review ready, failed), answering with a digit, Since you looked, Projects list, empty Home, first run.
- [New work](./new-work.md): Meta+N overlay and Home panel, project select, Start, file ticket, start log, queued text, Start now.
- [Session page](./session-page.md): page of one session or run, status and strip, steering (Send note, Redirect, Pause), plan, activity, your turn, failed (Retry, Drop), waiting, parked, run page (steer, decisions, findings), diff and review, ship panel (Approve and merge, Request changes, deploy), Stop.
- [Terminals](./terminals.md): sidebar tabs, panes, splits, zoom, rename, move to new window, close dialog, terminal search, right-click menu, banners (Parked, Finished, Failed, tmux), needs-you strip, info drawer (Tasks, Files touched, Workflow runs, Spend), empty states.
- [Work menu and dialogs](./work-menu-and-dialogs.md): the work menu (Park, Finish, Rebase, Fix with Claude, Ship, Merge when ready, Link to ticket, Create ticket, Add next: note), Finish and Finish all merged, Make this a work item, New project, Groom, Start work, batch start, work dialogs.
- [Find work](./find-work.md): Meta+K palette, Recent, Work, Actions (`>`), Tickets (`#`), Pull requests (`!`), Settings (`,`), Choose a project, Open {tool}.
- [Settings](./settings.md): frame (search, Changed by you, Edit settings file, project layer, Restart to apply, repo trust), General, Projects and Work items, Claude, Terminal and themes, Keys and bindings, Notifications.
- [Settings: integrations and advanced](./settings-integrations-and-advanced.md): Accounts and Add account wizard, Tools, Plugins, Triggers, Editors, Performance, Health, Linux graphics, Sources, Reviews, Tags.
- [Tools, plugins and Diagnostics](./tools-plugins-diagnostics.md): open a tool, web tool pane, plugin screen, plugin buttons, Install plugin, Diagnostics pane (Copy report, Check again), Live status off.
- [Queue](./queue.md) (tracker views): Yours and Waiting on others, next-step buttons, brief, filter, `?` keys, Your loop.
- [Tickets](./tickets.md) (tracker views): source menu, Mine, Unassigned, Team, View, groups, list and board, ticket detail, Start work, Move, Comment, Run workflow, batch start, Refinement, Add a ticket source.
- [Pull requests](./pull-requests.md) (tracker views): Asked of you, Team, Yours, size bar, detail, Review locally, Approve, Comment, Request changes, Nudge, Merge when ready, ready for review.
- [Keys and commands](./keys.md): every shortcut, the prefix key, single-letter page keys, the Work commands.
- [Outside the window](./outside-window.md): macOS menu bar, Quit Kelta?, detached windows, Dock count, desktop notifications, updates, ticket-tools offer, `kelta-ctl` commands, MCP tools Claude calls.

## Tour

`steps/tour.mjs` visits the screens and dialogs above through their real entry points, asserts the handles named in the files and takes a screenshot of each:

```
.claude/skills/verify-kelta/verify run .claude/skills/verify-kelta/steps/tour.mjs --settings '{"app.tracker_views":true}'
```

Set `TOUR_ONLY=queue,tickets` to run named parts. Not driven by the tour, listed in the files: Your loop, Pick a board, work dialogs (rebase refused, fetch failed, force push), waiting and parked session pages, plugin screen pane, the Linux-only pages, macOS menu bar, desktop notifications, `kelta-ctl`, MCP tools, drag and drop.
