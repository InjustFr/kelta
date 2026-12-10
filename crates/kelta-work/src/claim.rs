//! Background runs claiming tickets (MCP `claim_ticket` / `report_progress` / `release_ticket`, #235).
//! A claimed item adopts the run's worktree and branch: Kelta never creates, removes or deletes them.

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
    /// `claim_ticket`: `worktree` defaults to the held item's whoever claims (#497, #547), else to
    /// the project's primary repo; `branch` to its checkout.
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
        // #497, #547: a claim without `worktree` keeps the held item's worktree, branch and base, a
        // takeover by another session included (a live holder still fails `Conflict` below).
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
        // Later pushed and shown verbatim: refuse anything git would not take as a branch name.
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
        // `start_lock`: no interactive start of the same ticket between the check and the insert.
        let (claimed, previous) = {
            let _s = self.start_lock.lock().await;
            let _w = self.write_lock.lock().await;
            // Liveness is computed, not swept: a holder whose owner is gone is stored orphaned here,
            // so `claim_over` takes it over in the claim right below.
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

    /// The unfinished item of `ticket`, whoever holds it.
    async fn holder(&self, ticket: &TicketRef) -> Result<Option<WorkItem>, KeltaError> {
        let probe = WorkItem { ticket: Some(ticket.clone()), ..WorkItem::default() };
        Ok(kelta_proto::api::claim_holder(&self.store.list_items(None).await?, &probe))
    }

    /// #497: the unfinished item of `ticket` that `sid` holds: its run's session (`WorkItem::claimed_by`)
    /// or, since #544, one of its own `session_ids`. A re-claim of it takes it over and never adopts (#494).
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

    /// #502 Make this a work item without a ticket: a scratch item (`WorkKind::Branch`) on `worktree`, an
    /// existing worktree of `project`, on its checked-out branch. No Claude and no run: the caller adopts
    /// the session. Finish never removes the worktree (no journal: `worktree_created` is false).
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

    /// #666: the item of a Claude started with a task outside a work item (quick capture in the project
    /// folder): a scratch item on `cwd` and whatever branch it has checked out (possibly the base, which Ship
    /// and Push refuse), titled by the task. No git needed: the branch stays empty when `cwd` is not a worktree.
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

    /// #666: a ticket claim takes `sid` over, so its task item (a [`is_task_scratch`]) ends and the ticket's
    /// item carries the work and its outcomes. Best effort.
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

    /// #502: refuses `worktree` when it has the project's base branch checked out (Ship would push it).
    pub async fn ensure_off_base(&self, project: &ProjectId, worktree: &Path) -> Result<(), KeltaError> {
        let core = self.api()?;
        let p = core.project(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let (repo, wt) = worktree_of(&p, worktree).await?;
        wt.branch.map_or(Ok(()), |b| off_base(repo, &b, worktree))
    }

    /// #491: a run Kelta started (`workflow_run`) gives its Claude to the item it claimed. Opening the
    /// item (`reopen` -> `arrange`) moves that session's pane from the run's background tab into the
    /// item's tab, which empties and closes the old one. Resume, review feedback and hooks reach its
    /// conversation, and a respawn resumes it in the run's cwd.
    pub async fn adopt_run(&self, id: &WorkItemId, claude: &SessionInfo) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.lock().await;
        let mut j = self.load_journal(id);
        // A takeover from an ended run replaces that run's session.
        let old = j.claude_session.replace(claude.id.clone());
        j.run_session = Some(claude.id.clone());
        j.claude_cwd = Some(claude.cwd.clone());
        self.save_journal(id, &j)?;
        let uuid = claude.claude.as_ref().map(|c| c.session_uuid.clone()).filter(|u| !u.is_empty());
        self.update(id, |w| {
            w.session_ids.retain(|s| Some(s) != old.as_ref() && s != &claude.id);
            w.session_ids.push(claude.id.clone());
            w.claude_uuid.clone_from(&uuid);
            true
        })
        .await
    }

    /// MCP `link_pr` (#453): the work item of `ticket` on `pr`'s head branch, without Claude. The
    /// scratch item adopting `pr` gets the ticket; else a new item runs Start work up to its
    /// worktree (the one that has the branch checked out, or a new one) and Resume runs the rest.
    /// The `bool` is `true` when it linked (or repointed the item's `pr_url` to this PR), `false` when the
    /// PR's item already had this ticket (a no-op). `Conflict` names the item holding the ticket or the PR.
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
        // A ticket held by other items gets one more (#456); only the PR's own item decides.
        if let Some(o) = plan::owner_of_pr(&all, &p, pr) {
            // #548: an item already merged or closed on another PR would keep reading as finished.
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
            // A PR that does not name the ticket (yet): its branch replaces the template's.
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

    /// The PR's own item was found by branch while its `pr_url` names another PR (case aside): repoint
    /// it, Fix with Claude reads it. `None`: already on `url`.
    async fn repoint_pr(&self, o: &WorkItem, url: &str) -> Result<Option<WorkItem>, KeltaError> {
        if o.pr_url.as_deref().is_none_or(|u| u.eq_ignore_ascii_case(url)) {
            return Ok(None);
        }
        let url = url.to_owned();
        self.update(&o.id, |w| w.pr_url.replace(url).is_some()).await.map(Some)
    }

    /// `report_progress`; `caller` is the MCP session (`None`: the global endpoint).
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
                // #516: done is final until the ticket is claimed again; a repeated `done` is a no-op.
                if r.state == RunState::Done {
                    return false;
                }
                // An orphaned claim driven by another caller becomes its own, never the dead owner's again.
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

    /// `release_ticket` (merged or abandoned): Finish, which leaves an adopted worktree and branch alone.
    pub async fn release(
        &self,
        key: &str,
        sha: Option<String>,
        caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        let held = self.claimed(key, caller).await?;
        let w = self.end_claim(&held.id, sha).await?;
        self.publish_run_state(&w, held.run.map(|r| r.state));
        Ok(w)
    }

    async fn end_claim(&self, id: &WorkItemId, sha: Option<String>) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| {
            let Some(r) = w.run.as_mut() else { return false };
            r.state = RunState::Done;
            r.sha = sha.or(r.sha.take());
            true
        })
        .await?;
        let opts =
            FinishOpts { remove_worktree: false, delete_branch: false, force: false, transition_to: None };
        let adopted = self.load_journal(id).run_session;
        let finished = self.finish_impl(id, opts).await?;
        let Some(sid) = adopted.filter(|sid| finished.session_ids.contains(sid)) else { return Ok(finished) };
        self.update(id, |w| {
            w.session_ids.retain(|s| s != &sid);
            w.claude_uuid = None;
            true
        })
        .await
    }

    /// Startup and Queue open (FLOW §3.6, #444): a claim no live run drives whose worktree is gone or
    /// whose ticket is done in its tracker is released as `release_ticket` would, so it stops showing.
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
                        Err(_) => false, // account error: the next check retries
                    },
                    None => false,
                };
            if (gone || done)
                && let Err(e) = self.end_claim(&w.id, None).await
            {
                tracing::warn!(work = %w.id, error = %e.message, "stale claim not finished");
            }
        }
        Ok(())
    }

    /// The claim's owner session is not Live (exited, Dormant after a restart, or gone): computed at
    /// each use, never swept, so no missed lifecycle path leaves a ticket locked (#271).
    pub(crate) fn orphaned(&self, r: &RunClaim) -> bool {
        r.state == RunState::Orphaned
            || r.state == RunState::Running
                && r.session_id.as_ref().is_some_and(|sid| {
                    self.api()
                        .is_ok_and(|c| c.session_get(sid).is_none_or(|s| s.lifecycle != Lifecycle::Live))
                })
    }

    /// #501: `run.state_changed` unless the run's state is still `previous` (a repeat or a phase-only
    /// report). `end_claim` does not publish, so cleaning stale claims never fires `done`.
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

    /// `w` as shown: a running claim whose owner is gone reads `orphaned`.
    pub(crate) fn shown(&self, w: &mut WorkItem) {
        if let Some(r) = w.run.as_mut()
            && r.state == RunState::Running
            && self.orphaned(r)
        {
            r.state = RunState::Orphaned;
        }
    }

    /// `sid` exited: republish its claims so they show orphaned.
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

    /// The live claim on `key` that `caller` may drive: a claim owned by a live session answers only to it.
    // shortcut: matched by ticket key, not (account, key); MCP progress/release take no account, so two
    // claims of one caller on equal keys of different accounts pick the first. Add `account` if that happens.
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
        // The caller's own claim first, then an unowned one, then an orphaned one (its session is gone).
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

/// Id prefix of the items [`Work::task_item`] makes: tells them from New-work and `scratch_on` items.
const TASK_ID_PREFIX: &str = "task-";

/// A work item made by `task_item` from a task: no ticket, run or PR yet, so a ticket claim can take over.
/// New-work (saga) and `scratch_on` items are not: they track their own branch.
pub fn is_task_scratch(w: &WorkItem) -> bool {
    w.id.as_str().starts_with(TASK_ID_PREFIX)
        && w.kind == WorkKind::Branch
        && w.ticket.is_none()
        && w.run.is_none()
        && w.pr_url.is_none()
        && w.state != WorkState::Finished
}

/// Ship pushes the item's branch: never the base itself, and never none.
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

/// The repo of `p` whose `git worktree list` has `path`, with that entry.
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
