use std::sync::Arc;

use kelta_core::Core;
use kelta_proto::prelude::*;
use tauri::State;

use super::Res;

#[tauri::command(rename_all = "snake_case")]
pub async fn review_list(
    core: State<'_, Arc<Core>>,
    scope: Scope,
    kind: ReviewKind,
    refresh: bool,
) -> Res<ReviewPage> {
    core.review_page(scope, kind, refresh).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn review_get(core: State<'_, Arc<Core>>, review: ReviewRef) -> Res<ReviewDetail> {
    core.review_get(&review).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn review_approve(core: State<'_, Arc<Core>>, review: ReviewRef, head_sha: String) -> Res<()> {
    core.review_approve(&review, &head_sha).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn review_comment(core: State<'_, Arc<Core>>, review: ReviewRef, body: String) -> Res<()> {
    core.review_comment(&review, &body).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn review_request_changes(core: State<'_, Arc<Core>>, review: ReviewRef, body: String) -> Res<()> {
    core.review_request_changes(&review, &body).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn review_set_draft(core: State<'_, Arc<Core>>, review: ReviewRef, draft: bool) -> Res<()> {
    core.review_set_draft(&review, draft).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn review_nudge(
    core: State<'_, Arc<Core>>,
    review: ReviewRef,
    who: Vec<String>,
    comment: Option<String>,
) -> Res<()> {
    core.review_nudge(&review, &who, comment.as_deref()).await
}
