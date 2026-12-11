# Kelta app map

Where each thing you can see or click in Kelta lives in the code. Read it when someone names a part of the UI ("the amber panel on Home", "the Stop button", "the status menu on a ticket"), then open only the file in that row.

**Any change to the UI updates this file in the same commit** (rule in [CLAUDE.md](CLAUDE.md)).

How to read it:

- Paths are relative to `ui/src/`, unless they start with `ui/`, `apps/`, `crates/` or `docs/`.
- `#name` is a `data-testid` in that file: search `data-testid="name"` to land on the exact markup.
- Names in **bold** are the words on screen, in English. `action.id` is a command of the keymap (see [Actions and keys](#actions-and-keys)).
- **[T]** marks what is hidden until Settings › General › **Tickets and pull requests** (`app.tracker_views`) is on. It is off by default.

Not in the map? The English text is the translation key: `grep -rn "Nothing needs you" ui/src`. From a French or German label, find its English key in `lib/i18n/fr.json` or `lib/i18n/de.json` first.

## Contents

1. [Words for things](#words-for-things)
2. [Window frame](#window-frame): header, sidebar, title bar, toasts, dialogs
3. [Home](#home)
4. [New work](#new-work)
5. [Session page](#session-page): plain session, workflow run, your turn, failed, review and ship
6. [Terminals](#terminals): tabs, panes, terminal, info drawer
7. [Find work (palette)](#find-work-palette)
8. [Settings](#settings)
9. [Sheets and dialogs](#sheets-and-dialogs)
10. [Queue [T]](#queue-t)
11. [Tickets [T]](#tickets-t)
12. [Pull requests [T]](#pull-requests-t)
13. [Tools and plugins](#tools-and-plugins)
14. [Actions and keys](#actions-and-keys)
15. [Shared building blocks](#shared-building-blocks)
16. [Outside the window](#outside-the-window): notifications, menu bar, CLI, MCP
17. [From a button to the backend](#from-a-button-to-the-backend)

## Words for things

| You may say | It is | Start at |
| --- | --- | --- |
| home, overview, dashboard, main screen | Home (view id `overview`) | `views/home/HomePane.svelte` |
| session page, work page, run page, detail page | Session page (pane kind `work_item`) | `views/session/SessionPage.svelte` |
| terminals, tabs, panes, splits | Terminals | `shell/Workspace.svelte`, `shell/PaneHost.svelte` |
| sidebar, rail, left column, sign panel | The Terminals list, dark in both themes | `shell/Sidebar.svelte` |
| top bar, header, nav | App header (Home, Terminals, Find work, New work) | `shell/AppHeader.svelte` |
| title bar, second bar, bar above the view | View header | `shell/ViewHeader.svelte` |
| palette, search, ⌘K, command menu | Find work | `shell/palette/Palette.svelte` |
| capture, new task, ⌘N | New work | `views/capture/NewWorkForm.svelte` |
| amber panel, question box, decision | Decision panel on Home | `views/home/DecisionPanel.svelte` |
| lane, project block, swimlane | One project's section on Home | `views/home/HomePane.svelte` `#home-lane` |
| line, track, metro line, stations | Line track (a row) or strip map (the session page) | `lib/ui/LineTrack.svelte`, `views/session/StripMap.svelte` |
| inbox, queue, now | Queue [T] (view id `now`, pane kind `inbox`) | `views/inbox/InboxPane.svelte` |
| board, kanban, ticket list | Tickets [T] | `views/tickets/TicketsPane.svelte` |
| PRs, reviews | Pull requests [T] (view id `reviews`) | `views/reviews/ReviewsPane.svelte` |
| drawer, right panel of a tab | Info drawer, ⌘I | `views/work/InfoDrawer.svelte` |
| footer hints, shortcuts at the bottom | Key footer | `shell/KeyFooter.svelte` |
| the status words (Needs you, Your turn, Working, Stalled, Failed, Finished) | The six states: rules, words, icons, colours | `lib/state.ts`, `lib/ui/StateIcon.svelte` |
| colours, spacing, fonts | Design tokens; rules in `docs/DESIGN.md` | `styles/tokens.css`, `styles/base.css` |

Two registries tie names to files: `app/registry.ts` (pane kinds, sheets, settings sections) and `shell/nav.ts` (`VIEW_NAMES`, opening views, tabs and panes).

## Window frame

Root: `shell/Shell.svelte` (`#shell`). It mounts everything below. Tests: `ui/tests/e2e/shell/`.

### App header, top of the window

`shell/AppHeader.svelte` `#app-header`

| On screen | Anchor | Does |
| --- | --- | --- |
| **Kelta** logo; its upper branch turns amber when a decision waits | `lib/ui/Mark.svelte` `#mark` | |
| **Home** and the count of decisions | `#header-home`, `#header-home-count` | `overview.open` |
| **Terminals** and the count of tabs | `#header-terminals` | `openTerminals` in `shell/nav.ts` |
| **Settings** label, only while Settings is open | `#header-settings` | |
| **Find work** | `#header-find` | `palette.open` |
| **New work** | `#header-new` | `capture.open` |

### View header, the bar above the current view

`shell/ViewHeader.svelte` `#view-header`; its content is passed by `shell/Shell.svelte`.

| On screen | File and anchor |
| --- | --- |
| Icon or state, and the title | `shell/ViewHeader.svelte` `#view-header-title`; text computed in `shell/Shell.svelte` (`header`) |
| Project name with its colour, branch | `shell/Shell.svelte` `#view-header-project`, `#view-header-branch` |
| **ctx 42% · $1.20** (context and spend) | `shell/Shell.svelte` `#view-header-usage`; numbers from `shell/usage.ts` |
| **Live status off** badge and **Fix** | `shell/Shell.svelte` `#hooks-badge` |
| **Info** button | `shell/Shell.svelte` `#view-header-info`, `info.toggle` |
| **{project} · Show all projects** [T] | `shell/Shell.svelte` `#scope-clear`; scope in `shell/scope.svelte.ts` |
| Minimize, Maximize, Close window (Linux, custom frame), resize edges | `shell/ViewHeader.svelte` |

### Sidebar, left of Terminals

`shell/Sidebar.svelte` `#sidebar`. Width and collapsed state: `shell/sidebar-state.svelte.ts`. ⌘B hides it (`rail.toggle`).

| On screen | Anchor |
| --- | --- |
| A tab row: colour swatch, title, status word. Click opens, middle click closes, drag out detaches | `#sidebar-tab`, `#sidebar-tab-status` |
| Project name on a row whose title another row shares | `#sidebar-tab-project` |
| Right-click menu: **Close**, **Move to new window** / **Move back to main window**, **Make this a work item**, **Stop**, **Stop and close**, **Close project** | `rowMenuItems` |
| Footer: live Claude count | `#sidebar-usage` |
| Footer: **Restart needed**, **Update ready · Restart** | `#sidebar-restart`, `#sidebar-update` (state in `shell/updates.svelte.ts`) |
| Footer: **Settings** gear | `#sidebar-settings` |
| Right edge to drag | `#sidebar-edge` |

### Overlays and messages

| On screen | File and anchor |
| --- | --- |
| Toasts, bottom of the window | `shell/ToastHost.svelte` `#toasts`, one toast `lib/ui/Toast.svelte`, queue and Undo in `lib/stores/toasts.svelte.ts` |
| The "needs you" toast while you are elsewhere | `shell/arrivals.ts` |
| Confirm and text prompts | `shell/DialogHost.svelte` `#confirm-dialog`; asked through `shell/confirm.svelte.ts` |
| **Quit Kelta?** (Keep sessions running / Stop all sessions) | `shell/quit.ts` |
| **Restart Kelta?** | `shell/updates.svelte.ts` |
| **Unlock secrets** passphrase at startup | `shell/unlock.ts` |
| **Close "{name}"?** (pane or tab), **Restart "{name}"?**, **Rename session** | `shell/nav.ts` |
| **Stop and close {name}?** | `shell/StopConfirm.svelte` `#stop-confirm`; all stopping rules in `shell/stop.svelte.ts` |
| Inline "press again" confirm in a row (Drop) | `lib/ui/InlineConfirm.svelte` `#inline-confirm` |
| ⌘J bubble ("Needs you · …, 1 of 3") | `shell/JumpHud.svelte` `#jump-hud` |
| Prefix key panel (which-key) and "Prefix: press a key" | `shell/WhichKey.svelte` `#which-key` (its box: `shell/KeyPanel.svelte`), `shell/Shell.svelte` `#status-prefix` |
| Keys along the bottom of a page | `shell/KeyFooter.svelte` `#key-footer`; each page builds its own list |
| **Performance** overlay | `shell/PerfHud.svelte` `#perf-hud`, opened from Settings › Advanced |
| **No project open** | `shell/Shell.svelte` |

## Home

`views/home/HomePane.svelte` `#home-pane`, ⌘0. Tests: `ui/tests/e2e/home/`.

| On screen | File and anchor | Logic |
| --- | --- | --- |
| Headline: **2 need you, 1 failed, 3 working.** Each part filters the list | `views/home/HomePane.svelte` `#home-headline` | words and counts in `views/home/lanes.ts` (`phrases`, `counts`) |
| Project lane: name, base branch, summary words | `#home-lane`, `#home-lane-head` | grouping in `views/home/lanes.ts` |
| Workflow group inside a lane: name, "{n} running", step names | `#home-group`, `#home-group-head` | `views/home/lanes.ts` |
| Fold of finished work ("3 done") | `#home-fold` | |
| **A row**: key, title, line track, status word and detail, age, hover tip | `views/home/LaneRow.svelte` `#home-row` | which rows exist: `views/home/rows.ts` (`homeRows`); words: `lanes.ts` (`wordOf`) |
| The row's track with the dot | `lib/ui/LineTrack.svelte` `#line-track` | position: `lanes.ts` (`trackOf`) |
| The project's thick line in the left gutter | `lib/ui/LineTrunk.svelte` `#line-trunk` | |
| **A row of work with no Claude session yet**: "Waiting for a Claude slot, 2 of 3", "Starting", or a failed start; in no headline count. **A** starts a waiting one now | `views/home/rows.ts` (`workRows`, `waitingOf`, `queuePlace`), `views/home/lanes.ts` (`wordOf`, `detailOf`), `views/home/HomePane.svelte` (`lane.approve`) | |
| **Drop** a row (⌘⌫) and its confirm | `views/home/rows.ts` (`dropRow`, `canDrop`) | |
| Empty Home: **Add a project to start.**, **Add project...**, **Set up with Claude** | `views/home/HomePane.svelte` (`firstRun`) | |
| Empty Home with projects: **New work** button and the sample lane | `#home-new-work`, `#home-specimen` | |

### Decision panel

`views/home/DecisionPanel.svelte` `#decision-panel`, the one decision on top of the list.

| On screen | Anchor | Logic |
| --- | --- | --- |
| **Needs you · 1 of 3, waiting 4 min** | `#decision-meta` | kinds in `views/home/rows.ts` (`KINDS`, `DECISION_WORD`) |
| Previous and next arrows | `#decision-prev`, `#decision-next` | `decision.next` (Space) |
| The question | `#decision-question` | |
| Numbered answers: Claude's options, **Allow once** / **Always allow in {project}** / **Deny**, **Approve and merge** / **Open the review**, **Retry** / **Open** | `#decision-option` | `options` in the file; sending through `lib/claudeAnswer.ts` |
| **Drop** on a failed decision | in the file | `lane.drop` |
| **Or answer in your own words** field | `#decision-reply` | |
| **Up next** previews | `#decision-preview`, `#decision-preview-item` | |

### Right column of Home

| On screen | File and anchor |
| --- | --- |
| **Since you looked at 14:20** list, and its one-line version on a narrow window | `views/home/SinceYouLooked.svelte` `#home-since`, `#home-since-line`, `#home-since-row`, `#home-since-more`; words in `views/home/since.ts` |
| **New work** form | `#home-new-work-panel`, draws `views/capture/NewWorkForm.svelte` |
| **Projects** list, under the rows on a narrow window | `views/home/HomePane.svelte` `#home-projects`, `#home-projects-below` |
| Per project: + (new work), Claude, terminal buttons | `#home-project` |
| **Add project...** | opens the **New project** sheet |

## New work

The same form shows in two places: the ⌘N overlay (`views/capture/CaptureOverlay.svelte`, anchors `#capture-…`) and Home's right column (anchors `#home-capture-…`). Form: `views/capture/NewWorkForm.svelte`. Project preselection: `views/capture/lane.svelte.ts`. Tests: `ui/tests/e2e/capture/`.

| On screen | Anchor (after the prefix) |
| --- | --- |
| **What should get done?** text | `-text` |
| **Project** select | `-project` |
| **Start** (⌘↩ Claude in a new worktree; ⌘⇧↩ files a ticket and hands it to a workflow) | `-start` |
| Key hint line | `-keys` |
| Error and **Open sources** | `-error`, `-sources` |
| **Starting…** and the log of what was started ("Started Claude in {project}", or "Waiting for a Claude slot in {project}" with **Start now**) | `-pending`, `-log`, `-log-line`, `-log-start`; words in `views/capture/startLine.ts` |

## Session page

`views/session/SessionPage.svelte` `#session-page`. Opens over Home from a row, or as the first pane of a work tab. Opening it: `views/session/page.ts`. Tests: `ui/tests/e2e/work/session-*.spec.ts`, `run-page.spec.ts`, `plain-session.spec.ts`, `review.spec.ts`.

### Header and strip

| On screen | File and anchor |
| --- | --- |
| **← Home** | `views/session/SessionPage.svelte` `#session-back` |
| Title with the ticket key | `#session-title` |
| Status word, time in state, project, workflow and start time, branch | `#session-status`, `#session-time`, `#session-workflow`, `#session-branch` |
| **Continue** | `#session-continue` |
| **Looks done, open review** | `#session-ship-open` |
| **Open terminal** | `#session-terminal` |
| **Write to Claude** / **Request changes** | `#session-reply` |
| **Stop** | `#session-stop` (rules in `shell/stop.svelte.ts`) |
| Strip of phases with the dot | `views/session/StripMap.svelte` `#strip-map` |
| Tabs on a narrow window (Run, Claude's plan, Tests and changes, Pull request, Log) | `views/session/SessionPage.svelte` (`sides`) |

### Steering a working session, in the header

`views/session/SteerField.svelte` `#session-steer`; sending and drafts in `views/session/plainSteer.svelte.ts`.

| On screen | Anchor |
| --- | --- |
| **Write to Claude while it works** | `#steer-field` |
| **Send note**, **Redirect**, **Pause** | `#steer-note`, `#steer-redirect`, `#steer-pause` |
| **Stop**, **Open terminal** | `#session-stop`, `#session-terminal` |

### Left column

| On screen | File and anchor |
| --- | --- |
| **Claude's plan** (tasks, 3 of 5 done) | `views/session/SessionPage.svelte` `#session-tasks`; list in `views/work/story/ClaudeTasks.svelte` |
| **Tests Claude ran**, **Changed so far** (plain session) | `views/session/PlainRail.svelte` `#session-tests`, `#session-changed` |
| **Subject** (ticket, what you asked for, run arguments) | `views/session/RunRail.svelte` `#run-subject` |
| **Pull request** and its checks (run) | `views/session/RunRail.svelte` `#run-pr`, `#run-pr-checks` |
| **Checks the run reported** | `views/session/RunRail.svelte` `#run-checks` |
| **Changed so far** (run) | `views/session/RunRail.svelte` `#run-changed` |
| **Pull request** (work item) with its buttons | `views/work/story/PullRequest.svelte` `#story-pr` |
| **Log** of start steps, **Retry**, **Skip step** | `views/work/story/Log.svelte` `#story-log` |

### Centre, by situation

| Situation | On screen | File and anchor |
| --- | --- | --- |
| Claude works | **What Claude is doing**, **Claude's last message** + **Show the full message**, **Activity, newest first** | `views/session/ClaudeCentre.svelte` `#session-claude`, `#session-activity-line`, `#session-said`, `#session-said-more`, `#session-recent` |
| Your turn, or Claude asks | Heading, message, reply box, **Continue**, **Looks done, open review**, next decision button, **What changed** + **Full diff** | `views/session/YourTurn.svelte` `#session-turn`, `#session-next`, `#session-changes`, `#session-full-diff` |
| Reply box with option buttons | | `lib/ui/ClaudeAnswer.svelte` `#claude-answer`, `#claude-menu`, `#claude-reply`; MCP question buttons in `views/work/AskBar.svelte` `#ask` |
| Workflow run | **Now: {step}**, **Activity** timeline by step, **The run asks**, **What the run returned**, **Log** | `views/session/RunCentre.svelte` `#run-now`, `#run-timeline`, `#run-step`, `#run-question`, `#run-result`, `#run-log`; data in `views/session/run.ts` |
| Failed | **Why it failed**, **Retry**, **Open terminal**, **Drop**, **Failing checks**, **Log** | `views/session/FailedCentre.svelte` `#failed-centre`, `#failed-retry`, `#failed-terminal`, `#failed-drop`, `#failed-log` |
| Waiting for a slot, or Starting | **Waiting for a Claude slot**, "{live} of {max} Claude sessions are running", **Start now**, **Finish…** | `views/session/WaitingCentre.svelte` `#waiting-centre`, `#waiting-why`, `#waiting-start`, `#waiting-cancel` (opens the finish dialog) |
| Parked | **Parked.** and **Resume** | `views/session/SessionPage.svelte` `#session-resume` |
| Terminal in place | The live terminal | `views/terminal/TerminalPane.svelte` |
| Ready for review | **The change** (the diff) | `views/session/DiffView.svelte` `#diff-view` |
| Gone | **Work item not found** | `views/session/SessionPage.svelte` |

### Right column

| On screen | File and anchor |
| --- | --- |
| **What you asked for**, **How to steer** (plain session) | `views/session/PlainAside.svelte` `#session-asked`, `#session-howto` |
| **Steer this run**: **Pause**, **Continue**, **Fix**, **Redirect** and the redirect form | `views/session/RunSteer.svelte` `#run-steer`, `#run-steer-form`, `#run-steer-copy`; rules in `views/session/steer.ts` |
| **Decisions on this run**, **Findings** | `views/session/RunAside.svelte` `#run-decisions`, `#run-findings` |
| **Ship panel** (review and merge) | `views/session/ShipPanel.svelte` |

### Reviewing and shipping

State and merge arming: `views/session/review.svelte.ts`.

| On screen | File and anchor |
| --- | --- |
| **Claude's summary** | `views/session/DiffView.svelte` `#diff-summary` |
| File tabs, or **12 files ▾**, **File 2 of 12** | `views/session/DiffView.svelte` `#diff-files`, `#diff-file-at` |
| Diff lines, **Comment on this line** | `views/session/DiffView.svelte` `#diff-row`, `#diff-comment-input` |
| **Approve and merge** / **Cancel the merge** / **Send failures to Claude** / **Rebase** | `views/session/ShipPanel.svelte` `#ship-approve`, `#ship-merge-cancel`, `#ship-fix`, `#ship-rebase` |
| **Then deploy to production** | `views/session/ShipPanel.svelte` `#ship-deploy` |
| **Request changes** text, **Send back to Claude** | `views/session/ShipPanel.svelte` `#ship-request`, `#ship-send` |

## Terminals

A tab of split panes. Tests: `ui/tests/e2e/shell/` (`terminal`, `layout`, `pane-drag`, `detach`, `tabs`).

### Tab and panes

| On screen | File and anchor |
| --- | --- |
| The area with all the panes | `shell/Workspace.svelte` `#workspace`, `#panes` |
| **Nothing open in {project} yet**: **Start Claude and nvim**, **New session…**, **Tickets** [T]; **Nothing open on Home**: **Open a terminal** | `shell/Workspace.svelte` |
| **This tab is in its own window**: **Show window**, **Move back here** | `shell/Workspace.svelte` |
| A pane and its header (icon, title, state) when the tab has several | `shell/PaneHost.svelte` `#pane`, `#pane-header`, `#pane-title` |
| The **…** button of a tab with one pane | `shell/PaneHost.svelte` `#pane-menu-button` |
| Pane menu: **Split right**, **Split down**, **Zoom**, **Move to new window**, **Rename**, **Restart**, **Stop**, **Stop and close**, **Font size…**, **Lines kept…**, **Terminal settings**, **Close** | `shell/PaneHost.svelte` (`menuItems`, `onMenu`) |
| Drag bar between panes | `shell/Gutter.svelte` `#gutter` |
| Blue-print of where a dragged pane lands | `shell/Workspace.svelte` `#pane-drop-indicator`; drag logic `shell/paneDrag.svelte.ts` |
| **This pane is empty**: **Start a session here**, **Close pane** | `shell/EmptyPane.svelte` |
| **This pane crashed**, **Could not load this view** | `shell/PaneHost.svelte` |

Layout model (splits, tabs, moves): `lib/layout/index.ts`. Opening and closing: `shell/nav.ts`.

### Inside a terminal

`views/terminal/TerminalPane.svelte` `#terminal-pane`

| On screen | File and anchor |
| --- | --- |
| The terminal itself | `lib/terminal/view.ts`; keys `lib/terminal/keymap.ts`, theme `lib/terminal/theme.ts`, file links `lib/terminal/filelinks.ts`, dropped files `lib/terminal/drop.ts` |
| Strip on top when Claude asks | `views/terminal/TerminalPane.svelte` `#needs-strip`, draws `lib/ui/ClaudeAnswer.svelte` |
| Search box (⌘F): previous, next, match case, close | `views/terminal/SearchBar.svelte` `#terminal-search` |
| Right-click menu: **Copy**, **Paste**, **Search…**, **Clear screen** | `views/terminal/TerminalPane.svelte` (`menuItems`) |
| **Paste multiple lines?** | `views/terminal/TerminalPane.svelte` |
| **Parked.** + **Resume** | `#parked-banner` |
| **Finished.** / **Failed with exit code** + **Restart**, **Close** | `#exit-banner` |
| **Claude runs in tmux / an external terminal** + **Focus** | `#host-banner` |
| **This session is gone**; **Could not start this session** + **Open editor settings**, **Open diagnostics** | `#terminal-missing`, `#terminal-error` |
| Tickets held by this session's runs | `#run-claims` |

### Info drawer, right of a session tab (⌘I)

`views/work/InfoDrawer.svelte` `#info-drawer`; open state in `views/work/info.svelte.ts`.

| On screen | File and anchor |
| --- | --- |
| **Tasks**, **Files touched**, **Worktree and branch**, **Model**, **Spend** | `views/work/InfoDrawer.svelte` `#info-tasks`, `#info-files`, `#info-worktree`, `#info-model`, `#info-spend` |
| **Workflow runs**: phases, agents, transcript tail, result | `views/work/info/WorkflowRuns.svelte` `#info-runs`, `#workflow-run`, `#workflow-agent`, `#workflow-tail` |
| Stage track and next-step button [T] | `views/work/info/Stage.svelte` `#work-header`, `#work-primary`; phases in `views/work/phase.ts`, stages in `views/work/stage.ts` |
| **Ticket** [T] | `views/work/story/Ticket.svelte` `#story-ticket`, `#story-ticket-status`, `#story-criteria` |
| **Changes** [T]: files, **Review changes**, **Mark reviewed**, **Note to Claude**, **Review notes**, **Send {n} open notes to Claude** | `views/work/story/Changes.svelte` `#story-changes` |
| **Pull request** [T]: checks, reviewers, threads, buttons | `views/work/story/PullRequest.svelte` `#story-pr` |
| **Since you left** strip over the panes: **Review changes**, **Dismiss** | `views/work/story/ReturnBrief.svelte` `#return-brief` |

Foldable section used by all of them: `views/work/story/Section.svelte`.

### Work menu

The menu of a work tab (`work.menu`), also opened from Queue rows. Host: `views/work/WorkContext.svelte`. Every entry, its label, its key and why it is off: `WORK_ACTIONS` and `workMenu` in `views/work/actions.ts`.

Entries: Review changes since last look, Review the whole diff in nvim, Ship / Push / Force push…, Mark reviewed, Fix with Claude, Rebase onto {base}, Continue rebase, Abort rebase, Open conflicts in nvim, Ask Claude to resolve, Skip step, Retry, Recreate, Add next: note…, Go to Claude, Start Claude, Park, Finish…, Start now (over cap), Move to front, Link to ticket…, Create ticket…, Open ticket, Start another PR, Open PR, Open review, Merge when ready…, Mark ready / Convert to draft. Ticket and pull request entries are [T].

Fix, rebase and push flows behind them: `views/work/fixloop.svelte.ts`.

## Find work (palette)

⌘K. `shell/palette/Palette.svelte` `#palette`, drawn by `shell/palette/Picker.svelte` (input, rows, footer). What is listed: `shell/palette/sources.ts`. Matching: `shell/palette/fuzzy.ts`. Tests: `ui/tests/e2e/shell/palette.spec.ts`.

| Group | Built by, in `shell/palette/sources.ts` |
| --- | --- |
| **Recent** | `recentIds`, `rememberRecent` |
| **Work**: work items, sessions, projects | `workItems`, `sessionItems`, `projectItems` |
| **Actions** (`>`): commands, **Open {tool}**, **Run {workflow}**, plugin commands, **New work: {text}** | `actionItems`, `toolItems`, `workflowItems`, `commandItems`, `newWorkItem` |
| **Tickets** (`#`) [T]: **Start work on**, **Run workflow on**, **Move … to**, **Assign … to me**, **Open … in browser** | `ticketItems`, `ticketVerbs` |
| **Pull requests** (`!`) [T] | `reviewItems` |
| **Settings** (`,`): a few switches and values, **Changed by you**, **Edit settings file** | `settingsItems`, `PALETTE_KEYS` |

The **Choose a project** picker is the same component with `projectsOnly`.

## Settings

⌘, . `views/settings/SettingsPane.svelte` `#settings-pane`. Tests: `ui/tests/e2e/settings/`.

### Frame

| On screen | File and anchor |
| --- | --- |
| **Search settings** and its results | `views/settings/SettingsPane.svelte` `#search-results`; ranking in `views/settings/lib/search.ts` |
| Navigation list, its groups and order | `views/settings/lib/sections.ts` (`SECTION_GROUPS`, `PAGE_PARTS`); labels and icons in `app/registry.ts` (`settingsSections`) |
| **Changed by you** (type "changed"), reset arrow | `#changed-settings`, `#changed-reset` |
| **Edit settings file** / **Back to form** | `#edit-toml-toggle`; the editor is `views/settings/EditToml.svelte` `#edit-toml` (**Open in editor**, **Revert**, **Save**) |
| **Changes here apply to {project} only**, **Back to All projects** | `#layer-help`, `#layer-back` |
| **Restart Kelta to apply** | `#restart-banner` |
| File errors and warnings | `#layer-issues`, `#layer-warnings` |
| **Review & trust** a repo's `.kelta/config.toml`, **Revoke trust** | `views/settings/RepoTrust.svelte` |

### A settings row: which file to change

Most rows are generated from the Rust schema; there is no file per row.

| To change | Edit |
| --- | --- |
| Wording, group heading, order, options, search words | `views/settings/copy/<page>.ts`, search the key such as `'app.theme'` |
| Default, type, or a new key | `crates/kelta-proto/src/settings.rs`, then `cargo run -p xtask -- codegen` |
| How a row looks (label, badges, reset arrow, **{project} uses … →**) | `views/settings/fields/Field.svelte`, `views/settings/layout/SettingsRow.svelte` |
| The control (toggle, select, number, list, map) | `views/settings/fields/Control.svelte` |
| **Insert** menu and example on template fields | `views/settings/fields/TemplateTools.svelte` |
| Lists with **Edit**, **Disable**, **Override here** | `views/settings/fields/KeyedListField.svelte`; maps `views/settings/fields/ObjectMapField.svelte` |
| Layer badge (project, repo…) | `views/settings/fields/SourceBadge.svelte` |
| What sits under **Advanced settings** | `ADVANCED` in `views/settings/lib/sections.ts`; drawn by `views/settings/SectionForm.svelte` `#advanced` |
| Reading and saving | `views/settings/lib/editor.svelte.ts` |

### Pages

| Page in the nav | File | Words | Contains |
| --- | --- | --- | --- |
| **General** | `views/settings/sections/General.svelte` | `views/settings/copy/general.ts` | **Workspace**: Tickets and pull requests. **Appearance**: Light or dark, Language, Animations, Window frame. **Startup & quit**: Reopen sessions on launch, Reopen the window where you left it, Sessions on quit, Ask before quitting, Closing the window. **Updates**: `views/settings/Updates.svelte` `#updates` (**Check now**, **What's new**, **Restart**) |
| **Projects** | `views/settings/sections/Projects.svelte` | `views/settings/copy/projects.ts` | **Create project from folder**, project cards `#project-row` (edit name, colour, icon; remove), **Override settings** menu `views/settings/AppliesTo.svelte`, **Fed by** [T] |
| ↳ **Work items** | `views/settings/sections/Worktree.svelte` | `views/settings/copy/worktree.ts` | Stage links `#work-stages`; **Starting**, **Branch folder**, **Pull request** [T], **After merge**, **Limits** |
| **Claude** | `views/settings/sections/Claude.svelte` | `views/settings/copy/claude.ts` | **Sessions & cost**, **Profiles** `#claude-permission-mode`, **Kelta in Claude Code**: install ticket tools `#claude-mcp`, outside sessions `#claude-hooks` |
| **Terminal** | `views/settings/sections/Terminal.svelte` | `views/settings/copy/terminal.ts` | Preview `#terminal-preview`; **Text**, **Cursor**, **Clipboard**, **Keyboard**, **Scrollback & history**, **Shell**, **Sound**; **Colours**: `views/settings/ThemePicker.svelte` `#theme-picker`, **Import theme...** |
| **Keys** | `views/settings/sections/Keys.svelte` | `views/settings/copy/keys.ts` | Prefix key, shortcut table `#bindings`, filter `#keys-filter`, **Press keys** `#press-keys`, **Record** `#recorder`, conflicts `#conflict`, **Global toggle** snippets `#snippet`; logic `views/settings/lib/chords.ts` |
| **Notifications** | `views/settings/sections/Notifications.svelte` | `views/settings/copy/notifications.ts` | **Tell me when**, **Quiet time**, **Send a test notification** `#notification-test` |
| **Integrations** | `views/settings/sections/Integrations.svelte` | | The five parts below on one page |
| ↳ **Accounts** | `views/settings/sections/Accounts.svelte` | `views/settings/copy/accounts.ts` | **Secret storage** `#backend-status`, **Add account** wizard `#account-wizard`, account cards `#account` (**Test**, remove); token field `views/settings/fields/SecretControl.svelte`; browser sign-in `views/settings/fields/DeviceSignIn.svelte` |
| ↳ **Tools** | `views/plugins/sections/Tools.svelte` | `views/settings/copy/tools.ts` | **Add tool** form `views/plugins/sections/AddToolForm.svelte`, **Your tools**, **Check** |
| ↳ **Plugins** | `views/plugins/sections/Plugins.svelte` | | **Install plugin…**, **Enabled**, **Grant**, **Uninstall** |
| ↳ **Triggers** | `views/plugins/sections/Triggers.svelte` | | **All triggers**, **Test** / **Run test**, **Recent runs** |
| ↳ **Editors** | `views/settings/sections/Editors.svelte` | `views/settings/copy/editors.ts` | Open files in, When Claude edits a file, editor presets |
| **Advanced** | `views/settings/sections/Advanced.svelte` | | The three parts below on one page |
| ↳ **Performance** | `views/settings/sections/Performance.svelte` | `views/settings/copy/performance.ts` | **Show performance overlay**, **Live memory**, web views |
| ↳ **Health** | `views/settings/sections/Health.svelte` | | Known problems with a fix button; list in `views/settings/lib/health.svelte.ts` |
| ↳ **Linux graphics** (Linux) | `views/settings/sections/LinuxGraphics.svelte` | `views/settings/copy/linux-graphics.ts` | Graphics workarounds |
| **Sources** [T] | `views/settings/sections/Sources.svelte` | `views/settings/copy/sources.ts` | Source cards `#source-card`, **Routes** `#source-routes`, **Columns**, **Add source**, **Refresh**; board, views, status colours, ticket fields: `views/settings/TrackerSources.svelte` |
| **Reviews** [T] | `views/settings/sections/Reviews.svelte` | `views/settings/copy/reviews.ts` | Which pull requests show |
| **Tags** [T] | `views/settings/sections/Tags.svelte` | | **New tag**, rename, colour, delete |

**Diagnostics** is not a settings page but a pane: `views/diagnostics/DiagnosticsPane.svelte` (**Copy report**, **Check again**, check list, **Environment**). It opens from **Fix** on **Live status off** and from a terminal error.

## Sheets and dialogs

Registered by key in `app/registry.ts`, mounted by `shell/SheetHost.svelte`, opened with `ui.openSheet(key)`.

| Title on screen | Key | File |
| --- | --- | --- |
| **New project** (folder, scan, repos, tracker) | `project_new` | `views/onboarding/ProjectNewSheet.svelte`; colour picker `views/onboarding/LinePicker.svelte`; checks in `views/onboarding/draft.ts` |
| **Install plugin** | `plugin_install` | `views/plugins/InstallSheet.svelte` |
| **Open tool** | `tool_picker` | `views/tools/ToolPicker.svelte` |
| **Make this a work item** | `make_work` | `views/work/MakeWorkSheet.svelte` |
| **Create ticket** | `create_ticket` | `views/work/CreateTicketSheet.svelte` |
| **Finish {branch}** / **Worktree has changes** | `finish` | `views/work/FinishDialog.svelte` |
| Rebase refused, fetch failed, force push (one sentence) | `work_dialog` | `views/work/WorkDialog.svelte`; texts in `views/work/fixloop.svelte.ts` |
| **Next step** (next: note) | prompt | `editNote` in `views/work/actions.ts` |
| **Start work** [T]: form, unfinished work first, progress steps | `start_work` | `views/work/StartWorkSheet.svelte`, `views/work/FinishFirst.svelte`; logic `views/work/startWork.ts` |
| **Start {n}** marked tickets [T] | `start_batch` | `views/work/BatchStartSheet.svelte` |
| **Link to ticket** [T] | `link_ticket` | `views/work/LinkTicketSheet.svelte`, search in `views/work/TicketPicker.svelte` |
| **Ship {name}** [T] | `ship` | `views/work/ShipDialog.svelte` |
| **Merge {name} when ready** [T] | `merge` | `views/work/MergeDialog.svelte` |
| **Fix with Claude** [T] | `fix` | `views/work/FixSheet.svelte` |
| **Finish all merged** [T] | `finish_merged` | `views/work/FinishMergedDialog.svelte` |
| **Add a ticket source** [T] | `tracker.source_picker` | `views/tickets/SourcePickerSheet.svelte` |
| Move a ticket [T] | `tickets.move` | `views/tickets/MoveSheet.svelte` |
| **Comment on {key}** [T] | `tickets.comment` | `views/tickets/CommentDialog.svelte` |
| **Comment** on a pull request [T] | `reviews.comment` | `views/reviews/CommentSheet.svelte` |
| **Run workflow on {key}** [T] | `workflow_run` | `views/tickets/WorkflowSheet.svelte` |
| **Groom** [T] | `groom` | `views/inbox/GroomSheet.svelte` |

## Queue [T]

⌘⇧0. `views/inbox/InboxPane.svelte` `#inbox-pane`. Tests: `ui/tests/e2e/work/now.spec.ts`.

| On screen | File and anchor |
| --- | --- |
| Counts: **4 yours, 2 working, 3 waiting on others** | `views/inbox/InboxPane.svelte` `#now-header`, `#now-asof` |
| Filter field and active filter chips | `views/filters/FilterBar.svelte` `#filter-bar` |
| Zones **Yours**, **Waiting on others** and the folded sections | `views/inbox/groups.ts` (names, order, which row goes where) |
| A row and its next-step button | `views/inbox/InboxPane.svelte` (`view`), button `views/tickets/RowButton.svelte` |
| Order of Next up, drag to reorder | `views/inbox/nextUp.svelte.ts` |
| Brief on the right: next step, actions, message, facts | `views/work/shared/Brief.svelte` `#now-brief`; reply `#now-reply`; tasks `#now-brief-progress` |
| Row menus: work, queued, more actions | `views/inbox/InboxPane.svelte`, `views/work/shared/ActionMenu.svelte` |
| First run: **Your loop** | `views/onboarding/YourLoop.svelte` `#your-loop`, steps in `views/onboarding/firstRun.ts` |
| **Pick a board**, **Nothing needs you right now** | `views/inbox/InboxPane.svelte` |
| `?` key panel and **All keys** | `views/work/shared/ListKeys.svelte` `#list-keys`; key lists for all three views in `views/work/shared/keymap.ts` |

## Tickets [T]

⌘⇧B. `views/tickets/TicketsPane.svelte` `#tickets-pane`. Tests: `ui/tests/e2e/work/tickets-*.spec.ts`, `ticket-detail.spec.ts`.

### List and board

| On screen | File and anchor |
| --- | --- |
| Toolbar: source menu, whose tickets, tags, **View** (person, group, sort, **Current sprint**, **Detail**), **List** / **Board**, **Updated … ago**, refresh | `views/tickets/TicketsToolbar.svelte` |
| Filter field | `views/filters/FilterBar.svelte` |
| Tag chips to filter by | `views/tags/TagFilter.svelte`, `views/filters/CountChips.svelte` |
| Group headings (**Doing**, **Waiting**, **Ready**, **Backlog**…) and **Above your limit** | `views/tickets/group.ts`; drawn in `views/tickets/TicketsPane.svelte` |
| A list row: key, title, epic, PR, fields, tags, stage track, days in status | `views/tickets/TicketRow.svelte`; stage in `views/tickets/standing.ts` |
| Board columns and cards, drag to move | `views/tickets/TicketsPane.svelte` `#board` |
| **More actions** of a row | `views/tickets/TicketsPane.svelte`, search `id: 'start_now'` |
| Marked tickets and batch start | `views/work/batch.svelte.ts` |
| **Add a ticket source**, nothing assigned, no match | `views/tickets/TicketsPane.svelte` |
| "Showing cached data", **Re-authenticate**, **Retry** banner | `views/work/shared/StateBanner.svelte` `#state-banners` |

### Ticket detail

`views/tickets/TicketDetail.svelte` `#ticket-detail` (its pane wrapper: `views/tickets/TicketDetailPane.svelte`).

| On screen | File and anchor |
| --- | --- |
| Buttons **Start work** / **Resume**, **Move**, **Comment**, **Open PR**, **More** | `views/tickets/ActionBar.svelte`; list, keys and why one is off in `views/tickets/caps.ts` |
| Status chip and its menu | `views/tickets/StatusChip.svelte`, `views/tickets/StatusPicker.svelte`, `views/tickets/MoveMenu.svelte`; missing fields and choices `views/tickets/MoveDialogs.svelte`; logic `views/tickets/move.svelte.ts` |
| Assignee and priority menus | `views/tickets/PickMenu.svelte` |
| Latest comment, open question, description sections | `#ticket-latest`, `#ticket-open`; splitting the text in `views/tickets/spec.ts` |
| **Refinement** proposal: **Post as comment**, **Copy**, **Discard** | `#ticket-refine`; `views/tickets/refine.svelte.ts` |
| Linked pull requests, sub-tasks, fields | `#ticket-pr`; PR words in `views/tickets/prs.ts` |
| Comments and **Add a comment** | `views/tickets/TicketDetail.svelte` |
| Tags | `views/tags/TagChips.svelte`, menu `views/tags/TagMenu.svelte` |

## Pull requests [T]

⌘⇧R. `views/reviews/ReviewsPane.svelte` `#reviews-pane`.

| On screen | File and anchor |
| --- | --- |
| Toolbar: tags, repository, **Updated … ago** | `views/reviews/ReviewsPane.svelte` `#reviews-asof` |
| Sections **Asked of you**, **Team, needs a reviewer**, **Team drafts**, **Yours, as reviewers see them** | `views/reviews/sections.ts` |
| A row, **Open review**, its **More actions** | `views/reviews/ReviewsPane.svelte` (`rowActions`) |
| Size bar split by area | `views/reviews/ChangeMap.svelte`; areas in `views/reviews/changemap.ts` |
| **Nudge reviewers** | `views/reviews/nudge.ts` |
| Review detail: **Review locally**, **Approve**, **Comment**, **Request changes**, **View changes**, **Open in browser**, **Fix with Claude** | `views/reviews/ReviewDetailPane.svelte` `#review-detail` (`briefActions`), drawn by `views/work/shared/Brief.svelte` `#review-brief` |
| **Review status**, **Before merging**, description, files, checks | `#review-status`, `#before-merging` |
| **PR changed, refresh** | `#pr-changed` |
| Comment and request-changes dialogs | `views/reviews/ReviewTextDialog.svelte` |
| Ticket key badge | `views/reviews/LinkedTicket.svelte` |
| **Mark #{n} ready for review?** | `views/reviews/draft.ts` |
| "Waiting on Anna · 26h" | `views/people/waiting.ts` |

## Tools and plugins

| On screen | File |
| --- | --- |
| Opening a tool (lazygit, Fork…), ⌘⌥1-9, hiding it | `views/tools/actions.ts` |
| Web tool in a pane: **Restart**, **Open in browser**, **Relaunch** | `views/web-tool/WebToolPane.svelte` |
| Plugin screen in a pane: **Reload screen**, **Disable plugin** | `views/plugin-screen/PluginScreenPane.svelte`; bridge `lib/plugin-host/bridge.ts` |
| Plugin buttons on a ticket or pull request | `views/plugins/PluginActions.svelte`, `views/plugins/actions.ts` |
| Tool icons | `toolIcon` in `shell/labels.ts` |

## Actions and keys

- **The catalogue** (id, label, default keys): `crates/kelta-proto/src/actions.rs`. It generates `lib/gen/actions.ts`; never edit the generated file.
- **Catching keys**: `lib/keys/manager.ts`, chords `lib/keys/chords.ts`. Running a command: `dispatch` in `lib/actions.ts`.
- **What a command does** is the handler below.

| Command | Keys on macOS | Handler |
| --- | --- | --- |
| `palette.open`, `project.switcher` | ⌘K, ⌘P | `shell/actions.ts` |
| `overview.open` | ⌘0 | `shell/actions.ts` |
| `project.goto.1`…`9` (a Terminals row) | ⌘1-9 | `shell/actions.ts` |
| `capture.open`, `session.new` | ⌘N, ⌘T | `shell/actions.ts` |
| `rail.toggle` | ⌘B | `shell/actions.ts` |
| `attention.next`, `attention.prev` | ⌘J, ⌘⇧J | `views/home/rows.ts` (`nextAttention`) |
| `nav.back`, `nav.forward` | ⌘⌃←, ⌘⌃→ | `shell/jumplist.ts` |
| `tab.next`, `tab.prev`, `project.next`, `project.prev` | ⌘⇧], ⌘⇧[, ⌘⌃], ⌘⌃[ | `shell/nav.ts` |
| `pane.split_right`, `pane.split_down`, `pane.close`, `pane.zoom`, `pane.focus_*`, `pane.detach` | ⌘D, ⌘⇧D, ⌘W, ⌘⇧↩, ⌘⌥arrows | `shell/nav.ts` |
| `session.stop` | ⌘. | `shell/stop.svelte.ts` |
| `terminal.search`, `terminal.copy`, `terminal.paste` | ⌘F, ⌘C, ⌘V | `shell/actions.ts` |
| `editor.send_selection`, `editor.quickfix_claude` | ⌘⇧L | `shell/actions.ts` |
| `toast.run_last` | ⌘⇧O | `lib/stores/toasts.svelte.ts` |
| `settings.open`, `claude.setup` | ⌘, | `views/settings/actions.ts` |
| `info.toggle`, `work.*`, `session.make_work` | ⌘I | `views/work/actions.ts`; fix, rebase, push in `views/work/fixloop.svelte.ts` |
| `tool.goto.1`…`9`, `tools.open` | ⌘⌥1-9 | `views/tools/actions.ts` |
| `inbox.open` [T], `tickets.*` [T], `reviews.open` [T] | ⌘⇧0, ⌘⇧B, ⌘⇧R | `shell/actions.ts`, `views/tickets/actions.ts`, `views/reviews/actions.ts` |
| `tickets.refresh` | ⌘R | `views/tickets/actions.ts` |
| `plugin.command.*` | set by the plugin | `views/plugins/actions.ts` |

Single keys on a page (`shell/pageKeys.ts`) are registered by the page that shows:

| Keys | Command | Page |
| --- | --- | --- |
| j k ↩ t d a ⌘⌫ u n Esc | `lane.*`, `page.*` | `views/home/HomePane.svelte`, `views/session/SessionPage.svelte` |
| 1-9, Space, r | `decision.*`, `lane.reply` | `views/home/DecisionPanel.svelte`; 1-2 on a failed page in `views/session/FailedCentre.svelte` |
| ] [ . , c v | `diff.*` | `views/session/DiffView.svelte` |
| a, p | `lane.approve`, `page.ship` | `views/session/ShipPanel.svelte`, `views/session/SessionPage.svelte` |
| Keys in Queue, Tickets, Pull requests [T] | | `onkeydown` of each pane; listed in `views/work/shared/keymap.ts` |

## Shared building blocks

| Piece | File |
| --- | --- |
| Button, icon button, key cap | `lib/ui/Button.svelte`, `lib/ui/IconButton.svelte`, `lib/ui/Kbd.svelte` |
| Text field, select, toggle, tabs | `lib/ui/TextInput.svelte`, `lib/ui/Select.svelte`, `lib/ui/Toggle.svelte`, `lib/ui/Tabs.svelte` |
| Menu (every right-click and dropdown) | `lib/ui/Menu.svelte` |
| Dialog, side sheet | `lib/ui/Dialog.svelte`, `lib/ui/Sheet.svelte`; focus and Esc in `lib/ui/modal.ts` |
| Badge, icon, state icon | `lib/ui/Badge.svelte`, `lib/ui/Icon.svelte`, `lib/ui/StateIcon.svelte`; icon choices in `lib/ui/icons.ts` |
| Empty, error and loading states | `lib/ui/EmptyState.svelte`, `lib/ui/ErrorState.svelte`, `lib/ui/Spinner.svelte`, `lib/ui/LoadBar.svelte`, `views/work/shared/Loading.svelte` |
| Scrolling list | `lib/ui/VirtualList.svelte` |
| Ticket and PR text (HTML) | `lib/ui/HtmlContent.svelte` |
| Project colour swatch and colours | `lib/ui/LineSwatch.svelte`, `lib/theme/projectColor.ts`, `views/onboarding/ColorPicker.svelte` |
| **Browse…** button | `shell/BrowseButton.svelte` |
| Settings cards, groups, folds | `views/settings/layout/SettingsCard.svelte`, `views/settings/layout/SettingsGroup.svelte`, `views/settings/layout/SettingsDisclosure.svelte`, `views/settings/Parts.svelte` |
| Animations | `lib/ui/motion.ts` |
| Terminal themes | `lib/theme/builtin.ts`; import `lib/theme/import/` |
| Translations | `lib/i18n/fr.json`, `lib/i18n/de.json` |
| Global views host (Home, Queue, Settings…) | `shell/GlobalHost.svelte` |

## Outside the window

| Feature | File |
| --- | --- |
| macOS menu bar (Kelta, Edit, Window) | `apps/desktop/src-tauri/src/window/mod.rs` (`app_menu`) |
| Window, close to background, detached windows | `apps/desktop/src-tauri/src/window/mod.rs`, `shell/detached.ts` |
| Quit and shutdown, Dock › Quit | `apps/desktop/src-tauri/src/window/shutdown.rs`, `apps/desktop/src-tauri/src/platform/dock.rs` |
| Count on the Dock icon | `shell/Shell.svelte` (`setBadgeCount`) |
| Desktop notifications: which and when | `crates/kelta-core/src/notifier.rs`, `crates/kelta-core/src/status.rs` |
| Desktop notifications: showing, clicking | `apps/desktop/src-tauri/src/window/bridge.rs`; landing in `openNotification` of `shell/nav.ts` |
| App updates | `apps/desktop/src-tauri/src/platform/update.rs` |
| Startup toast offering Kelta's ticket tools in Claude Code | `crates/kelta-core/src/claude_mcp.rs` |
| `kelta-ctl` command line | `crates/kelta-ctl/src/main.rs` |
| MCP tools Claude calls (`ask`, `claim_ticket`, `report_progress`…) | `crates/kelta-server/src/mcp.rs` |

## From a button to the backend

When a button shows up right but does the wrong thing, follow it:

1. The component above calls a wrapper in `lib/ipc/commands.ts` (or a store in `lib/stores/`, which calls it).
2. The wrapper invokes a Tauri command in `apps/desktop/src-tauri/src/commands/`, one file per area (`session.rs`, `work.rs`, `tracker.rs`, `review.rs`, `project.rs`, `settings.rs`…).
3. The command calls `crates/kelta-core/src/`. Worktrees and branches are in `crates/kelta-work`, ticket trackers in `crates/kelta-trackers`, pull requests in `crates/kelta-codehosts`, terminals in `crates/kelta-term`.
4. In `pnpm dev:mock` and the e2e tests, `lib/ipc/mock.ts` answers instead.
