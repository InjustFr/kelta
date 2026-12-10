//! `work` commands — work items (start work saga, PRs, finish) (owner: L6, ARCHITECTURE §6).
//!
//! Thin delegation to `kelta_work::WorkService` (through `Core::work()`).

use std::collections::BTreeMap;
use std::sync::Arc;

use kelta_core::Core;
use kelta_proto::prelude::*;
use tauri::State;

use super::Res;

#[tauri::command(rename_all = "snake_case")]
pub async fn work_plan(
    core: State<'_, Arc<Core>>,
    project_id: Option<ProjectId>,
    source: WorkSource,
    source_id: Option<String>,
    another: Option<bool>,
) -> Res<StartWorkPlan> {
    core.work_plan(project_id, source, source_id, another.unwrap_or(false)).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_start(core: State<'_, Arc<Core>>, plan: StartWorkPlan) -> Res<WorkItem> {
    core.work_start(plan).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_list(core: State<'_, Arc<Core>>, project_id: Option<ProjectId>) -> Res<Vec<WorkItem>> {
    core.work().list(project_id.as_ref()).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_resume(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().resume(&id).await
}

/// `step` is a saga step id; `skip:<step>` marks it skipped and continues the saga.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_retry_step(core: State<'_, Arc<Core>>, id: WorkItemId, step: String) -> Res<WorkItem> {
    core.work().retry_step(&id, &step).await
}

/// Ship from the UI (`origin: ui`, counts as review, FLOW §2.3; the MCP `create_pr` tool is the `mcp` caller).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_create_pr(core: State<'_, Arc<Core>>, id: WorkItemId, draft: PrDraft) -> Res<WorkItem> {
    core.work().create_pr(&id, draft, ShipOrigin::Ui).await?;
    core.work().mark_reviewed(&id).await
}

/// Title, body and draft flag Ship would use (prefills the Ship dialog).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_pr_draft(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<PrDraft> {
    core.work().pr_draft(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_finish_merged(core: State<'_, Arc<Core>>, ids: Vec<WorkItemId>) -> Res<FinishMergedReport> {
    core.work().finish_merged(&ids).await
}

/// Missed merges / closes of work-item PRs (Now open; also run on startup).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_check_prs(core: State<'_, Arc<Core>>) -> Res<()> {
    core.check_work_prs().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_finish(core: State<'_, Arc<Core>>, id: WorkItemId, opts: FinishOpts) -> Res<WorkItem> {
    core.work().finish(&id, opts).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_status(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<GitStatus> {
    core.work().status(&id).await
}

/// Prompt (and brief files) into the item's previous Claude conversation (FLOW §4.2).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_send(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    prompt: String,
    files: Vec<SendFile>,
    threads: Option<Vec<String>>,
    feedback_at: Option<String>,
) -> Res<WorkItem> {
    core.work().send(&id, &prompt, files, threads, feedback_at).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_feedback(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<Feedback> {
    core.work().feedback(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_rerequest_review(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<Vec<String>> {
    core.work().rerequest_review(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_resolve_sent_threads(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().resolve_sent_threads(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_rebase(core: State<'_, Arc<Core>>, id: WorkItemId, op: RebaseOp) -> Res<WorkItem> {
    core.work().rebase(&id, op).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_push(core: State<'_, Arc<Core>>, id: WorkItemId, force: bool) -> Res<WorkItem> {
    core.work().push(&id, force).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_link(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    ticket: TicketRef,
    apply_side_effects: bool,
) -> Res<WorkItem> {
    core.work().link(&id, ticket, apply_side_effects).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_create_ticket(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    view_id: String,
    title: String,
    body_md: String,
    apply_side_effects: bool,
) -> Res<WorkItem> {
    core.work().create_ticket(&id, &view_id, &title, &body_md, apply_side_effects).await
}

/// Every unfinished item, keyed by id (one fetch per repo, 5 min floor).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_status_all(core: State<'_, Arc<Core>>) -> Res<BTreeMap<WorkItemId, GitStatus>> {
    core.work().status_all().await
}

/// The review diff session (the UI places it zoomed in the work tab). `delta`: only what changed
/// since the last review; `from`: a review item's reviewed PR head; `path`: at that file; `against`:
/// another item's working tree to this one's.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_diff(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    delta: Option<bool>,
    from: Option<String>,
    path: Option<String>,
    against: Option<WorkItemId>,
) -> Res<SessionInfo> {
    core.work().diff(&id, delta.unwrap_or(false), from.as_deref(), path.as_deref(), against.as_ref()).await
}

/// Per-file diff text of `<base>...HEAD` in the item's worktree (the session page's review, #669);
/// `against`: from that item's working tree to this one's (Compare's D).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_diff_text(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    against: Option<WorkItemId>,
) -> Res<Vec<FileDiff>> {
    core.work().diff_text(&id, against.as_ref()).await
}

/// The files of the delta since the last review (`reviewed..last`), for the Story panel's Changes.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_delta_files(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<Vec<DeltaFile>> {
    core.work().delta_files(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_mark_reviewed(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().mark_reviewed(&id).await
}

/// Merge when ready: the host's native auto-merge, then Finish once the merge is seen (#143).
/// `deploy`: then deploy to production (`WorkItem.deploy_after_merge`).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_arm_merge(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    method: MergeMethod,
    deploy: Option<bool>,
) -> Res<WorkItem> {
    core.work().arm_merge(&id, method, deploy.unwrap_or(false)).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_disarm_merge(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().disarm_merge(&id).await
}

/// Louis's `next:` note on the item (null or blank clears it).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_set_note(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    note: Option<String>,
) -> Res<WorkItem> {
    core.work().set_note(&id, note).await
}

/// Review notes of the item (#133), with `+N/−M since feedback`.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_notes(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<ReviewNotes> {
    core.work().notes(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_note_resolve(core: State<'_, Arc<Core>>, id: WorkItemId, note: i64) -> Res<ReviewNotes> {
    core.work().note_resolve(&id, note).await
}

/// The open notes in one message to the item's Claude (held while it works).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_notes_send(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<ReviewNotes> {
    core.work().notes_send(&id).await
}

/// Louis left the item's tab (the return strip's clock).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_left(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().left(&id).await
}

/// "Since you looked": the outcomes after the cursor (#666).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_since(core: State<'_, Arc<Core>>) -> Res<SinceYouLooked> {
    core.work_since().await
}

/// Leaving Home moves the cursor (never back).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_since_mark(core: State<'_, Arc<Core>>, seq: i64) -> Res<()> {
    core.work_since_mark(seq).await
}

/// The item's tab is shown in the focused window: Claude's reply is read (#489).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_seen(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().seen(&id).await
}

/// Start a queued item now, over `claude.max_live` (#141).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_start_now(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().start_now(&id).await
}

/// A Claude for an item that has none alive (closed, lost, or a template without one).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_start_claude(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().start_claude(&id).await
}

/// Start 2 or 3 attempts of a New work task (#672): one item, worktree, branch and Claude each.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_attempts_start(
    core: State<'_, Arc<Core>>,
    plan: StartWorkPlan,
    n: u8,
) -> Res<Vec<WorkItem>> {
    core.work().start_attempts(plan, n).await
}

/// The attempts of one task, by number.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_attempts(core: State<'_, Arc<Core>>, group: WorkItemId) -> Res<Vec<WorkItem>> {
    core.work().attempts(&group).await
}

/// The other attempts are hidden; their worktrees stay until `work_attempts_commit` (the undo toast's end).
#[tauri::command(rename_all = "snake_case")]
pub async fn work_attempt_keep(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<Vec<WorkItem>> {
    core.work().keep_attempt(&id).await
}

/// Undo a keep inside the window: the hidden attempts are live again.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_attempts_undo(core: State<'_, Arc<Core>>, group: WorkItemId) -> Res<Vec<WorkItem>> {
    core.work().undo_keep(&group).await
}

/// The window ended: archive and remove the hidden attempts; the kept item becomes a plain one.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_attempts_commit(core: State<'_, Arc<Core>>, group: WorkItemId) -> Res<WorkItem> {
    core.work().commit_keep(&group).await
}

/// The queued item starts next.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_queue_front(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().queue_front(&id).await
}

/// Park (#142): stop the item's Claude (and nvim without unsaved buffers); showing it resumes them.
#[tauri::command(rename_all = "snake_case")]
pub async fn work_park(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work_park(&id, false).await
}
