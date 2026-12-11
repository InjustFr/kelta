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

#[tauri::command(rename_all = "snake_case")]
pub async fn work_retry_step(core: State<'_, Arc<Core>>, id: WorkItemId, step: String) -> Res<WorkItem> {
    core.work().retry_step(&id, &step).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_create_pr(core: State<'_, Arc<Core>>, id: WorkItemId, draft: PrDraft) -> Res<WorkItem> {
    core.work().create_pr(&id, draft, ShipOrigin::Ui).await?;
    core.work().mark_reviewed(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_pr_draft(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<PrDraft> {
    core.work().pr_draft(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_finish_merged(core: State<'_, Arc<Core>>, ids: Vec<WorkItemId>) -> Res<FinishMergedReport> {
    core.work().finish_merged(&ids).await
}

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

#[tauri::command(rename_all = "snake_case")]
pub async fn work_status_all(core: State<'_, Arc<Core>>) -> Res<BTreeMap<WorkItemId, GitStatus>> {
    core.work().status_all().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_diff(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    delta: Option<bool>,
    from: Option<String>,
    path: Option<String>,
) -> Res<SessionInfo> {
    core.work().diff(&id, delta.unwrap_or(false), from.as_deref(), path.as_deref()).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_diff_text(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<Vec<FileDiff>> {
    core.work().diff_text(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_delta_files(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<Vec<DeltaFile>> {
    core.work().delta_files(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_mark_reviewed(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().mark_reviewed(&id).await
}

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

#[tauri::command(rename_all = "snake_case")]
pub async fn work_set_note(
    core: State<'_, Arc<Core>>,
    id: WorkItemId,
    note: Option<String>,
) -> Res<WorkItem> {
    core.work().set_note(&id, note).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_notes(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<ReviewNotes> {
    core.work().notes(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_note_resolve(core: State<'_, Arc<Core>>, id: WorkItemId, note: i64) -> Res<ReviewNotes> {
    core.work().note_resolve(&id, note).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_notes_send(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<ReviewNotes> {
    core.work().notes_send(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_left(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().left(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_since(core: State<'_, Arc<Core>>) -> Res<SinceYouLooked> {
    core.work_since().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_since_mark(core: State<'_, Arc<Core>>, seq: i64) -> Res<()> {
    core.work_since_mark(seq).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_seen(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().seen(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_start_now(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().start_now(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_start_claude(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().start_claude(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_queue_front(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work().queue_front(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn work_park(core: State<'_, Arc<Core>>, id: WorkItemId) -> Res<WorkItem> {
    core.work_park(&id, false).await
}
