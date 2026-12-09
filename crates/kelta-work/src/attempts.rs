//! Attempts (#672): one task tried 2 or 3 ways, each attempt its own work item (worktree, branch, port
//! block and Claude), linked by `WorkItem.attempt`. Keeping one is staged: `keep_attempt` hides the others,
//! `undo_keep` restores them, `commit_keep` (the UI's undo window ended) archives and removes them.
//! No timer here: the window lives in the UI toast.

use std::path::{Path, PathBuf};

use kelta_proto::error::KeltaError;
use kelta_proto::ids::WorkItemId;
use kelta_proto::model::{Attempt, FinishOpts, StartWorkPlan, WorkItem, WorkSource, WorkState};

use crate::{WorkService, git, plan};

/// Days an archived attempt's branch stays reachable.
const ARCHIVE_DAYS: u64 = 7;

impl WorkService {
    /// `work_attempts_start`: 2 or 3 attempts of a New work task, from the same base.
    pub async fn start_attempts(&self, plan: StartWorkPlan, n: u8) -> Result<Vec<WorkItem>, KeltaError> {
        // Scratch tasks only: finishing a dropped ticket attempt would move the ticket to Done.
        if !(2..=3).contains(&n) || !matches!(plan.source, WorkSource::Branch { task: Some(_), .. }) {
            return Err(KeltaError::invalid("attempts: 2 or 3, for a New work task"));
        }
        self.ensure_listener();
        let guard = self.start_lock.lock().await;
        let items = self.store.list_items(Some(&plan.project_id)).await?;
        let source =
            WorkSource::Branch { name: plan.branch.clone(), task: None, repo: Some(plan.repo_id.clone()) };
        if plan::existing_for(&items, &source).is_some() {
            return Err(KeltaError::conflict(format!(
                "Branch {} has a work item. Edit the branch name or the task's first line.",
                plan.branch
            )));
        }
        let mut ids: Vec<WorkItemId> = Vec::new();
        for k in 1..=n {
            let mut p = plan.clone();
            if k > 1 {
                p.branch = format!("{}-{k}", plan.branch);
                p.worktree_path = PathBuf::from(format!("{}-{k}", plan.worktree_path.to_string_lossy()));
            }
            ids.push(self.create_item(p).await?);
        }
        for (k, id) in (1u8..).zip(&ids) {
            let group = ids[0].clone();
            self.update(id, |w| {
                w.attempt = Some(Attempt { group, n: k, of: n, dropped: false });
                true
            })
            .await?;
        }
        drop(guard);
        let mut out = Vec::new();
        for id in &ids {
            let lock = self.item_lock(id);
            let _l = lock.lock().await;
            out.push(self.run_saga_locked(id).await?);
        }
        Ok(out)
    }

    /// `work_attempts`: the attempts of one task, by number.
    pub async fn attempts(&self, group: &WorkItemId) -> Result<Vec<WorkItem>, KeltaError> {
        let mut v: Vec<WorkItem> = self
            .store
            .list_items(None)
            .await?
            .into_iter()
            .filter(|w| w.attempt.as_ref().is_some_and(|a| a.group == *group))
            .collect();
        v.sort_by_key(|w| w.attempt.as_ref().map_or(0, |a| a.n));
        Ok(v)
    }

    /// `work_attempt_keep`: the other attempts are hidden; their worktrees stay until `commit_keep`.
    pub async fn keep_attempt(&self, id: &WorkItemId) -> Result<Vec<WorkItem>, KeltaError> {
        let a = self
            .load(id)
            .await?
            .attempt
            .filter(|a| !a.dropped)
            .ok_or_else(|| KeltaError::invalid(format!("work item {id} is not a live attempt")))?;
        for w in self.attempts(&a.group).await? {
            if w.id != *id && w.state != WorkState::Finished {
                self.set_dropped(&w.id, true).await?;
            }
        }
        self.attempts(&a.group).await
    }

    /// `work_attempts_undo`: the dropped attempts are live again.
    pub async fn undo_keep(&self, group: &WorkItemId) -> Result<Vec<WorkItem>, KeltaError> {
        for w in self.attempts(group).await? {
            if w.state != WorkState::Finished && w.attempt.as_ref().is_some_and(|a| a.dropped) {
                self.set_dropped(&w.id, false).await?;
            }
        }
        self.attempts(group).await
    }

    async fn set_dropped(&self, id: &WorkItemId, dropped: bool) -> Result<(), KeltaError> {
        self.update(id, |w| {
            if let Some(a) = &mut w.attempt {
                a.dropped = dropped;
            }
            true
        })
        .await
        .map(|_| ())
    }

    /// `work_attempts_commit`: the undo window ended. The dropped attempts are archived and finished (worktree
    /// removed, branch deleted); the kept item becomes a plain one and is returned.
    pub async fn commit_keep(&self, group: &WorkItemId) -> Result<WorkItem, KeltaError> {
        let all = self.attempts(group).await?;
        let is_dropped = |w: &WorkItem| w.attempt.as_ref().is_some_and(|a| a.dropped);
        let dropped: Vec<&WorkItem> =
            all.iter().filter(|w| is_dropped(w) && w.state != WorkState::Finished).collect();
        let kept = all
            .iter()
            .find(|w| !is_dropped(w) && w.state != WorkState::Finished)
            .filter(|_| !dropped.is_empty())
            .ok_or_else(|| KeltaError::conflict(format!("no attempt kept in {group}")))?;
        let repo = self.env(&kept.project_id, &kept.repo_id)?.repo.path;
        let now =
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
        prune_archive(&repo, now).await;
        for w in dropped {
            archive(&repo, w, now + ARCHIVE_DAYS * 86_400).await?;
            let opts =
                FinishOpts { remove_worktree: true, delete_branch: true, force: true, transition_to: None };
            self.finish_impl(&w.id, opts).await?;
        }
        self.update(&kept.id, |w| w.attempt.take().is_some()).await
    }
}

/// A dropped attempt's work stays reachable: its uncommitted edits as one commit, its branch as `refs/kelta/archive/<until>/<branch>`.
async fn archive(repo: &Path, w: &WorkItem, until: u64) -> Result<(), KeltaError> {
    if w.worktree.is_dir() && !git::dirty_files(&w.worktree).await?.is_empty() {
        git::run_ok(&w.worktree, &["add", "-A"], git::LOCAL_TIMEOUT).await?;
        let msg = format!("Attempt {}, not kept", w.attempt.as_ref().map_or(0, |a| a.n));
        let args = ["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", &msg];
        git::run_ok(&w.worktree, &args, git::LOCAL_TIMEOUT).await?;
    }
    let to = format!("refs/kelta/archive/{until}/{}", w.branch);
    let from = format!("refs/heads/{}", w.branch);
    git::run_ok(repo, &["update-ref", &to, &from], git::LOCAL_TIMEOUT).await.map(|_| ())
}

/// Archive refs past their date go on the next keep: nothing polls (#672).
// shortcut: expired archive refs are pruned only on the next keep in that repo, not at startup; add a startup_impl pass if they pile up.
async fn prune_archive(repo: &Path, now: u64) {
    let args = ["for-each-ref", "--format=%(refname)", "refs/kelta/archive/"];
    let Ok(out) = git::run_ok(repo, &args, git::LOCAL_TIMEOUT).await else { return };
    for r in out.stdout.lines() {
        let until = r
            .strip_prefix("refs/kelta/archive/")
            .and_then(|s| s.split('/').next())
            .and_then(|s| s.parse::<u64>().ok());
        if until.is_some_and(|u| u < now) {
            let _ = git::run_ok(repo, &["update-ref", "-d", r], git::LOCAL_TIMEOUT).await;
        }
    }
}
