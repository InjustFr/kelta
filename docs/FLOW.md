# Kelta flows

The tracker flows, shown with `app.tracker_views` on; the default product is DESIGN §1. Visuals are in [DESIGN.md](DESIGN.md).

---

## 1. Principles

### 1.1 The map

Kelta has Home, the page of a piece of work and the New overlay (DESIGN §1.1); the places below exist with `app.tracker_views` on:

- **Queue** (§3): where all work waits, across projects, ranked by whose move it is: **Yours**, **Working**, **Waiting on others**. It answers both questions on one screen.
- **Work tab**: a work item's tab. Claude and nvim in panes under the view header (key, title, why, the stage track in the Info drawer, the next step, `Actions`) and the Info drawer, the item's story in stage order (§2.4).
- **Library**: **Tickets** and **Pull requests**, the lists to pick work from; opened for one project they narrow to it, and the view header shows "Shop · Show all projects" (§3).
- **App header**: Home, Find work, New and Settings; the three places above open from their keys and the palette. The sessions column lists only the open Claude sessions, in Home's order: no workflow run, run-hosting session (`hosts_run`), shell, editor, tool, tab, waiting work item or outside session, and no row is current on the page of something not listed.

The loop runs through them: pick a ticket in the Library, start it (`s`), Claude works in its work tab, the Queue calls you back when it stops (`⌘J`), you review (`↵`), ship (`p`), and the pull request waits on others in the Queue until it merges.

### 1.2 Rules

- **The work item is the unit of parallel work.** One branch, one worktree, one Claude conversation, at most one PR, with or without a ticket. Everything Louis does to his own code goes through a work item. A ticket that ships as several PRs (parts, two repos, a follow-up fix) holds several unfinished work items, one per PR (#456).
- **Every work item has exactly one next action**, derived from its state. The same action is `↵` on its row in the Queue, the primary button in its Info drawer, and `⌘↵` (or prefix `.` `↵`) from inside Claude or nvim. Learn one key, use it everywhere.
- **Five keys first.** `↵` the next step, prefix `.` the actions of whatever is selected, `⌘K` find anything, `⌘J` the next thing that needs you, `⌘0` Home, `⇧⌘0` the Queue and back (§7). A letter means the same in every list (§3.3). The prefix reaches every action, and its which-key panel lists them.
- **One call signal (the attention budget).** In the window only a Claude blocked on you calls: Home's decision panel and the dock badge, `⌘J`, the row's state word. Everything else waits in the Queue without asking: a finished Claude does not notify by default (`notifications.claude_done`), and an info toast closes when you leave the view that raised it.
- **"Claude finished" is durable** until Louis acts on it. A glance at a tab never clears it.
- **Menus show what can run now.** What cannot comes last, with its reason (§2.5).
- **Automatic when reversible, confirmed when destructive.** Reading state, fetching, moving a ticket after merge: automatic. Force push, removing a worktree: confirmed in one keystroke, never batched.
- **No new polling.** State refreshes on events (hooks, `work.updated`, the review polls that already exist), on window focus, on startup and when the Queue opens.
- **Every flow is keyboard-complete**, including sheets, dialogs, toasts and stopped rebases (§7.1).
- **No ticket source is an onboarding step, not an empty list.** With no `[[sources]]` board, Tickets (every scope, Home included) shows "Add a ticket source: pick a board" and **Pick a board**; the Queue shows "No ticket source yet · Pick a board" above its rows; with no rows it shows **Your loop** until a first item has shipped (its second step is the board picker), else "Add a ticket source: pick a board" as its empty state. The picker creates a source labelled after the board (feeding the project it was opened from, else none) and its toast "… added · Choose its projects" opens Settings → Sources on it.

---

## 2. The work item

### 2.1 Kinds

| Kind | Created by | Branch | Title | Claude prompt |
|---|---|---|---|---|
| Ticket | Start work on a ticket, MCP `link_pr` | `worktree.branch_template`, or the head branch of my open PR naming the ticket (below) | ticket title | `claude.prompt_templates.ticket` |
| Scratch (`WorkKind::Branch`) | New (`⌘N`, Where = New worktree), `kelta-ctl start --task` | `work.scratch_branch_template`, default `wip/{slug}` (slug of the task's first line) | first line of the task, 72 chars max | `standalone`, default now `"{task}"` |
| Review | Review locally on someone else's PR | `kelta/pr-<n>` | PR title | `review` |

A scratch item behaves like a ticket item in every way except tracker side effects. It can be linked to a ticket later (§4.3).

Review locally on **my own** PR never creates a `kelta/pr-<n>` item: it resumes the work item that owns the PR, or, for a PR made outside Kelta, adopts the PR's head branch as a scratch item so pushes update the PR.

PRs opened before their ticket existed (#453, a batch of fixes made in a terminal, tickets filed afterwards) join their ticket two ways:

- **Start work on a ticket my open PR names.** A ticket with no work item whose `ticket_prs` key matches include open PRs of mine (the authored feed) that no work item owns plans on the first one's head branch instead of `worktree.branch_template`: `adopt_pr` is set, `base` is the PR's target branch, the repo is the one bound to the PR's repository, and the branch is reused, never suffixed. The Start sheet says it resumes that branch; with several such PRs (`StartWorkPlan.pr_choices`) it asks which one. The item is a ticket item in `pr_open`.
- **MCP `link_pr{key, account?, pr, project?, status?}`** (`pr`: a URL, or a number one of my open PRs has alone) for the agent that made the batch: a scratch item already adopting the PR gets the ticket (`work_link`); else a new ticket item on the PR's head branch runs Start work up to its `worktree` step, without Claude, and its ticket reads Resume work, which runs the rest of the start. A second call for the same PR is a no-op, but for `status`: `status` (a role `start` / `review` / `done` through `tracker.status_map`, or a status name) moves the ticket after linking, on a second call too; a failed move keeps the link and warns. A ticket that already has work items gets one more for this PR; `Conflict` names the item of another ticket holding the PR. An item already merged or closed with another PR answers `Conflict` too: start new work for this PR (#548). Link to ticket (`work_link`) likewise adds a scratch item to a ticket that has work.

**Several work items per ticket (#456).** Start work on a ticket that has unfinished work resumes it; with several items, Resume work opens a picker (each item labelled with the ticket key and its PR number or branch, as in the sidebar). **Start another PR** (ticket detail More `⇧N`, the work menu `⇧N`, the palette "Start another PR on KEY") opens the Start sheet for a new item on the same ticket (`work_plan{another: true}`, `StartWorkPlan.another`): the repo may differ from the first item's, the branch comes from `worktree.branch_template` with the collision suffix (`feat/SHOP-142-rate-limit-2`), or it adopts one of my open PRs naming the ticket that no item owns yet, so several such PRs are adopted one item each. Tracker side effects look at all the ticket's items: the ticket's step only moves forward (§4.9), so a later PR re-runs nothing, and the merge's Done move (and a Finish's default one) waits until no other item of the ticket has an open PR. Each item's `context.md` lists the other items' PRs and branches.

Either way, when the head branch is already checked out in a worktree of the repo (not the main checkout), the item adopts that worktree instead of adding a second one.

Work items are git worktrees. Sapling is not a work-item backend.

### 2.2 Phase: one derived state, one next action

`views/work/phase.ts` is a pure function, unit-tested, used by the Queue, the view header, the sidebar state icon and the palette:

```ts
phaseOf(item: WorkItem, claude: SessionInfo | null, pr: Review | null, git: GitStatus | null): Phase
// Phase = { id, label, detail, lamp, primary: WorkAction | null, section: NowSection }
```

The first matching row wins. "Claude" below means the item's Claude session `status` (not `attention`).

| # | Condition | Label (detail) | Lamp | Primary action | Queue section |
|---|---|---|---|---|---|
| 0 | an open MCP `ask` question (#356) on the item's Claude, or on its run's session | the question | needs input | Go to Claude | Claude needs you |
| 0a | a background run holds the item (`WorkItem.run`, #235) and is not done | {workflow} {phase} (the run's note) | working; blocked amber (error); failed red (needs input); orphaned none | none | In flight (blocked and failed: Claude needs you) |
| 1 | `state = failed` | Failed at {step} ({message}) | error | Retry {step} (Skip step beside it) | Fix |
| 1a | `state = queued`: past `claude.max_live` live Claudes (#141) | Queued (waiting for a Claude slot) | none | Start now (over cap); Move to front on right-click | In flight |
| 2 | `state = starting` | Starting (step n of m) | working | none | In flight |
| 2a | the worktree is gone (`git.missing`) | Worktree missing ({path}) | error | Recreate | In flight |
| 3 | `rebase.conflicts` non-empty | Rebase stopped (n conflicted files) | error | Ask Claude to resolve | Fix |
| 4 | Claude `status = NeedsInput` (permission, elicitation, agent needs input) | Claude needs you (Claude's question) | needs input | Go to Claude | Claude needs you |
| 5 | Claude `status = Working` | Claude working (for 4m) | working | none | In flight |
| 6 | `state = merged` | Merged (#n, ticket moved to Done, or "choose Done status") | none | Finish… | Ship and clean up |
| 7 | PR closed unmerged | PR closed (#n) | none | Finish… | Ship and clean up |
| 8 | `review_due` | To review (the delta chip) | done | Review changes | Ready for review |
| 9 | `claude_replied`, unless an open PR is at the local HEAD (Claude pushed or opened it: the PR rows place the item, #489) | Claude replied (`ClaudeMeta.preview`) | needs input | Go to Claude | Claude needs you |
| 10 | PR exists, `git.remote_new > 0` | Remote has new commits (n) | error | Rebase onto {remote}/{branch} | Fix |
| 11 | PR `decision = changes_requested` or `ci = failure` on the PR head, **and** the local HEAD is the PR head (`unpushed = 0`, not dirty) | Changes requested (#n) / Checks failed (#n and the failed check names: the first 3, then `+n`). CI and review are separate axes (#369): the label names the other one too, `Checks failed · review required` (or `· approved`), `Changes requested · checks failed` | error | Fix with Claude / Send failures to Claude (`fix_checks`) | Fix |
| 11a | PR `last_comment_at` newer than the item's `feedback_at` (or `feedback_at` unset): an unresolved thread whose last comment is not mine. No local-HEAD condition: unpushed work does not hide it | New comments (n unresolved threads) | error | Fix with Claude | Fix |
| 12 | PR `mergeable = false` | Conflicts with {base} (n behind) | error | Rebase | Fix |
| 13 | `git.diverged` (§4.4: own rewrite, PR exists) | Rebased (push rewrites #n) | none | Force push… | Ship and clean up |
| 14 | PR exists, `unpushed` | Unpushed (n commits) | none | Push | Ship and clean up |
| 15 | no PR, `ahead > 0` | Ready to ship (n commits) | none | Ship | Ship and clean up |
| 15a | PR is a draft (pushed: rows 13-14 come first; row 16 comes after) | Draft (#n, and `checks failure` when red) | none | Mark ready… (`d`, asks first; `review_set_draft`, #353), or Open PR while checks are red | Ship and clean up (In flight when red) |
| 16 | PR approved, checks pass | Approved (#n) | none | Open PR (merge there) | Ship and clean up |
| 16s | `work.solo` project: PR open, not a draft, pushed (rows 13-15 come first), no `review_required` decision, no changes requested on HEAD (row 11 comes first), checks `success` or `none` (also when approved) | Ready to merge (#n) | none | Merge when ready… (`M`; Disarm merge when ready once armed) | Ship and clean up |
| 17s | the same, checks `pending` | Checks running (#n) | none | Open PR | In flight |
| 17 | PR open otherwise | In review (#n, checks, review state: `#n checks pending · review required`) | none | Open PR | In flight |
| 18 | no PR, `ahead = 0` | No changes yet | none | Go to Claude | In flight |

Notes:
- **Solo (#551).** `work.solo` is read from the item's project. Rows 16s and 17s replace rows 16 and 17 for it: my own PR waits on nobody once CI passes. A review the host requires (`review_required`) still waits, so the item stays In review. Team projects (`solo = false`, the default) keep rows 16 and 17. The pipeline is unchanged: a solo ticket goes PR to Done on the merge and skips Review and Merge.
- **Flow 2 ordering** (row 8 above row 11, and row 11's local-HEAD condition): after Claude fixes review feedback and stops, the PR head has not moved yet. The item must read To review, then Unpushed → Push, never "Changes requested" again. `phase.ts` tests cover: `changes_requested` + `review_due` + unpushed → To review; same after Mark reviewed → Unpushed (Push); after push with the decisive review on an older commit → In review.
- "On the PR head" (row 11): a changes-requested review left on an older commit means Louis already pushed a fix; the item waits for re-review (row 17). Uses `Review.decision_head`.
- **Parked** (#142, `P` in the work menu, `claude.auto_park_after_mins`): Park stops the item's Claude and nvim and keeps the conversation; showing the item resumes it. A parked item keeps its phase, but a quiet lamp (none, activity, done) turns into a quiet hollow ring. Never offered while Claude works.
- **Asking** (row 0, #356): Claude's MCP `ask` tool puts a question with one button per option on the item's row, on Home and in the Queue only with tickets on (numbered in its brief, §3.2), and in the Needs you strip of its session. The Tickets list shows the question on one line above the buttons, the ticket detail the question, its Markdown body and the buttons (#375). A button pastes the option and Enter into the session. Any typed input clears the question. The buttons are off while the session is `needs_input`, because an Enter would answer a permission prompt.
- **GitLab** has no "changes requested" decision in today's adapter. Row 11 is derived from unresolved blocking discussions (`blocking_discussions_resolved = false` or `detailed_merge_status = discussions_not_resolved`) or a reviewer in GitLab 17 `requested_changes` state (§8).
- `↓n` behind base is shown on every row and bar as meta, not as a phase. It only becomes a phase when the PR actually conflicts (row 12). Rebase stays one key away in the work menu.
- Review-kind items use rows 1-5, then "Reviewing #n" (primary: Open review, the detail pane where Approve lives), then "Reviewed" once `my_state` is not pending (primary: Finish…), then "Updated since your review" when the head moved after my review (primary: Open review). `my_state` and head are refreshed per §3.6.

### 2.3 Durable Claude signals: "To review" and "Claude replied"

Two flags on `WorkItem`, owned by kelta-work, both set only from a real `Stop` hook (`status_source = Hook`) of the item's Claude session:

- **`review_due`**: set when the Stop finds changes Louis has not seen. Each Stop snapshots the whole working tree (tracked plus untracked non-ignored files, through a temporary index: HEAD, index and stash untouched) to `refs/kelta/wi/<id>/last`; changes = a non-empty `git diff <reviewed> <last>`, where `refs/kelta/wi/<id>/reviewed` is what Mark reviewed copied from `last` (before the first review: the merge base with the base branch). Its shape (`WorkItem.delta`: real lines, files, test files, lockfile and generated lines apart via `reviews.ignore_globs`, `linguist-generated`, `-diff`) is the row's chip. Claude's full final message is kept (`WorkItem.claude_message`). Finish and the startup prune delete both refs.
- **`claude_replied`**: set when the Stop finds no changes. Claude ended its turn in prose (an answer, "approach A or B?"). This is what keeps a parallel slot from quietly dying as "No changes yet".

Clearing:
- Both are cleared by a `UserPromptSubmit` in that session (Louis answered Claude, so he looked).
- `review_due` is also cleared by a **UI** Ship or Push, Finish, and Mark reviewed (`R`, which also stamps `reviewed`). A Ship or push Claude does itself through MCP leaves it set: LLM work is not reviewed until Louis looks. Opening the diff does not clear it: Louis may stop halfway.
- `claude_replied` is also cleared by Finish and by looking: the item's work tab shown in the focused window (`work_seen`, #489; Go to Claude and focusing its Claude pane land there).

Heuristic sessions (hooks inactive) never set either: a 3 s quiet guess would flood the queue. The Claude pane shows the existing "Live status off · Fix" instead. A Claude adopted after Kelta quit with sessions left running keeps its hook status (#360): its hooks still arrive, only its `SessionStart` is past, so adoption sets the flag.

**Stop signals done.** A `Stop` ends in the session's `done` status and one desktop notification whose body is Claude's last message (first 200 characters): "SHOP-142 ready to review" or "SHOP-142: Claude finished" (a review checkout, which never sets the flags) with `notifications.claude_done` on (off by default), "SHOP-142: Claude replied" (no changes, Claude waits on you) with `notifications.claude_blocked` on (the default). It is skipped when the session's pane is visible in the focused window. Kelta sends it, not core, for a work item's hook-driven Claude. The relay's `Stop` line reaches the ctl socket even when `kelta-ctl` closes first (#366: macOS refused the peer check on a closed client and dropped the line, so nothing was marked done).

**Since you left.** Leaving a work item's tab stamps `WorkItem.left_at` (`work_left`). Refocusing it after `work.return_brief_after_mins` (default 20) shows a Since you left strip under the view header (drawer open or not): the `next:` note, `+N/−M since you reviewed` and Claude's last message (folded). `v` opens the delta, `x` dismisses. Never while Claude is Working.

**Others' PRs.** Approving in Kelta stamps the approved head next to `seen_reviews` (`reviewed_sha`); hosts that report no `reviewed_head` (GitLab, Bitbucket, Gitea) read it back, so "Updated since your review" works there too.

`WaitingUser` (the `idle_prompt` notification) means *idle*, not *needs you*. It never puts an item in Claude needs you and never blocks sending to Claude. Only `status = NeedsInput` does.

The `done` lamp on a work item's tab and its project tile comes from `review_due`, not from the session's `seen` flag. Plain sessions keep today's seen semantics.

Writes are field-level: the hook listener never overwrites `pr_url` or `state`, and long operations never overwrite a flag set while they ran.

### 2.4 Where a work item shows, always

| Place | What it shows |
|---|---|
| Sessions column row (DESIGN §6.2) | the line swatch, the title and its status word, in Home's order. The state folds in `review_due`, `claude_replied` and work-item errors, not just sessions; a session that needs input shows Needs you. |
| View header (DESIGN §6.3) | the item's title, project and branch; the session's context and cost; a Claude blocked on you counts in the dock badge. |
| Info drawer, top (`⌘I`; DESIGN §6.4) | key, project and title; one sentence of why, the Queue's zone and the phase label and detail (`Yours: To review, +212 −3`); the stage track (`workStage`) with its stage named and the mark of whose move; the primary button; **Actions ⇧⌘.** (§2.5). |
| Info drawer sections (`⌘I`, right of the work tab; DESIGN §6.4) | the item's story in stage order: Ticket (status and acceptance criteria), Claude (status, task list, last message, cost), Changes (file by file since you looked), Pull request (checks, reviewers, threads), Log (start steps, open by itself on a failed step with Retry / Skip step). The current stage's section is open, the others fold to a one-line summary. |
| Queue | one row in its section's zone, with its stage track and next step; selected, the brief beside the list (§3.2). |
| Palette | Work items group (§3.5), and Recent once you have been there. |

The footer of the sidebar carries no segment per item. The ticket status, the PR and its CI, the branch, `behind` and the cost are in the Info drawer's summaries. `⌘↵` runs the primary from any pane, terminals included (#441): `work.start` ("Start or continue work") moves the work forward, one chord for one action. It submits an open sheet or dialog, starts the marked or selected tickets, and on a work tab with neither runs the item's next step, gated as the button: a blocked one toasts its reason and never runs. The button's tooltip shows the chord; prefix `.` `↵` stays the alternative. `views/work/InfoDrawer.svelte` is the drawer (sections in `views/work/story/`).

### 2.5 The work menu (prefix `.`)

prefix `.` works on any selection: it opens the action menu of whatever has the keys. In the Queue, Tickets (list and board) and Pull requests it is the selected row's menu, anchored on the row like its `⋯`, the next step first and lit, so prefix `.` `↵` runs it; in a detail column (or a ticket detail in its own pane) that has the keys, the detail's More menu; on a work tab, the work menu below. With nothing selected it opens the palette, never a toast.

On a work tab, `work.menu` opens a menu anchored to the Actions button of the focused tab's header, from any pane including terminals (it is a Mod chord, like `⌘K`). Single letters run actions; `↵` runs the primary.

It lists only what can run now: the next step first (`↵`, its own letter runs it too and is not listed twice), then the available actions grouped by what they act on: the work item, its ticket, its branch or PR. With no next step it starts with its first available action; "No next action" is never an entry. Actions of this kind of item that cannot run now come last, under **Not available now (n)**, each with its reason on a second line: at most 5, those whose group sits nearest the phase's stage (§2.2, the stage track) first. In the Queue, prefix `.` on a work row opens this menu too: its Continue / Abort rebase and Skip step letters are not Queue keys. Actions that belong to one situation are left out while it does not hold: Continue / Abort rebase and Open conflicts without a stopped rebase, Skip step without a failed step, Link and Create ticket on a ticketed item, Open ticket without one, and a review checkout's read-only keys. The letters never change: a key whose entry is not available, listed or not, does nothing and flashes its reason (as outside the menu).

| Key | Action | Notes |
|---|---|---|
| `Enter` | primary action of the phase | |
| `v` | Review changes since last look | `DiffviewOpen <reviewed>..<last>` (`{range}`); a review item: since the PR head I reviewed, `git range-diff` in a shell after a force push |
| `V` | Review the whole diff in nvim | §4.1 |
| `p` | Ship (push + PR) / Push / Force push… | one letter, wording follows the phase |
| `R` | Mark reviewed | only with `review_due` |
| `b` | Edit the `next:` note | Louis's own reminder, shown on the row and the return brief |
| `f` | Fix with Claude | needs a PR |
| `r` | Rebase onto {base} | |
| `c` | Continue rebase | only in Rebase stopped |
| `a` | Abort rebase | only in Rebase stopped |
| `n` | Open conflicts in nvim | only in Rebase stopped |
| `s` | Skip step | only in Failed |
| `g` | Go to Claude | focuses the Claude pane; resumes it if dormant |
| `d` | Mark ready for review… / Convert to draft | own open PR; asks before Mark ready (#353) |
| `M` | Merge when ready… / Disarm merge when ready | own open PR (§4.6) |
| `P` | Park | something must run; not while Claude works |
| `l` | Link to ticket… | scratch items only |
| `⇧T` | Create ticket… | scratch items only |
| `t` / `o` | Open ticket / Open PR on the host | |
| `⇧N` | Start another PR | ticket items: a new work item on the same ticket (§2.1) |
| `⇧F` | Finish… | always confirmed |

**Review-kind items**: `p`, `r`, `f`, `l`, `⇧T` and `⇧M` are not listed; their keys flash "Review checkout: read-only". A `kelta/pr-<n>` branch is never pushed or rebased.

Plugin work actions (PLUGINS §4) follow the built-ins, with no letter. A queued row has no letter for Start now and Move to front: they are its primary button and its right-click menu. The same letters are shown on the action buttons of the Queue's brief. The same actions exist in the palette as "Work: …" commands for the focused item, so they are rebindable and searchable.

### 2.6 Claude in another terminal (#347)

A session template can run its Claude outside Kelta: `claude_host = "terminal"` opens a window of your terminal (`claude.terminal_command`), `"multiplexer"` a window of the tmux session `kelta-<repo>`. Kelta still prepares everything (worktree, `ticket.md`, hooks, `mcp.json`). Its Claude pane is a banner with a Focus button, running a wrapper that lives as long as that Claude. Closing the pane ends the external Claude.

Still works, because it needs only the hooks or the process: status and every phase built on it (Claude working, needs you, To review, Claude replied, `ask` questions), notifications, Go to Claude (focuses the window), Resume in the same host, Park, Mark reviewed, the diff, Ship, Push and Rebase (they wait for the turn to end as usual) and Finish.

Does not work, because Kelta cannot type into that Claude:
- Typing in the Kelta pane. The wrapper never reads it.
- Anything Kelta sends to a live external Claude (Fix with Claude, Send failures to Claude, Ask Claude to resolve, Ask Claude to commit, the `fix_checks` trigger): the brief is written and the prompt is **copied** ("This Claude isn't connected to Kelta: the feedback is copied, paste it when Claude is ready."), also while Claude works. A dormant one is resumed with the prompt as usual.
- Review notes from nvim and Send selection: refused with "Claude runs outside Kelta: it cannot receive prompts from here."

---

## 3. Queue: where all work waits

The Queue is the first of the three places, in the order of the loop: **Queue** (`⌘⇧0`, action id `inbox.open`, pane kind `inbox`), **Tickets** (`⌘⇧B`, pick a ticket from any source), **Pull requests** (`⌘⇧R`, review PRs). Tickets and Pull requests are the Library. All three open from their keys and the palette, render in `GlobalHost` outside any project, live in the built-in `global` layout (one tab per place, its active tab the place shown: polled like a visible pane, restored on relaunch), and follow the "leaves the Queue" rule of §3.3. They share one project scope (DESIGN §6.8): opened for one project they narrow to it, the view header shows "Shop · Show all projects" (`scope.clear`), switching place keeps it, and it is restored on relaunch. A project's tickets or pull requests are that place scoped to it, never a tab.

### 3.1 Sections

Each row is one *thing*: a work item, a session that is not part of a work item, a PR from someone else, or a ticket. A work item appears **once**, in the section of its phase (§2.2), never twice. A PR is matched to a work item by `pr_url`, or by `(repo, source_branch == item.branch)` when Claude opened it with `gh pr create` or the web UI; a branch match backfills `pr_url` and `state = PrOpen` through `work.updated` (and runs `on_pr`), so the PR never shows as a second row. Sections with no rows are not rendered. Order is the order to work in:

| Section | Lamp | Rows | Order within | Row `Enter` |
|---|---|---|---|---|
| Claude needs you | needs input | sessions with `status = NeedsInput` or an open `ask` question (work items and plain sessions); outside sessions that need input (below); work items with `claude_replied`; blocked or failed background runs | longest waiting first | Go to Claude |
| Ready for review | done | work items with `review_due` (an empty delta never lands here) | oldest wait first, so nothing rots; the smaller delta first on ties | Review changes |
| Next up | none | my Next up list (#145): tickets I ordered myself, not Done, with no unfinished work item | my order | Start work (`S` starts the top ones, `J` / `K` reorder) |
| New for you | none | tickets assigned to me that I have not looked at yet | tracker order | Start work |
| Fix | error | my work items in phase rows 1, 3, 10, 11, 11a, 12; my PRs without a work item that have changes requested or failing checks | changes requested and new comments, checks failed, remote commits, conflicts, failed steps | Fix with Claude / Rebase / Retry |
| Review requests | none (row lamp = local review Claude, if any) | PRs requesting my review with `my_state` pending, or a new head since my review | blocking first (I am the last required reviewer), then oldest request first | Open review |
| Ship and clean up | none | phases 6, 7, 13-16, and reviewed review items | approved, unpushed, ready to ship, merged | per phase |
| Claude working | working | work items that would be In flight whose Claude is `Working` or starting, and background runs in flight (#235) | latest activity first | Go to work tab |
| In flight | none | everything else that is mine and unfinished: queued for a Claude slot, in review, idle; tickets assigned to me (or in Next up) in their source's `in_flight_statuses` (QA, UAT, #492) and not Done, and the work items of such tickets unless they are in Claude needs you or Fix (a status also in `waiting_statuses` goes to Waiting to deploy); such rows show the status name | queued, then waiting on others (In review), then idle (No changes yet); latest activity first within each; those tickets last, in Next up then tracker order | Go to work tab |
| Elsewhere | none | Claude sessions Kelta did not start (#345), dimmed, with their status; they need Kelta's hook relay in Claude Code's user settings (Settings → Claude, or the startup offer, `claude.hooks_offer`) | latest first | jump to their terminal window or tmux pane (#346) |
| Blocked | none | tickets carrying their source's blocked marker (#348) that would be in Next up, New for you or Up next, and work items on a blocked ticket unless they are in Claude needs you, Ready for review or Fix (#390); rows wear the Blocked chip, and clearing the marker moves them back on the next refresh (Next up keeps their place) | work items in phase order, then tickets in Next up then tracker order | per row |
| Up next | none | tickets assigned to me, not Done nor in their source's `waiting_statuses` or `in_flight_statuses`, not blocked, with no unfinished work item and not in Next up; in-progress first, then tracker order; 10 max, then "Show all" (the Tickets view on Mine) | | Start work |
| Waiting to deploy | none | collapsed until its header opens it (#391): tickets assigned to me (or in Next up) in their source's `waiting_statuses` and not Done, and the work items of such tickets unless they are in Claude needs you or Fix; rows show the status name (`A MEPP`, `A MEP`), a work row also its phase, whose actions (Ship and clean up) stay on the row. Not in the badge nor the header | work items, then Next up and tracker order | per row |

Sections run in the order of the table above, grouped in three zones by whose move it is. Each zone has a sticky header with its count and a one-line hint (`.k-group-hint`):

| Zone | Sections | Hint |
|---|---|---|
| Yours | Claude needs you, Ready for review, Next up, New for you, Fix, Review requests, Ship and clean up, Up next | Answer, review, fix, ship or start: it waits on you. |
| Claude working | Claude working | Your parallel capacity: back in minutes. |
| Waiting on others | In flight, Elsewhere, Blocked, Waiting to deploy | Reviewers, checks, deploys and blockers: hours or days. |

Working is split from Waiting on others because a Claude at work is my parallel capacity, back in minutes, while reviewers, checks and deploys take hours or days. The header is one summary line, the zone counts in the scope: `9 yours, 2 working, 2 waiting on others`. The summary line sits in the filter row, under the view header; the view title is not repeated. Inside a zone the sections have no header of their own (Waiting to deploy keeps its fold line). "needs you" is Home's headline and the dock badge only: the sessions of Claude needs you, the one call signal (§1.2). The dock badge counts the same blocked sessions.

### 3.2 Row grammar and the brief

A row (DESIGN §6.8) is `id | title over its why line | stage track | next step | last change`, with a 3px project-hue bar at the left edge (the raw project colour, as on sidebar rows), so rows from many projects stay legible without grouping by project. Scratch items show `wip` as their id.

- **Why line**, under the title: the one detail that says why, the thing to read (Claude's words or question, "Allow `pnpm test:int`?", the failed checks, who asked; a waiting-to-deploy row its tracker status), then a warning in `--k-warn` (`tests: none` when source changed) and the local tags. The project, diffstat, PR number and `↓n {base}` are the brief's facts.
- **Stage track**: Ticket, Claude, PR, Review, Merge, Deploy. The line runs to the furthest stage reached and the mark sits where the item is now: amber when Claude needs you or it is your turn, a ring while it waits, a diamond when something broke.
- **Next step**: the row's `↵` action as a button that runs it on a click; a row with none shows its state there ("Claude working").
- **Last change**: the age, tabular; for Ready for review the wait since Claude stopped.
- A row whose Claude asks (an MCP `ask`) has its option buttons on a line under it.

A **waiting chip** (`waiting on Anna · 26h`, `waiting on Anna +2`, `waiting on you`; hover lists each person with the reason: review requested, changes requested so the author acts, assigned; an unmatched person adds "Not matched to a tracker / code host user") sits in Tickets rows next to the PR chip, in Pull requests rows on every tab, and in the Queue: a ticket row's why line says `waiting on Anna (review) · 26h` instead of the bare assignee, and my PRs carry the Pull requests chip.

The **brief** (`views/work/shared/Brief.svelte`) sits beside the list (under it in a narrow pane) and follows the selection: the id and title, where it stands, the next step (`↵`) and the two likely after it as buttons with their key, the rest behind **n more actions** (`.`), Claude's last message (folded after 6 lines, `e` unfolds it; for Ready for review the `next:` note and Claude's full final message, with the delta chip `212 lines · 9 files · tests: none · +1.8k generated`, `tests: none` in amber when source changed), and the facts (first unresolved thread, failing check names, the PR, the branch).

**Answering Claude from the brief**: when the row's Claude asks a question, its options are numbered and `1`–`9` answer it; a **Reply to Claude** field under the message types the answer to a Claude that asks or replied (`work_send` rules: never into a permission prompt, which only offers Go to Claude). The draft clears when the selection moves.

**First run**: while the Queue has no rows and no item has shipped yet, it shows **Your loop** (`views/onboarding/`): the stage track and the five steps of the loop (Add a project, Connect a ticket source, Start work on a ticket, Review what Claude changed, Ship), each checked off from real state, the current one with its button. It never shows again once a first item has shipped.

### 3.3 Keys in the Queue

**One verb per letter**: a letter means the same in the Queue, Tickets and Pull requests, whatever the row; the menus, the hint lines and the `?` dialogs follow this table (`views/work/shared/keymap.ts`, held to it by its test). A blank cell: the key does nothing on that row.

| Key | Verb | Ticket | My work | Someone's PR |
|---|---|---|---|---|
| `↵` | next step | Start work | the phase's action | Open review |
| `s` | work on it | Start work | go to its tab | Review locally |
| `v` | view changes | | since last look (`⇧V` the whole diff) | open the diff (of its local review) |
| `o` | open on the host | tracker | PR | PR |
| `m` | move the ticket | status picker | its ticket's status | |
| `c` | comment | comment | | comment |
| `e` | expand | | Claude's full message | |
| `b` | mark for a batch start (`⌘↵` starts the marked) | mark | (the work menu's `b`: edit the `next:` note) | |
| `Space` | show or hide the side panel | brief | brief | brief |
| `/` `?` | filter, every key | | | |

`⇧R` is only Mark reviewed (only with `review_due`); refresh is `⌘R` in every list and detail (§7). Continue rebase, Abort rebase and Skip step keep their letters (`c`, `a`, `s`) inside the work menu only: prefix `.` on a work row of the Queue opens that menu, they are not list keys.

The Queue's other keys:

| Key | Action |
|---|---|
| `j` / `k` | move |
| `g` | go to the row's place without acting: work tab, session pane, review detail |
| `p` | Ship / Push on a work item row |
| `b` | Edit the `next:` note on a work row (a ticket row: mark, above) |
| `f` | Fix with Claude (Fix rows; on a PR without a work item, it first adopts the PR, §2.1) |
| `r` | Rebase |
| `n` | open conflicts in nvim (Rebase stopped rows) |
| `S` / `J` / `K` | Next up rows: start the top ones / move the row down / up |
| `1`–`9` | answer the selected row's Claude question (§3.2) |
| `.` | show every action of the brief |
| `N` | New work |
| `P` | Park the work row (same gate as the work menu's `P`) |
| `/` | filter on id, title, project, branch |
| `⌘R` | refresh |
| `Esc` | clear the filter, then the marks, then the brief's extra actions; with nothing to clear, back where `⇧⌘0` came from (§7) |

In the Tickets list (not the Queue; the Library's Tickets, in the scope of §3; the board toggle shows once one source is in effect): `Enter` the next step (§3.3: a ticket with work runs its phase's action, another starts work), `1` `2` `3` Mine / Unassigned / Team, `f` `v` choose sources (all by default, "Add source…" at the end), `Shift+g` cycle the grouping (Flow, Status, Priority, Sprint, Assignee, Source, Parent, None), `f` `s` current sprint only, `x` mark the ticket, `b` mark it for a batch start (`⌘↵` starts the marked tickets, on the board too), `Shift+j` / `Shift+k` extend the marks (`Esc` clears them), `m` open the status picker (on the marked tickets when there are any; `1`-`9` picks a transition, only statuses every marked ticket can reach are listed), `s` Start or Resume work through the plan sheet (`work.plan_preview`), `S` start with no sheet, `p` open the linked PR in the review detail (browser when the code host is not bound) and `P` always in the browser, `a` / `A` assign to me / unassign, `c` comment, `w` run a workflow (§4.8), `t` put a local tag on the ticket or take it off, `o` open in the tracker. The detail column on the right follows the selection: `Space` shows or hides it (in Pull requests too), `g` moves the keys into it (`y` copies the branch there, `b` blocks or unblocks the ticket, `r` refines the ticket with Claude, `u` assigns to anyone the tracker offers, `!` changes the priority; in a narrow pane `g` opens the detail pane), `Esc` returns them to the list, `Shift+Enter` opens the standalone detail pane.

A ticket the source marks **blocked** (`b`; a flag, a label, a relation or a status, SETTINGS §2) shows a Blocked chip, sorts last in its group and lands in the **Waiting** flow group of the Tickets list (so does a ticket whose status reads blocked, on hold, waiting or impediment). Blocked tickets still count as unfinished work in the start sheet's finish-first list (§4.1).

Gating is the work menu's (§2.5): disabled keys on review items do nothing and flash the reason. Every action that leaves the Queue (or the Tickets and Pull requests views) **closes it and focuses the target in its project** (`ui.view = null` through `activateProject`, focus tab and pane: the target's sidebar row is selected); the project is the item's first, else the active one, never the `GLOBAL` sentinel. Panes opened from the Queue use `new_tab` placement with reuse (one tab per target), never a split inside whatever tab happened to be active.

### 3.4 Next waiting, without opening the Queue

`attention.next` ("Next waiting", `⌘J`, `⇧⌘J` back) walks the waiting rows of the Queue in priority bands (SPEC §4), *going* to each row's place (like `g`), cycling on repeat. The bands, most urgent first: needs input (including outside sessions), error (a broken item, or a Claude stopped by an API error), ready for review, feedback and red CI on my PRs, review requests (blocking first). From there prefix `.` `↵` runs the action. So the whole day can be driven as: `⌘J`, look, prefix `.` `↵`, repeat. Inside a Claude session that needs you, a strip above its terminal shows the question, its answers and a reply field; the terminal fits to the rows left.

### 3.5 Palette

`⌘K` finds anything (DESIGN §6.6).

- Groups, in this order: **Recent**, **Work**, **Tickets**, **Pull requests**, **Actions**, **Settings**.
- Prefixes narrow the groups: `#` tickets, `!` pull requests, `>` actions, commands and tools, `,` settings.
- Work commands: Make this a work item (focused Claude session), Work: Review diff / Ship / Push / Fix with Claude / Rebase / Continue rebase / Abort rebase / Mark reviewed / Link to ticket / Create ticket / Finish (focused item), Finish all merged, Run last toast action.

### 3.6 Freshness

- Opening the Queue and window focus call `work_status_all`: one `git fetch <remote>` per repo for the bases and the branches of items with a PR (not per item), at most every 5 minutes, then ahead/behind/dirty/diffstat/remote_new for every unfinished item in one call. This replaces per-tab `work_status` on focus.
- PR state comes from the existing authored and requested review polls, with three changes:
  - **Authored always includes drafts.** `reviews.include_drafts` only filters ReviewRequested. Reviewing on GitHub means a draft PR (§4.1), so drafts must be seen; a draft turned ready is the same `ref` and is never "new".
  - **Authored is always subscribed** for every code-host account bound to a project that has an unfinished work item with `pr_url`, whatever panes are visible and whatever notifications are on (`resubscribe`, existing scheduler, no new poll).
  - **Missed transitions are caught on startup and on Queue open**: every unfinished item with `pr_url` that is not in the authored open list gets one `CodeHost::get` (new `state` field). That check publishes `pr.merged` / `pr.closed` exactly like a live diff; the listener is idempotent per item. A PR merged overnight lands as Merged on the next launch.
- **Stale claims are finished by the same check** (#444): a claimed item (`run` set, unfinished) that no Running claim with a live owner drives is finished as `release_ticket` does (worktree, branch and ticket untouched) when its worktree directory is gone or its ticket is closed or done in its tracker. An orphaned claim on an open ticket stays and reads orphaned.
- **Review items** (and Review requests rows) refresh `my_state` and head through `CodeHost::get` on Queue open and window focus, event-driven. A GitHub `is:open reviewed-by:@me` query added to the ReviewRequested subscription detects "new head since my review", because `user-review-requested:@me` drops a PR once I submit a review.
- The header shows "as of 14:02" when any source is stale or offline, per existing `stale` flags.

---

## 4. Flows

Keystroke counts use macOS chords. Typing free text (a prompt, a search) counts as one action. `N` = rows to move past with `j`; `k` = tabs to move past.

### 4.1 Flow 1: ticket, Claude, review

1. `⇧⌘0`, `j`×N to the ticket in Up next (or Board, or `⌘K` + key). `s`.
2. Start sheet (existing `StartWorkSheet`) with **Start focused**: `⌘↵`.
   - **Finish first** (#354, `work.finish_first`, default on). A new ticket start (never a Resume) with other work unfinished opens on that list: my unfinished work items, then my tickets in progress or in review that have none, closest to done first (merged, approved, in review, in progress), each with its phase or status and a Blocked chip when the tracker says so. A row goes to that item and closes the sheet. **Start anyway** (`Enter`) shows the plan. **Don't ask again** sets `work.finish_first = false`. It asks, it never forbids, and it shows even when `work.plan_preview` is off or the start was `S`.
   - Then the plan. Its first field is **Project** when several open projects have a repository: the default follows the six ticket rules of SPEC §3.1 (unfinished work item, explicit pick, source route, last pick for the source, the source's projects, the active project); when it is only a guess, the sheet always shows, focus starts on Project and a hint says Kelta will remember the pick. Under the Claude prompt sit the **start options** (#357): checkboxes (one value) and choices (several) that the ticket's route or the template declares (`options`, SETTINGS §2). The picked values go into the prompt at `{options}`, else after it; the last picks are remembered per route or template and a start without the sheet uses them. Assign me, move to In Progress and the comment run after the sessions are up (existing saga). The new work tab opens and takes focus.
3. Claude works with the ticket file and the `ticket` prompt. The Queue row shows the line track working. Louis goes elsewhere.
4. Claude stops with changes: `review_due` is set. Desktop notification "SHOP-142 ready to review" if the tab is not visible (§2.3). The item moves to **To review** in the Queue, with Claude's last message in the brief row. (Claude stops with a question and no changes: `claude_replied`, the item moves to **Claude needs you** with the question as reason.)
5. Review, either way:
   - **In nvim**: `Enter` on the row (or `⌘J`, then prefix `.` `Enter`). `work_diff` opens a split in the work tab running `nvim` with `editor.review_args` rendered for this item, zoomed, cwd = worktree. The diff is **merge base to working tree**, so uncommitted work is included: for own work items `{range}` renders as `origin/{base}` (for example `-c "DiffviewOpen origin/{base}"`, no `...HEAD`). Closing it returns to the Claude + nvim layout. With `review_args` empty, it opens a shell pane running `git diff $(git merge-base origin/{base} HEAD)` through the user's pager. `review_args` now applies to own work items too, not only review items: one setting, one diff command. The row and bar show `dirty` next to `+ins −del` when part of the diff is uncommitted.
   - **On GitHub**: `p` (Ship, §4.5) with Draft on. The PR opens in the browser with `⇧⌘O` (last toast action) or `o` in the Queue. There is no "compare page without a PR": reviewing on GitHub means a (draft) PR.
6. Not happy: type into Claude (`g` then type). The prompt submit clears `review_due`; the next Stop sets it again. Happy: Ship. A UI Ship clears it.

### 4.2 Flow 2: feedback into the previous Claude conversation

Trigger: a changes-requested review (GitLab: unresolved blocking discussions) or a failed check on my PR's head (row 11), or new comments (row 11a, #208). The item moves to **Fix** as soon as the authored poll sees it; a notification already exists for the first two.

New comments: the authored poll reports per PR its unresolved threads and `last_comment_at`, the newest last comment of an unresolved thread that is not mine (GitHub: a `Threads` fragment in the authored search only; GitLab: `/discussions` per MR, fetched again only when `(updated_at, user_notes_count)` moved). A thread I (or Claude, through my token) replied to last is answered. `WorkItem.feedback_at` is the watermark: the newest comment or review time the sheet showed at the last send. Times are compared as instants. PRs without a work item never get this row (nothing would clear it); Bitbucket and Gitea report nothing.

1. `⇧⌘0`, the item is at or near the top of Fix. `Enter` (or `f`; or prefix `.` `f` from the work tab). On a **Checks failed** row `Enter` is `fix_checks`, **Send failures to Claude**: no sheet, `work_feedback` is read, only its failed checks go to `feedback.md` with `claude.prompt_templates.checks`, and step 3 runs at once ("Sent 2 failed checks to Claude."). With no failed check left it sends nothing: "No failed check on #142 any more." `f` still opens the sheet.
2. **Fix with Claude** sheet (`FixSheet.svelte`, mockup `f3-fix-sheet.png`):
   - `work_feedback` lists unresolved review threads (author, `path:line`, body), review summaries with a body, and failed checks (check runs and legacy commit statuses) with the last 80 log lines, cleaned of ANSI sequences, GitLab section markers, `\r` overwrites and GitHub timestamps, a GitHub log cut after its last `##[error]` line. Threads and reviews newer than `feedback_at` (all of them while it is unset) and every failed check are checked; older threads and reviews, and threads I answered last, are listed unchecked under **Seen before** in their group. `j`/`k` + `Space` toggle (§7.1).
   - Prompt from `claude.prompt_templates.feedback` (`checks` when the feedback is failed checks only), editable, focused.
   - Footer names the conversation that will be resumed ("Resumes conversation 3f2a91c0 from 2d ago").
3. `⌘↵`: Kelta writes the checked items to `feedback.md` **next to `ticket.md` in the item's private Claude run dir** (`files::write_private`, outside the worktree, so the tree stays clean and nothing gets committed), remembers the sent thread ids on the item, and calls `work_send` with a prompt that names the file by absolute path and `feedback_at` = the newest time over every entry shown, checked or not (the watermark never moves back; a deliberately unchecked thread stays quiet until someone replies to it):
   - Claude live, hooks active, `status` Done or `WaitingUser` (idle): the prompt is pasted (bracketed) and submitted.
   - Claude dead or tab closed: the tab is recreated (`work_resume`) and Claude starts as `claude --resume <claude_uuid> -- "<prompt>"`. If `--resume` is refused (the uuid has no conversation: started with `--session-id` and never prompted, or its file is gone), Kelta starts a fresh `claude --session-id <new uuid> -- "<prompt>"` in the same pane and stores the new uuid as the item's `claude_uuid`, never `--continue`, which would pick whatever conversation last ran in that cwd. Each launch rewrites `context.md` (SPEC §3.1 step 4): the ticket (linked ones included), the item's PR with its checks, review decision and unresolved threads from the review feed, the commits ahead of the base and the uncommitted files, so the resumed Claude starts from the current state.
   - Claude `Working` or `NeedsInput` (hooks): `⌘↵` stays enabled and the footer reads "Claude is working: it gets this when it stops."; the prompt is held and pasted at Claude's next `Stop` ("Claude is working: it gets your message when it stops."), a second send is appended to it. Kelta never types into a permission prompt.
   - Claude live but hooks inactive (status is a guess): never refused; the brief is written and the prompt is copied to the clipboard: "This Claude isn't connected to Kelta: the feedback is copied, paste it when Claude is ready." The sheet's button reads **Copy for Claude** and it still offers [Fix hooks] [Copy prompt].
   - Every `work_send` caller (the sheet, `fix_checks`, Ask Claude to resolve, Ask Claude to commit) works this way; the sent thread ids are stored at send time, also when held.

4. Claude fixes and stops: `review_due` → To review (row 8 wins over row 11, §2.2). Review, then prefix `.` `Enter` = Push (row 14, no confirmation for a plain push). The push toast offers **Re-request review from {reviewers}** (one CodeHost call) and **Resolve sent threads** (the ids remembered in step 3); `⇧⌘O` runs the first. The item moves to In flight ("In review") until the reviewer reacts.

"Previous conversation" must really be the previous one. kelta-work updates `WorkItem.claude_uuid` from the hook-learned `session_id` of the item's Claude session (`SessionStart`, and any hook carrying a new id).

With no key at all: a trigger with the `fix_checks` action (PLUGINS §3.1) sends a red CI run to the owning Claude by itself, once per head SHA and failed-check set, never over the item's `claude.budget_usd` (#252). Nothing is sent unless a trigger asks for it.

Claude can also pull feedback itself: MCP tool `get_review_feedback` returns the same content as markdown, so "check the review comments" works from inside Claude without the sheet.

Own PRs in the PR detail pane no longer offer Approve / Request changes; they offer **Fix with Claude** and **Go to work item**.

### 4.3 Flow 3: ticket-free (scratch) work

1. `⌘N` anywhere (or New in the app header, `N` in the Queue, `kelta-ctl start --task "…"`): the New work form, project defaulting to the active one; with a repository the text starts a worktree item, else Claude in the project folder. The text is the first prompt (`{task}` in `standalone`); the branch `wip/{slug}` comes from the first line.
2. `Enter`: same saga as ticket work minus tracker steps (`WorkSource::Branch{name, task}`); capture stays open and logs "Started Claude in <project>", whose link opens the work tab.
3. From here it is a normal work item: To review, Ship (PR title = item title, body includes the task text), Fix, Rebase, Finish.
4. **Link to ticket** later (prefix `.` `l`, or palette): ticket picker over `tracker_search`, then `work_link`. The item becomes ticket-kind; the branch is never renamed. A checkbox (default on) applies `on_start` (assign me, move to In Progress), and if a PR exists, `on_pr` (move to In Review, comment the PR URL) and the ticket key is added to the PR title on the next Ship/Push only if the PR title has no key yet.
5. **Create ticket** (prefix `.` `⇧T`, or palette), next to Link to ticket when no ticket exists yet: title, body (task and diffstat) prefilled from the item and editable, plus the tracker source to file it in when the project has several; `work_create_ticket` creates it, then links it as in step 4.

`⌘T` (New session) stays the way to open a plain session with no branch. **Make this a work item** (palette, or the sidebar row's right-click menu, on a live Claude session in no work item, #502) turns a running one into an item: pick a ticket (the item its MCP `claim_ticket` would make, §6) or none (a scratch item on the worktree's branch, never its base), and a worktree (default: the session's folder; any git worktree of the project's repos). The session keeps its conversation and cwd. The item's editor and git use the worktree, and opening the item moves the session beside the editor. Link to ticket and Create ticket work on the scratch item as on any.

### 4.4 Flow 4: rebase

prefix `.` `r` (or `r` in the Queue, or primary action when the PR conflicts). `work_rebase{op: start}`:

1. **Preconditions**, each refused with the reason and a way out, never worked around:
   - Claude `Working` or `NeedsInput` in this worktree: "Claude is working in this worktree. Rebase when it stops."
   - Dirty tree: "3 uncommitted files. Commit or stash them first." [Ask Claude to commit] [Open shell].
2. Fetch `<remote>/<base>` and, if pushed, `<remote>/<branch>`. Record `RebaseState{onto, pre_head, remote_sha}` (HEAD and the remote branch tip before the rebase), then `git rebase <remote>/<base>`.
3. **Clean**: if the branch was never pushed, the rebase state is dropped and nothing else happens (phase back to Ready to ship / To review). If it was pushed, `RebaseState` is kept (no conflicts) until the force push, the phase is **Rebased** and the primary is **Force push…**.
4. **Conflicts**: `RebaseState` gains `conflicts, step, total`. Phase row 3 "Rebase stopped", with keys (work menu and ghost buttons, §2.5):
   - **Ask Claude to resolve** (`Enter`, primary): `work_send` with `claude.prompt_templates.conflicts` (files, onto, step), brief written to `conflicts.md` in the private run dir like `feedback.md`. Claude edits, `git add`s, runs `GIT_EDITOR=true git rebase --continue` until done, and is told not to push.
   - **Open conflicts in nvim** (`n`): opens the conflicted files in the item's nvim over RPC (`:args` the list, first file shown).
   - **Continue** (`c`, after resolving by hand) and **Abort rebase** (`a`).
   Kelta re-reads the rebase state on Claude Stop for that item, on window focus and after Continue/Abort.
5. **Force push…**, only for an own rewrite. `git.diverged` is defined as: the remote branch tip (`remote_sha`) is an ancestor of `pre_head` (`git merge-base --is-ancestor`) and not of HEAD. Without a recorded rebase (an amend or `rebase -i` made outside Kelta), the rewrite is own when the worktree's HEAD reflog holds the remote tip, and the lease is on that tip. `remote_new` is 0 while diverged. Then the dialog, always confirmed: "Rewrites `feat/4555-refund-export` on origin (PR #74). The lease checks origin is still at `a1b2c3d`." [Cancel] [Force push] (danger style). Runs `git push --force-with-lease=<branch>:<remote_sha> --force-if-includes <remote> <branch>` in a visible transient pane (same as today's push).
   If the remote tip is **not** contained in `pre_head` (GitHub "Update branch", a reviewer's "Commit suggestion", a teammate), Force push is never offered. `git.remote_new` counts those commits and the phase is row 10 **Remote has new commits (n)**, primary **Rebase onto {remote}/{branch}** (`work_rebase{op: start, onto: remote_branch}`), after which the normal rebase onto base follows.

"Behind" is computed against `<remote>/<base>`.

Rebase is single-item. No bulk update and no merge strategy.

### 4.5 Ship

prefix `.` `p` (or `p` in the Queue, or primary in Ready to ship). The existing Create PR dialog, renamed **Ship**:

- Title prefilled (ticket: `work.pr.title_template`; scratch: item title), Draft toggle (default `work.pr.draft`), `⌘↵`.
- Claude `Working` or `NeedsInput` on this item: Ship, Push and Force push are refused, "Claude is working in this worktree. Ship when it stops." (same rule as rebase: never push a half-finished turn).
- Dirty tree: "2 uncommitted files will not be in the PR." [Ask Claude to commit] [Ship anyway].
- No commits ahead: Ship disabled, "No commits ahead of main."
- Runs the existing `work_create_pr{origin: ui}`: push (`git push -u`), find or create the PR, link it, `on_pr` (move ticket to In Review, comment the PR URL), clear `review_due`. Toast: "Opened PR #13" [Open] (`⇧⌘O`).
- When Claude ships through MCP `create_pr`, it goes through the same `work_create_pr{origin: mcp}`, so the ticket moves and the item updates identically, but `review_due` stays set (or is set if it was not): Louis has not looked yet. Nothing to confirm in Kelta: Claude's own permission prompt is the confirmation.
- The item lock's `Conflict "work item is busy"` is shown as "Claude is shipping this item." when Claude's MCP call holds it.
- PR already exists: the same key is **Push** (plain push, no dialog) or **Force push…** (§4.4 step 5).

### 4.6 Merge, finish and clean up

- Merging happens on the host. The Approved phase's action is Open PR (in a solo project the phase is Ready to merge and its action is **Merge when ready…**, §2.2). To skip the wait, **Merge when ready…** (`M` in the work menu, own open PR) arms the host's own auto-merge: pick the method (default `work.pr.merge_method`), and the host merges once approvals and checks pass. A host that refuses (auto-merge off for the repo, missing permission) shows its message and nothing is armed. The row reads `armed` and `⎇` carries a dot (`M` again disarms). When the PR merges, Kelta runs Finish by itself: stops the sessions, removes the worktree if it is clean and pushed, deletes the branch and moves the ticket as below. A closed PR, a Done status to choose or a dirty or unpushed worktree disarms it and leaves the item for the Finish dialog, with the reason in the phase detail.
- When an authored PR leaves the open list, or the startup/Queue-open check finds it closed (§3.6), Kelta publishes `pr.merged` or `pr.closed`. On `pr.merged`, kelta-work sets `state = merged` and enters the step `merged` triggers and applies its `transition_to` (default `status_map.done`, else `on_merge.transition_to`) automatically, with a stricter pick than an interactive move: only transitions with `needs_fields = false`, and only for a Name target or a **single** category match. Otherwise (several Done candidates such as Done / Won't Do / Rejected, or fields required) the status is left as is, the phase detail says "choose Done status", and the Finish dialog shows the choice. A failed transition shows in the phase detail; it does not block Finish.
- The item lands in **Ship and clean up** as "Merged". `Enter` opens the existing Finish dialog prefilled (stop sessions, remove worktree, delete local branch), `⌘↵` confirms. Dirty or unpushed worktrees keep today's "Force remove" danger path.
- "Finish all merged" (palette) shows one dialog listing the merged items with clean worktrees and finishes them on one confirmation. Dirty ones are listed as skipped. This is the only bulk destructive action, and it touches only work whose PR is merged.
- Review items finish the same way once I have reviewed (`my_state` not pending) or the PR is merged or closed.

### 4.7 Reviewing other people's PRs

- **Review requests** in the Queue, `Blocking: you're the last reviewer` first, then oldest request first (rows show the request age and diff size; GitHub: `reviewDecision` REVIEW_REQUIRED and every other user asked has reviewed since, request time from the `ReviewRequestedEvent` timeline; GitLab: `approvals_left` 1 with me among the approvers, request time from `/reviewers`, `updated_at` otherwise, diff size from `/changes`); a request comes back as "updated since your review" when the head moves after my review (detected by the `reviewed-by:@me` query and the `get` refresh, §3.6).
- `Enter`: the review detail opens in the project's Pull requests tab (reused), the Queue closes. Actions there, with keys: `a` Approve, `c` Request changes, `m` Comment, `o` Open on host, `s` Review locally.
- In the Pull requests view the detail sits in a column beside the list (SPEC §3.3): `Enter` focuses it and the same keys act there, `Esc` goes back to the list, `Shift+Enter` opens it in the project. Nothing leaves the view.
- `o` in the Queue: open on the host. In the Pull requests view `w` runs a workflow on the PR (§4.8) and `t` puts a local tag on it (SPEC §3.4c).
- **My PRs** (Pull requests pane): `waiting on Anna · 26h` (names merged from tracker and code host, SPEC §3.4a), amber past `reviews.sla_hours`, for the reviewers still asked (since their latest request) or who requested changes before my last push (since the head commit; GitLab: `/reviewers` not reviewed yet). `n`: Re-request review from those it waits on (`CodeHost::rerequest_review` with `waiting_on`) or Comment ping (`reviews.nudge_template`); one nudge per PR per 24 h (`nudges` table), the picker greys both out meanwhile. No extra poll: the authored list query carries it.
- **Team** (Pull requests pane, `2`): what the team ships on the repos of my sources' projects, mine included, with who each PR waits on; `G` groups the PRs by ticket so the api and web PRs of SHOP-142 sit together. A row opens in the split column like any other; `s` reviews it locally with the PR rules of the project binding its repo.
- `s` (the Queue or the detail), then `⌘↵`: review locally. Existing Review source: worktree on `kelta/pr-<n>`, `review` layout (Claude in plan mode with the `review` prompt, nvim with `review_args` diff, a shell with `git diff --stat`). The row stays in Review requests and shows the local Claude's lamp. The view header's primary is **Open review**.
- Line comments without leaving Kelta: MCP tool `add_review_comment{path, line, body}` adds to a **pending (draft) review** on the host. Claude adds its findings, Louis asks it to add his own notes; the detail pane shows "n pending comments" and `a` / `c` / `m` submit them with the decision. No thread UI in Kelta.
- When `my_state` stops being pending (submitted in Kelta or on github.com, seen by the `get` refresh), the row moves to Ship and clean up as "Reviewed", `Enter` = Finish (removes the review worktree).

### 4.8 Workflows

A workflow is a prompt Claude runs in a background tab. Two kinds: saved `*.js` workflows (`.claude/workflows/` of the repo or home, #233) and `[[workflows]]` entries in the config (#355), which are a prompt or a slash command (SETTINGS §2). `on` says where an entry is offered:
- `ticket` (default): Run workflow (`w`) on a ticket row, in its detail, or the palette's "Run workflow on KEY…". The run **claims** the ticket as a background run (`WorkItem.run`, #235): the ticket shows the run's name, phase and state (phase row 0a), and a second `w` on a ticket whose run is live opens that session. A ticket held by a real work item cannot be claimed. The claimed item adopts the run's Claude (#491). Opening the item from the Queue, the sidebar or the ticket moves that session into the item's tab, beside the editor on the claimed worktree, and closes the run's tab. Resume, `--resume` after a restart and review feedback reach that conversation, which keeps the run's cwd. Finish and `release_ticket` leave the run's session running.
- `pr`: `w` on a Pull requests row or in the review detail. It runs in the worktree of the PR's unfinished work item, else the repo bound to the PR's code host, in a tab named `<label> · <repo>#<n>`. It claims nothing; one run per PR is kept, and a second `w` opens the live one.
- `global`: "Run <label>" in the palette, with no ticket and no PR. Any Kelta Claude session that claims a ticket through MCP `claim_ticket` while it is in no live work item becomes the claimed item's Claude (#494), whether a `pr` or `global` run, a trigger's run or a plain `⌘T` tab started it, also after a restart. Later claims only record it, and so do `adopt: false` and a re-claim of a ticket it holds. The session links back to the item: its sidebar and Background rows, `open_in_editor` and `get_ticket` follow it. The item's editor and git use the worktree it names; respawns keep the session's cwd.
- From MCP and cron (#500). MCP `run_workflow{workflow, key?, account?, project?}` (listed only with `claude.mcp_board_writes`) starts the same runs: with `key` a ticket run (claims the ticket; a live run on it comes back `running: true`), else the `global` entry of `project` or of the caller's project; it returns the run's session id and name. It refuses `Busy: N of M Claude slots in use` once live Claude sessions reach `claude.max_live`; `w`, the palette and triggers are not capped. `kelta-ctl emit custom.x --project p` publishes the event in `p`, so a cron line and a trigger's `run_workflow` start a global run (PLUGINS §3).
- Claims belong to the claiming session (#497). A session re-claiming a ticket it holds, or an item's own Claude claiming its ticket, gets that item back, never `Conflict`. Naming `worktree`/`branch` re-points it; omitting them keeps the item's worktree, branch and base. Lanes of one session with different `run.id`s still conflict. `claim_ticket{adopt: false}` keeps the caller's Claude out of the item. Hooks of a session reused across tickets reach its unfinished item. A run reported `done` takes no more `report_progress` (`Conflict`; another `done` is a no-op) until the ticket is claimed again (#516).

The contract, adoption, fan-out, trigger recipes and an example, in one page: [Orchestrators](user/orchestrators.md).

A running workflow can stop and ask: MCP `ask` (§2.2 row 0) shows its question with buttons on the ticket row, on Home (and in the Queue with tickets on) and in the session's Needs you strip. Every run starts with its own `mcp.json` (`--mcp-config`), so its MCP calls carry its session and it has the session tools (`ask`, `notify`, ...).

### 4.9 Ticket flow (#461, #565)

A ticket's flow has three built-in steps: `implementing` (`work_started`), `pr` (`pr_opened`) and `done` (`merged`). Each moves the ticket to the source's `status_map` target (`start`, `review`, `done`), else the `work.on_*` target, and posts the `on_start` / `on_pr` comment. Nothing is stored per ticket, and the runs are rows on Home.

- **Once per work item.** Entering a step runs its transition, then its comment, once per work item, journaled in the item's `effects_done` (`<step>:transition`, `<step>:comment`) and under a per-ticket lock, so two events on one item never run them twice.
- **Signals.** `work_started`: the Start saga. `pr_opened`: Ship, a PR linked to an item, or a PR joined to the ticket. `merged`: the merge (§4.6), not while another PR of the ticket is open. The merge's transition stays strict: several Done statuses mean "choose Done status" (§4.6). A failed transition (not the merge's) toasts and is not retried by later signals.
- **Start work** shows the start step's transition and comment in the sheet (editable). They run unless another unfinished item of the ticket entered the start and is not yet merged or closed (a sibling Start never moves a ticket back; a Retry of the item that entered it runs them). A Start after every sibling is merged or closed runs them again, as a restart (#466).
- **Config.** `pipeline` settings are gone: a leftover `work.pipeline` or `tracker.pipeline` key is ignored with a warning.

---

## 5. Automatic or confirmed

| Action | Mode | Why |
|---|---|---|
| Fetch base and PR branches, compute ahead/behind/diffstat/remote_new | automatic, on Queue open and window focus, 5 min floor per repo | read only |
| Set and clear `review_due` / `claude_replied`, phase changes, `pr_url` backfill by branch | automatic | state |
| Update `claude_uuid` from hooks | automatic | state |
| Move ticket on start and PR opened | automatic, per the source's `status_map` (default `work.on_*`) | reversible, user-configured |
| Move ticket on merge | automatic only when the target is unambiguous and needs no fields; else chosen at Finish | reversible, but a wrong "Won't Do" misreports work |
| Start work, new work item | confirmed by the sheet (`⌘↵`); `work.plan_preview = false` skips it for tickets, but not the finish-first list | creates branch and worktree |
| Send feedback / conflicts to Claude | confirmed by the sheet or button | Louis sees exactly what Claude receives |
| Plain push, Ship | one key, Ship has a dialog for title and draft; refused while Claude works | non-destructive |
| Re-request review, resolve sent threads | one key on the push toast | visible to others, so never automatic |
| Rebase | one key, refused when unsafe | local, `git rebase --abort` undoes it |
| Merge when ready, then Finish | a dialog to arm; the Finish after the merge is automatic | the host only merges once approvals and checks pass; Finish keeps its dirty and unpushed refusal and disarms instead of forcing |
| Force push | always a dialog, never bulk, only over own commits | rewrites shared history |
| Finish | always a dialog; bulk only for merged + clean | deletes a worktree |

---

## 6. Error and blocked states

All follow DESIGN §6.13: one sentence saying what happened, one or two actions. Every action has a key (§7.1).

| Situation | Where | Message and actions |
|---|---|---|
| Start step failed | Info drawer, Fix row | "Failed at tracker side effects: Redmine has no transition to In Progress." [Retry `Enter`] [Skip step `s`] |
| Status hooks inactive | view header | "Live status off" badge with **Fix**; no To review / Claude replied signal for that item, a send to its live Claude is copied to the clipboard |
| Claude busy when sending feedback or conflicts | toast | "Claude is working: it gets your message when it stops." (held until its `Stop`) |
| Claude busy on Ship / Push / Rebase | toast | "Claude is working in this worktree. {Action} when it stops." |
| No free Claude slot (`claude.max_live`, #141) | Queued row | the item waits with its worktree ready and starts, oldest first, when a Claude exits. [Start now (over cap)] [Move to front] |
| Prompt for a Claude that runs outside Kelta (#347) | toast | "This Claude isn't connected to Kelta: the feedback is copied, paste it when Claude is ready." Review notes and Send selection: "Claude runs outside Kelta: it cannot receive prompts from here." |
| Claude's MCP ship in progress | toast | "Claude is shipping this item." |
| Previous conversation gone (`--resume` exits fast, on open or on restore) | toast | a fresh Claude (`--session-id <new uuid>`, stored as `claude_uuid`) with the same prompt, never `--continue`: "Previous conversation not found; started a new Claude." |
| Feedback fetch failed (token scope, offline) | Fix sheet | "GitHub refused the review threads (403: token lacks `pull_requests:read`)." [Open account settings] [Send without feedback] |
| Code host needs auth / offline | Queue header | existing account banner; PR-based phases fall back to local phases and the header says "as of 14:02" |
| Rebase refused: dirty or Claude busy | toast with actions | §4.4 step 1 |
| Rebase fetch failed | dialog | "Could not fetch origin/main (offline)." [Rebase onto last fetched main] [Cancel] |
| Remote branch has commits not in my pre-rebase work | phase row 10 | "origin/feat/x has 2 commits you don't have (suggestions or Update branch)." [Rebase onto origin/feat/x] — Force push not offered |
| Lease rejected on force push | push pane + toast | "origin/feat/x moved since your last fetch. Someone else pushed." [Fetch and show] — no retry, no plain `--force`; after the fetch the item shows row 10, not Force push |
| Plain push rejected (non-fast-forward) | toast | "origin has commits you do not have." [Rebase] |
| Merge transition ambiguous | phase detail, Finish dialog | "Merged. Choose Done status: Done / Won't Do." |
| Ship with nothing to ship | Ship disabled | "No commits ahead of main." |
| Worktree deleted outside Kelta | Info drawer, In flight row | "Worktree missing at ~/…/SHOP-142." [Recreate] (re-enters the saga) [Finish] (drops the record) |
| PR closed without merge | Ship and clean up | "PR #13 closed without merge." [Finish…] [Open PR] |

---

## 7. Keyboard map

**The five keys**, learned first and the same everywhere:

| Key | macOS | Linux | Prefix | Action id | What it does |
|---|---|---|---|---|---|
| next step | `↵` | `Enter` | | (the list's or the header's primary) | the selected row's next step in any list; on a work tab `⌘↵` (or prefix `.` `↵`) from any pane, terminals included (§2.4, §2.5) |
| actions | unbound | unbound | `.` | `work.menu` | the menu of what has the keys: a selected row, a detail, a work tab (§2.5); else the palette |
| stop (not in a terminal) | `⌘.` | `Ctrl+Shift+.` | `q` | `session.stop` | Ctrl+C to the selected row's or the focused pane's session; a second press within 3 s asks inline, then kills it (#654) |
| find anything | `⌘K` | `Ctrl+Shift+K` | `:` | `palette.open` | the palette (§3.5) |
| next that needs you | `⌘J` (`⇧⌘J` back) | `Ctrl+Shift+J` (`Ctrl+Alt+Shift+J`) | `u` (`U`) | `attention.next` | goes to the next waiting row's place (§3.4) |
| Home | `⌘0` | `Ctrl+Shift+0` | `0` | `overview.open` | opens Home, the home screen |

`Esc` on the Queue clears what the list holds first (the filter, then the marks, then the brief's extra actions; an open menu closes itself) and, with nothing left to clear, goes back like `⇧⌘0`.

**The prefix** (`⌃⇧Space` on both, `keys.prefix`, then one key) reaches every action, terminals included. After `keys.prefix_hint_ms` (400ms) without a second key, the which-key panel lists the curated keys that follow, at most 6 per group: Go to (Home, next that needs you, Tickets, Pull requests, Search, `1–9` as one line), This work (on a work tab: `↵` with the next step's label, `g` `v` `d` `e`), Panes, Tools here (the tools with a key, Settings); every other prefix key stays bound, `?` lists them all; the prefix stays armed until a key or `Esc`, and `?` opens Settings › Keys.

The other window-level chords:

| Action id | macOS | Linux | Prefix | Context |
|---|---|---|---|---|
| `inbox.open` ("Open Queue") | `⇧⌘0` | `Ctrl+Alt+Shift+0` | | global, with `app.tracker_views` on: opens the Queue, recording the tab and pane that had focus as the way back (the `‹` tooltip names it); on the Queue the chord returns there through the jumplist, focused. The palette entry only opens it |
| `tickets.open` ("Open tickets") | `⇧⌘B` | `Ctrl+Alt+Shift+B` | `t` | global, the Library's Tickets |
| `reviews.open` ("Open pull requests") | `⇧⌘R` | `Ctrl+Alt+Shift+R` | `r` | global, the Library's Pull requests |
| `tickets.refresh` ("Refresh") | `⌘R` | `Ctrl+Shift+R` | | the list or detail that has the keys (Queue, Tickets, Pull requests, ticket and review details) refreshes: the pane takes `kelta:refresh` (`use:onRefresh`), as prefix `.` takes `kelta:actions` |
| `nav.back` / `nav.forward` | `⌃⌘←` / `⌃⌘→` | `Ctrl+Alt+Shift+[` / `]` | `-` / `=` | global, the jumplist |
| `capture.open` | `⌘N` | `Ctrl+Shift+N` | `w` | global |
| `info.toggle` ("Info") | `⌘I` | `Ctrl+Shift+I` | `i` | global, on a tab with a Claude session or a work item: shows or hides the Info drawer |
| `work.start` ("Start or continue work") | `⌘↵` | `Ctrl+Shift+Enter` | `s` | anywhere but text fields, terminals included: submits the open work sheet or dialog, starts the marked or selected tickets, else on a work tab runs the next step (§2.4) |
| `rail.toggle` ("Toggle sidebar") | `⌘B` | `Ctrl+Shift+B` | `b` | global |
| `project.goto.N` | `⌘1`–`⌘9` | `Ctrl+Shift+1`–`9` | `1`–`9` | global, the nth tab row of the sidebar, across projects |
| `tool.goto.N` | `⌥⌘1`–`⌥⌘9` | `Ctrl+Alt+Shift+1`–`9` | | global, a tool zoomed in the current tab |
| `toast.run_last` ("Run last toast action") | `⇧⌘O` | `Ctrl+Shift+O` | `o` | global, runs the primary action of the most recent toast still shown |
| `settings.open` | `⌘,` | `Ctrl+Shift+,` | `,` | global; Settings opens over the window, `Esc` or `⌘,` closes it |

The Queue's single keys are in §3.3, the work menu's in §2.5.

### 7.1 Sheets, dialogs, toasts

- Every sheet and dialog: `Tab` / `⇧Tab` move, `Space` toggles the focused checkbox or switch, `⌘↵` submits, `Esc` cancels. Focus starts on the main input.
- Fix sheet: `j` / `k` move through feedback items (when focus is not in the prompt), `Space` toggles one.
- Toasts are not focusable; their primary action runs with `⇧⌘O` (or palette "Run last toast action"). The key is printed on the toast's button.
- Review detail: `a` Approve, `c` Comment, `⇧C` Request changes, `v` View changes, `o` Open on host, `s` Review locally (`c` comments, as in every list).

---

## 11. Decisions

- **One next action per work item, same key everywhere** (`Enter` in the Queue, primary button, prefix `.` `Enter`). This is the main keystroke saving and the main learning saving.
- **"To review" and "Claude replied" are work-item flags owned by the backend, not a UI seen-state.** They must survive restarts and glances, and only real Stop hooks set them. "Claude replied" exists because a turn ending in a question is the most common way a parallel slot dies silently.
- **Local work beats remote verdicts.** `review_due` ranks above Changes requested, and Changes requested needs the local HEAD to be the PR head. Otherwise a fixed-but-unpushed item asks for the same fix again.
- **"Needs you" means `status = NeedsInput`, never `WaitingUser`.** An idle, finished Claude is safe to paste into and is not an interrupt.
- **A work menu on prefix `.` instead of more global chords.** Global chords are scarce (SPEC §4 reserves most of the keyboard for terminals); one chord plus letters reaches every work action from inside Claude or nvim, including Continue/Abort during a rebase.
- **Feedback goes through a file plus a short prompt**, not a giant paste. `feedback.md` lives in the item's private Claude run dir next to `ticket.md`, never in the worktree: the tree stays clean for rebase, Ship and Finish, and review comments cannot be committed into the PR. Review comments are untrusted text: Louis sees them in the sheet before they reach Claude, and Claude's permission mode still applies.
- **Kelta never types into Claude while it is working or asking for permission, and never without hook status.** A pasted prompt could answer a permission dialog.
- **Ship and push wait for Claude's turn to end; Claude's own ship does not count as review.** `work_create_pr` has an `origin`; only a UI Ship clears `review_due`.
- **Scratch items get `wip/{slug}` branches and keep them forever.** Renaming a branch with an open PR breaks the PR; linking a ticket later updates the tracker, not git.
- **Reviewing on GitHub means a draft PR, so drafts are always polled.** A compare URL before pushing is not possible, and after pushing a draft PR is what Louis would open anyway. No `compare_url` in the CodeHost trait.
- **`editor.review_args` is the single diff setting** for both own work and others' PRs; own work diffs merge base to working tree so uncommitted work is visible; empty falls back to `git diff` in a shell.
- **Force push only over my own commits.** Diverged means "the remote tip is inside my pre-rebase work"; anything else is someone else's commits and gets Rebase onto the remote branch instead. Lease plus `--force-if-includes`, never bulk, never automatic.
- **The ticket moves on merge automatically only when unambiguous**, the worktree is removed only on confirmation. Matches "automatic when reversible" without guessing between Done and Won't Do.
- **Merge detection does not depend on Kelta running at merge time.** Startup and Queue open check every open work-item PR missing from the list.
- **Changes requested on an old head does not count.** Otherwise every fixed PR would sit in Fix until the reviewer returns.
- **Own PRs adopted by branch, not `kelta/pr-N`; PRs are joined to items by branch too.** A local branch that is not the PR's head cannot update the PR, and a PR Claude opened by itself is still that item's PR.
- **Line comments go through a pending review on the host, written by Claude over MCP.** Kelta gets the decision keys, the host keeps the threads.
