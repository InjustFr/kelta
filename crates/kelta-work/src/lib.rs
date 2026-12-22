mod claim;
pub mod claude;
pub mod editor;
pub mod files;
pub mod git;
pub mod layout;
pub mod nvim;
pub mod plan;
pub mod template;

mod fixloop;
mod listener;
mod notes;
mod ops;
mod pipeline;
mod queue;
mod rebase;
mod review;
mod saga;
mod signals;
mod status;

pub use claim::is_task_scratch;
pub use ops::selection_ref;
pub use plan::pr_title_with_key;
pub use queue::live_claudes;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};

use async_trait::async_trait;
use kelta_proto::api::{CoreApi, WorkStore};
use kelta_proto::codehost::{Feedback, MergeMethod, PrDraft, Review};
use kelta_proto::dirs::Dirs;
use kelta_proto::error::KeltaError;
use kelta_proto::events::{BusEvent, bus};
use kelta_proto::ext::BlockingOutcome;
use kelta_proto::ids::{AccountId, ProjectId, SessionId, WorkItemId};
use kelta_proto::model::{
    DeltaFile, EditorTarget, FileDiff, FinishMergedReport, FinishOpts, GitStatus, RebaseOp, SendFile,
    SessionInfo, ShipOrigin, StartWorkPlan, StepStatus, TemplatePreview, WORK_STEPS, WorkItem, WorkSource,
    WorkStepStatus,
};
use kelta_proto::tracker::TicketRef;
use parking_lot::{Mutex, RwLock};

#[async_trait]
pub trait WorkHost: Send + Sync {
    async fn ensure_http(&self) -> Result<u16, KeltaError>;
    fn release_http(&self);
    fn mcp_tools(&self) -> Vec<String>;
    async fn run_blocking(&self, ev: &BusEvent) -> Result<BlockingOutcome, KeltaError>;
}

type TicketKey = (AccountId, String);

pub struct WorkService {
    core: Weak<dyn CoreApi>,
    store: Arc<dyn WorkStore>,
    dirs: Dirs,
    me: Weak<WorkService>,
    host: RwLock<Option<Arc<dyn WorkHost>>>,
    versions: Mutex<HashMap<PathBuf, Option<semver::Version>>>,
    item_locks: Mutex<HashMap<WorkItemId, Arc<tokio::sync::Mutex<()>>>>,
    shipping: Mutex<HashSet<WorkItemId>>,
    merge_lock: tokio::sync::Mutex<()>,
    step_locks: Mutex<HashMap<TicketKey, Arc<tokio::sync::Mutex<()>>>>,
    start_lock: tokio::sync::Mutex<()>,
    write_lock: tokio::sync::Mutex<()>,
    fetched: Mutex<HashMap<PathBuf, std::time::Instant>>,
    listener: Mutex<Option<tokio::task::JoinHandle<()>>>,
    http_sessions: Mutex<HashSet<SessionId>>,
    starting: Mutex<HashSet<WorkItemId>>,
    hold_wake: std::sync::atomic::AtomicBool,
    crash_after: Mutex<Option<String>>,
    port_free: Mutex<fn(u16) -> bool>,
    journal_locks: Mutex<HashMap<WorkItemId, Arc<Mutex<()>>>>,
    journal_gap: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
}

impl WorkService {
    pub fn new(core: Weak<dyn CoreApi>, store: Arc<dyn WorkStore>, dirs: Dirs) -> Arc<Self> {
        Arc::new_cyclic(|me| Self {
            core,
            store,
            dirs,
            me: me.clone(),
            host: RwLock::new(None),
            versions: Mutex::new(HashMap::new()),
            item_locks: Mutex::new(HashMap::new()),
            shipping: Mutex::new(HashSet::new()),
            merge_lock: tokio::sync::Mutex::new(()),
            step_locks: Mutex::new(HashMap::new()),
            start_lock: tokio::sync::Mutex::new(()),
            write_lock: tokio::sync::Mutex::new(()),
            fetched: Mutex::new(HashMap::new()),
            listener: Mutex::new(None),
            http_sessions: Mutex::new(HashSet::new()),
            starting: Mutex::new(HashSet::new()),
            hold_wake: std::sync::atomic::AtomicBool::new(false),
            crash_after: Mutex::new(None),
            port_free: Mutex::new(plan::port_free),
            journal_locks: Mutex::new(HashMap::new()),
            journal_gap: Mutex::new(None),
        })
    }

    pub fn core(&self) -> Option<Arc<dyn CoreApi>> {
        self.core.upgrade()
    }

    pub fn store(&self) -> &Arc<dyn WorkStore> {
        &self.store
    }

    pub fn dirs(&self) -> &Dirs {
        &self.dirs
    }

    pub fn set_host(&self, host: Arc<dyn WorkHost>) {
        *self.host.write() = Some(host);
    }

    #[doc(hidden)]
    pub fn set_journal_gap(&self, hook: Option<Arc<dyn Fn() + Send + Sync>>) {
        *self.journal_gap.lock() = hook;
    }

    #[doc(hidden)]
    pub fn set_crash_after(&self, step: Option<&str>) {
        *self.crash_after.lock() = step.map(str::to_owned);
    }

    #[doc(hidden)]
    pub fn set_port_probe(&self, free: fn(u16) -> bool) {
        *self.port_free.lock() = free;
    }

    pub async fn plan(&self, project: &ProjectId, source: WorkSource) -> Result<StartWorkPlan, KeltaError> {
        self.build_plan(project, source, None, false, None).await
    }

    pub async fn plan_with_repo(
        &self,
        project: &ProjectId,
        source: WorkSource,
        repo: Option<String>,
        another: bool,
        ticket_source: Option<&str>,
    ) -> Result<StartWorkPlan, KeltaError> {
        self.build_plan(project, source, repo, another, ticket_source).await
    }

    pub async fn start(&self, plan: StartWorkPlan) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        let guard = self.start_lock.lock().await;
        let items = self.store.list_items(Some(&plan.project_id)).await?;
        let source = match &plan.source {
            WorkSource::Branch { task, .. } => WorkSource::Branch {
                name: plan.branch.clone(),
                task: task.clone(),
                repo: Some(plan.repo_id.clone()),
            },
            other => other.clone(),
        };
        let found = plan::existing_for(&items, &source).filter(|_| !plan.another).map(|w| w.id.clone());
        let stale = |id: &WorkItemId| items.iter().any(|w| &w.id == id && w.repo_id != plan.repo_id);
        let existing = match plan.existing.clone() {
            Some(id) if stale(&id) => found.clone(),
            e => e,
        };
        if existing.is_none()
            && found.is_some()
            && matches!(&plan.source, WorkSource::Branch { task: Some(_), .. })
        {
            return Err(KeltaError::conflict(format!(
                "Branch {} has a work item. Edit the branch name or the task's first line.",
                plan.branch
            )));
        }
        if let Some(existing) = existing.or(found) {
            drop(guard);
            return self.resume(&existing).await;
        }
        let id = self.create_item(plan).await?;
        let lock = self.item_lock(&id);
        let _item = lock.lock().await;
        drop(guard);
        self.run_saga_locked(&id).await
    }

    pub async fn list(&self, project: Option<&ProjectId>) -> Result<Vec<WorkItem>, KeltaError> {
        let mut items = self.store.list_items(project).await?;
        for it in &mut items {
            it.steps = self.merged_steps(&it.id, &it.steps).await?;
            self.shown(it);
        }
        items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(items)
    }

    pub async fn resume(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.resume_item(id, None).await
    }

    pub async fn start_claude(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.start_claude_item(id).await
    }

    pub async fn retry_step(&self, id: &WorkItemId, step: &str) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.retry(id, step).await
    }

    pub async fn create_pr(
        &self,
        id: &WorkItemId,
        draft: PrDraft,
        origin: ShipOrigin,
    ) -> Result<WorkItem, KeltaError> {
        if origin == ShipOrigin::Mcp {
            self.shipping.lock().insert(id.clone());
        }
        let r = self.create_pr_impl(id, draft, origin).await;
        if origin == ShipOrigin::Mcp {
            self.shipping.lock().remove(id);
        }
        r
    }

    pub async fn pr_draft(&self, id: &WorkItemId) -> Result<PrDraft, KeltaError> {
        self.pr_draft_impl(id).await
    }

    pub async fn link(
        &self,
        id: &WorkItemId,
        ticket: TicketRef,
        apply_side_effects: bool,
    ) -> Result<WorkItem, KeltaError> {
        self.link_impl(id, ticket, apply_side_effects).await
    }

    pub async fn create_ticket(
        &self,
        id: &WorkItemId,
        view_id: &str,
        title: &str,
        body_md: &str,
        apply_side_effects: bool,
    ) -> Result<WorkItem, KeltaError> {
        self.create_ticket_impl(id, view_id, title, body_md, apply_side_effects).await
    }

    pub async fn finish(&self, id: &WorkItemId, opts: FinishOpts) -> Result<WorkItem, KeltaError> {
        self.finish_impl(id, opts, None).await
    }

    pub async fn finish_merged(&self, ids: &[WorkItemId]) -> Result<FinishMergedReport, KeltaError> {
        self.finish_merged_impl(ids).await
    }

    pub async fn link_pr(&self, id: &WorkItemId, review: &Review) -> Result<(), KeltaError> {
        self.link_pr_impl(id, review).await
    }

    pub async fn send(
        &self,
        id: &WorkItemId,
        prompt: &str,
        files: Vec<SendFile>,
        threads: Option<Vec<String>>,
        feedback_at: Option<String>,
    ) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.send_impl(id, prompt, files, threads, feedback_at, true).await
    }

    pub async fn feedback(&self, id: &WorkItemId) -> Result<Feedback, KeltaError> {
        self.feedback_impl(id).await
    }

    pub async fn fix_checks(&self, review: &Review) -> Result<String, KeltaError> {
        self.ensure_listener();
        self.fix_checks_impl(review).await
    }

    pub async fn rerequest_review(&self, id: &WorkItemId) -> Result<Vec<String>, KeltaError> {
        self.rerequest_impl(id).await
    }

    pub async fn arm_merge(
        &self,
        id: &WorkItemId,
        method: MergeMethod,
        deploy: bool,
    ) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.arm_merge_impl(id, Some(method), deploy).await
    }

    pub async fn disarm_merge(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.arm_merge_impl(id, None, false).await
    }

    pub async fn resolve_sent_threads(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.resolve_sent_impl(id).await
    }

    pub async fn rebase(&self, id: &WorkItemId, op: RebaseOp) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.rebase_impl(id, op).await
    }

    pub async fn push(&self, id: &WorkItemId, force: bool) -> Result<WorkItem, KeltaError> {
        self.push_impl(id, force).await
    }

    pub async fn status(&self, id: &WorkItemId) -> Result<GitStatus, KeltaError> {
        self.status_impl(id).await
    }

    pub async fn status_all(&self) -> Result<BTreeMap<WorkItemId, GitStatus>, KeltaError> {
        self.status_all_impl().await
    }

    pub async fn diff(
        &self,
        id: &WorkItemId,
        delta: bool,
        from: Option<&str>,
        path: Option<&str>,
    ) -> Result<SessionInfo, KeltaError> {
        self.diff_impl(id, delta, from, path).await
    }

    pub async fn diff_text(&self, id: &WorkItemId) -> Result<Vec<FileDiff>, KeltaError> {
        self.diff_text_impl(id).await
    }

    pub async fn delta_files(&self, id: &WorkItemId) -> Result<Vec<DeltaFile>, KeltaError> {
        self.delta_files_impl(id).await
    }

    pub async fn set_note(&self, id: &WorkItemId, note: Option<String>) -> Result<WorkItem, KeltaError> {
        let note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
        self.update(id, |w| std::mem::replace(&mut w.next_note, note.clone()) != note).await
    }

    pub async fn left(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| {
            w.left_at = Some(kelta_proto::now_rfc3339());
            true
        })
        .await
    }

    pub async fn set_parked(&self, id: &WorkItemId, nvim_kept: Option<u32>) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| match nvim_kept {
            Some(n) => {
                w.parked_at = Some(kelta_proto::now_rfc3339());
                w.nvim_kept = n;
                true
            }
            None => {
                w.nvim_kept = 0;
                w.parked_at.take().is_some()
            }
        })
        .await
    }

    pub async fn park_editor(&self, item: &WorkItem, editor: &SessionInfo) -> Result<u32, KeltaError> {
        self.park_editor_impl(item, editor).await
    }

    pub async fn park_teardown(&self, item: &WorkItem) -> Result<(), KeltaError> {
        self.park_teardown_impl(item).await
    }

    pub async fn get(&self, id: &WorkItemId) -> Option<WorkItem> {
        let mut item = self.store.get_item(id).await.ok()??;
        if let Ok(steps) = self.merged_steps(id, &item.steps).await {
            item.steps = steps;
        }
        self.shown(&mut item);
        Some(item)
    }

    pub async fn for_session(&self, id: &SessionId) -> Option<WorkItem> {
        let items = self.store.list_items(None).await.ok()?;
        let mut item = items
            .into_iter()
            .filter(|w| w.session_ids.contains(id))
            .min_by_key(|w| w.state == kelta_proto::model::WorkState::Finished)?;
        if let Ok(steps) = self.merged_steps(&item.id, &item.steps).await {
            item.steps = steps;
        }
        Some(item)
    }

    pub async fn editor_open(
        &self,
        target: EditorTarget,
        path: &Path,
        line: Option<u32>,
    ) -> Result<(), KeltaError> {
        self.editor_open_impl(target, path, line).await
    }

    pub async fn editor_diff(
        &self,
        target: EditorTarget,
        old: &Path,
        proposed: &Path,
        close: bool,
    ) -> Result<(), KeltaError> {
        self.editor_diff_impl(target, old, proposed, close).await
    }

    pub async fn editor_quickfix(&self, target: EditorTarget, files: &[PathBuf]) -> Result<(), KeltaError> {
        self.editor_quickfix_impl(target, files).await
    }

    pub async fn send_selection(
        &self,
        editor_session: &SessionId,
        claude_session: &SessionId,
    ) -> Result<(), KeltaError> {
        self.send_selection_impl(editor_session, claude_session).await
    }

    pub async fn quit_hook(&self) -> Result<(), KeltaError> {
        self.quit_hook_impl().await
    }

    pub async fn startup(&self) -> Result<(), KeltaError> {
        self.ensure_listener();
        let r = self.startup_impl().await;
        self.kick_queue();
        r
    }

    pub async fn template_preview(&self, path: &str, template: &str) -> Result<TemplatePreview, KeltaError> {
        plan::preview(&self.api()?.settings(None), &self.dirs, path, template).await
    }

    pub(crate) fn api(&self) -> Result<Arc<dyn CoreApi>, KeltaError> {
        self.core.upgrade().ok_or_else(|| KeltaError::internal("core is shutting down"))
    }

    pub(crate) fn host(&self) -> Option<Arc<dyn WorkHost>> {
        self.host.read().clone()
    }

    pub(crate) fn item_lock(&self, id: &WorkItemId) -> Arc<tokio::sync::Mutex<()>> {
        self.item_locks.lock().entry(id.clone()).or_default().clone()
    }

    pub(crate) fn journal_lock(&self, id: &WorkItemId) -> Arc<Mutex<()>> {
        self.journal_locks.lock().entry(id.clone()).or_default().clone()
    }

    pub(crate) fn step_lock(&self, t: &TicketRef) -> Arc<tokio::sync::Mutex<()>> {
        self.step_locks.lock().entry((t.account.clone(), t.key.clone())).or_default().clone()
    }

    pub(crate) fn busy(&self, id: &WorkItemId) -> KeltaError {
        if self.shipping.lock().contains(id) {
            KeltaError::conflict("Claude is shipping this item.")
        } else {
            KeltaError::conflict("work item is busy")
        }
    }

    pub(crate) async fn merged_steps(
        &self,
        id: &WorkItemId,
        fallback: &[WorkStepStatus],
    ) -> Result<Vec<WorkStepStatus>, KeltaError> {
        let stored = self.store.steps(id).await?;
        let pick = |name: &str| {
            stored
                .iter()
                .find(|s| s.step == name)
                .or_else(|| fallback.iter().find(|s| s.step == name))
                .cloned()
                .unwrap_or_else(|| WorkStepStatus {
                    step: name.to_owned(),
                    status: StepStatus::Pending,
                    detail: None,
                    updated_at: kelta_proto::now_rfc3339(),
                })
        };
        Ok(WORK_STEPS.iter().map(|s| pick(s)).collect())
    }

    pub(crate) async fn load(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        let mut item =
            self.store.get_item(id).await?.ok_or_else(|| KeltaError::not_found(format!("work item {id}")))?;
        item.steps = self.merged_steps(id, &item.steps).await?;
        Ok(item)
    }

    pub(crate) async fn save(&self, item: &mut WorkItem) -> Result<(), KeltaError> {
        {
            let _w = self.write_lock.lock().await;
            if let Some(cur) = self.store.get_item(&item.id).await? {
                item.review_due = cur.review_due;
                item.claude_replied = cur.claude_replied;
                item.claude_uuid = cur.claude_uuid.or(item.claude_uuid.take());
                item.claude_at = cur.claude_at;
                item.claude_message = cur.claude_message;
                item.delta = cur.delta;
                item.next_note = cur.next_note;
                item.left_at = cur.left_at;
                item.cost_usd = cur.cost_usd;
                item.parked_at = cur.parked_at;
                item.nvim_kept = cur.nvim_kept;
                item.run = cur.run;
                item.auto_finish = cur.auto_finish;
                item.deploy_after_merge = cur.deploy_after_merge;
                item.rebase = cur.rebase;
                item.sent_threads = cur.sent_threads;
                item.feedback_at = cur.feedback_at;
            }
            self.store.put_item(item).await?;
        }
        self.publish_updated(item);
        Ok(())
    }

    pub async fn add_cost(&self, id: &WorkItemId, usd: f64) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| {
            w.cost_usd += usd;
            true
        })
        .await
    }

    pub(crate) async fn update(
        &self,
        id: &WorkItemId,
        f: impl FnOnce(&mut WorkItem) -> bool,
    ) -> Result<WorkItem, KeltaError> {
        self.update_as(id, false, f).await
    }

    pub(crate) async fn update_as(
        &self,
        id: &WorkItemId,
        quiet: bool,
        f: impl FnOnce(&mut WorkItem) -> bool,
    ) -> Result<WorkItem, KeltaError> {
        let (mut item, changed) = {
            let _w = self.write_lock.lock().await;
            let mut item = self
                .store
                .get_item(id)
                .await?
                .ok_or_else(|| KeltaError::not_found(format!("work item {id}")))?;
            let changed = f(&mut item);
            if changed {
                if quiet {
                    self.store.put_item_quiet(&item).await?;
                } else {
                    self.store.put_item(&item).await?;
                }
            }
            (item, changed)
        };
        item.steps = self.merged_steps(id, &item.steps).await?;
        if changed {
            self.publish_updated(&item);
        }
        Ok(item)
    }

    pub(crate) fn publish_updated(&self, item: &WorkItem) {
        let mut item = item.clone();
        self.shown(&mut item);
        if let Ok(core) = self.api() {
            core.publish(
                BusEvent::new(bus::WORK_UPDATED, serde_json::json!({ "work": item }))
                    .with_project(item.project_id.clone())
                    .with_work_item(item.id.clone()),
            );
        }
    }

    pub(crate) async fn set_step(
        &self,
        item: &mut WorkItem,
        step: &str,
        status: StepStatus,
        detail: Option<String>,
    ) -> Result<(), KeltaError> {
        self.store.set_step(&item.id, step, status, detail.clone()).await?;
        let now = kelta_proto::now_rfc3339();
        match item.steps.iter_mut().find(|s| s.step == step) {
            Some(s) => {
                s.status = status;
                s.detail = detail;
                s.updated_at = now;
            }
            None => {
                item.steps.push(WorkStepStatus { step: step.to_owned(), status, detail, updated_at: now })
            }
        }
        self.save(item).await
    }

    pub fn ensure_listener(&self) {
        let mut l = self.listener.lock();
        if l.as_ref().is_some_and(|h| !h.is_finished()) {
            return;
        }
        let Ok(core) = self.api() else { return };
        let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
        let rx = core.subscribe();
        *l = Some(rt.spawn(listener::run(self.me.clone(), rx)));
    }
}

impl Drop for WorkService {
    fn drop(&mut self) {
        if let Some(h) = self.listener.lock().take() {
            h.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kelta_proto_testing::{FakeCore, MemWorkStore};

    #[tokio::test]
    async fn empty_list_and_missing_item() {
        let core = FakeCore::new();
        let weak: Weak<dyn CoreApi> = Arc::downgrade(&(core.clone() as Arc<dyn CoreApi>));
        let w = WorkService::new(weak, Arc::new(MemWorkStore::new()), Dirs::under(&std::env::temp_dir()));
        assert!(w.core().is_some());
        assert!(w.list(None).await.unwrap().is_empty());
        let e = w.resume(&WorkItemId::new("nope")).await.unwrap_err();
        assert_eq!(e.code, kelta_proto::ErrorCode::NotFound);
    }

    #[tokio::test]
    async fn step_locks_are_per_ticket() {
        let core = FakeCore::new();
        let weak: Weak<dyn CoreApi> = Arc::downgrade(&(core.clone() as Arc<dyn CoreApi>));
        let w = WorkService::new(weak, Arc::new(MemWorkStore::new()), Dirs::under(&std::env::temp_dir()));
        let a = kelta_proto::samples::ticket_ref();
        let b = TicketRef { key: "SHOP-2".into(), ..a.clone() };
        let la = w.step_lock(&a);
        let _g = la.lock().await;
        assert!(w.step_lock(&b).try_lock().is_ok(), "another ticket does not wait");
        let a2 = TicketRef { id: "other".into(), ..a.clone() };
        assert!(w.step_lock(&a2).try_lock().is_err(), "same account+key, same lock");
    }

    #[tokio::test]
    async fn save_keeps_a_claude_uuid_written_by_a_hook_meanwhile() {
        let core = FakeCore::new();
        let weak: Weak<dyn CoreApi> = Arc::downgrade(&(core.clone() as Arc<dyn CoreApi>));
        let store = Arc::new(MemWorkStore::new());
        let w = WorkService::new(weak, store.clone(), Dirs::under(&std::env::temp_dir()));
        let mut stale = kelta_proto::samples::work_item();
        stale.claude_uuid = None;
        w.save(&mut stale).await.unwrap();
        stale.claude_uuid = Some("first".into());
        w.save(&mut stale).await.unwrap();
        assert_eq!(stale.claude_uuid.as_deref(), Some("first"), "set while none is stored");
        w.update(&stale.id, |i| {
            i.claude_uuid = Some("after-clear".into());
            true
        })
        .await
        .unwrap();
        w.save(&mut stale).await.unwrap();
        let cur = store.get_item(&stale.id).await.unwrap().unwrap();
        assert_eq!(cur.claude_uuid.as_deref(), Some("after-clear"));
    }
}
