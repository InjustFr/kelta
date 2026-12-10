//! `tracker` commands — tickets (owner: L3, ARCHITECTURE §6).

use std::sync::Arc;

use kelta_core::Core;
use kelta_proto::prelude::*;
use serde_json::Value;
use tauri::State;

use super::Res;

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_list(
    core: State<'_, Arc<Core>>,
    scope: Scope,
    source_id: Option<String>,
    view_id: Option<String>,
    cursor: Option<Cursor>,
    refresh: bool,
    who: Option<Who>,
) -> Res<TicketPage> {
    core.tracker_list(scope, source_id, view_id, who, cursor, refresh).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_get(core: State<'_, Arc<Core>>, ticket: TicketRef) -> Res<TicketDetail> {
    core.tracker_get(&ticket).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_columns(core: State<'_, Arc<Core>>, source_id: String) -> Res<Vec<Column>> {
    core.tracker_columns(&source_id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_fields(core: State<'_, Arc<Core>>, source_id: String) -> Res<Vec<SourceField>> {
    core.tracker_fields(&source_id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_transitions(core: State<'_, Arc<Core>>, ticket: TicketRef) -> Res<Vec<Transition>> {
    core.tracker_transitions(&ticket).await
}

/// `NeedsFields` errors carry `detail.fields`.
#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_transition(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    transition_id: String,
    fields: Option<Value>,
) -> Res<Ticket> {
    core.tracker_transition(&ticket, &transition_id, fields, None).await
}

/// Column → transition; ambiguous → `Conflict` with `detail.candidates`. `source_id` picks the
/// columns (default: the board of the project bound to the ticket's account).
#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_move(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    column_id: String,
    source_id: Option<String>,
) -> Res<Ticket> {
    core.tracker_move(&ticket, &column_id, source_id.as_deref()).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_comment(core: State<'_, Arc<Core>>, ticket: TicketRef, markdown: String) -> Res<()> {
    core.tracker_comment(&ticket, &markdown, None).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_append_body(core: State<'_, Arc<Core>>, ticket: TicketRef, markdown: String) -> Res<()> {
    core.tracker_append_body(&ticket, &markdown).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_create(
    core: State<'_, Arc<Core>>,
    project_id: ProjectId,
    title: String,
    body_md: String,
) -> Res<Ticket> {
    core.tracker_create(&project_id, &title, &body_md).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_assign(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    assignee: Assignee,
) -> Res<Ticket> {
    core.tracker_assign(&ticket, assignee).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_assignable_users(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    query: String,
) -> Res<Vec<User>> {
    core.tracker_assignable_users(&ticket, &query).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_priorities(core: State<'_, Arc<Core>>, ticket: TicketRef) -> Res<Vec<String>> {
    core.tracker_priorities(&ticket).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_set_priority(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    priority: String,
) -> Res<Ticket> {
    core.tracker_set_priority(&ticket, &priority).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_set_blocked(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    blocked: bool,
) -> Res<Ticket> {
    core.tracker_set_blocked(&ticket, blocked).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_refine(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    project_id: Option<ProjectId>,
) -> Res<String> {
    core.tracker_refine(&ticket, project_id.as_ref()).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn workflows_list(core: State<'_, Arc<Core>>, ticket: TicketRef) -> Res<Vec<WorkflowInfo>> {
    core.workflows_list(&ticket).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn workflows_in(core: State<'_, Arc<Core>>, project_id: ProjectId) -> Res<Vec<WorkflowInfo>> {
    Ok(core.workflows_in(&project_id))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn workflow_run(
    core: State<'_, Arc<Core>>,
    ticket: TicketRef,
    workflow: String,
    project_id: Option<ProjectId>,
) -> Res<WorkflowStart> {
    core.workflow_run_in(project_id.as_ref(), ticket, &workflow).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn workflow_run_on(
    core: State<'_, Arc<Core>>,
    project_id: ProjectId,
    workflow: String,
    review: Option<ReviewRef>,
) -> Res<WorkflowStart> {
    core.workflow_run_on(project_id, &workflow, review).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_search(core: State<'_, Arc<Core>>, scope: Scope, text: String) -> Res<Vec<TicketItem>> {
    core.tracker_search(scope, &text).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn tracker_sources(
    core: State<'_, Arc<Core>>,
    account_id: AccountId,
    query: String,
) -> Res<Vec<SourceHit>> {
    core.tracker_sources(&account_id, &query).await
}

/// My Next up list, snoozes and seen tickets (#145): Kelta-local, never a tracker call.
#[tauri::command(rename_all = "snake_case")]
pub async fn next_up_list(core: State<'_, Arc<Core>>) -> Res<NextUp> {
    core.next_up_list().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn next_up_put(core: State<'_, Arc<Core>>, item: NextUpItem) -> Res<()> {
    core.next_up_put(item).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn next_up_remove(core: State<'_, Arc<Core>>, ticket: TicketRef) -> Res<()> {
    core.next_up_remove(ticket).await
}

/// Clears the tickets' `New` badge.
#[tauri::command(rename_all = "snake_case")]
pub async fn ticket_seen(core: State<'_, Arc<Core>>, tickets: Vec<TicketRef>) -> Res<()> {
    core.ticket_seen(tickets).await
}

/// My local tags on tickets and pull requests (#349); never sent to a tracker or code host.
#[tauri::command(rename_all = "snake_case")]
pub async fn tags_get(core: State<'_, Arc<Core>>) -> Res<LocalTags> {
    core.tags_get().await
}

/// Replaces the whole set; returns it as stored (trimmed names, unknown tags dropped).
#[tauri::command(rename_all = "snake_case")]
pub async fn tags_set(core: State<'_, Arc<Core>>, tags: LocalTags) -> Res<LocalTags> {
    core.tags_set(tags).await
}
