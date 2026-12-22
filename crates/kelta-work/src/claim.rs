use std::path::{Path, PathBuf};

use kelta_proto::codehost::Review;
use kelta_proto::error::KeltaError;
use kelta_proto::events::{BusEvent, bus};
use kelta_proto::ids::{ProjectId, SessionId, WorkItemId};
use kelta_proto::model::{
    FinishOpts, Lifecycle, ProjectInfo, RepoInfo, RunClaim, RunState, SessionInfo, WorkItem, WorkKind,
    WorkSource, WorkState,
};
use kelta_proto::tracker::{StatusCategory, TicketRef};

use crate::{WorkService, git, plan};

impl WorkService {
    pub async fn claim(
        &self,
        project: &ProjectId,
        ticket: TicketRef,
        worktree: Option<PathBuf>,
        branch: Option<String>,
        run: RunClaim,
    ) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        let core = self.api()?;
        let p = core.project(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let primary = p.repos.iter().find(|r| r.primary).or(p.repos.first());
        let kept = match &worktree {
            Some(_) => None,
            None => self.holder(&ticket).await?,
        };
        let path = match (worktree, &kept) {
            (Some(w), _) => w,
            (None, Some(h)) => h.worktree.clone(),
            (None, None) => {
                primary.map(|r| r.path.clone()).ok_or_else(|| KeltaError::invalid("project has no repo"))?
            }
        };
        let (repo, wt) = worktree_of(&p, &path).await?;
        let branch = branch
            .filter(|b| !b.trim().is_empty())
            .or_else(|| kept.as_ref().map(|h| h.branch.clone()))
            .or(wt.branch)
            .ok_or_else(|| {
                KeltaError::invalid(format!("{} has no branch checked out; pass `branch`", path.display()))
            })?;
        let branch = git::check_branch_name(&wt.path, &branch).await?;
        let item = WorkItem {
            id: kelta_proto::ids::WorkItemId::generate(),
            project_id: project.clone(),
            kind: WorkKind::Ticket,
            ticket: Some(ticket),
            repo_id: repo.id.clone(),
            worktree: wt.path,
            branch,
            base: kept.map_or_else(|| repo.base.clone(), |h| h.base),
            state: WorkState::Active,
            created_at: kelta_proto::now_rfc3339(),
            run: Some(RunClaim { state: RunState::Running, ..run }),
            ..WorkItem::default()
        };
        let (claimed, previous) = {
            let _s = self.start_lock.lock().await;
            let _w = self.write_lock.lock().await;
            let held = kelta_proto::api::claim_holder(&self.store.list_items(None).await?, &item);
            let mut previous = held.as_ref().and_then(|h| h.run.as_ref()).map(|r| r.state);
            if let Some(mut h) = held.filter(|h| h.run.as_ref().is_some_and(|r| self.orphaned(r))) {
                if let Some(r) = h.run.as_mut() {
                    r.state = RunState::Orphaned;
                }
                previous = Some(RunState::Orphaned);
                self.store.put_item(&h).await?;
            }
            (self.store.claim_item(&item).await?, previous)
        };
        match claimed {
            Ok(w) => {
                self.publish_updated(&w);
                self.publish_run_state(&w, previous);
                Ok(w)
            }
            Err(holder) => {
                let key = holder.ticket.as_ref().map_or("", |t| t.key.as_str());
                let session =
                    |sid: &SessionId| core.session_get(sid).map_or_else(|| sid.to_string(), |s| s.name);
                let who = match &holder.run {
                    Some(r) => format!(
                        "session {} ({})",
                        r.session_id.as_ref().map_or_else(|| "outside Kelta".to_owned(), session),
                        r.name.as_deref().unwrap_or("run")
                    ),
                    None => format!("work item {} (started in Kelta)", holder.id),
                };
                Err(KeltaError::conflict(format!("{key} is held by {who}")))
            }
        }
    }

    async fn holder(&self, ticket: &TicketRef) -> Result<Option<WorkItem>, KeltaError> {
        let probe = WorkItem { ticket: Some(ticket.clone()), ..WorkItem::default() };
        Ok(kelta_proto::api::claim_holder(&self.store.list_items(None).await?, &probe))
    }

    pub async fn held_by(
        &self,
        ticket: &TicketRef,
        sid: Option<&SessionId>,
    ) -> Result<Option<WorkItem>, KeltaError> {
        Ok(self
            .holder(ticket)
            .await?
            .filter(|h| h.claimed_by(sid) || sid.is_some_and(|s| h.session_ids.contains(s))))
    }

    pub async fn scratch_on(&self, project: &ProjectId, worktree: &Path) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        let core = self.api()?;
        let p = core.project(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let (repo, wt) = worktree_of(&p, worktree).await?;
        let branch = wt.branch.ok_or_else(|| {
            KeltaError::invalid(format!("{} has no branch checked out", worktree.display()))
        })?;
        off_base(repo, &branch, worktree)?;
        let mut item = WorkItem {
            id: WorkItemId::generate(),
            project_id: project.clone(),
            kind: WorkKind::Branch,
            repo_id: repo.id.clone(),
            worktree: wt.path,
            branch,
            base: repo.base.clone(),
            state: WorkState::Active,
            created_at: kelta_proto::now_rfc3339(),
            ..WorkItem::default()
        };
        self.save(&mut item).await?;
        Ok(item)
    }

    pub async fn task_item(
        &self,
        project: &ProjectId,
        cwd: &Path,
        task: &str,
    ) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        let core = self.api()?;
        let p = core.project(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let repo = plan::repo_at(&p, cwd)
            .ok_or_else(|| KeltaError::invalid(format!("project {project} has no repo")))?;
        let branch =
            git::worktree_at(&repo.path, cwd).await.ok().flatten().and_then(|w| w.branch).unwrap_or_default();
        let mut item = WorkItem {
            id: WorkItemId::new(format!("{TASK_ID_PREFIX}{}", WorkItemId::generate())),
            project_id: project.clone(),
            kind: WorkKind::Branch,
            repo_id: repo.id.clone(),
            worktree: cwd.to_path_buf(),
            branch,
            base: repo.base.clone(),
            title: Some(crate::plan::task_title(task)),
            state: WorkState::Active,
            created_at: kelta_proto::now_rfc3339(),
            ..WorkItem::default()
        };
        self.save(&mut item).await?;
        Ok(item)
    }

    pub async fn end_task_item(&self, sid: &SessionId) {
        let Some(w) = self.for_session(sid).await.filter(is_task_scratch) else { return };
        if let Err(e) = self
            .update_as(&w.id, true, |w| {
                w.state = WorkState::Finished;
                w.session_ids.retain(|s| s != sid);
                true
            })
            .await
        {
            tracing::warn!(work = %w.id, error = %e.message, "task item not ended");
        }
    }

    pub async fn detach_session(&self, id: &WorkItemId, sid: &SessionId) -> Result<WorkItem, KeltaError> {
        self.update_as(id, true, |w| {
            let before = w.session_ids.len();
            w.session_ids.retain(|s| s != sid);
            w.claude_uuid.take().is_some() || before != w.session_ids.len()
        })
        .await
    }

    pub async fn ensure_off_base(&self, project: &ProjectId, worktree: &Path) -> Result<(), KeltaError> {
        let core = self.api()?;
        let p = core.project(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let (repo, wt) = worktree_of(&p, worktree).await?;
        wt.branch.map_or(Ok(()), |b| off_base(repo, &b, worktree))
    }

    pub async fn adopt_run(&self, id: &WorkItemId, claude: &SessionInfo) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.lock().await;
        let mut j = self.load_journal(id);
        let old = j.claude_session.replace(claude.id.clone());
        j.run_session = Some(claude.id.clone());
        j.claude_cwd = Some(claude.cwd.clone());
        self.save_journal(id, &mut j)?;
        let uuid = claude.claude.as_ref().map(|c| c.session_uuid.clone()).filter(|u| !u.is_empty());
        self.update(id, |w| {
            w.session_ids.retain(|s| Some(s) != old.as_ref() && s != &claude.id);
            w.session_ids.push(claude.id.clone());
            w.claude_uuid.clone_from(&uuid);
            true
        })
        .await
    }

    pub async fn link_ticket_pr(
        &self,
        project: &ProjectId,
        ticket: TicketRef,
        pr: &Review,
    ) -> Result<(WorkItem, bool), KeltaError> {
        self.ensure_listener();
        let core = self.api()?;
        let p = core.project(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let guard = self.start_lock.lock().await;
        let all = self.store.list_items(None).await?;
        let source = WorkSource::Ticket { ticket: ticket.clone() };
        if let Some(o) = plan::owner_of_pr(&all, &p, pr) {
            if o.state.pr_done() && o.pr_url.as_deref().is_some_and(|u| !u.eq_ignore_ascii_case(&pr.url)) {
                let ended = o.pr_url.as_deref().unwrap_or_default();
                return Err(KeltaError::conflict(format!(
                    "work item {} on {} already ended with {ended}: start new work for {}",
                    o.id, o.branch, pr.url
                )));
            }
            match &o.ticket {
                Some(t) if t.account == ticket.account && t.key == ticket.key => {
                    if let Some(item) = self.repoint_pr(o, &pr.url).await? {
                        return Ok((item, true));
                    }
                    return Ok((self.load(&o.id).await?, false));
                }
                Some(t) => {
                    let who = format!("work item {} on {} ({})", o.id, o.branch, t.key);
                    return Err(KeltaError::conflict(format!("{} is held by {who}", pr.url)));
                }
                None => {
                    let id = o.id.clone();
                    drop(guard);
                    let linked = self.link(&id, ticket, false).await?;
                    return Ok((self.repoint_pr(o, &pr.url).await?.unwrap_or(linked), true));
                }
            }
        }
        let repo = p
            .repos
            .iter()
            .find(|r| r.code_host.as_ref().is_some_and(|c| c.repo.eq_ignore_ascii_case(&pr.r#ref.repo)))
            .ok_or_else(|| KeltaError::invalid(format!("{} has no repository {}", p.name, pr.r#ref.repo)))?;
        let mut plan = self.build_plan(project, source, Some(repo.id.clone()), true, None).await?;
        if plan.adopt_pr.as_deref() != Some(pr.url.as_str()) {
            plan.repo_id = repo.id.clone();
            plan.branch = pr.source_branch.clone();
            plan.base = pr.target_branch.clone();
            plan.branch_exists = None;
            plan.adopt_pr = Some(pr.url.clone());
        }
        let id = self.create_item(plan).await?;
        let lock = self.item_lock(&id);
        let _item = lock.lock().await;
        drop(guard);
        let item = self.run_saga(&id, Some("worktree")).await?;
        match &item.state {
            WorkState::Failed { step, message } => {
                Err(KeltaError::upstream(format!("work item {id} failed at {step}: {message}")))
            }
            _ => Ok((item, true)),
        }
    }

    async fn repoint_pr(&self, o: &WorkItem, url: &str) -> Result<Option<WorkItem>, KeltaError> {
        if o.pr_url.as_deref().is_none_or(|u| u.eq_ignore_ascii_case(url)) {
            return Ok(None);
        }
        let url = url.to_owned();
        self.update(&o.id, |w| w.pr_url.replace(url).is_some()).await.map(Some)
    }

    pub async fn report(
        &self,
        key: &str,
        phase: Option<String>,
        state: RunState,
        note: Option<String>,
        sha: Option<String>,
        caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        let id = self.claimed(key, caller).await?.id;
        let mut previous = None;
        let w = self
            .update(&id, |w| {
                let Some(r) = w.run.as_mut() else { return false };
                previous = Some(r.state);
                if r.state == RunState::Done {
                    return false;
                }
                if r.session_id.is_some() && r.session_id.as_ref() != caller {
                    r.session_id = caller.cloned();
                }
                r.state = state;
                r.phase = phase.or(r.phase.take());
                r.note = note.or(r.note.take());
                r.sha = sha.or(r.sha.take());
                true
            })
            .await?;
        if previous == Some(RunState::Done) && state != RunState::Done {
            return Err(KeltaError::conflict(format!(
                "{key}'s run is done: claim_ticket again to report on it"
            )));
        }
        self.publish_run_state(&w, previous);
        Ok(w)
    }

    pub async fn release(
        &self,
        key: &str,
        sha: Option<String>,
        caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        let held = self.claimed(key, caller).await?;
        let w = match &held.run {
            Some(r) => self.end_claim(&held.id, r, sha).await?,
            None => held.clone(),
        };
        self.publish_run_state(&w, held.run.map(|r| r.state));
        Ok(w)
    }

    async fn end_claim(
        &self,
        id: &WorkItemId,
        owner: &RunClaim,
        sha: Option<String>,
    ) -> Result<WorkItem, KeltaError> {
        let ended = RunClaim { state: RunState::Done, ..owner.clone() };
        let w = self
            .update(id, |w| {
                let Some(r) = w.run.as_mut().filter(|r| same_run(r, owner)) else { return false };
                r.state = RunState::Done;
                r.sha = sha.or(r.sha.take());
                true
            })
            .await?;
        if !w.run.as_ref().is_some_and(|r| same_run(r, &ended)) {
            return Ok(w);
        }
        let opts =
            FinishOpts { remove_worktree: false, delete_branch: false, force: false, transition_to: None };
        let adopted = self.load_journal(id).run_session;
        let finished = self.finish_impl(id, opts, Some(&ended)).await?;
        let Some(sid) = adopted.filter(|sid| finished.session_ids.contains(sid)) else { return Ok(finished) };
        self.update(id, |w| {
            if !w.run.as_ref().is_some_and(|r| same_run(r, &ended)) {
                return false;
            }
            w.session_ids.retain(|s| s != &sid);
            w.claude_uuid = None;
            true
        })
        .await
    }

    pub async fn finish_stale_claims(&self) -> Result<(), KeltaError> {
        let core = self.api()?;
        for w in self.store.list_items(None).await? {
            let Some(r) = w.run.as_ref().filter(|_| w.state != WorkState::Finished) else { continue };
            if r.state == RunState::Running && r.session_id.is_some() && !self.orphaned(r) {
                continue;
            }
            let gone = !w.worktree.exists();
            let done = !gone
                && match &w.ticket {
                    Some(t) => match core.tracker_for(&t.account).await {
                        Ok(tr) => {
                            tr.get(t).await.is_ok_and(|d| d.ticket.status.category == StatusCategory::Done)
                        }
                        Err(_) => false,
                    },
                    None => false,
                };
            if (gone || done)
                && let Err(e) = self.end_claim(&w.id, r, None).await
            {
                tracing::warn!(work = %w.id, error = %e.message, "stale claim not finished");
            }
        }
        Ok(())
    }

    pub(crate) fn orphaned(&self, r: &RunClaim) -> bool {
        r.state == RunState::Orphaned
            || r.state == RunState::Running
                && r.session_id.as_ref().is_some_and(|sid| {
                    self.api()
                        .is_ok_and(|c| c.session_get(sid).is_none_or(|s| s.lifecycle != Lifecycle::Live))
                })
    }

    fn publish_run_state(&self, w: &WorkItem, previous: Option<RunState>) {
        let Some(r) = w.run.as_ref().filter(|r| Some(r.state) != previous) else { return };
        if let Ok(core) = self.api() {
            core.publish(
                BusEvent::new(
                    bus::RUN_STATE_CHANGED,
                    serde_json::json!({
                        "work": w, "ticket": w.ticket, "state": r.state, "previous": previous,
                        "phase": r.phase, "note": r.note,
                    }),
                )
                .with_project(w.project_id.clone())
                .with_work_item(w.id.clone()),
            );
        }
    }

    pub(crate) fn shown(&self, w: &mut WorkItem) {
        if let Some(r) = w.run.as_mut()
            && r.state == RunState::Running
            && self.orphaned(r)
        {
            r.state = RunState::Orphaned;
        }
    }

    pub(crate) async fn publish_claims_of(&self, sid: &SessionId) -> Result<(), KeltaError> {
        for w in self.store.list_items(None).await? {
            if w.state != WorkState::Finished
                && w.run.as_ref().is_some_and(|r| r.session_id.as_ref() == Some(sid))
            {
                self.publish_updated(&w);
            }
        }
        Ok(())
    }

    async fn claimed(&self, key: &str, caller: Option<&SessionId>) -> Result<WorkItem, KeltaError> {
        let mut hits: Vec<WorkItem> = self
            .store
            .list_items(None)
            .await?
            .into_iter()
            .filter(|w| {
                w.run.is_some()
                    && w.state != WorkState::Finished
                    && w.ticket.as_ref().is_some_and(|t| t.key == key)
            })
            .collect();
        if hits.is_empty() {
            return Err(KeltaError::not_found(format!("no claim on {key}")));
        }
        let rank = |w: &WorkItem| {
            let r = w.run.as_ref()?;
            match &r.session_id {
                Some(o) if Some(o) == caller => Some(0),
                None => Some(1),
                Some(_) if self.orphaned(r) => Some(2),
                Some(_) => None,
            }
        };
        match hits.iter().enumerate().filter_map(|(i, w)| Some((rank(w)?, i))).min() {
            Some((_, i)) => Ok(hits.swap_remove(i)),
            None => Err(KeltaError::conflict(format!("{key} is claimed by another session"))),
        }
    }
}

const TASK_ID_PREFIX: &str = "task-";

pub(crate) fn same_run(a: &RunClaim, b: &RunClaim) -> bool {
    a.run_id == b.run_id && a.session_id == b.session_id && a.state == b.state
}

pub fn is_task_scratch(w: &WorkItem) -> bool {
    w.id.as_str().starts_with(TASK_ID_PREFIX)
        && w.kind == WorkKind::Branch
        && w.ticket.is_none()
        && w.run.is_none()
        && w.pr_url.is_none()
        && w.state != WorkState::Finished
}

pub(crate) fn off_base(repo: &RepoInfo, branch: &str, worktree: &Path) -> Result<(), KeltaError> {
    if branch.is_empty() {
        return Err(KeltaError::invalid(format!("{} has no branch checked out", worktree.display())));
    }
    if branch == repo.base {
        return Err(KeltaError::invalid(format!(
            "{} is on the base branch {branch}: pick a worktree on its own branch",
            worktree.display()
        )));
    }
    Ok(())
}

async fn worktree_of<'a>(
    p: &'a ProjectInfo,
    path: &Path,
) -> Result<(&'a RepoInfo, git::Worktree), KeltaError> {
    for r in &p.repos {
        if let Ok(Some(w)) = git::worktree_at(&r.path, path).await {
            return Ok((r, w));
        }
    }
    Err(KeltaError::invalid(format!(
        "{} is not a git worktree of a repo of project {}",
        path.display(),
        p.id
    )))
}
