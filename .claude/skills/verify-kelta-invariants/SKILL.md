---
name: verify-kelta-invariants
description: "Checks Kelta's promises that protect the user's work: Finish never loses work, a restart keeps every session, a ticket has one holder, a message sent to a working Claude reaches it once. Use before and after a change to Finish or worktree removal, the dirty or unpushed check, loading, adopting, quitting or closing sessions, keltad, claim_ticket / release_ticket / the stale sweep, held messages (deliver_prompt, flush_pending) or the work item journal."
---

# Verify Kelta's invariants

## Run

From the root of the repository:

```sh
.claude/skills/verify-kelta-invariants/run.sh
```

About a minute once built; the first build takes about two more (it builds kelta-core and kelta-work into `target/verify-kelta`). Needs Java 11 or later, Rust and git. It never touches the running Kelta: every check works in temporary folders, and the script removes the `KELTA_*` variables first.

One generated case, with the seed a failure printed:

```sh
cp Cargo.lock .claude/skills/verify-kelta-invariants/checks/Cargo.lock
VERIFY_SEED=7 CARGO_TARGET_DIR=target/verify-kelta cargo test --offline \
  --manifest-path .claude/skills/verify-kelta-invariants/checks/Cargo.toml finish_never -- --nocapture
```

`VERIFY_CASES=1000` instead of `VERIFY_SEED` searches further. Run `unset KELTA_SOCK KELTA_HOOK_TOKEN KELTA_MCP_TOKEN KELTA_MCP_URL` before a direct `cargo test` in a Kelta session.

## What is checked

Sync commit: `53fa295c` (Kelta 1.36.4). The checks are known to describe the code as it was there. To see whether a change touches covered code:

```sh
git diff --stat 53fa295c -- crates/kelta-work/src/{ops,git,claim,notes,saga,fixloop,lib}.rs \
  crates/kelta-core/src/{sessions,layout_store,projects,lib}.rs crates/kelta-core/src/store \
  crates/kelta-config/src/service.rs crates/kelta-term/src/daemon crates/kelta-proto/src/{api,model}.rs
```

Move the sync commit forward only after running the checks and reading that diff against the table below.

| Promise, and the harm if it breaks | Check | Code it covers | How far it looks |
|---|---|---|---|
| **Finish never loses work.** Without force it refuses, and changes nothing, or everything the user committed is still on a branch or in the base and nothing uncommitted is deleted. Broken: a day of work gone. | `checks/src/finish.rs` `finish_never_loses_work` | `ops.rs` `finish_impl`, `finish_dirty_check`, `dirty_report`; `git.rs` `dirty_files`, `unpushed_count`, `changes_merged`, `worktree_remove`, `delete_branch` | The real code on real git: 80 histories of 2 to 7 steps (commit, push, squash merge, main moves, remote branch deleted, detached HEAD, other branch, staged or unsaved files, edited copies). Not: submodules, worktree adopted at start, `force`, another program writing during Finish. |
| **A restart keeps every session the user left open**, with its name, project and pane, still running if keltad still ran it; a closed one stays closed. Broken: live Claudes killed or forgotten. | `checks/src/restart.rs` `restart_keeps_every_session_the_user_left_open` | `sessions.rs` `load_sessions`, `adopt_live_sessions`, `quit_flow`, `kill_session`, `on_exited`; `layout_store.rs` `prune_layouts`; `kelta-term/src/daemon` | The real Core, settings, database and keltad with real processes: 40 days of 8 to 15 steps (open, close, rename, look, then quit keeping, quit stopping or crash, with a broken global settings file or a missing project folder). Not: parking, plugins, a crash in the middle of a database write. |
| **A ticket has one holder**, and only a live holder reports on it or releases it. Broken: two agents write the same feature. | `checks/src/claims.rs` `a_ticket_has_one_holder`; `tla/Claims.tla` `OneHolder` | `claim.rs` `claim`, `report`, `release`, `end_claim`, `finish_stale_claims`; `model.rs` `claim_over`; `api.rs` `claim_holder` | Model: two sessions, three work item rows, every order. Real code: 60 sequences of 14 steps, three sessions, two tickets, two claims at once. |
| **A message sent while Claude works reaches it once.** Broken: the user waits for an answer to something Claude never got. | `checks/src/held.rs` `every_message_reaches_claude_once`; `tla/HeldMessage.tla` | `notes.rs` `deliver_prompt`, `flush_pending`; `ops.rs` `resume_item`, `link_locked`; `saga.rs` `step_effects`, `save_journal`, `save_journal_fresh` | Model: two messages and one long operation on the work item, every order. Real code: 40 chats of 10 steps with nothing else running. |

Each was seen failing on a broken copy of the real code before it was trusted.

## Known findings

Real bugs at the sync commit, each reproduced on the real code by a test whose name starts with `finding_`. The run expects them to fail: they do not make it fail. When one passes, the run says so: drop `finding_` from the test's name, so that it must pass from then on, take it out of this list, and for 3 to 5 change the model too (below).

1. **A typing error in a project's file kills its sessions.** (`finding_a_broken_project_file_at_start_keeps_the_sessions`) `~/.config/kelta/projects/<id>.toml` no longer parses, Kelta starts (an update is enough): the settings service sets the file aside, `project_exists` says no, `load_sessions` deletes the project's sessions, `prune_layouts` its panes, and `adopt_live_sessions` kills the Claudes keltad still runs. Repairing the file brings nothing back.
2. **If keltad dies, the next quit forgets every session.** (`finding_the_daemon_dying_keeps_the_sessions`) keltad is killed: every session becomes Exited. The user quits: `quit_flow` forgets the Exited ones, so the next start offers none of those Claudes.
3. **Ending an old claim ends the new one.** (`finding_sweep_...`, `finding_release_...`) `end_claim` does not look at who holds the ticket now. Ann's claim is stale or released; while the sweep waits for a tracker, or the release for the "before finish" triggers, Bob claims the ticket; then Bob's claim is finished. His reports get "no claim on SHOP-142" and another agent can start the same ticket.
4. **Linking a ticket erases a message sent meanwhile.** (`finding_message_held_while_...`) `link_locked` and `step_effects` keep the journal in hand while the tracker answers, then save it whole: the `pending_prompt` stored in between is gone. The user was told "it gets your message when it stops". Nothing says otherwise.
5. **A message held during a push is dropped.** (`finding_message_survives_a_stop_...`, `finding_a_message_said_to_have_failed_...`) Claude stops while a push or a link holds the work item: `resume_item` answers "work item is busy" and the text is thrown away, with an error shown. If the operation was a link, its save puts the old text back, and the message shown as failed is pasted at the next stop.
6. **Finish deletes the user's ignored files without a word.** (`finding_finish_warns_...`) Only the ignored files Kelta copied are compared; any other (`.env.local`, notes, a local database) goes with the worktree. That is what `git worktree remove` does; whether Kelta should warn is the owner's choice.

## Reading a failure

- **`BROKEN: a promise`**: the seed and its steps are printed, one line each, ending with what was lost. Run that seed alone on the code before your change (`git stash`). If it fails there too, the check is at fault; if not, your change broke the promise.
- **The model breaks**: read every model result with `/statechart`, which turns it into steps in plain words, then replay those steps on the real code as a test in `checks/src`. A break the real code cannot reach is an error in the model: correct the model, never the rule.
- **`did not run`, or a compilation error in `checks/`**: the code moved under the check. The fixtures are Kelta's own (`crates/kelta-work/tests/it/common`, `crates/kelta-core/tests/it/common`).

Never weaken a promise to make it pass. If a change means to alter a promise, write the new one in the table first, then change the check, and see it fail on a broken copy of the code before trusting it.

Repairing findings 3 to 5: the models already hold the repair (`EndRechecks`, `SavesFresh`, `BusyPutsBack`), and `*-repaired.cfg` shows it is enough. Once the code does it, set the constant to TRUE in the `*-finding*.cfg` file and change that line of `run.sh` from `breaks` to `holds`.

## Adding to it

A generated check is a function from a seed to `Result<(), String>` given to `every_seed` (`checks/src/rng.rs`). Build the world with the fixtures, keep beside it what the user believes, act, compare. To hold a call open and act meanwhile, use `Gate` (`checks/src/gate.rs`).

To keep the skill in step with the code over time, use `/maintain-formal-verification-skill`.

## Left out, and why

- **Status shown for a Claude** (a permission prompt hidden by a bell): the writers read and write under two separate locks, so one can undo the other, but 4000 tries at once never hit it. The table itself is tested, with one documented shortcut.
- **Terminal flow control** (`kelta-term/src/flow.rs`): its tests already cover every input.
- **Claude slot queue**: a break only delays a start.
- **Rebase and force push**: git refuses by itself (`--force-with-lease --force-if-includes`).
- **Settings merge, layouts, tracker and code host clients, UI**: a break shows at once and loses no work.
