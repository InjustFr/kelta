use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use kelta_proto::api::CoreApi;
use kelta_proto::codehost::{PrCreate, PrDraft, Review};
use kelta_proto::error::{ErrorCode, KeltaError};
use kelta_proto::events::{BusEvent, Toast, bus};
use kelta_proto::ids::{ProjectId, SessionId, WorkItemId};
use kelta_proto::model::{
    CloseOnExit, EditorTarget, FinishMergedReport, FinishOpts, GitStatus, Lifecycle, OpenPaneRequest,
    PaneContent, Placement, RestorePolicy, SessionInfo, SessionKind, ShipOrigin, SkippedItem, SpawnRequest,
    StepStatus, WorkItem, WorkKind, WorkState,
};
use kelta_proto::settings::{EditorOpenMode, EditorRestore, PipelineEvent, TransitionTarget};
use kelta_proto::tracker::TicketRef;

use crate::claude::LaunchMode;
use crate::fixloop::refuse_if_busy;
use crate::layout::{self, SlotKind};
use crate::nvim::NvimClient;
use crate::plan;
use crate::saga::{self, COLS, Env, Journal, ROWS, await_exit};
use crate::template::{Mode, render};
use crate::{WorkService, editor, files, git};

const CONVERSATION_GONE: &str = "Previous conversation not found; started a new Claude.";
const PUSH_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const RESUME_GRACE: Duration = Duration::from_secs(5);
pub const CHOOSE_DONE: &str = "choose Done status";

impl WorkService {
    pub(crate) async fn resume_item(
        &self,
        id: &WorkItemId,
        prompt: Option<String>,
    ) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.try_lock().map_err(|_| self.busy(id))?;
        let mut item = self.load(id).await?;
        match &item.state {
            WorkState::Finished => Err(KeltaError::conflict("work item is finished")),
            _ if prompt.is_some() && !matches!(item.state, WorkState::Active | WorkState::PrOpen) => {
                Err(KeltaError::conflict("work item has not finished starting"))
            }
            WorkState::Planned
            | WorkState::Starting
            | WorkState::Queued { .. }
            | WorkState::Failed { .. } => {
                if let WorkState::Failed { step, .. } = item.state.clone() {
                    self.set_step(&mut item, &step, StepStatus::Pending, None).await?;
                }
                self.run_saga_locked(id).await
            }
            WorkState::Active | WorkState::PrOpen
                if item.steps.iter().any(|s| s.step == "claude" && s.status == StepStatus::Pending)
                    && self.load_journal(id).plan.is_some() =>
            {
                self.run_saga_locked(id).await
            }
            WorkState::Active | WorkState::PrOpen | WorkState::Merged { .. } | WorkState::PrClosed => {
                self.reopen(&mut item, prompt).await.map(|()| item)
            }
        }
    }

    pub(crate) async fn start_claude_item(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.try_lock().map_err(|_| self.busy(id))?;
        let mut item = self.load(id).await?;
        if !matches!(
            item.state,
            WorkState::Active | WorkState::PrOpen | WorkState::Merged { .. } | WorkState::PrClosed
        ) {
            return Err(KeltaError::conflict("work item is not started"));
        }
        let env = self.env(&item.project_id, &item.repo_id)?;
        let mut j = self.load_journal(&item.id);
        let alive =
            |sid: &SessionId| env.core.session_get(sid).is_some_and(|s| s.lifecycle != Lifecycle::Exited);
        let title = Self::tab_title(&item, &j);
        if let Some(sid) = j.claude_session.clone().filter(|s| alive(s)) {
            let content = PaneContent::Terminal { session_id: sid };
            self.open_pane(&env, &mut item, &title, content, Placement::Focused, true).await?;
            self.save(&mut item).await?;
            return Ok(item);
        }
        let anchor = item.session_ids.iter().find(|s| alive(s)).cloned();
        let had = j.claude_session.take();
        if let Some(old) = &had {
            item.session_ids.retain(|s| s != old);
        }
        let rx = env.core.subscribe();
        let resume = had.and(item.claude_uuid.clone());
        let mode = match resume.clone() {
            Some(uuid) => LaunchMode::Resume { uuid, prompt: None },
            None => LaunchMode::New {
                uuid: item.claude_uuid.get_or_insert_with(|| uuid::Uuid::new_v4().to_string()).clone(),
                prompt: String::new(),
            },
        };
        let sid = self.spawn_claude(&env, &mut item, &mut j, mode).await?;
        if resume.is_some() {
            self.watch_resume(rx, item.id.clone(), sid.clone(), None);
        }
        let placement = match anchor {
            Some(a) => {
                let content = PaneContent::Terminal { session_id: a };
                self.open_pane(&env, &mut item, &title, content, Placement::Focused, true).await?;
                Placement::SplitRight
            }
            None => Placement::NewTab,
        };
        let content = PaneContent::Terminal { session_id: sid };
        self.open_pane(&env, &mut item, &title, content, placement, true).await?;
        self.save_journal_fresh(&item.id, &mut j)?;
        self.save(&mut item).await?;
        Ok(item)
    }

    async fn reopen(&self, item: &mut WorkItem, mut prompt: Option<String>) -> Result<(), KeltaError> {
        let env = self.env(&item.project_id, &item.repo_id)?;
        let mut j = self.load_journal(&item.id);
        let template = self.template_of(&env, &j);
        let alive = |s: &Option<SessionId>| -> Option<SessionInfo> {
            s.as_ref().and_then(|sid| env.core.session_get(sid)).filter(|i| i.lifecycle != Lifecycle::Exited)
        };
        let mut respawned = false;
        for slot in layout::slots(&template.layout) {
            match slot.kind {
                SlotKind::Claude { .. } => {
                    if let Some(live) = alive(&j.claude_session) {
                        let Some(p) = prompt.take() else { continue };
                        if live.lifecycle == Lifecycle::Live {
                            crate::fixloop::paste_prompt(&env.core, &live, &p).await?;
                            continue;
                        }
                        env.core.session_kill(&live.id, false).await?;
                        prompt = Some(p);
                    }
                    let Some(uuid) = item.claude_uuid.clone() else { continue };
                    if let Some(old) = j.claude_session.take() {
                        item.session_ids.retain(|s| s != &old);
                    }
                    let rx = env.core.subscribe();
                    let mode = LaunchMode::Resume { uuid, prompt: prompt.clone() };
                    let sid = self.spawn_claude(&env, item, &mut j, mode).await?;
                    respawned = true;
                    self.watch_resume(rx, item.id.clone(), sid, prompt.take());
                }
                SlotKind::Editor | SlotKind::Shell { .. } => {
                    if alive(&j.sessions.get(&slot.idx).cloned()).is_some() {
                        continue;
                    }
                    if let Some(old) = j.sessions.remove(&slot.idx) {
                        item.session_ids.retain(|s| s != &old);
                    }
                    let sid = self.respawn_leaf(&env, item, &mut j, &slot.kind, slot.name.as_deref()).await?;
                    j.sessions.insert(slot.idx, sid.clone());
                    if !item.session_ids.contains(&sid) {
                        item.session_ids.push(sid);
                    }
                    respawned = true;
                }
                _ => {}
            }
        }
        item.session_ids.retain(|s| env.core.session_get(s).is_some());
        if respawned {
            self.arrange(&env, item, &mut j, &template, false).await?;
        } else {
            let focus = j.claude_session.clone().or_else(|| item.session_ids.first().cloned());
            if let Some(sid) = focus {
                let title = Self::tab_title(item, &j);
                self.open_pane(
                    &env,
                    item,
                    &title,
                    PaneContent::Terminal { session_id: sid },
                    Placement::Focused,
                    true,
                )
                .await?;
            }
        }
        self.save_journal_fresh(&item.id, &mut j)?;
        self.save(item).await
    }

    async fn respawn_leaf(
        &self,
        env: &Env,
        item: &mut WorkItem,
        j: &mut Journal,
        kind: &SlotKind,
        name: Option<&str>,
    ) -> Result<SessionId, KeltaError> {
        if matches!(kind, SlotKind::Editor)
            && let (Some(file), Some(preset)) =
                (j.editor_session_file.clone(), editor::preset(&env.settings.editor, None))
            && preset.restore == EditorRestore::Mksession
            && preset.open == EditorOpenMode::Rpc
            && file.exists()
        {
            let run = match j.editor_run.clone() {
                Some(r) => r,
                None => files::alloc_run_dir(&self.dirs, None)?,
            };
            files::private_dir(&run)?;
            j.editor_run = Some(run.clone());
            let sock = run.join("nvim.sock");
            let _ = std::fs::remove_file(&sock);
            let info = env
                .core
                .session_spawn(SpawnRequest {
                    id: None,
                    project_id: item.project_id.clone(),
                    kind: SessionKind::Editor { adapter: preset.id.clone() },
                    name: Some(name.unwrap_or(&preset.id).to_owned()),
                    program: Some(preset.command.clone()),
                    args: [
                        self.nvim_plugin_args(),
                        vec![
                            "-S".into(),
                            file.to_string_lossy().into_owned(),
                            "--listen".into(),
                            sock.to_string_lossy().into_owned(),
                        ],
                    ]
                    .concat(),
                    cwd: Some(item.worktree.clone()),
                    env: BTreeMap::new(),
                    cols: COLS,
                    rows: ROWS,
                    work_item_id: Some(item.id.clone()),
                    restore: RestorePolicy::Editor { session_file: Some(file) },
                    close_on_exit: CloseOnExit::Never,
                    template_id: Some(j.template_id()),
                })
                .await?;
            item.nvim_socket = Some(sock);
            return Ok(info.id);
        }
        self.spawn_leaf(env, item, j, kind, name).await
    }

    /// Claude still has the conversation `uuid` (its transcript is under `<config dir>/projects/<slug>/`).
    /// Unknown config dir = not found, as before #506.
    fn conversation_exists(&self, uuid: &str, project: &ProjectId) -> bool {
        let Some(dir) = self.api().ok().and_then(|c| c.claude_config_dir(Some(project))) else {
            return false;
        };
        let file = format!("{uuid}.jsonl");
        std::fs::read_dir(dir.join("projects"))
            .into_iter()
            .flatten()
            .flatten()
            .any(|d| d.path().join(&file).exists())
    }

    fn resume_kept(&self, uuid: &str, project: &ProjectId, code: Option<i32>) -> bool {
        if !self.conversation_exists(uuid, project) {
            return false;
        }
        let how = code.map_or_else(|| "was killed".to_owned(), |c| format!("exited with code {c}"));
        if let Ok(core) = self.api() {
            core.toast(Toast::error(format!("Claude {how} while resuming; the conversation is kept.")));
        }
        true
    }

    pub async fn refused_resume_kept(&self, session: &SessionId, code: Option<i32>) -> bool {
        let Some(item) = self.for_session(session).await else { return false };
        item.claude_uuid.as_deref().is_some_and(|u| self.resume_kept(u, &item.project_id, code))
    }

    /// `--resume` refused (fast non-zero exit, conversation gone) → a fresh Claude (`--session-id <new uuid>`)
    /// in the same pane; never `--continue`, which would pick whatever conversation last ran in the cwd (#498).
    fn watch_resume(
        &self,
        mut rx: tokio::sync::broadcast::Receiver<kelta_proto::events::BusEvent>,
        id: WorkItemId,
        sid: SessionId,
        prompt: Option<String>,
    ) {
        let me = self.me.clone();
        let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
        rt.spawn(async move {
            let Some(svc) = me.upgrade() else { return };
            let Ok(core) = svc.api() else { return };
            let Ok(code) = await_exit(&core, &mut rx, &sid, RESUME_GRACE).await else { return };
            if code == 0 {
                return;
            }
            let Ok(cur) = svc.load(&id).await else { return };
            let old = cur.claude_uuid;
            if old.as_deref().is_some_and(|u| svc.resume_kept(u, &cur.project_id, Some(code))) {
                return;
            }
            let uuid = uuid::Uuid::new_v4().to_string();
            let Ok(mut item) = svc
                .update(&id, |it| {
                    it.claude_uuid = Some(uuid.clone());
                    true
                })
                .await
            else {
                return;
            };
            let Ok(env) = svc.env(&item.project_id, &item.repo_id) else { return };
            let mut j = svc.load_journal(&id);
            tracing::info!(work_item = %id, old_uuid = ?old, new_uuid = %uuid, "claude --resume refused; starting a new Claude");
            let mode = LaunchMode::New { uuid, prompt: prompt.unwrap_or_default() };
            match svc.spawn_claude(&env, &mut item, &mut j, mode).await {
                Ok(new) => {
                    core.toast(Toast::warn(CONVERSATION_GONE));
                    let title = Self::tab_title(&item, &j);
                    let old = PaneContent::Terminal { session_id: sid.clone() };
                    let _ = svc.open_pane(&env, &mut item, &title, old, Placement::Focused, true).await;
                    let _ = svc
                        .open_pane(
                            &env,
                            &mut item,
                            &title,
                            PaneContent::Terminal { session_id: new },
                            Placement::ReplaceFocused,
                            true,
                        )
                        .await;
                    let tab = item.tab_id.clone();
                    let _ = svc
                        .update(&id, |it| {
                            let before = (it.session_ids.len(), it.tab_id.is_some());
                            it.session_ids.retain(|s| s != &sid);
                            it.tab_id = it.tab_id.take().or(tab);
                            before != (it.session_ids.len(), it.tab_id.is_some())
                        })
                        .await;
                }
                Err(e) => core.toast(Toast::error(format!("Could not restart Claude: {}", e.message))),
            }
        });
    }

    pub async fn claude_restore_request(
        &self,
        session: &SessionId,
        fallback: bool,
        prompt: Option<String>,
    ) -> Result<Option<SpawnRequest>, KeltaError> {
        let Some(mut item) = self.for_session(session).await else { return Ok(None) };
        let Some(uuid) = item.claude_uuid.clone() else { return Ok(None) };
        let mode = if fallback {
            let old = uuid;
            let uuid = uuid::Uuid::new_v4().to_string();
            tracing::info!(work_item = %item.id, old_uuid = %old, new_uuid = %uuid, "claude --resume refused; starting a new Claude");
            item = self
                .update(&item.id, |it| {
                    it.claude_uuid = Some(uuid.clone());
                    true
                })
                .await?;
            if let Ok(core) = self.api() {
                core.toast(Toast::warn(CONVERSATION_GONE));
            }
            LaunchMode::New { uuid, prompt: prompt.unwrap_or_default() }
        } else {
            LaunchMode::Resume { uuid, prompt }
        };
        let env = self.env(&item.project_id, &item.repo_id)?;
        let mut j = self.load_journal(&item.id);
        let run = self.ensure_claude_run(&item, &mut j)?;
        let port = self.http_port(&env.settings).await;
        if let Err(e) = self.write_claude_files(&env, &item, &j, &run, session, port).await {
            self.release_port(port);
            return Err(e);
        }
        if port.is_some() {
            self.http_sessions.lock().insert(session.clone());
        }
        self.save_journal(&item.id, &j)?;
        Ok(Some(self.claude_request(&env, &item, &j, &run, mode, port, session)))
    }

    pub(crate) async fn create_pr_impl(
        &self,
        id: &WorkItemId,
        draft: PrDraft,
        origin: ShipOrigin,
    ) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.try_lock().map_err(|_| self.busy(id))?;
        let mut item = self.load(id).await?;
        if item.state == WorkState::Finished {
            return Err(KeltaError::conflict("work item is finished"));
        }
        if item.state.pr_done() {
            return Err(KeltaError::conflict("The PR of this work item is already merged or closed."));
        }
        let env = self.env(&item.project_id, &item.repo_id)?;
        crate::claim::off_base(&env.repo, &item.branch, &item.worktree)?;
        if origin == ShipOrigin::Ui {
            refuse_if_busy(&env, &item, &self.load_journal(id), "Ship")?;
        }
        let remote_base = format!("{}/{}", env.repo.remote, item.base);
        if git::ref_exists(&item.worktree, &remote_base).await?
            && git::ahead_behind(&item.worktree, &remote_base).await?.0 == 0
        {
            return Err(KeltaError::conflict(format!("No commits ahead of {}.", item.base)));
        }
        let binding = env.repo.code_host.clone().ok_or_else(|| {
            KeltaError::unsupported(format!("repo {} has no code host binding", env.repo.id))
        })?;
        let host = env.core.code_host_for(&binding.account).await?;
        let j = self.load_journal(id);

        let ev = BusEvent::new(bus::PR_BEFORE_CREATE, serde_json::json!({ "draft": draft }))
            .with_project(item.project_id.clone())
            .with_work_item(item.id.clone());
        self.blocking(&env.core, ev).await?;

        let args =
            vec!["push".into(), "-u".into(), env.repo.remote.clone(), "--".into(), item.branch.clone()];
        let code = self.push_pane(&env, &mut item, &j, args).await?;
        if code != 0 {
            return Err(KeltaError::upstream(format!("git push failed (exit {code})")));
        }

        let review: Review = match host.find_for_branch(&binding.repo, &item.branch).await? {
            Some(r) => r,
            None => {
                let defaults = self.pr_defaults(&env, &item, &j, &binding.repo).await?;
                host.create(&PrCreate {
                    repo: binding.repo.clone(),
                    head: item.branch.clone(),
                    base: item.base.clone(),
                    title: draft
                        .title
                        .filter(|t| !t.trim().is_empty())
                        .or(defaults.title)
                        .unwrap_or_default(),
                    body: draft.body.or(defaults.body).unwrap_or_default(),
                    draft: draft.draft.or(defaults.draft).unwrap_or(false),
                })
                .await?
            }
        };
        self.add_title_key(&env, &item, Some(review.clone())).await;
        let item = self
            .update(id, |w| {
                w.pr_url = Some(review.url.clone());
                w.state = WorkState::PrOpen;
                true
            })
            .await?;
        env.core.publish(
            BusEvent::new(bus::PR_CREATED, serde_json::json!({ "review": review }))
                .with_project(item.project_id.clone())
                .with_work_item(item.id.clone()),
        );
        self.signal(&item, PipelineEvent::PrOpened, Some(&review)).await;
        Ok(item)
    }

    pub(crate) async fn pr_draft_impl(&self, id: &WorkItemId) -> Result<PrDraft, KeltaError> {
        let item = self.load(id).await?;
        let env = self.env(&item.project_id, &item.repo_id)?;
        let repo = env.repo.code_host.as_ref().map(|b| b.repo.clone()).unwrap_or_default();
        self.pr_defaults(&env, &item, &self.load_journal(id), &repo).await
    }

    async fn pr_defaults(
        &self,
        env: &Env,
        item: &WorkItem,
        j: &Journal,
        host_repo: &str,
    ) -> Result<PrDraft, KeltaError> {
        let mut ctx = self.item_ctx(env, item, j);
        let closes = match &j.ticket {
            Some(t) if t.is_github() => {
                let (repo, num) = t.key.rsplit_once('#').unwrap_or(("", t.key.as_str()));
                if repo.is_empty() || repo == host_repo {
                    format!("Closes #{num}")
                } else {
                    format!("Closes {}", t.key)
                }
            }
            _ => String::new(),
        };
        ctx.set("closes", closes);
        let pr = &env.settings.work.pr;
        let title = if j.ticket.is_some() || item.ticket.is_some() {
            render(&pr.title_template, &ctx, Mode::Lenient)?
        } else if let Some(t) = item.title.clone() {
            t
        } else {
            git::last_subject(&item.worktree)
                .await
                .ok()
                .filter(|s| !s.is_empty())
                .unwrap_or(item.branch.clone())
        };
        let body = render(&pr.body_template, &ctx, Mode::Lenient)?;
        let task = if item.ticket.is_none() { ctx.get("task").unwrap_or_default() } else { "" };
        let body = format!("{}\n\n{task}", body.trim()).trim().to_owned();
        Ok(PrDraft { title: Some(title), body: Some(body), draft: Some(pr.draft) })
    }

    pub(crate) async fn link_pr_impl(&self, id: &WorkItemId, review: &Review) -> Result<(), KeltaError> {
        let lock = self.item_lock(id);
        let Ok(_guard) = lock.try_lock() else { return Ok(()) };
        let mut item = self.load(id).await?;
        if item.pr_url.is_some() || item.state != WorkState::Active {
            return Ok(());
        }
        item.pr_url = Some(review.url.clone());
        item.state = WorkState::PrOpen;
        self.save(&mut item).await?;
        self.signal(&item, PipelineEvent::PrOpened, Some(review)).await;
        Ok(())
    }

    pub(crate) async fn pr_ended(&self, review: &Review, merged: bool) -> Result<(), KeltaError> {
        let items = self.store.list_items(None).await?;
        let ours = items.into_iter().filter(|w| w.pr_url.as_deref() == Some(review.url.as_str()));
        for it in ours {
            let lock = self.item_lock(&it.id);
            let guard = lock.lock().await;
            let merging = self.merge_lock.lock().await;
            let mut item = self.load(&it.id).await?;
            if item.state.pr_done() || matches!(item.state, WorkState::Finished | WorkState::Failed { .. }) {
                continue;
            }
            item.state = if merged {
                WorkState::Merged { detail: self.move_done(&item).await }
            } else {
                WorkState::PrClosed
            };
            let skipped = item.auto_finish && item.state != (WorkState::Merged { detail: None });
            self.save(&mut item).await?;
            if skipped {
                item = self.update(&item.id, |w| std::mem::take(&mut w.auto_finish)).await?;
            }
            if skipped
                && let WorkState::Merged { detail: Some(why) } = &item.state
                && let Ok(env) = self.env(&item.project_id, &item.repo_id)
            {
                let key = item.ticket.as_ref().map_or(item.branch.as_str(), |t| t.key.as_str());
                env.core.toast(Toast::warn(format!("{key} merged · auto-finish skipped: {why}")));
            }
            drop(merging);
            drop(guard);
            self.auto_finish(&item).await;
        }
        Ok(())
    }

    pub(crate) async fn auto_finish(&self, item: &WorkItem) {
        if !item.auto_finish || item.state != (WorkState::Merged { detail: None }) {
            return;
        }
        let Ok(env) = self.env(&item.project_id, &item.repo_id) else { return };
        let key = item.ticket.as_ref().map_or(item.branch.as_str(), |t| t.key.as_str());
        let opts =
            FinishOpts { remove_worktree: true, delete_branch: true, force: false, transition_to: None };
        let had_worktree = item.worktree.is_dir() && !git::same_path(&item.worktree, &env.repo.path);
        match self.finish_impl(&item.id, opts, None).await {
            Ok(_) => {
                let mut parts = vec![format!("{key} merged")];
                if had_worktree && !item.worktree.exists() {
                    parts.push("worktree removed".into());
                }
                let done = env.project.tracker.as_ref().and_then(|b| b.status_map.done.clone());
                if item.ticket.is_some()
                    && !self.open_sibling_pr(item).await
                    && let Some(t) = done.or_else(|| env.settings.work.on_merge.transition_to.clone())
                {
                    parts.push(match t {
                        TransitionTarget::Name { name } => format!("ticket → {name}"),
                        TransitionTarget::Category { category } => format!("ticket → {category:?}"),
                    });
                }
                env.core.toast(Toast::info(parts.join(" · ")));
            }
            Err(e) => {
                let why = format!("auto-finish skipped: {}", e.message);
                env.core.toast(Toast::warn(format!("{key} merged · {why}")));
                let flagged = self
                    .update(&item.id, |w| {
                        w.auto_finish = false;
                        if matches!(w.state, WorkState::Merged { .. }) {
                            w.state = WorkState::Merged { detail: Some(why.clone()) };
                        }
                        true
                    })
                    .await;
                if let Err(e) = flagged {
                    tracing::warn!(error = %e.message, "auto-finish flag not saved");
                }
            }
        }
    }

    async fn open_sibling_pr(&self, item: &WorkItem) -> bool {
        let all = self.store.list_items(None).await.unwrap_or_default();
        plan::siblings(&all, item).any(|w| w.pr_url.is_some() && !w.state.pr_done())
    }

    async fn move_done(&self, item: &WorkItem) -> Option<String> {
        if item.ticket.is_none() || self.open_sibling_pr(item).await {
            return None;
        }
        self.signal(item, PipelineEvent::Merged, None).await
    }

    pub(crate) async fn push_pane(
        &self,
        env: &Env,
        item: &mut WorkItem,
        j: &Journal,
        args: Vec<String>,
    ) -> Result<i32, KeltaError> {
        let mut rx = env.core.subscribe();
        let info = env
            .core
            .session_spawn(SpawnRequest {
                id: None,
                project_id: item.project_id.clone(),
                kind: SessionKind::Custom,
                name: Some("git push".into()),
                program: Some("git".into()),
                args,
                cwd: Some(item.worktree.clone()),
                env: BTreeMap::new(),
                cols: COLS,
                rows: ROWS,
                work_item_id: Some(item.id.clone()),
                restore: RestorePolicy::None,
                close_on_exit: CloseOnExit::OnSuccess,
                template_id: None,
            })
            .await?;
        let title = Self::tab_title(item, j);
        if let Err(e) = self
            .open_pane(
                env,
                item,
                &title,
                PaneContent::Terminal { session_id: info.id.clone() },
                Placement::SplitDown,
                true,
            )
            .await
        {
            tracing::warn!(error = %e.message, "could not show the push pane");
        }
        await_exit(&env.core, &mut rx, &info.id, PUSH_TIMEOUT).await
    }

    pub(crate) async fn add_title_key(&self, env: &Env, item: &WorkItem, review: Option<Review>) {
        let (true, Some(t), Some(binding)) = (item.pr_title_needs_key, &item.ticket, &env.repo.code_host)
        else {
            return;
        };
        let renamed = async {
            let host = env.core.code_host_for(&binding.account).await?;
            let review = match review {
                Some(r) => Some(r),
                None => host.find_for_branch(&binding.repo, &item.branch).await?,
            };
            let regex = &env.settings.reviews.ticket_key_regex;
            match review.and_then(|r| Some((plan::pr_title_with_key(&r.title, &t.key, regex)?, r.r#ref))) {
                Some((title, r)) => host.update_title(&r, &title).await,
                None => Ok(()),
            }
        }
        .await;
        if let Err(e) = renamed
            && e.code != ErrorCode::Unsupported
        {
            env.core.toast(Toast::warn(format!("{}: PR title not updated — {}", t.key, e.message)));
            return;
        }
        if let Err(e) = self.update(&item.id, |w| std::mem::replace(&mut w.pr_title_needs_key, false)).await {
            tracing::warn!(error = %e.message, "could not clear pr_title_needs_key");
        }
    }

    fn linkable(item: &WorkItem) -> Result<(), KeltaError> {
        match item.kind {
            WorkKind::Branch => {}
            WorkKind::Review => return Err(KeltaError::conflict("Review checkout: read-only")),
            WorkKind::Ticket => return Err(KeltaError::conflict("work item already has a ticket")),
        }
        if item.state == WorkState::Finished {
            return Err(KeltaError::conflict("work item is finished"));
        }
        Ok(())
    }

    pub(crate) async fn create_ticket_impl(
        &self,
        id: &WorkItemId,
        view_id: &str,
        title: &str,
        body_md: &str,
        apply_side_effects: bool,
    ) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.try_lock().map_err(|_| self.busy(id))?;
        let item = self.load(id).await?;
        Self::linkable(&item)?;
        let title = title.trim();
        if title.is_empty() {
            return Err(KeltaError::invalid("the ticket needs a title"));
        }
        let env = self.env(&item.project_id, &item.repo_id)?;
        let binding =
            env.project.tracker.as_ref().ok_or_else(|| KeltaError::invalid("this project has no tracker"))?;
        let view = binding
            .views
            .iter()
            .find(|v| v.id == view_id)
            .ok_or_else(|| KeltaError::not_found(format!("tracker source {view_id}")))?;
        let tracker = env.core.tracker_for(view.account.as_ref().unwrap_or(&binding.account)).await?;
        let ticket = tracker.create(view, title, body_md).await?.r#ref;
        let key = ticket.key.clone();
        self.link_locked(item, ticket, apply_side_effects).await.map_err(|mut e| {
            e.message = format!("created {key} but could not link it: {}", e.message);
            e
        })
    }

    pub(crate) async fn link_impl(
        &self,
        id: &WorkItemId,
        ticket: TicketRef,
        apply_side_effects: bool,
    ) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.try_lock().map_err(|_| self.busy(id))?;
        let item = self.load(id).await?;
        Self::linkable(&item)?;
        self.link_locked(item, ticket, apply_side_effects).await
    }

    async fn link_locked(
        &self,
        mut item: WorkItem,
        ticket: TicketRef,
        apply_side_effects: bool,
    ) -> Result<WorkItem, KeltaError> {
        let id = &item.id.clone();
        let env = self.env(&item.project_id, &item.repo_id)?;
        let tracker = env.core.tracker_for(&ticket.account).await?;
        let detail = tracker.get(&ticket).await?;
        let mut j = self.load_journal(id);
        let run = self.ensure_claude_run(&item, &mut j)?;
        files::write_private(
            &run.join(crate::claude::TICKET_FILE),
            files::ticket_markdown(&detail, files::BRIEF_COMMENTS).as_bytes(),
        )?;
        j.ticket =
            Some(plan::TicketSnap::from_ticket(&detail.ticket, tracker.branch_key(&ticket), tracker.kind()));
        item.kind = WorkKind::Ticket;
        item.ticket = Some(detail.ticket.r#ref.clone());
        item.pr_title_needs_key = item.pr_url.is_some();
        self.save_journal_fresh(id, &mut j)?;
        self.save(&mut item).await?;
        if apply_side_effects {
            let ctx = self.item_ctx(&env, &item, &j);
            if let Some(p) = j.plan.as_mut() {
                p.side_effects = plan::side_effects(
                    &env.settings,
                    &env.project,
                    item.ticket_source.as_deref(),
                    true,
                    &ctx,
                );
            }
            j.effects_done.clear();
            self.step_effects(&env, &mut item, &mut j).await?;
            self.save_journal_fresh(id, &mut j)?;
            if item.pr_url.is_some()
                && let Some(binding) = env.repo.code_host.clone()
            {
                let host = env.core.code_host_for(&binding.account).await?;
                if let Some(review) = host.find_for_branch(&binding.repo, &item.branch).await? {
                    self.signal(&item, PipelineEvent::PrOpened, Some(&review)).await;
                }
            }
        }
        Ok(item)
    }

    pub(crate) async fn finish_impl(
        &self,
        id: &WorkItemId,
        opts: FinishOpts,
        owner: Option<&kelta_proto::model::RunClaim>,
    ) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = lock.try_lock().map_err(|_| self.busy(id))?;
        let item = self.load(id).await?;
        if item.state == WorkState::Finished {
            return Ok(item);
        }
        let env = self.env(&item.project_id, &item.repo_id)?;
        let adopted = item.run.is_some();
        let opts =
            if adopted { FinishOpts { remove_worktree: false, delete_branch: false, ..opts } } else { opts };
        let j = self.load_journal(id);
        let opts = FinishOpts { remove_worktree: opts.remove_worktree && j.worktree_created, ..opts };
        let ev = BusEvent::new(
            bus::WORK_BEFORE_FINISH,
            serde_json::json!({ "work_item_id": item.id, "opts": opts }),
        )
        .with_project(item.project_id.clone())
        .with_work_item(item.id.clone());
        self.blocking(&env.core, ev).await?;
        if let Some(o) = owner {
            let now = self.load(id).await?;
            if !now.run.as_ref().is_some_and(|r| crate::claim::same_run(r, o)) {
                return Ok(now);
            }
        }

        let repo = env.repo.path.clone();
        let is_worktree = item.worktree.is_dir()
            && !git::same_path(&item.worktree, &repo)
            && git::worktree_at(&repo, &item.worktree).await?.is_some();
        let mut verified_clean = false;
        let merged = matches!(item.state, WorkState::Merged { .. });
        if opts.remove_worktree && is_worktree {
            if item.pr_url.is_some() {
                let timeout = Duration::from_secs(u64::from(env.settings.worktree.fetch_timeout_secs.max(1)));
                if let Err(e) = git::fetch(&repo, &env.repo.remote, &[&item.base], timeout).await {
                    tracing::warn!(error = %e.message, "fetch before finish failed");
                }
            }
            self.finish_dirty_check(&env, &item, &j, opts.force).await?;
        }

        if !adopted
            && !env.settings.worktree.teardown.trim().is_empty()
            && item.worktree.is_dir()
            && let Err(e) = self.teardown(&env, &item).await
        {
            if !opts.force {
                return Err(e);
            }
            env.core.toast(Toast::warn(e.message));
        }

        for sid in item.session_ids.iter().filter(|s| j.run_session.as_ref() != Some(*s)) {
            if env.core.session_get(sid).is_some_and(|s| s.lifecycle != Lifecycle::Exited)
                && let Err(e) = env.core.session_kill(sid, opts.force).await
            {
                tracing::warn!(session = %sid, error = %e.message, "kill on finish failed");
            }
            if self.http_sessions.lock().remove(sid)
                && let Some(h) = self.host()
            {
                h.release_http();
            }
        }

        if opts.remove_worktree && is_worktree {
            let report = self.finish_dirty_check(&env, &item, &j, opts.force).await?;
            let on_branch = git::worktree_at(&repo, &item.worktree).await?.and_then(|w| w.branch).as_deref()
                == Some(item.branch.as_str());
            verified_clean = on_branch
                && report.files.is_empty()
                && report.ignored_edited.is_empty()
                && report.unpushed == 0;
            for f in &report.copies {
                let _ = std::fs::remove_file(item.worktree.join(f));
            }
            git::worktree_remove(&repo, &item.worktree, opts.force).await?;
            env.core.publish(
                BusEvent::new(
                    bus::WORKTREE_REMOVED,
                    serde_json::json!({ "path": item.worktree, "branch": item.branch, "repo_id": item.repo_id }),
                )
                .with_project(item.project_id.clone())
                .with_work_item(item.id.clone()),
            );
        }
        if opts.delete_branch
            && git::local_branch_exists(&repo, &item.branch).await.unwrap_or(false)
            // `-d` refuses squash-merged branches; their work is verified to be in the base.
            && let Err(e) =
                git::delete_branch(&repo, &item.branch, opts.force || (merged && verified_clean)).await
        {
            env.core.toast(Toast::warn(format!("Branch {} kept: {}", item.branch, e.message)));
        }
        if let Some(t) = item.ticket.as_ref().filter(|_| !adopted) {
            let target = if item.state.pr_done() || self.open_sibling_pr(&item).await {
                opts.transition_to.clone()
            } else {
                opts.transition_to
                    .clone()
                    .or_else(|| env.project.tracker.as_ref().and_then(|b| b.status_map.done.clone()))
                    .or_else(|| item.pr_url.as_ref().and(env.settings.work.on_merge.transition_to.clone()))
            };
            if let Some(target) = target {
                match env.core.tracker_for(&t.account).await {
                    Ok(tracker) => {
                        if let Err(e) = saga::transition_ticket(
                            &env.core,
                            tracker.as_ref(),
                            t,
                            &target,
                            &item.project_id,
                            &item.id,
                        )
                        .await
                        {
                            env.core
                                .toast(Toast::warn(format!("{}: transition failed — {}", t.key, e.message)));
                        }
                    }
                    Err(e) => env.core.toast(Toast::warn(format!("{}: {}", t.key, e.message))),
                }
            }
        }
        crate::review::delete_refs(&repo, id).await;
        for dir in [&j.claude_run, &j.editor_run].into_iter().flatten() {
            let _ = std::fs::remove_dir_all(dir);
        }
        let _ = std::fs::remove_file(self.journal_path(id));
        let item = self
            .update(id, |w| {
                if owner.is_some_and(|o| !w.run.as_ref().is_some_and(|r| crate::claim::same_run(r, o))) {
                    return false;
                }
                w.state = WorkState::Finished;
                w.port_base = None;
                w.review_due = false;
                w.claude_replied = false;
                true
            })
            .await?;
        if item.state != WorkState::Finished {
            return Ok(item);
        }
        env.core.publish(
            BusEvent::new(bus::WORK_FINISHED, serde_json::json!({ "work_item_id": item.id, "opts": opts }))
                .with_project(item.project_id.clone())
                .with_work_item(item.id.clone()),
        );
        Ok(item)
    }

    async fn teardown(&self, env: &Env, item: &WorkItem) -> Result<(), KeltaError> {
        let cmd = &env.settings.worktree.teardown;
        let mut rx = env.core.subscribe();
        let info = self
            .spawn_script(env, item, "teardown", std::slice::from_ref(cmd), CloseOnExit::OnSuccess)
            .await?;
        let pane = OpenPaneRequest {
            content: PaneContent::Terminal { session_id: info.id.clone() },
            placement: Placement::SplitDown,
            focus: false,
            tab_title: None,
            work_item_id: Some(item.id.clone()),
        };
        if let Err(e) = env.core.layout_open(&item.project_id, pane).await {
            tracing::warn!(error = %e.message, "teardown pane");
        }
        match await_exit(&env.core, &mut rx, &info.id, Duration::from_secs(600)).await? {
            0 => Ok(()),
            code => Err(KeltaError::upstream(format!(
                "teardown `{cmd}` failed (exit {code}); fix it, or Finish with force to skip it"
            ))),
        }
    }

    pub(crate) async fn finish_merged_impl(
        &self,
        ids: &[WorkItemId],
    ) -> Result<FinishMergedReport, KeltaError> {
        let mut report = FinishMergedReport::default();
        for id in ids {
            let skip = |reason: String| SkippedItem { id: id.clone(), reason };
            let item = match self.load(id).await {
                Ok(item) => item,
                Err(e) => {
                    report.skipped.push(skip(e.message));
                    continue;
                }
            };
            match &item.state {
                WorkState::Merged { detail: None } => {}
                WorkState::Merged { detail: Some(why) } => {
                    report.skipped.push(skip(why.clone()));
                    continue;
                }
                _ => {
                    report.skipped.push(skip("no longer merged".into()));
                    continue;
                }
            }
            let opts =
                FinishOpts { remove_worktree: true, delete_branch: true, force: false, transition_to: None };
            match self.finish_impl(id, opts, None).await {
                Ok(done) => report.finished.push(done),
                Err(e) => report.skipped.push(skip(e.message)),
            }
        }
        Ok(report)
    }

    async fn finish_dirty_check(
        &self,
        env: &Env,
        item: &WorkItem,
        j: &Journal,
        force: bool,
    ) -> Result<DirtyReport, KeltaError> {
        let report = self.dirty_report(env, item, j).await?;
        let files: Vec<&String> = report.files.iter().chain(&report.ignored_edited).collect();
        if !force && (!files.is_empty() || report.unpushed > 0) {
            let msg = match (files.is_empty(), report.unpushed) {
                (false, 0) => format!("{} has uncommitted changes", item.worktree.display()),
                (true, n) => format!("{} has {n} unpushed commit(s)", item.branch),
                (false, n) => {
                    format!("{} has uncommitted changes and {n} unpushed commit(s)", item.worktree.display())
                }
            };
            return Err(KeltaError::new(ErrorCode::Dirty, msg).with_detail(serde_json::json!({
                "files": files,
                "unpushed": report.unpushed > 0,
                "unpushed_commits": report.unpushed,
            })));
        }
        Ok(report)
    }

    pub(crate) async fn dirty_report(
        &self,
        env: &Env,
        item: &WorkItem,
        j: &Journal,
    ) -> Result<DirtyReport, KeltaError> {
        let entries = git::dirty_files(&item.worktree).await?;
        let (mut files, mut copies) = (Vec::new(), Vec::new());
        let same_as_source = |f: &String| {
            std::fs::read(item.worktree.join(f))
                .ok()
                .is_some_and(|b| std::fs::read(env.repo.path.join(f)).is_ok_and(|src| src == b))
        };
        let unchanged = |f: &String| match j.include_hashes.get(f) {
            Some(h) => crate::files::content_hash(&item.worktree.join(f)).as_ref() == Some(h),
            None => same_as_source(f),
        };
        // Ignored copies are absent from `status`: report the edited ones too, unless force-added on the
        // branch (then committed work).
        let mut ignored_edited = Vec::new();
        for f in &j.include_copies {
            if !entries.contains(f)
                && item.worktree.join(f).is_file()
                && !unchanged(f)
                && !git::is_tracked(&item.worktree, f).await?
            {
                ignored_edited.push(f.clone());
            }
        }
        for f in entries {
            if j.include_copies.contains(&f) && unchanged(&f) { copies.push(f) } else { files.push(f) }
        }
        let mut unpushed = git::unpushed_count(&item.worktree, &item.base).await?;
        let remote_base = format!("refs/remotes/{}/{}", env.repo.remote, item.base);
        if unpushed > 0
            && git::ref_exists(&item.worktree, &remote_base).await?
            && git::changes_merged(&item.worktree, &remote_base).await?
        {
            unpushed = 0;
        }
        Ok(DirtyReport { files, ignored_edited, copies, unpushed })
    }

    pub(crate) async fn status_impl(&self, id: &WorkItemId) -> Result<GitStatus, KeltaError> {
        let item = self.refresh_rebase(id).await?;
        let env = self.env(&item.project_id, &item.repo_id)?;
        self.git_status(&env, &item).await
    }

    async fn editor_socket(&self, info: &SessionInfo) -> Option<PathBuf> {
        if let Some(s) = info.editor.as_ref().and_then(|e| e.socket.clone()) {
            return Some(s);
        }
        self.for_session(&info.id).await.and_then(|w| w.nvim_socket)
    }

    async fn editor_session(
        &self,
        core: &Arc<dyn CoreApi>,
        target: &EditorTarget,
    ) -> Result<SessionInfo, KeltaError> {
        match target {
            EditorTarget::Session { id } => {
                core.session_get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))
            }
            EditorTarget::WorkItem { id } => {
                let item = self.load(id).await?;
                item.session_ids
                    .iter()
                    .filter_map(|s| core.session_get(s))
                    .find(|s| {
                        matches!(s.kind, SessionKind::Editor { .. }) && s.lifecycle != Lifecycle::Exited
                    })
                    .ok_or_else(|| KeltaError::not_found(format!("work item {id} has no editor session")))
            }
        }
    }

    pub(crate) async fn editor_open_impl(
        &self,
        target: EditorTarget,
        path: &Path,
        line: Option<u32>,
    ) -> Result<(), KeltaError> {
        let core = self.api()?;
        let info = self.editor_session(&core, &target).await?;
        let SessionKind::Editor { adapter } = &info.kind else {
            return Err(KeltaError::invalid(format!("session {} is not an editor", info.id)));
        };
        let settings = core.settings(Some(&info.project_id));
        let preset = editor::preset(&settings.editor, Some(adapter))
            .cloned()
            .ok_or_else(|| KeltaError::invalid(format!("unknown editor preset {adapter}")))?;
        let file = if path.is_absolute() { path.to_path_buf() } else { info.cwd.join(path) };
        match preset.open {
            EditorOpenMode::Rpc => {
                let sock = self.editor_socket(&info).await.ok_or_else(|| {
                    KeltaError::not_found(format!("no nvim socket for session {}", info.id))
                })?;
                let mut c = NvimClient::connect(&sock).await?;
                c.edit(&file, line, true).await
            }
            EditorOpenMode::Keys => {
                let tpl =
                    preset.open_keys.clone().unwrap_or_else(|| "<C-\\><C-N>:edit +{line} {file}<CR>".into());
                let name = file.to_string_lossy();
                if name.chars().any(char::is_control) {
                    return Err(KeltaError::invalid("file name contains control characters"));
                }
                let mut ctx = editor::ctx(None, ".", Some(&file), line, &info.cwd, &info.id.sid8());
                ctx.set("file", editor::ex_escape(&name));
                let keys = render(&tpl, &ctx, Mode::Lenient)?;
                core.session_write(&info.id, &editor::vim_keys(&keys)).await
            }
            EditorOpenMode::Command => {
                let tpl = preset.open_cmd.clone().unwrap_or_default();
                let ctx = editor::ctx(None, ".", Some(&file), line, &info.cwd, &info.id.sid8());
                editor::run_detached(&editor::render_args(&tpl, &ctx)?, &info.cwd).await
            }
            EditorOpenMode::None => {
                Err(KeltaError::unsupported(format!("editor {} cannot open files remotely", preset.id)))
            }
        }
    }

    pub(crate) async fn editor_diff_impl(
        &self,
        target: EditorTarget,
        old: &Path,
        proposed: &Path,
        close: bool,
    ) -> Result<(), KeltaError> {
        let core = self.api()?;
        let info = self.editor_session(&core, &target).await?;
        let sock = self
            .editor_socket(&info)
            .await
            .ok_or_else(|| KeltaError::unsupported("the IDE diff needs an nvim (RPC) editor session"))?;
        let path = |p: &Path| rmpv::Value::from(p.to_string_lossy().as_ref());
        let mut c = NvimClient::connect(&sock).await?;
        c.exec_lua(crate::nvim::LUA_DIFF, vec![path(old), path(proposed), rmpv::Value::from(close)])
            .await
            .map(|_| ())
    }

    pub(crate) async fn editor_quickfix_impl(
        &self,
        target: EditorTarget,
        files: &[PathBuf],
    ) -> Result<(), KeltaError> {
        let core = self.api()?;
        let info = self.editor_session(&core, &target).await?;
        let sock = self
            .editor_socket(&info)
            .await
            .ok_or_else(|| KeltaError::unsupported("the quickfix list needs an nvim (RPC) editor session"))?;
        let files: Vec<rmpv::Value> =
            files.iter().map(|f| rmpv::Value::from(info.cwd.join(f).to_string_lossy().as_ref())).collect();
        let mut c = NvimClient::connect(&sock).await?;
        c.exec_lua(
            crate::nvim::LUA_QUICKFIX,
            vec![rmpv::Value::from("Files Claude touched"), rmpv::Value::Array(files)],
        )
        .await
        .map(|_| ())
    }

    pub(crate) async fn send_selection_impl(
        &self,
        editor_session: &SessionId,
        claude_session: &SessionId,
    ) -> Result<(), KeltaError> {
        let core = self.api()?;
        let ed = core
            .session_get(editor_session)
            .ok_or_else(|| KeltaError::not_found(format!("session {editor_session}")))?;
        let cl = core
            .session_get(claude_session)
            .ok_or_else(|| KeltaError::not_found(format!("session {claude_session}")))?;
        let sock = self
            .editor_socket(&ed)
            .await
            .ok_or_else(|| KeltaError::unsupported("send selection needs an nvim (RPC) editor session"))?;
        let mut c = NvimClient::connect(&sock).await?;
        let sel = c.selection().await?;
        if sel.path.is_empty() {
            return Err(KeltaError::invalid("the editor buffer has no file"));
        }
        let text = selection_ref(Path::new(&sel.path), &cl.cwd, sel.l1, sel.l2);
        cl.refuse_hosted()?;
        let bytes = if cl.kind == SessionKind::Claude { format!("\x1b[200~{text}\x1b[201~") } else { text };
        core.session_write(&cl.id, bytes.as_bytes()).await
    }

    pub(crate) async fn follow_edit(&self, claude: &SessionId, path: &Path) -> Result<(), KeltaError> {
        let core = self.api()?;
        let Some(cl) = core.session_get(claude) else { return Ok(()) };
        let settings = core.settings(Some(&cl.project_id));
        let mode = settings.editor.follow_claude_edits;
        if mode == kelta_proto::settings::FollowEdits::Off {
            return Ok(());
        }
        let mut sockets: Vec<PathBuf> = Vec::new();
        if let Some(w) = self.for_session(claude).await {
            sockets.extend(w.nvim_socket);
        }
        if sockets.is_empty() {
            for s in core.session_list(Some(&cl.project_id)) {
                if matches!(s.kind, SessionKind::Editor { .. })
                    && s.lifecycle != Lifecycle::Exited
                    && let Some(sock) = s.editor.and_then(|e| e.socket)
                {
                    sockets.push(sock);
                }
            }
        }
        let file = if path.is_absolute() { path.to_path_buf() } else { cl.cwd.join(path) };
        for sock in sockets {
            let mut c = match NvimClient::connect(&sock).await {
                Ok(c) => c,
                Err(_) => continue,
            };
            if mode == kelta_proto::settings::FollowEdits::Open {
                let _ = c.edit(&file, None, false).await;
            }
            let _ = c.checktime().await;
        }
        Ok(())
    }

    fn nvim_target(
        &self,
        core: &Arc<dyn CoreApi>,
        s: &SessionInfo,
        items: &[WorkItem],
    ) -> Option<(PathBuf, PathBuf)> {
        let SessionKind::Editor { adapter } = &s.kind else { return None };
        if s.lifecycle != Lifecycle::Live {
            return None;
        }
        let settings = core.settings(Some(&s.project_id));
        let preset = editor::preset(&settings.editor, Some(adapter))?;
        if preset.restore != EditorRestore::Mksession || preset.open != EditorOpenMode::Rpc {
            return None;
        }
        let item = items.iter().find(|w| w.session_ids.contains(&s.id));
        let sock = s
            .editor
            .as_ref()
            .and_then(|e| e.socket.clone())
            .or_else(|| item.and_then(|w| w.nvim_socket.clone()))?;
        let file = item
            .and_then(|w| self.load_journal(&w.id).editor_session_file)
            .unwrap_or_else(|| self.dirs.data.join("sessions").join(format!("{}.vim", s.id.as_str())));
        Some((sock, file))
    }

    pub(crate) async fn park_editor_impl(&self, item: &WorkItem, s: &SessionInfo) -> Result<u32, KeltaError> {
        let core = self.api()?;
        let (sock, file) = self
            .nvim_target(&core, s, std::slice::from_ref(item))
            .ok_or_else(|| KeltaError::conflict("this editor cannot be checked for unsaved buffers"))?;
        let mut c = NvimClient::connect(&sock).await?;
        let n = c.unsaved().await?;
        if n == 0 {
            if let Some(dir) = file.parent() {
                files::private_dir(dir)?;
            }
            c.mksession(&file).await?;
        }
        Ok(n)
    }

    pub(crate) async fn park_teardown_impl(&self, item: &WorkItem) -> Result<(), KeltaError> {
        let env = self.env(&item.project_id, &item.repo_id)?;
        if env.settings.worktree.teardown.trim().is_empty() || !item.worktree.is_dir() {
            return Ok(());
        }
        self.teardown(&env, item).await
    }

    pub(crate) async fn quit_hook_impl(&self) -> Result<(), KeltaError> {
        let core = self.api()?;
        let items = self.store.list_items(None).await.unwrap_or_default();
        let sessions_dir = self.dirs.data.join("sessions");
        let targets: Vec<(PathBuf, PathBuf)> =
            core.session_list(None).iter().filter_map(|s| self.nvim_target(&core, s, &items)).collect();
        if targets.is_empty() {
            return Ok(());
        }
        files::private_dir(&sessions_dir)?;
        let jobs = targets.into_iter().map(|(sock, file)| async move {
            let mut c = NvimClient::connect(&sock).await?;
            c.mksession(&file).await
        });
        let results = tokio::time::timeout(Duration::from_secs(3), futures::future::join_all(jobs))
            .await
            .unwrap_or_default();
        for r in results {
            if let Err(e) = r {
                tracing::warn!(error = %e.message, "nvim mksession on quit failed");
            }
        }
        Ok(())
    }

    pub(crate) async fn startup_impl(&self) -> Result<(), KeltaError> {
        let core = self.api()?;
        files::private_dir(&self.dirs.data)?;
        let ctl = self.dirs.stable_ctl();
        files::write_private(
            &self.dirs.data.join("lazygit-kelta.yml"),
            files::lazygit_config(&ctl).as_bytes(),
        )?;
        let items = self.store.list_items(None).await?;
        let mut repos: Vec<PathBuf> = Vec::new();
        for w in &items {
            if let Some(p) = core.project(&w.project_id)
                && let Some(r) = p.repos.iter().find(|r| r.id == w.repo_id)
                && r.path.is_dir()
                && !repos.contains(&r.path)
            {
                repos.push(r.path.clone());
            }
        }
        let keep: HashSet<String> =
            items.iter().filter(|w| w.state != WorkState::Finished).map(|w| w.id.to_string()).collect();
        for r in repos {
            if let Err(e) = git::worktree_prune(&r).await {
                tracing::warn!(repo = %r.display(), error = %e.message, "git worktree prune failed");
            }
            if let Err(e) = crate::review::prune_refs(&r, &keep).await {
                tracing::warn!(repo = %r.display(), error = %e.message, "review refs prune failed");
            }
        }
        for w in items.iter().filter(|w| w.auto_finish) {
            self.auto_finish(w).await;
        }
        for w in items.into_iter().filter(|w| matches!(w.state, WorkState::Starting | WorkState::Planned)) {
            let lock = self.item_lock(&w.id);
            let Ok(_guard) = lock.try_lock() else { continue };
            let mut item = self.load(&w.id).await?;
            let step = item
                .steps
                .iter()
                .find(|s| !matches!(s.status, StepStatus::Done | StepStatus::Skipped))
                .map(|s| s.step.clone())
                .unwrap_or_else(|| "persist".into());
            let msg = "interrupted (Kelta quit during start)".to_owned();
            self.set_step(&mut item, &step, StepStatus::Failed, Some(msg.clone())).await?;
            item.state = WorkState::Failed { step, message: msg };
            self.save(&mut item).await?;
        }
        Ok(())
    }

    pub(crate) fn on_session_exited(&self, sid: &SessionId) {
        if self.http_sessions.lock().remove(sid)
            && let Some(h) = self.host()
        {
            h.release_http();
        }
    }
}

pub(crate) struct DirtyReport {
    pub files: Vec<String>,
    pub ignored_edited: Vec<String>,
    pub copies: Vec<String>,
    pub unpushed: u32,
}

pub(crate) fn rel_to(file: &Path, cwd: &Path) -> Option<PathBuf> {
    match file.strip_prefix(cwd) {
        Ok(p) => Some(p.to_path_buf()),
        Err(_) => git::canon(file).strip_prefix(git::canon(cwd)).ok().map(Path::to_path_buf),
    }
}

pub fn selection_ref(file: &Path, cwd: &Path, l1: u32, l2: u32) -> String {
    let rel = rel_to(file, cwd).unwrap_or_else(|| file.to_path_buf());
    let lines = if l1 >= l2 { format!("L{l1}") } else { format!("L{l1}-{l2}") };
    // A file name is untrusted: control chars could end Claude's bracketed paste or submit (#288).
    let rel: String = rel.to_string_lossy().chars().filter(|c| !c.is_control()).collect();
    format!("@{rel}#{lines} ")
}
