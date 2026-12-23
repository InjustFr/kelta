# Home

Home is the list of all work, one lane per project, under a headline that counts what needs the user ("1 needs you, 3 failed, 2 your turn, 1 review ready, 1 stalled, 1 working, 3 done today"). On top sits one decision panel; on the right are **Since you looked**, the **New work** form and the **Projects** list.

## Sub-features

- `home-headline` counts per state; each part filters the list.
- `home-lane` a project lane: name, base branch, summary words; `home-fold` folds finished work (`3 done today`).
- `home-group` a workflow group inside a lane: name, "{n} running", step names above the tracks.
- `home-row` a row: key, title, line track with the dot, status word and detail, age.
- `home-row-nested` a workflow run launched by a session listed on Home: right under that session's row (`data-nested`), its own line branching off the session's to the right like a folder tree (shared by the runs of one session, the project line continuing beside it), muted (title in smaller grey type, dimmed branch and track), a label `{workflow}, {step}` above its status; a failed or needs-you one keeps its coloured word and undimmed track. Click or Enter opens the launcher's session page, T its terminal; the decision panel's **Open** opens the run's own page. Not nested: runs of a session Kelta spawned to host them, finished runs, and runs whose launcher is not listed.
- `home-row-waiting` a work row with no Claude session yet: "Waiting for a Claude slot, 2 of 3", "Starting", or a failed start; **A** starts a waiting one now.
- `home-drop` **Drop** a row (Meta+Backspace) with an inline confirm. The confirm takes the whole row, the question above its keys, with or without a toast: the title, track and time are hidden until Esc or the drop, and only a long title inside the question ends with an ellipsis.
- `home-panel` the decision panel: `Needs you · 1 of 3, waiting 4 min`, previous and next arrows, the question, numbered answers (Claude's options, **Allow once** / **Always allow in {project}** / **Deny**, **Approve and merge** / **Open the review**, **Restart from Triage** / **Retry** / **Open**), **Or answer in your own words** field, **Up next** previews.
- `home-answer` a digit answers; the answer is sent after its Undo toast (U within 10 s brings the question back).
- `home-step` Space moves to the next decision; arrows do too.
- `home-since` **Since you looked at 14:20** list with a one-line version on a narrow window, and **more**.
- `home-projects` **Projects** list with a + (new work), Claude and terminal button per project, and **Add project...**.
- `home-empty` empty states: **Add a project to start.** with **Add project...** and **Set up with Claude**; with projects but no work, a **New work** button and a sample lane.
- `home-new-work` the New work form in the right column (see New work).

## How to get to it (user POV)

- Click **Home** in the header, press Meta+0, or the palette action `Home`. Esc from a session page returns here.
- Keys on the list (`home-listbox` has focus): J and K move, Enter opens, T opens the page with its terminal focused, D diff, A approve, R write a reply, Space next decision, digits answer, N new work, Meta+Backspace drop, U undo, Esc back. `?` (not in a text field) opens **All keys**, every key of Home; Esc closes it.
- Workflows: the action `Open Workflows` (Meta+E) also opens Home.
- Decision kinds: question, permission, review ready, failed run, your turn.

## Driving it with verify

Preconditions: `verify up`. Runnable: `steps/home-answer.mjs`; tour parts `home` and `home-since`.

- **Open.** Click `header-home`; `home-pane` visible and `home-listbox` focused.
- **All keys.** Press `?`: dialog `All keys` lists Stop session, Open terminal and Next waiting; Esc closes it and `home-listbox` is focused again.
- **Headline and rows.** `home-headline`, `home-lane`, `home-row` (each has `data-id`), `home-fold`, `home-group`.
- **Question setup.** Give session `0199a6b2-0000-7000-8000-000000000001` a `claude.question` in `__keltaMock.state.sessions` and emit `session.updated`; press Space until `decision-panel` has `data-kind="question"`.
- **Answer.** Wait 400 ms, press `2`: toast `Answered: Stripe` in `toasts`; dismiss it (`__kelta.stores.toasts.dismiss(undoId)`); `calls()` holds a `session_write` whose bytes spell `Stripe`.
- **Nested run.** Push a session cloned from `...0001` with `hosts_run: false`, its own `claude.session_uuid`, into `__keltaMock.state.sessions` (emit `session.updated`), then push a clone of run `wf_f6a7b8c9` with that `session_uuid` and `status: null` (working) or `failed` into `__keltaMock.state.workflowRuns` (emit `workflow.updated`): the run's `home-row` has `data-nested` and follows the session's row; clicking it opens `session-page` with the session's `data-id`.
- **Panel handles.** `decision-meta`, `decision-question`, `decision-option`, `decision-prev`, `decision-next`, `decision-preview`, `decision-reply`.
- **Since you looked.** Push two entries into `__keltaMock.state.workEvents` (`seq`, `work_item_id`, `project_id`, `title`, `at`, `status`, `words`) before opening Home: `home-since` and `home-since-row` appear.
- **Projects and New work.** `home-project`, `home-new-work-panel`, `home-specimen` (sample lane when there is no work).

## Gotchas

- A digit within 300 ms of the panel changing is ignored on purpose.
- No `session_write` until the Undo toast is dismissed or expires.
- `session_write` data is an object of byte values: rebuild with `String.fromCharCode(...Object.values(data))`.
- Decisions are ordered by kind, not time: with the fixtures the failed run comes before the question.
- Home rows for work items use the work item or run id in `data-id` (workflow runs are `wf_...`), plain sessions use the session id.
- Real "needs you" comes from Claude hooks through the core; the mock only proves the UI side.
