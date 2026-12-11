use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::codehost::{
    CodeHostKind, Feedback, PrCreate, PrDraft, Review, ReviewDetail, ReviewKind, ReviewQuery, ReviewRef,
};
use crate::codehost::{MergeMethod, ReviewItem};
use crate::ctl::CtlCommand;
use crate::error::KeltaError;
use crate::events::{BusEvent, Notification, Toast, UiEvent};
use crate::ext::{ProxiedRequest, ProxiedResponse, ToolHandle};
use crate::ids::{AccountId, PluginId, ProjectId, SessionId, ToolId, WorkItemId};
use crate::ipc::{AccountTestResult, WindowState};
use crate::model::{
    AttachInfo, ClaudeUsage, EditorTarget, OpenPaneRequest, PaneRef, Placement, ProjectDraft, ProjectInfo,
    ReviewNote, RunClaim, RunState, Scope, SessionInfo, ShipOrigin, SpawnRequest, StatusChange, StepStatus,
    TemplateCtx, WorkItem, WorkStepStatus, WorkflowStart,
};
use crate::secret::{Secret, SecretBackendStatus, SecretCtx, SecretRef};
use crate::settings::TrackerView;
use crate::settings::{BlockedMarker, Layer, ProjectConfig, Settings, SourceField, TrackerBinding};
use crate::term::{KillSignal, PtySpawnSpec, TerminalEvent, TerminalLimits, TerminalPalette, TerminalStats};
use crate::tracker::{
    Assignee, Column, Cursor, Page, SourceHit, Ticket, TicketDetail, TicketItem, TicketPage, TicketRef,
    TrackerCaps, TrackerKind, Transition, User,
};

pub const ANY_VIEW: u32 = 0;

pub trait TerminalHost: Send + Sync {
    fn spawn(&self, spec: PtySpawnSpec) -> Result<(), KeltaError>;
    fn attach(
        &self,
        id: &SessionId,
        cols: u16,
        rows: u16,
        sink: Box<dyn FrameSink>,
    ) -> Result<AttachInfo, KeltaError>;
    fn detach(&self, id: &SessionId, generation: u32);
    fn write(&self, id: &SessionId, bytes: &[u8]) -> Result<(), KeltaError>;
    fn resize(&self, id: &SessionId, cols: u16, rows: u16) -> Result<(), KeltaError>;
    fn ack(&self, id: &SessionId, generation: u32, bytes: u32);
    fn kill(&self, id: &SessionId, signal: KillSignal) -> Result<(), KeltaError>;
    /// OSC 4/10/11/12 replies.
    fn set_palette(&self, palette: TerminalPalette);
    fn set_limits(&self, limits: TerminalLimits);
    fn text_tail(&self, id: &SessionId, max_lines: u32) -> Result<String, KeltaError>;
    fn history_tail(&self, id: &SessionId, max_lines: u32) -> Result<String, KeltaError>;
    fn history_delete(&self, id: &SessionId);
    fn stats(&self) -> TerminalStats;
    fn persistent(&self) -> bool {
        false
    }
    fn shutdown(&self) {}
    fn adopt(
        &self,
        _id: &SessionId,
        _events: Arc<dyn TerminalEvents>,
    ) -> Result<Option<BTreeMap<String, String>>, KeltaError> {
        Ok(None)
    }
}

pub trait FrameSink: Send {
    fn send(&mut self, frame: Vec<u8>) -> bool;
}

pub trait TerminalEvents: Send + Sync {
    fn on_event(&self, id: &SessionId, ev: TerminalEvent);
}

#[async_trait]
pub trait Tracker: Send + Sync {
    fn kind(&self) -> TrackerKind;
    fn caps(&self) -> TrackerCaps;
    async fn me(&self) -> Result<User, KeltaError>;
    async fn list(&self, view: &TrackerView, cursor: Option<Cursor>) -> Result<Page<Ticket>, KeltaError>;
    async fn get(&self, t: &TicketRef) -> Result<TicketDetail, KeltaError>;
    async fn columns(&self, b: &TrackerBinding) -> Result<Vec<Column>, KeltaError>;
    async fn transitions(&self, t: &TicketRef) -> Result<Vec<Transition>, KeltaError>;
    async fn transition(
        &self,
        t: &TicketRef,
        transition_id: &str,
        fields: Option<Value>,
    ) -> Result<Ticket, KeltaError>;
    async fn comment(&self, t: &TicketRef, markdown: &str) -> Result<(), KeltaError>;
    async fn assign(&self, t: &TicketRef, who: Assignee) -> Result<Ticket, KeltaError>;
    fn browser_url(&self, t: &TicketRef) -> String;
    fn branch_key(&self, t: &TicketRef) -> String;
    async fn sources(&self, _query: &str) -> Result<Vec<SourceHit>, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot list sources"))
    }
    async fn search(&self, _view: &TrackerView, _text: &str) -> Result<Vec<Ticket>, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot search"))
    }

    async fn fields(&self, _view: &TrackerView) -> Result<Vec<SourceField>, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot list its fields"))
    }

    async fn assignable_users(&self, _t: &TicketRef, _query: &str) -> Result<Vec<User>, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot list assignable users"))
    }

    async fn priorities(&self, _t: &TicketRef) -> Result<Vec<String>, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot set priorities"))
    }

    async fn set_priority(&self, _t: &TicketRef, _priority: &str) -> Result<Ticket, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot set priorities"))
    }

    async fn set_body(&self, _t: &TicketRef, _body_md: &str) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot edit ticket descriptions"))
    }

    async fn set_blocked(
        &self,
        _t: &TicketRef,
        _marker: &BlockedMarker,
        _blocked: bool,
    ) -> Result<Ticket, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot set this blocked marker"))
    }

    async fn close(&self, _t: &TicketRef) -> Result<Ticket, KeltaError> {
        Err(KeltaError::unsupported("this tracker has no close apart from its statuses"))
    }

    async fn create(
        &self,
        _project: &TrackerView,
        _title: &str,
        _body_md: &str,
    ) -> Result<Ticket, KeltaError> {
        Err(KeltaError::unsupported("this tracker cannot create tickets"))
    }
}

#[async_trait]
pub trait CodeHost: Send + Sync {
    fn kind(&self) -> CodeHostKind;
    async fn me(&self) -> Result<User, KeltaError>;
    async fn changed_since_last(&self) -> Result<bool, KeltaError> {
        Ok(true)
    }
    async fn list_reviews(&self, q: &ReviewQuery) -> Result<Vec<Review>, KeltaError>;
    async fn list_open(&self, _repos: &[String], _include_drafts: bool) -> Result<Vec<Review>, KeltaError> {
        Err(KeltaError::unsupported("can't list team PRs"))
    }
    async fn get(&self, r: &ReviewRef) -> Result<ReviewDetail, KeltaError>;
    async fn approve(&self, r: &ReviewRef, head_sha: &str) -> Result<(), KeltaError>;
    async fn comment(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError>;
    async fn request_changes(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError>;
    async fn post_note(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError> {
        self.comment(r, body).await
    }
    async fn add_pending_comment(
        &self,
        _r: &ReviewRef,
        _path: &str,
        _line: u32,
        _body: &str,
    ) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("pending review comments"))
    }
    async fn create(&self, d: &PrCreate) -> Result<Review, KeltaError>;
    async fn update_title(&self, _r: &ReviewRef, _title: &str) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("this code host cannot rename pull requests"))
    }
    async fn find_for_branch(&self, repo: &str, branch: &str) -> Result<Option<Review>, KeltaError>;
    /// `pull/N/head:…` | `merge-requests/N/head:…`.
    fn fetch_refspec(&self, r: &ReviewRef, local_branch: &str) -> String;
    async fn feedback(&self, _r: &ReviewRef) -> Result<Feedback, KeltaError> {
        Err(KeltaError::unsupported("this code host cannot read review feedback"))
    }
    async fn rerequest_review(&self, _r: &ReviewRef, _who: &[String]) -> Result<Vec<String>, KeltaError> {
        Err(KeltaError::unsupported("this code host cannot re-request reviews"))
    }
    async fn resolve_threads(&self, _r: &ReviewRef, _ids: &[String]) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("this code host cannot resolve threads"))
    }
    async fn arm_auto_merge(&self, _r: &ReviewRef, _method: MergeMethod) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("this code host cannot merge when ready"))
    }
    async fn disarm_auto_merge(&self, _r: &ReviewRef) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("this code host cannot merge when ready"))
    }
    async fn set_draft(&self, _r: &ReviewRef, _draft: bool) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("this code host cannot change a pull request's draft state"))
    }
}

pub trait SettingsSource: Send + Sync {
    fn effective(&self, project: Option<&ProjectId>) -> Arc<Settings>;
    fn project(&self, id: &ProjectId) -> Option<Arc<ProjectConfig>>;
    fn projects(&self) -> Vec<Arc<ProjectConfig>>;
    fn project_unreadable(&self, _id: &ProjectId) -> bool {
        false
    }
}

#[async_trait]
pub trait SecretResolver: Send + Sync {
    async fn resolve(&self, r: &SecretRef, ctx: &SecretCtx) -> Result<Secret, KeltaError>;
    async fn set(&self, r: &SecretRef, value: &str) -> Result<(), KeltaError>;
    async fn delete(&self, r: &SecretRef) -> Result<(), KeltaError>;
    async fn backends_status(&self) -> Vec<SecretBackendStatus>;
    fn invalidate(&self, r: &SecretRef);
}

pub trait PluginSettingsSource: Send + Sync {
    fn fragments(&self) -> Vec<(PluginId, Value)>;
}

#[async_trait]
pub trait CoreApi: Send + Sync {
    async fn session_spawn(&self, req: SpawnRequest) -> Result<SessionInfo, KeltaError>;
    async fn session_write(&self, id: &SessionId, bytes: &[u8]) -> Result<(), KeltaError>;
    async fn session_kill(&self, id: &SessionId, force: bool) -> Result<(), KeltaError>;
    fn session_get(&self, id: &SessionId) -> Option<SessionInfo>;
    fn session_list(&self, project: Option<&ProjectId>) -> Vec<SessionInfo>;
    async fn session_apply_hook(&self, id: &SessionId, change: StatusChange) -> Result<(), KeltaError>;
    async fn session_set_usage(&self, _id: &SessionId, _usage: ClaudeUsage) -> Result<(), KeltaError> {
        Ok(())
    }
    fn session_ask(
        &self,
        id: &SessionId,
        question: String,
        options: Vec<String>,
        body_md: Option<String>,
    ) -> Result<(), KeltaError>;
    fn session_claude_runs_hook(&self, _id: &SessionId, _payload: &crate::hooks::HookPayload) {}
    fn claude_permission_mode(&self) -> Option<crate::settings::PermissionMode> {
        None
    }
    async fn layout_open(&self, project: &ProjectId, req: OpenPaneRequest) -> Result<PaneRef, KeltaError>;
    fn project(&self, id: &ProjectId) -> Option<ProjectInfo>;
    fn settings(&self, project: Option<&ProjectId>) -> Arc<Settings>;
    fn project_list(&self) -> Vec<ProjectInfo> {
        Vec::new()
    }
    fn project_add(&self, _path: &Path) -> Result<(ProjectInfo, ProjectDraft), KeltaError> {
        Err(KeltaError::unsupported("project_add"))
    }
    fn settings_write(
        &self,
        _layer: Layer,
        _project: Option<&ProjectId>,
        _path: &str,
        _value: Value,
    ) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("settings_write"))
    }
    async fn account_test(&self, _account: &AccountId) -> Result<AccountTestResult, KeltaError> {
        Err(KeltaError::unsupported("account_test"))
    }
    async fn tracker_for(&self, account: &AccountId) -> Result<Arc<dyn Tracker>, KeltaError>;
    async fn code_host_for(&self, account: &AccountId) -> Result<Arc<dyn CodeHost>, KeltaError>;
    async fn review_list(&self, scope: Scope, kind: ReviewKind) -> Result<Vec<ReviewItem>, KeltaError>;
    async fn ticket_transition(
        &self,
        ticket: &TicketRef,
        transition_id: &str,
        fields: Option<Value>,
        session: Option<&SessionId>,
    ) -> Result<Ticket, KeltaError>;
    async fn ticket_comment(
        &self,
        ticket: &TicketRef,
        markdown: &str,
        session: Option<&SessionId>,
    ) -> Result<(), KeltaError>;
    async fn ticket_list(
        &self,
        _scope: Scope,
        _view_id: Option<String>,
        _cursor: Option<Cursor>,
        _refresh: bool,
    ) -> Result<TicketPage, KeltaError> {
        Ok(TicketPage::default())
    }
    async fn local_tags(&self) -> Result<crate::model::LocalTags, KeltaError> {
        Ok(crate::model::LocalTags::default())
    }
    async fn ticket_by_key(
        &self,
        key: &str,
        account: Option<&AccountId>,
    ) -> Result<Option<TicketItem>, KeltaError> {
        let page = self.ticket_list(Scope::All, None, None, false).await?;
        Ok(page
            .items
            .into_iter()
            .find(|i| i.ticket.r#ref.key == key && account.is_none_or(|a| &i.ticket.r#ref.account == a)))
    }
    async fn ticket_set_body(&self, ticket: &TicketRef, body_md: &str) -> Result<(), KeltaError> {
        self.tracker_for(&ticket.account).await?.set_body(ticket, body_md).await
    }
    async fn ticket_close(&self, ticket: &TicketRef) -> Result<Ticket, KeltaError> {
        self.tracker_for(&ticket.account).await?.close(ticket).await
    }
    async fn ticket_assign(&self, _ticket: &TicketRef, _who: Assignee) -> Result<Ticket, KeltaError> {
        Err(KeltaError::unsupported("ticket_assign"))
    }
    async fn ticket_get(&self, _ticket: &TicketRef) -> Result<TicketDetail, KeltaError> {
        Err(KeltaError::unsupported("ticket_get"))
    }
    async fn work_for_session(&self, id: &SessionId) -> Option<WorkItem>;
    async fn ticket_for_session(&self, id: &SessionId) -> Option<TicketRef> {
        self.work_for_session(id).await.and_then(|w| w.ticket)
    }
    async fn work_get(&self, _id: &WorkItemId) -> Option<WorkItem> {
        None
    }
    async fn work_list(&self, _project: Option<&ProjectId>) -> Result<Vec<WorkItem>, KeltaError> {
        Ok(Vec::new())
    }
    async fn work_create_pr(
        &self,
        id: &WorkItemId,
        draft: PrDraft,
        origin: ShipOrigin,
    ) -> Result<WorkItem, KeltaError>;
    async fn review(&self, _r: &ReviewRef) -> Option<Review> {
        None
    }
    async fn cached_review(&self, _url: &str) -> Option<Review> {
        None
    }
    async fn work_feedback(&self, id: &WorkItemId) -> Result<Feedback, KeltaError>;
    async fn work_fix_checks(&self, _review: &Review) -> Result<String, KeltaError> {
        Err(KeltaError::unsupported("work_fix_checks"))
    }
    async fn workflow_start(
        &self,
        _project: Option<&ProjectId>,
        _workflow: &str,
        _ticket: Option<TicketRef>,
    ) -> Result<WorkflowStart, KeltaError> {
        Err(KeltaError::unsupported("workflow_start"))
    }
    async fn work_claim(
        &self,
        _project: &ProjectId,
        _ticket: TicketRef,
        _worktree: Option<PathBuf>,
        _branch: Option<String>,
        _run: RunClaim,
        _adopt: bool,
    ) -> Result<WorkItem, KeltaError> {
        Err(KeltaError::unsupported("work_claim"))
    }
    async fn work_report(
        &self,
        _key: &str,
        _phase: Option<String>,
        _state: RunState,
        _note: Option<String>,
        _sha: Option<String>,
        _caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        Err(KeltaError::unsupported("work_report"))
    }
    async fn work_release(
        &self,
        _key: &str,
        _sha: Option<String>,
        _caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        Err(KeltaError::unsupported("work_release"))
    }
    async fn work_link_pr(
        &self,
        _project: &ProjectId,
        _ticket: TicketRef,
        _pr: Review,
    ) -> Result<(WorkItem, bool), KeltaError> {
        Err(KeltaError::unsupported("work_link_pr"))
    }
    async fn editor_open(
        &self,
        target: EditorTarget,
        path: &Path,
        line: Option<u32>,
    ) -> Result<(), KeltaError>;
    /// Claude IDE bridge `openDiff`: `old` next to `proposed` in the editor (nvim RPC only);
    /// `close` closes that diff again.
    async fn editor_diff(
        &self,
        target: EditorTarget,
        old: &Path,
        proposed: &Path,
        close: bool,
    ) -> Result<(), KeltaError>;
    async fn tool_open(
        &self,
        project: &ProjectId,
        tool: &ToolId,
        ctx: TemplateCtx,
        placement: Placement,
    ) -> Result<ToolHandle, KeltaError>;
    fn publish(&self, ev: BusEvent);
    fn subscribe(&self) -> tokio::sync::broadcast::Receiver<BusEvent>;
    async fn notify(&self, n: Notification) -> Result<(), KeltaError>;
    fn toast(&self, t: Toast);
    async fn clipboard_copy(&self, _text: String) -> Result<(), KeltaError> {
        Err(KeltaError::unsupported("clipboard"))
    }
    async fn http_fetch(&self, req: ProxiedRequest) -> Result<ProxiedResponse, KeltaError>;
    fn login_path(&self) -> Option<String> {
        None
    }
    /// Claude Code's config dir (`CLAUDE_CONFIG_DIR`, else `~/.claude`) as a Claude of `project` sees it
    /// (project and terminal env override the login env); `None` when unknown.
    fn claude_config_dir(&self, _project: Option<&ProjectId>) -> Option<std::path::PathBuf> {
        None
    }
    async fn ctl(&self, cmd: CtlCommand) -> Result<Value, KeltaError>;
}

pub trait UiBridge: Send + Sync {
    fn emit(&self, ev: UiEvent);
    /// Linux urgency hint / macOS bounce (informational).
    fn request_attention(&self);
    fn notify(&self, n: Notification) -> Result<(), KeltaError>;
    fn window_state(&self) -> WindowState;
    fn main_window_visible(&self) -> bool {
        self.window_state().visible
    }
    fn reload_webview(&self, safe: bool, label: Option<&str>);
    /// WebKit helper pids for `perf_snapshot` (macOS WebContent etc.); default none.
    fn webview_pids(&self) -> Vec<u32> {
        Vec::new()
    }
}

#[async_trait]
pub trait WorkStore: Send + Sync {
    async fn put_item(&self, item: &WorkItem) -> Result<(), KeltaError>;
    async fn put_item_quiet(&self, item: &WorkItem) -> Result<(), KeltaError>;
    async fn get_item(&self, id: &WorkItemId) -> Result<Option<WorkItem>, KeltaError>;
    async fn list_items(&self, project: Option<&ProjectId>) -> Result<Vec<WorkItem>, KeltaError>;
    async fn set_step(
        &self,
        id: &WorkItemId,
        step: &str,
        status: StepStatus,
        detail: Option<String>,
    ) -> Result<(), KeltaError>;
    async fn steps(&self, id: &WorkItemId) -> Result<Vec<WorkStepStatus>, KeltaError>;
    async fn notes(&self, id: &WorkItemId) -> Result<Vec<ReviewNote>, KeltaError>;
    async fn put_note(&self, note: &ReviewNote) -> Result<i64, KeltaError>;
    async fn claim_item(&self, item: &WorkItem) -> Result<Result<WorkItem, Box<WorkItem>>, KeltaError>;
}

pub fn claim_holder<'a>(items: impl IntoIterator<Item = &'a WorkItem>, item: &WorkItem) -> Option<WorkItem> {
    let t = item.ticket.as_ref()?;
    items
        .into_iter()
        .find(|w| {
            w.id != item.id
                && w.state != crate::model::WorkState::Finished
                && w.ticket.as_ref().is_some_and(|x| x.account == t.account && x.key == t.key)
        })
        .cloned()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PluginGrant {
    pub permission: String,
    pub granted_at: String,
    pub manifest_sha256: String,
}

#[async_trait]
pub trait GrantStore: Send + Sync {
    async fn grants(&self, plugin: &PluginId) -> Result<Vec<PluginGrant>, KeltaError>;
    async fn grant(
        &self,
        plugin: &PluginId,
        permissions: &[String],
        manifest_sha256: &str,
    ) -> Result<(), KeltaError>;
    async fn revoke_all(&self, plugin: &PluginId) -> Result<(), KeltaError>;

    async fn kv_get(&self, plugin: &PluginId, key: &str) -> Result<Option<String>, KeltaError>;
    async fn kv_set(
        &self,
        plugin: &PluginId,
        key: &str,
        value: String,
        quota: usize,
    ) -> Result<(), KeltaError>;
    async fn kv_delete(&self, plugin: &PluginId, key: &str) -> Result<(), KeltaError>;
    async fn kv_keys(&self, plugin: &PluginId) -> Result<Vec<String>, KeltaError>;
}

pub fn kv_quota_error(quota: usize) -> KeltaError {
    KeltaError::invalid(format!("kv.set: plugin storage is limited to {quota} bytes"))
}

#[async_trait]
pub trait TrustStore: Send + Sync {
    async fn trusted_hash(&self, path: &Path) -> Result<Option<String>, KeltaError>;
    async fn set_trust(&self, path: &Path, sha256: Option<String>) -> Result<(), KeltaError>;
}
