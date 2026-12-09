//! Work item outcomes (#666): PR opened, CI, merged, released, failed, finished, stopped, recorded
//! whatever `app.tracker_views` says, and read back after the "Since you looked" cursor.
//!
//! Nothing here runs on a timer: `Store::put_item` diffs each write ([`outcomes_of`]), the feeds record
//! CI and merges where they already publish `pr.ci_changed` / `pr.merged`, and Released is checked in
//! `check_work_prs` (startup, Now open).

use kelta_proto::error::KeltaError;
use kelta_proto::events::{BusEvent, bus};
use kelta_proto::ids::WorkItemId;
use kelta_proto::model::{
    ClaudeRun, RunClaim, RunState, SinceYouLooked, WorkItem, WorkKind, WorkState, WorkStatus,
};

use crate::Core;
use crate::store::q;

/// Events returned by one `work_since`.
const SINCE_LIMIT: u32 = 200;

/// The outcomes a write of `new` over `old` records.
pub(crate) fn outcomes_of(old: Option<&WorkItem>, new: &WorkItem) -> Vec<WorkStatus> {
    // A dropped attempt (#672) ends with no outcome of its own: keeping another attempt is the task's outcome.
    if new.attempt.as_ref().is_some_and(|a| a.dropped) {
        return Vec::new();
    }
    let mut out = Vec::new();
    if let Some(url) = &new.pr_url
        && old.and_then(|o| o.pr_url.as_ref()) != Some(url)
        && let Some(pr) = crate::feeds::pr_number(url)
    {
        out.push(WorkStatus::ReviewReady { pr, url: url.clone(), ci: None, check: None });
    }
    let old_state = old.map(|o| &o.state);
    if let WorkState::Failed { step, message } = &new.state
        && old_state != Some(&new.state)
    {
        out.push(WorkStatus::Failed { phase: step.clone(), reason: message.clone() });
    }
    if new.state == WorkState::Finished
        && !matches!(old_state, Some(WorkState::Finished | WorkState::Merged { .. }))
    {
        out.push(if new.pr_url.is_none() { WorkStatus::FinishedNoChanges } else { WorkStatus::Stopped });
    }
    if let Some(r) = new.run.as_ref().filter(|r| r.state == RunState::Failed)
        && old.and_then(|o| o.run.as_ref()).map(|r| r.state) != Some(RunState::Failed)
    {
        out.push(WorkStatus::Failed {
            phase: r.phase.clone().unwrap_or_default(),
            reason: r.note.clone().unwrap_or_default(),
        });
    }
    out
}

impl Core {
    /// "Since you looked": the outcomes after the stored cursor, oldest first.
    pub async fn work_since(&self) -> Result<SinceYouLooked, KeltaError> {
        self.store
            .call(|c| {
                let cursor = q::since_cursor(c)?;
                Ok(SinceYouLooked { cursor, events: q::work_events_after(c, cursor, SINCE_LIMIT)? })
            })
            .await
    }

    /// Leaving Home moves the cursor to `seq` (never back).
    pub async fn work_since_mark(&self, seq: i64) -> Result<(), KeltaError> {
        self.store.call(move |c| q::since_mark(c, seq)).await
    }

    /// Released: the first local tag containing the merge sha of each merged item not yet released.
    pub(crate) async fn check_releases(&self) {
        let rows = self.store.call(|c| q::work_unreleased(c)).await.unwrap_or_default();
        for (id, project, repo_id, sha) in rows {
            let Some(path) = self
                .project_info(&project)
                .and_then(|p| p.repos.into_iter().find(|r| r.id == repo_id))
                .map(|r| r.path)
            else {
                continue;
            };
            match kelta_work::git::first_tag_containing(&path, &sha).await {
                Ok(Some(tag)) => self.store.exec("work released event", move |c| {
                    q::work_event_add(c, &id, &project, &WorkStatus::Released { tag })
                }),
                Ok(None) => {}
                Err(e) => tracing::debug!(error = %e.message, "release lookup failed"),
            }
        }
    }

    /// A workflow run Kelta saw becomes the work item `run-<run_id>` (#666), unless a ticket claim
    /// already holds that run. Its end records Finished, Stopped or Failed.
    pub(crate) fn run_work(&self, run: &ClaudeRun) {
        let Some(info) = self.sessions.lock().get(&run.session_id).map(|e| e.info.clone()) else { return };
        let Some(repo) = self
            .project_info(&info.project_id)
            .and_then(|p| kelta_work::plan::repo_at(&p, &info.cwd).cloned())
        else {
            return;
        };
        let run = run.clone();
        let weak = self.me.clone();
        self.rt.spawn(async move {
            let Some(core) = weak.upgrade() else { return };
            let id = WorkItemId::new(format!("run-{}", run.run_id));
            let (state, run_state, outcome) = match run.status.as_str() {
                crate::claude_runs::RUNNING => (WorkState::Active, RunState::Running, None),
                "completed" => (WorkState::Finished, RunState::Done, Some(WorkStatus::FinishedNoChanges)),
                "killed" => (WorkState::Finished, RunState::Done, Some(WorkStatus::Stopped)),
                _ => {
                    let phase = run.phases.last().map(|p| p.title.clone()).unwrap_or_default();
                    let reason = run.error.clone().unwrap_or_else(|| "Run failed".into());
                    (
                        WorkState::Failed { step: phase.clone(), message: reason.clone() },
                        RunState::Failed,
                        Some(WorkStatus::Failed { phase, reason }),
                    )
                }
            };
            let claim = RunClaim {
                name: run.name.clone(),
                run_id: Some(run.run_id.clone()),
                session_id: Some(run.session_id.clone()),
                phase: run.phases.last().map(|p| p.title.clone()),
                state: run_state,
                note: run.error.clone(),
                sha: None,
            };
            let item = core
                .store
                .call(move |c| {
                    // A ticket claim holding this run, or an unfinished item of this session, is its work item
                    // (Kelta's own runs claim as `<workflow>-<sid>`, never as Claude's `wf_...`). Earlier
                    // `run-` items of the session are other runs.
                    let claimed = q::work_list(c, None)?.iter().any(|w| {
                        let of_session = w.run.as_ref().and_then(|r| r.session_id.as_ref());
                        w.id != id
                            && (w.run.as_ref().and_then(|r| r.run_id.as_deref()) == Some(&run.run_id)
                                || (w.state != WorkState::Finished
                                    && !w.id.as_str().starts_with("run-")
                                    && (of_session == Some(&run.session_id)
                                        || w.session_ids.contains(&run.session_id))))
                    });
                    if claimed {
                        return Ok(None);
                    }
                    let mut w = q::work_get(c, &id)?.unwrap_or_else(|| WorkItem {
                        id: id.clone(),
                        project_id: info.project_id.clone(),
                        kind: WorkKind::Branch,
                        repo_id: repo.id.clone(),
                        worktree: info.cwd.clone(),
                        base: repo.base.clone(),
                        title: run.name.clone(),
                        created_at: kelta_proto::now_rfc3339(),
                        ..WorkItem::default()
                    });
                    w.state = state;
                    w.run = Some(claim);
                    q::work_put(c, &w)?;
                    if let Some(s) = outcome {
                        q::work_event_add(c, &w.id, &w.project_id, &s)?;
                    }
                    Ok(Some(w))
                })
                .await;
            if let Ok(Some(w)) = item {
                core.publish_ev(
                    BusEvent::new(bus::WORK_UPDATED, serde_json::json!({ "work": w }))
                        .with_project(w.project_id.clone())
                        .with_work_item(w.id.clone()),
                );
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kelta_proto::model::Attempt;

    fn item() -> WorkItem {
        WorkItem { state: WorkState::Active, ..WorkItem::default() }
    }

    #[test]
    fn a_new_pr_url_is_a_pr_opened_outcome_once() {
        let mut w = item();
        w.pr_url = Some("https://github.com/a/b/pull/7".into());
        let s = outcomes_of(Some(&item()), &w);
        assert_eq!(
            s,
            vec![WorkStatus::ReviewReady { pr: 7, url: w.pr_url.clone().unwrap(), ci: None, check: None }]
        );
        assert!(outcomes_of(Some(&w), &w).is_empty());
    }

    #[test]
    fn finished_without_a_pr_is_no_changes_and_with_one_is_stopped() {
        let mut w = item();
        w.state = WorkState::Finished;
        assert_eq!(outcomes_of(Some(&item()), &w), vec![WorkStatus::FinishedNoChanges]);
        w.pr_url = Some("https://github.com/a/b/pull/7".into());
        let s = outcomes_of(Some(&WorkItem { pr_url: w.pr_url.clone(), ..item() }), &w);
        assert_eq!(s, vec![WorkStatus::Stopped]);
        let merged =
            WorkItem { state: WorkState::Merged { detail: None }, pr_url: w.pr_url.clone(), ..item() };
        assert!(outcomes_of(Some(&merged), &w).is_empty());
    }

    #[test]
    fn a_dropped_attempt_records_no_outcome() {
        let mut w = item();
        w.state = WorkState::Finished;
        w.attempt = Some(Attempt { group: w.id.clone(), n: 3, of: 3, dropped: true });
        assert!(outcomes_of(Some(&item()), &w).is_empty());
    }

    #[test]
    fn a_failed_state_or_run_is_recorded_on_the_change() {
        let mut w = item();
        w.state = WorkState::Failed { step: "gate".into(), message: "2 tests".into() };
        let want = WorkStatus::Failed { phase: "gate".into(), reason: "2 tests".into() };
        assert_eq!(outcomes_of(Some(&item()), &w), vec![want]);
        assert!(outcomes_of(Some(&w), &w).is_empty());
        let mut r = item();
        r.run = Some(RunClaim { state: RunState::Failed, phase: Some("code".into()), ..RunClaim::default() });
        assert_eq!(
            outcomes_of(Some(&item()), &r),
            vec![WorkStatus::Failed { phase: "code".into(), reason: String::new() }]
        );
    }
}
