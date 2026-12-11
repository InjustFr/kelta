# New work

New work turns a sentence into a Claude session in a new worktree. The same form is an overlay (Meta+N, or `header-new`) and a panel in Home's right column.

## Sub-features

- `new-open` the overlay opens with focus in the text box and Esc gives focus back.
- `new-start` Start (Meta+Enter) starts Claude in the chosen project and logs a line.
- `new-ticket` Meta+Shift+Enter files a ticket and hands it to a workflow (needs a tracker; skip on the mock unless the tracker view is on).
- `new-queue` a task typed while another starts is queued, not lost.

## How to get to it (user POV)

- Press Meta+N (Meta+T is an alias) or click `New work` in the header.
- On Home, the right column's **New work** panel (`home-capture-*` ids) is the same form.

## Driving it with verify

Preconditions: `verify up` done. Runnable recipe: `steps/new-work.mjs`.

- **Open.** Click `header-home`, press `Meta+N`. Expect `capture` visible and `#capture-text` focused with placeholder `What should get done?`.
- **Fill.** `#capture-project` `selectOption('shop')`, focus `#capture-text`, type `Fix the login flake`. Screenshot `1-typed.png`.
- **Start.** Press `Meta+Enter`. Expect one `capture-log-line` reading `Started Claude in Shop` with `Working`.
- **Proof.** `calls()` holds one `work_plan` whose `args.source` matches `{kind: 'branch', task: 'Fix the login flake'}` and one `work_start`. Behind the overlay a new Home row `Fix the login flake` reads Working (`2-started.png`). The view and active tab do not change.

## Gotchas

- Meta is the macos default; on `--platform linux` use Control+... and check the key in `ui/src/shell/actions.ts`.
- `#capture-*` ids belong to the overlay; the Home panel uses `#home-capture-*`. Use the one on screen.
- The mock answers `work_start` at once. A real worktree, branch and Claude process are not proven here: use `verify rust kelta-work kelta-core`.
- If all Claude slots are used the log says `Waiting for a Claude slot in {project}` with a Start now button.
