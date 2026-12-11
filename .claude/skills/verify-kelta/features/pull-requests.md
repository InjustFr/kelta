# Pull requests (tracker views)

The pull requests the user must review or has opened, grouped by who is waiting on whom, with a detail pane and a local review in a worktree. Exists only with tracker views on.

## Sub-features

- `pr-toolbar` tag chips, repository filter (**All repos**), **Updated just now**; filter field (`/`).
- `pr-sections` **Asked of you**, **Team, needs a reviewer**, **Team drafts**, **Yours, as reviewers see them**, each with a count and a gear to set which PRs show.
- `pr-row` a row: number, title, state icon, checks ("Checks failed", "Checks running"), reviews ("1 approval, 1 comment, nobody requested"), author, "Updated since your review", stack ("base of a stack of 2", "merges into #320"), size bar split by area (Code, Tests, Config and deploy, Other) with "251 lines, 4 files", next step (**Open review**, **Fix with Claude**, **Nudge bob**), age, **More actions**.
- `pr-detail` the detail: repo and number, title, author, age, CI state, branch, ticket badge, **Review locally**, **Approve**, **Comment**, **Request changes**, **View changes**, **Open in browser**, **Fix with Claude**, more actions; **Review status** (reviewers, "awaiting you"), **Before merging, from the description**, size bar, Description, files, checks.
- `pr-changed` **PR changed, refresh** banner.
- `pr-text-dialogs` comment and request-changes dialogs.
- `pr-ready` **Mark #{n} ready for review?** for your drafts (D); **Nudge reviewers** (N).
- `pr-merge` **Merge when ready...** (Shift+M).
- `pr-waiting` "Waiting on Anna · 26h" wording on people.

## How to get to it (user POV)

- Meta+Shift+R, palette `Open pull requests` or `!` in the palette.
- Keys: J K, Enter open review, S review locally, V view changes, `/`, C comment, Space show or hide detail, Shift+Enter own pane, N nudge, D ready or draft, T tags, W workflow, O browser, Shift+M merge when ready, Meta+R refresh.
- From a ticket's linked PR, a work item's **Open review**, a Queue row.

## Driving it with verify

Preconditions: `verify up`; tracker views on. Tour part `reviews`.

- **Open.** Meta+Shift+R: `reviews-pane`, `reviews-asof`, `review-detail`, `review-brief`, `review-status`, `before-merging`, `head-sha`, `review-locally-hint`.
- **Comment.** Press C with the pane focused: a dialog titled with Comment.
- **Others.** `pr-changed` appears after a `reviews.changed` event with new data (`__keltaMock.emit({type: 'reviews.changed', ...})`); `reviews-no-team` when there is no team section.

## Gotchas

- **Approve**, **Request changes** and **Merge when ready** act on the real code host in the app; the mock only records `review_*` commands.
- The Team sections need team settings; the gear opens Settings > Reviews.
- Review locally creates a worktree and a Claude plan-mode session in the real app: not proven by the mock.
- Draft-ready and nudge dialogs were not driven.
