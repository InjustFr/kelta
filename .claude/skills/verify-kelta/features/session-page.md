# Session page

The page of one Claude session or workflow run: status, project, branch, what Claude is doing and the buttons to steer a run, review or stop. A plain Claude session (no workflow run) is its header and its terminal, plus a column of the workflow runs it launched, when it launched any. Every tab has one page: a tab with a Claude session on Home opens that session's page, else a work item's page, else a pane-only page with a header and the panes.

## Sub-features

- `session-header` **Home** back button, title with ticket key, status word with time in state, project, workflow and start time, branch. In a narrow window the branch shortens, then whole items hide from the end; the status stays.
- `session-actions` header buttons: **Looks done, open review**, **Open terminal** / **Hide terminal**, **Write to Claude** (run and review pages; never a plain session) / **Request changes**, **Stop**.
- `session-strip` the strip of phases with the dot (workflow runs: Triage, Spec, Code, Review, PR, Merge, Deploy).
- `session-left` left column: **Claude's plan** (3 of 5 done, not on a plain session), run **Subject**, **Pull request** with its checks, **Checks the run reported**, work item **Log** with **Retry** and **Skip step**. A plain session has it only when its work item has a pull request (**Pull request**) or a running or failed step (**Log**); else there is no column and the centre takes the width.
- `session-centre-working` a Claude working in an external terminal: **What Claude is doing**, **Claude's last message** with **Show the full message**, **Activity, newest first**.
- `session-centre-turn` your turn or Claude asks: heading, message, reply box with option buttons, **Looks done, open review**, **What changed** with **Full diff**.
- `session-centre-run` workflow run: **Now: {step}**, **Activity** timeline by step, **The run asks**, **What the run returned**, **Log**.
- `session-centre-failed` **Why it failed**, **Retry**, **Open terminal**, **Drop**, **Failing checks**, **Log**; failed pages answer with 1 and 2.
- `session-centre-waiting` **Waiting for a Claude slot**, "{live} of {max} Claude sessions are running", **Start now**, **Finish...**.
- `session-centre-parked` **Parked.** with **Resume**; **Work item not found** when it is gone.
- `session-runs` right column of a Claude session that launched runs (none, no column; a session Kelta started to host a run does not count): **Workflow runs**, one button per run with ticket key and title, current step and status word. Runs that need you or failed keep their colour and come first, finished ones are last and muted, as long as the recent runs list (24 h) returns them. A click or Enter opens the run's page. It updates live, and stays after the session finishes. In review it sits at the top of the left column (the ship panel owns the right); with two or more panes, the Info drawer or a narrow window it is the **Workflow runs** tab.
- `session-right` right column of a run or a review, never on a plain session: for a run **Steer this run** (**Pause**, **Continue**, **Fix**, **Redirect** with its form), **Decisions on this run**, **Findings**.
- `session-review` ready for review: **The change** diff with Claude's summary, file tabs (`12 files`, **File 2 of 12**), line comments (**Comment on this line**), keys [ ] , . C V.
- `session-ship` the ship panel: **Approve and merge**, **Cancel the merge**, **Send failures to Claude**, **Rebase**, **Then deploy to production**, **Request changes** text with **Send back to Claude**.
- `session-narrow` on a narrow window the side columns become tabs: Run, Workflow runs, Claude's plan, Pull request, Log.
- `session-column` the open Claude sessions listed in the sidebar beside the page (see Window frame): the page's row is current, a click or Enter switches page in place with focus on it.
- `session-terminal` a live Claude page shows its whole tab (the panes) in the centre; with two or more panes, or the Info drawer open, the side columns fold into tabs and the panes take the full width. Pages with something else to say first (diff and ship panel, failed, run, waiting, parked) show that first until **Open terminal**, T or choice 2 on a failed page.
- `session-pane-only` a tab no Claude session or work item leads to (shell, editor, tool, Diagnostics, ticket or PR detail, plugin screen, web tool, exited session): header with Home button, title, project and kind word, then the panes; no status, steer or side columns.

## How to get to it (user POV)

- Home: click a row then Enter (or just Enter on the focused row); Esc, the **Home** button or `session-back` returns.
- Find work: Enter on a session or work row.
- The decision panel's Open, a "needs you" toast, a desktop notification click.
- The `Open` button of a failed decision.
- Keys on the page: R write to Claude (on a plain session only where a reply box is: your turn, asks, failed, finished without a terminal), T open terminal, D diff, A approve, P ship, U undo, Meta+Backspace drop, Esc hides the terminal first (when swapped in), then goes back Home with the row selected. `?` (not in a text field or terminal) opens **All keys**, the keys of this page. The key footer keeps **Find work** when narrow.

## Driving it with verify

Preconditions: `verify up`. Runnable: `steps/session.mjs`; tour part `session-pages`.

- **Open.** `header-home`, click `[data-testid="home-row"][data-id=<id>]`, Enter: `session-page` focused with `data-id`. Ids: plain Claude `0199a6b2-0000-7000-8000-000000000001`, run needing a decision `wf_r3a7b8c9d`, failed run `wf_f6a7b8c9`, review ready `0199a6b2-0000-7000-8000-000000000008`.
- **All keys.** Press `?` on the focused page: dialog `All keys`; Esc closes it and the page is focused again. At 1000x700 `key-footer` still shows Find work.
- **Status.** `session-status`, `session-time`, `session-branch`, `session-title`.
- **Plain session.** `session-left`, `session-aside` and `session-reply` are absent; press T, type in the terminal: `session_write` carries the keys.
- **Runs column.** The shop Claude hosts a run and has two panes: set `hosts_run` false (emit `session.updated`), keep one pane in `shop-t1`, give a run its `session_uuid`: `session-run` rows beside `session-centre`; click one: `session-page` `data-id` is the run id. `steps/session.mjs` does this.
- **Stop.** `session-stop` once: one `session_stop`; a second click within 3 seconds opens `stop-confirm`.
- **Run.** `run-centre`, `run-rail`, `run-steer`, `run-decisions`, `run-findings`, `run-timeline`.
- **Failed.** `failed-centre`, `failed-retry`, `failed-terminal`, `failed-drop`.
- **Review and ship.** `diff-view`, `diff-files`, `diff-row`, `ship-approve`, `ship-request`.
- **Column.** At 1440x900 `sidebar` shows beside `session-page` (a run's right column or the ship panel sits under the centre; hide the column with Meta+B or use 1600 wide for three columns). The shop Claude hosts a run, so its page marks no row. Click a `sidebar-session`: `session-page` `data-id` changes, `sidebar` stays, the page has focus. `steps/session.mjs` does this.
- **Back.** `session-back`: `home-pane` visible.

## Gotchas

- The layout depends on the item kind and state; a ticketless branch has no ticket panel, a run has `run-*` ids, a failed item `failed-*`.
- `session_write` data is an object of byte values.
- Status here comes from the mock's session state; the real value comes from Claude hooks.
- Waiting and Parked centres are not in the fixtures: set `work.state` and emit `work.updated` to see them.
