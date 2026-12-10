//! # kelta-work (L6)
//!
//! Work orchestration (SPEC §3.1-3.3): StartWorkPlan building, journaled start saga, git CLI ops,
//! worktrees, Claude launcher (argv, `--settings` hooks, `mcp.json`, `context.md`), editor adapters
//! (nvim msgpack-RPC, vim keys, emacsclient, helix, external), create PR, finish, review start.
//!
//! Wiring beyond the frozen constructor: core calls [`WorkService::set_host`] at boot with the lazy
//! HTTP server port (`kelta_server::Server::ensure_http`) and the blocking trigger runner
//! (`kelta_plugins::PluginHost::run_blocking`). Without a host (tests), MCP config is omitted and
//! blocking pre-events are only published.

mod attempts;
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

/// Services owned by other lanes that the saga needs (wired by core after construction).
#[async_trait]
pub trait WorkHost: Send + Sync {
    /// `kelta_server::Server::ensure_http` (consumer refcount +1) → port.
    async fn ensure_http(&self) -> Result<u16, KeltaError>;
    /// `kelta_server::Server::release_http` (consumer refcount −1).
    fn release_http(&self);
    /// `kelta_server::session_tool_names`: the MCP tools a work item's Claude lists (`context.md`).
    fn mcp_tools(&self) -> Vec<String>;
    /// `kelta_plugins::PluginHost::run_blocking` for `*.before_*` events.
    async fn run_blocking(&self, ev: &BusEvent) -> Result<BlockingOutcome, KeltaError>;
}

/// A ticket across accounts: (account, key).
type TicketKey = (AccountId, String);

pub struct WorkService {
    core: Weak<dyn CoreApi>,
    store: Arc<dyn WorkStore>,
    dirs: Dirs,
    me: Weak<WorkService>,
    host: RwLock<Option<Arc<dyn WorkHost>>>,
    /// `claude --version` per resolved binary path.
    versions: Mutex<HashMap<PathBuf, Option<semver::Version>>>,
    /// Serializes saga/finish/PR operations per work item.
    item_locks: Mutex<HashMap<WorkItemId, Arc<tokio::sync::Mutex<()>>>>,
    /// Items whose PR Claude is creating through MCP (names the holder of a busy item lock).
    shipping: Mutex<HashSet<WorkItemId>>,
    /// Serializes `pr_ended` across items, so the last merged PR of a ticket sees the others as done.
    merge_lock: tokio::sync::Mutex<()>,
    /// Serializes a ticket's flow effects (start, PR opened, merged; #461) per ticket, never across tickets (#466).
    step_locks: Mutex<HashMap<TicketKey, Arc<tokio::sync::Mutex<()>>>>,
    /// Serializes the existing-item check + insert of `start` (no twin items for one source).
    start_lock: tokio::sync::Mutex<()>,
    /// Serializes store writes; held only around load-modify-save (`save`, `update`).
    write_lock: tokio::sync::Mutex<()>,
    /// Last `git fetch` per repo (`work_status_all` floor).
    fetched: Mutex<HashMap<PathBuf, std::time::Instant>>,
    /// Bus listener (follow_claude_edits, HTTP consumer release); started on first need.
    listener: Mutex<Option<tokio::task::JoinHandle<()>>>,
    /// Claude sessions holding an HTTP server consumer.
    http_sessions: Mutex<HashSet<SessionId>>,
    /// Items holding a Claude slot between the queue gate and the end of their saga (#141).
    starting: Mutex<HashSet<WorkItemId>>,
    /// A wake is armed for the reset of the 5h window that holds the queue (#141).
    hold_wake: std::sync::atomic::AtomicBool,
    /// Test hook: abort the saga right after this step is journaled as done (simulated crash).
    crash_after: Mutex<Option<String>>,
    /// Bind probe of the port allocation (tests swap it to open no sockets).
    port_free: Mutex<fn(u16) -> bool>,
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

    /// Wire the HTTP server / trigger engine (core calls this after constructing every service).
    pub fn set_host(&self, host: Arc<dyn WorkHost>) {
        *self.host.write() = Some(host);
    }

    /// Test hook: make the next saga stop (as if Kelta crashed) right after `step` is journaled.
    #[doc(hidden)]
    pub fn set_crash_after(&self, step: Option<&str>) {
        *self.crash_after.lock() = step.map(str::to_owned);
    }

    /// Test hook: replace the bind probe that tells whether a port block is free.
    #[doc(hidden)]
    pub fn set_port_probe(&self, free: fn(u16) -> bool) {
        *self.port_free.lock() = free;
    }

    /// `work_plan`.
    pub async fn plan(&self, project: &ProjectId, source: WorkSource) -> Result<StartWorkPlan, KeltaError> {
        self.build_plan(project, source, None, false, None).await
    }

    /// `work_plan` with a source route's `repo` for a ticket, used when the plan stays in `project`.
    /// `another`: Start another PR on the ticket (#456), a new item even when it has one.
    /// `ticket_source`: the ticket's source, for its `status_map` start effects (#466).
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

    /// `work_start` (progress via `work.updated`).
    pub async fn start(&self, plan: StartWorkPlan) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        let guard = self.start_lock.lock().await;
        // Re-check: another start for this source may have created its item since `plan`.
        let items = self.store.list_items(Some(&plan.project_id)).await?;
        // A scratch source's name may be empty: match on the branch and repo the plan resolved.
        let source = match &plan.source {
            WorkSource::Branch { task, .. } => WorkSource::Branch {
                name: plan.branch.clone(),
                task: task.clone(),
                repo: Some(plan.repo_id.clone()),
            },
            other => other.clone(),
        };
        // Start another PR: the ticket's items are siblings, not this start's item.
        let found = plan::existing_for(&items, &source).filter(|_| !plan.another).map(|w| w.id.clone());
        // The repo was switched after planning: the plan's item is the old repo's, the new one's is `found`.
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
        // Hold the item lock before releasing `start_lock` so a racing start sees it busy.
        let lock = self.item_lock(&id);
        let _item = lock.lock().await;
        drop(guard);
        self.run_saga_locked(&id).await
    }

    /// `work_list`.
    pub async fn list(&self, project: Option<&ProjectId>) -> Result<Vec<WorkItem>, KeltaError> {
        let mut items = self.store.list_items(project).await?;
        for it in &mut items {
            it.steps = self.merged_steps(&it.id, &it.steps).await?;
            self.shown(it);
        }
        items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(items)
    }

    /// `work_resume`.
    pub async fn resume(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.resume_item(id, None).await
    }

    /// `work_start_claude`: a Claude for an item that has none alive, split into its work tab.
    pub async fn start_claude(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.start_claude_item(id).await
    }

    /// `work_retry_step` (`step` = a saga step id; `skip:<step>` skips it instead).
    pub async fn retry_step(&self, id: &WorkItemId, step: &str) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.retry(id, step).await
    }

    /// `work_create_pr` (UI Ship) and the MCP `create_pr` tool.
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

    /// `work_pr_draft`: the title, body and draft flag Ship would use (prefills the dialog).
    pub async fn pr_draft(&self, id: &WorkItemId) -> Result<PrDraft, KeltaError> {
        self.pr_draft_impl(id).await
    }

    /// `work_link`: attach a ticket to a scratch item (optionally applying `on_start` / `on_pr`).
    pub async fn link(
        &self,
        id: &WorkItemId,
        ticket: TicketRef,
        apply_side_effects: bool,
    ) -> Result<WorkItem, KeltaError> {
        self.link_impl(id, ticket, apply_side_effects).await
    }

    /// `work_create_ticket`: file a ticket for a scratch item, then link it (see [`Self::link`]).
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

    /// `work_finish`.
    pub async fn finish(&self, id: &WorkItemId, opts: FinishOpts) -> Result<WorkItem, KeltaError> {
        self.finish_impl(id, opts).await
    }

    /// `work_finish_merged`: finish the listed items that are still merged, clean and need no
    /// Done choice; the rest are skipped with a reason.
    pub async fn finish_merged(&self, ids: &[WorkItemId]) -> Result<FinishMergedReport, KeltaError> {
        self.finish_merged_impl(ids).await
    }

    /// Branch join (FLOW §3.1): an open PR found for this item's branch becomes its PR
    /// (`pr_url`, `PrOpen`, `work.on_pr`), once.
    pub async fn link_pr(&self, id: &WorkItemId, review: &Review) -> Result<(), KeltaError> {
        self.link_pr_impl(id, review).await
    }

    /// `work_send`: brief files into the private run dir, then `prompt` into the item's previous
    /// Claude conversation; `threads` (review thread ids handed over) are remembered on success, and
    /// `feedback_at` (newest comment time the sheet showed) moves the watermark forward; an armed merge is
    /// cancelled first.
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

    /// `work_feedback`: unresolved threads, review summaries and failed checks of the item's PR.
    pub async fn feedback(&self, id: &WorkItemId) -> Result<Feedback, KeltaError> {
        self.feedback_impl(id).await
    }

    /// The `fix_checks` trigger action: `review`'s failed checks to its work item's Claude, once per
    /// head SHA and failed-check set; `Ok` names what was sent or why nothing was.
    pub async fn fix_checks(&self, review: &Review) -> Result<String, KeltaError> {
        self.ensure_listener();
        self.fix_checks_impl(review).await
    }

    /// `work_rerequest_review` → the logins asked again.
    pub async fn rerequest_review(&self, id: &WorkItemId) -> Result<Vec<String>, KeltaError> {
        self.rerequest_impl(id).await
    }

    /// `work_arm_merge`: the host merges the PR when ready, then the merge runs Finish (`auto_finish`).
    pub async fn arm_merge(
        &self,
        id: &WorkItemId,
        method: MergeMethod,
        deploy: bool,
    ) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.arm_merge_impl(id, Some(method), deploy).await
    }

    /// `work_disarm_merge`.
    pub async fn disarm_merge(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.arm_merge_impl(id, None, false).await
    }

    /// `work_resolve_sent_threads`: resolve the threads the last Fix with Claude handed over.
    pub async fn resolve_sent_threads(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.resolve_sent_impl(id).await
    }

    /// `work_rebase`.
    pub async fn rebase(&self, id: &WorkItemId, op: RebaseOp) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.rebase_impl(id, op).await
    }

    /// `work_push` (`force` only over an own rewrite, FLOW §4.4 step 5).
    pub async fn push(&self, id: &WorkItemId, force: bool) -> Result<WorkItem, KeltaError> {
        self.push_impl(id, force).await
    }

    /// `work_status` (on demand).
    pub async fn status(&self, id: &WorkItemId) -> Result<GitStatus, KeltaError> {
        self.status_impl(id).await
    }

    /// `work_status_all`: fresh git status of every unfinished item (one fetch per repo, 5 min floor).
    pub async fn status_all(&self) -> Result<BTreeMap<WorkItemId, GitStatus>, KeltaError> {
        self.status_all_impl().await
    }

    /// `work_diff`: spawns the review diff session (editor with `editor.review_args`, else a shell).
    /// `delta`: only what changed since Louis's last review (`reviewed..last`); `from`: a review
    /// item's reviewed PR head (`git range-diff` in a shell after a force push); `path`: at that file;
    /// `against`: from that item's working tree to this one's.
    pub async fn diff(
        &self,
        id: &WorkItemId,
        delta: bool,
        from: Option<&str>,
        path: Option<&str>,
        against: Option<&WorkItemId>,
    ) -> Result<SessionInfo, KeltaError> {
        self.diff_impl(id, delta, from, path, against).await
    }

    /// `work_diff_text`: `<base>...HEAD` per file (the session page's review); `against`: from that item's
    /// working tree to this one's (Compare's D).
    pub async fn diff_text(
        &self,
        id: &WorkItemId,
        against: Option<&WorkItemId>,
    ) -> Result<Vec<FileDiff>, KeltaError> {
        self.diff_text_impl(id, against).await
    }

    /// `work_delta_files`: the files of `reviewed..last` with their `+a −b` (empty before the first `Stop`).
    pub async fn delta_files(&self, id: &WorkItemId) -> Result<Vec<DeltaFile>, KeltaError> {
        self.delta_files_impl(id).await
    }

    /// `work_set_note`: Louis's `next:` note (blank clears it).
    pub async fn set_note(&self, id: &WorkItemId, note: Option<String>) -> Result<WorkItem, KeltaError> {
        let note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
        self.update(id, |w| std::mem::replace(&mut w.next_note, note.clone()) != note).await
    }

    /// `work_left`: Louis left the item's tab now (the return strip's clock).
    pub async fn left(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| {
            w.left_at = Some(kelta_proto::now_rfc3339());
            true
        })
        .await
    }

    /// Park (#142): `Some(n)` marks the item parked now, `n` = unsaved buffers that kept nvim
    /// running; `None` clears it (its Claude spawned again).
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

    /// Park (#142): save a clean nvim's session → 0, else its unsaved buffer count (kept running).
    pub async fn park_editor(&self, item: &WorkItem, editor: &SessionInfo) -> Result<u32, KeltaError> {
        self.park_editor_impl(item, editor).await
    }

    /// Park (#142): `worktree.teardown` when configured.
    pub async fn park_teardown(&self, item: &WorkItem) -> Result<(), KeltaError> {
        self.park_teardown_impl(item).await
    }

    /// `work_get`: the item as `work_list` shows it (steps merged, claim liveness computed).
    pub async fn get(&self, id: &WorkItemId) -> Option<WorkItem> {
        let mut item = self.store.get_item(id).await.ok()??;
        if let Ok(steps) = self.merged_steps(id, &item.steps).await {
            item.steps = steps;
        }
        self.shown(&mut item);
        Some(item)
    }

    /// Work item owning a session (for `CoreApi::work_for_session`); an unfinished one first (#497).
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

    /// `editor_open`.
    pub async fn editor_open(
        &self,
        target: EditorTarget,
        path: &Path,
        line: Option<u32>,
    ) -> Result<(), KeltaError> {
        self.editor_open_impl(target, path, line).await
    }

    /// `editor_diff` (Claude IDE bridge `openDiff`).
    pub async fn editor_diff(
        &self,
        target: EditorTarget,
        old: &Path,
        proposed: &Path,
        close: bool,
    ) -> Result<(), KeltaError> {
        self.editor_diff_impl(target, old, proposed, close).await
    }

    /// `editor_quickfix`: the files (relative to the editor's cwd) become nvim's quickfix list.
    pub async fn editor_quickfix(&self, target: EditorTarget, files: &[PathBuf]) -> Result<(), KeltaError> {
        self.editor_quickfix_impl(target, files).await
    }

    /// `editor_send_selection`: `@path#Lx-y` into the Claude session.
    pub async fn send_selection(
        &self,
        editor_session: &SessionId,
        claude_session: &SessionId,
    ) -> Result<(), KeltaError> {
        self.send_selection_impl(editor_session, claude_session).await
    }

    /// App quit: nvim `:wall | mksession!` for editor sessions.
    pub async fn quit_hook(&self) -> Result<(), KeltaError> {
        self.quit_hook_impl().await
    }

    /// App start: `git worktree prune`, generate `<data>/lazygit-kelta.yml`.
    pub async fn startup(&self) -> Result<(), KeltaError> {
        self.ensure_listener();
        let r = self.startup_impl().await;
        // The queue survived the restart: fill the free slots.
        self.kick_queue();
        r
    }

    /// `template_preview` (#479): the live example under a template setting.
    pub async fn template_preview(&self, path: &str, template: &str) -> Result<TemplatePreview, KeltaError> {
        // shortcut: global settings (type_map, slug_max), not the edited project's; pass the project if one overrides them.
        plan::preview(&self.api()?.settings(None), &self.dirs, path, template).await
    }

    // ---- shared internals -----------------------------------------------------------------

    pub(crate) fn api(&self) -> Result<Arc<dyn CoreApi>, KeltaError> {
        self.core.upgrade().ok_or_else(|| KeltaError::internal("core is shutting down"))
    }

    pub(crate) fn host(&self) -> Option<Arc<dyn WorkHost>> {
        self.host.read().clone()
    }

    pub(crate) fn item_lock(&self, id: &WorkItemId) -> Arc<tokio::sync::Mutex<()>> {
        self.item_locks.lock().entry(id.clone()).or_default().clone()
    }

    pub(crate) fn step_lock(&self, t: &TicketRef) -> Arc<tokio::sync::Mutex<()>> {
        self.step_locks.lock().entry((t.account.clone(), t.key.clone())).or_default().clone()
    }

    /// Conflict for a held item lock, naming Claude's MCP ship when that is the holder.
    pub(crate) fn busy(&self, id: &WorkItemId) -> KeltaError {
        if self.shipping.lock().contains(id) {
            KeltaError::conflict("Claude is shipping this item.")
        } else {
            KeltaError::conflict("work item is busy")
        }
    }

    /// Steps from the store merged into saga order (missing → pending).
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

    /// Persist + publish `work.updated`. The hook-owned fields (`review_due`, `claude_replied`, `claude_at`,
    /// `claude_message`, `delta`, `cost_usd`, a stored `claude_uuid`), Louis's `next_note` / `left_at`, the park (`parked_at`, `nvim_kept`), a run's claim (`run`), the armed merge
    /// (`auto_finish`, `deploy_after_merge`), `rebase` and the fix loop's `sent_threads` / `feedback_at` are never written here: `item` takes the stored ones, so a long
    /// operation's final save cannot undo a hook that arrived while it ran (FLOW §2.3). Only
    /// [`Self::update`] writes them; `item`'s uuid is kept only while none is stored (first start).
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

    /// Add Claude spend to the item's `cost_usd` (core, on SessionEnd and quit).
    pub async fn add_cost(&self, id: &WorkItemId, usd: f64) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| {
            w.cost_usd += usd;
            true
        })
        .await
    }

    /// Field-level write: re-load under the write lock, apply `f`, save when it returns true, publish.
    pub(crate) async fn update(
        &self,
        id: &WorkItemId,
        f: impl FnOnce(&mut WorkItem) -> bool,
    ) -> Result<WorkItem, KeltaError> {
        self.update_as(id, false, f).await
    }

    /// [`update`](Self::update); `quiet` writes without outcome events (#666).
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

    /// Starts the bus listener (`pr.merged`, hooks, …) if it is not running.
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
