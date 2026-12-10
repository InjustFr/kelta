//! Domain model (ARCHITECTURE §5, §5.1): projects, sessions, layout, work items.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::codehost::{CiState, PrState, ReviewKind, ReviewRef};
use crate::ids::{
    PaneId, PluginId, ProjectId, ScreenInstanceId, SessionId, TabId, ToolId, ToolInstanceId, WorkItemId,
};
use crate::settings::{
    ClaudeEffort, ClaudeHost, CodeHostBinding, PermissionMode, StartOption, TrackerBinding, TransitionTarget,
};
use crate::tracker::{TicketGroupBy, TicketRef, TicketSort, Who};

// ---------------------------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ProjectInfo {
    pub id: ProjectId,
    pub name: String,
    /// As stored: `line:<hue>[-cased]`, a legacy `theme:<slot>` or a `#rrggbb` hex; only the UI resolves it to a colour.
    pub color: Option<String>,
    pub icon: Option<String>,
    pub repos: Vec<RepoInfo>,
    pub tracker: Option<TrackerBinding>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub deploy_after_merge: Option<bool>,
    pub open: bool,
    pub active: bool,
    pub attention: AttentionSummary,
    /// `true` for the built-in Home project.
    pub builtin: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RepoInfo {
    pub id: String,
    pub path: PathBuf,
    pub primary: bool,
    pub remote: String,
    pub base: String,
    pub code_host: Option<CodeHostBinding>,
    /// Path exists on disk and is a git repo.
    pub exists: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct AttentionSummary {
    pub level: Attention,
    pub needs_input: u32,
}

/// `project_detect` result, editable in the "New project" sheet and passed to `project_create`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ProjectDraft {
    pub suggested_id: ProjectId,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    pub repos: Vec<RepoDraft>,
    pub code_host_hints: Vec<CodeHostHint>,
    pub tracker_hints: Vec<TrackerHint>,
    #[serde(default)]
    pub tracker: Option<TrackerBinding>,
    #[serde(default)]
    pub default_template: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RepoDraft {
    pub id: String,
    pub path: PathBuf,
    pub primary: bool,
    pub remote: String,
    pub base: String,
    #[serde(default)]
    pub remote_url: Option<String>,
    #[serde(default)]
    pub code_host: Option<CodeHostBinding>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CodeHostHint {
    pub repo_id: String,
    /// `"github"` | `"gitlab"` | `"bitbucket"` | `"gitea"`.
    pub kind: String,
    /// Host, e.g. `github.com`, `gitlab.acme.example`.
    pub host: String,
    /// `"acme/shop"`.
    pub repo: String,
    /// Configured account matching the host, if any.
    #[serde(default)]
    pub account: Option<crate::ids::AccountId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TrackerHint {
    /// `"jira"` | `"redmine"` | `"github"` | `"gitlab"` | `"gitea"`.
    pub kind: String,
    /// Human explanation, e.g. "branch names contain SHOP-123".
    pub reason: String,
    /// Jira project key / GitHub repo etc.
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub account: Option<crate::ids::AccountId>,
}

/// Partial update for `project_update`; `None` = unchanged.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ProjectPatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub default_template: Option<String>,
    #[serde(default)]
    pub repos: Option<Vec<RepoDraft>>,
    #[serde(default)]
    pub tracker: Option<TrackerBinding>,
    /// `true` removes the tracker binding (takes precedence over `tracker`).
    #[serde(default)]
    pub remove_tracker: bool,
}

// ---------------------------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------------------------

/// Serialized `{"type":"shell"}`, `{"type":"editor","adapter":"nvim"}`, `{"type":"tool","tool_id":"lazygit"}`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SessionKind {
    Shell,
    Claude,
    Editor { adapter: String },
    Tool { tool_id: ToolId },
    Setup,
    Custom,
}

impl SessionInfo {
    /// Its Claude runs outside Kelta (#347).
    pub fn hosted(&self) -> bool {
        self.claude.as_ref().is_some_and(|c| c.host.is_some())
    }

    /// Typing into a hosted Claude's pane is dropped silently (the wrapper never reads stdin).
    pub fn refuse_hosted(&self) -> Result<(), crate::error::KeltaError> {
        if self.hosted() {
            return Err(crate::error::KeltaError::conflict(
                "Claude runs outside Kelta: it cannot receive prompts from here.",
            ));
        }
        Ok(())
    }
}

impl SessionKind {
    /// Name used in settings maps (`terminal.scrollback`, `terminal.shift_enter`).
    pub fn name(&self) -> &'static str {
        match self {
            Self::Shell => "shell",
            Self::Claude => "claude",
            Self::Editor { .. } => "editor",
            Self::Tool { .. } => "tool",
            Self::Setup => "setup",
            Self::Custom => "custom",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    #[default]
    Starting,
    Running,
    Working,
    NeedsInput,
    WaitingUser,
    Done,
    Error,
    Exited,
    Unknown,
}

/// Ordered; max-aggregated. Serialized as a string (`"none"`, `"activity"`, ...).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
    Default,
    Serialize,
    Deserialize,
    TS,
    schemars::JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum Attention {
    #[default]
    None = 0,
    Activity = 1,
    Done = 2,
    Error = 3,
    NeedsInput = 4,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Lifecycle {
    Dormant,
    #[default]
    Live,
    Exited,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum StatusSource {
    Hook,
    Heuristic,
    #[default]
    None,
}

/// Serialized `{"kind":"claude_resume","uuid":"..."}` etc.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RestorePolicy {
    #[default]
    None,
    Relaunch,
    ShellInCwd,
    ClaudeResume {
        uuid: String,
        /// The Claude profile it was launched from (#318): a resume re-reads its forced mode, else
        /// takes the remembered one. `None` = unknown (a raw spawn or an older session).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        profile: Option<String>,
    },
    Editor {
        session_file: Option<PathBuf>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CloseOnExit {
    #[default]
    Never,
    OnSuccess,
    Always,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct SpawnRequest {
    /// Caller-chosen session id (files naming it are written before the spawn). `None` = core
    /// generates one; a given id must be unused (`Conflict` otherwise).
    #[serde(default)]
    pub id: Option<SessionId>,
    pub project_id: ProjectId,
    pub kind: SessionKind,
    #[serde(default)]
    pub name: Option<String>,
    /// `None` = `$SHELL` (or `terminal.shell`).
    #[serde(default)]
    pub program: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    pub cols: u16,
    pub rows: u16,
    #[serde(default)]
    pub work_item_id: Option<WorkItemId>,
    #[serde(default)]
    pub restore: RestorePolicy,
    #[serde(default)]
    pub close_on_exit: CloseOnExit,
    #[serde(default)]
    pub template_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct SessionInfo {
    pub id: SessionId,
    pub project_id: ProjectId,
    pub kind: SessionKind,
    pub name: String,
    pub title: Option<String>,
    pub cwd: PathBuf,
    pub status: SessionStatus,
    pub status_source: StatusSource,
    pub attention: Attention,
    pub seen: bool,
    pub lifecycle: Lifecycle,
    pub pid: Option<u32>,
    pub exit_code: Option<i32>,
    /// Epoch ms of its last PTY output, stamped at most once a second (#651); in memory only, `None` until the first output since launch.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub last_output_ms: Option<u64>,
    /// Stopped by the user (#654, Ctrl+C from `session_stop`): Finished/Stopped until the next typed input or a restart; in memory only.
    #[serde(default)]
    #[ts(as = "Option<bool>", optional)]
    pub stopped: bool,
    /// Kelta spawned it to host one workflow run (#925): Home folds that run into this session's row.
    #[serde(default)]
    #[ts(as = "Option<bool>", optional)]
    pub hosts_run: bool,
    pub work_item_id: Option<WorkItemId>,
    pub claude: Option<ClaudeMeta>,
    pub editor: Option<EditorMeta>,
    pub cols: u16,
    pub rows: u16,
    /// RFC 3339.
    pub created_at: String,
    /// Epoch ms when `status` or `attention` last changed (#658): Home's time in state. In memory only, `None` until the first change since launch.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub status_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ClaudeMeta {
    pub session_uuid: String,
    pub model: Option<String>,
    /// Last assistant message preview (≤ 200 chars).
    pub preview: Option<String>,
    pub files_touched: Vec<PathBuf>,
    pub hooks_active: bool,
    /// Claude's task list, from its `TodoWrite` / `TaskCreate` / `TaskUpdate` hooks (#406).
    #[serde(default)]
    pub tasks: Vec<ClaudeTask>,
    /// Last statusline snapshot (in memory only); `None` until Claude first refreshes it.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub usage: Option<ClaudeUsage>,
    /// What Claude does now, in words (#670), in memory only; cleared when its turn ends.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub activity: Option<String>,
    /// The test and check commands Claude ran, newest first (#902), in memory only.
    #[serde(default)]
    pub tests: Vec<ClaudeTestRun>,
    /// The session's first prompt (#902), in memory only.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub first_prompt: Option<String>,
    /// The open MCP `ask` question (#356), in memory only; the next input to the session clears it.
    #[serde(default)]
    #[ts(optional = nullable)]
    /// Boxed: `UiEvent::SessionUpdated` stays under clippy's large-variant limit.
    pub question: Option<Box<ClaudeQuestion>>,
    /// Set when it runs outside Kelta (#347): its pane only waits for it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub host: Option<ClaudeHost>,
}

/// One entry of Claude's task list (#406).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClaudeTask {
    /// `TaskCreate`'s id, which `TaskUpdate` names; `None` for `TodoWrite` items.
    pub id: Option<String>,
    pub title: String,
    pub state: ClaudeTaskState,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ClaudeTaskState {
    Pending,
    InProgress,
    Completed,
}

/// One test or check command Claude ran through its `Bash` tool (#902).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClaudeTestRun {
    pub tool_use_id: Option<String>,
    pub command: String,
    pub state: ClaudeTestState,
    pub exit_code: Option<i32>,
    pub started_ms: u64,
    pub ended_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ClaudeTestState {
    Running,
    Passed,
    Failed,
    Stopped,
}

/// MCP `ask` (#356): a question with one button per option, answered by typing the option.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClaudeQuestion {
    pub question: String,
    pub options: Vec<String>,
    /// `body_md` rendered and sanitized in Rust (`kelta_http::markdown::to_html`).
    pub body_html: Option<String>,
}

/// What Claude Code's statusline reports (`HookPayload::usage`), plus Kelta's cost bookkeeping.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ClaudeUsage {
    /// `context_window.used_percentage`; `None` before the first answer.
    pub context_pct: Option<f64>,
    /// `cost.total_cost_usd` of this Claude process (a resumed one starts from the restored cost).
    pub cost_usd: f64,
    pub lines_added: u64,
    pub lines_removed: u64,
    /// `rate_limits.*`; absent for API-key accounts.
    pub five_hour: Option<RateWindow>,
    pub seven_day: Option<RateWindow>,
    /// Spend not yet added to `WorkItem.cost_usd` (core moves it there on SessionEnd and quit).
    #[serde(default)]
    pub unsaved_usd: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct RateWindow {
    pub used_percentage: f64,
    /// Unix seconds.
    pub resets_at: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct EditorMeta {
    pub adapter: String,
    pub socket: Option<PathBuf>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct AttachInfo {
    pub generation: u32,
    pub cols: u16,
    pub rows: u16,
}

/// Output of `kelta_server::hooks::map` (ARCHITECTURE §7.6).
///
/// Clarification (scaffold): for hook events that leave the status unchanged (e.g. `PostToolUse`),
/// `status` is [`SessionStatus::Unknown`] and core keeps the previous status.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct StatusChange {
    pub status: SessionStatus,
    pub preview: Option<String>,
    pub file_edited: Option<PathBuf>,
    /// `hook_event_name` (+ `:<notification_type>` for Notification, `:subagent` for a subagent's
    /// PostToolUse).
    pub raw_event: String,
    /// Claude's conversation uuid from the hook payload (changes on `/clear`); core resumes it.
    #[serde(default)]
    pub session_uuid: Option<String>,
}

// ---------------------------------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------------------------------

/// `{"kind":"project","id":"shop"}` | `{"kind":"source","id":"product"}` | `{"kind":"all"}`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Scope {
    Project {
        id: ProjectId,
    },
    /// One `[[sources]]` entry (tickets; reviews of the repos of its projects).
    Source {
        id: String,
    },
    #[default]
    All,
}

// ---------------------------------------------------------------------------------------------
// Layout (§5.1)
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct Layout {
    pub project_id: ProjectId,
    pub tabs: Vec<Tab>,
    pub active_tab: Option<TabId>,
    /// Optimistic concurrency revision; stale rev on `layout_save` → `Conflict`.
    pub rev: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct Tab {
    pub id: TabId,
    pub title: String,
    pub work_item_id: Option<WorkItemId>,
    pub root: LayoutNode,
    pub focused_pane: Option<PaneId>,
    pub zoomed_pane: Option<PaneId>,
    /// Shown in its own window instead of the main one (#342).
    #[serde(default)]
    pub detached: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SplitDir {
    Row,
    Column,
}

/// `{"type":"split","dir":"row","ratios":[0.5,0.5],"children":[...]}` | `{"type":"pane","id":..,"content":{..}}`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum LayoutNode {
    Split {
        dir: SplitDir,
        /// Sum 1.0, each ≥ 0.05.
        ratios: Vec<f32>,
        children: Vec<LayoutNode>,
    },
    Pane {
        id: PaneId,
        content: PaneContent,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum TicketsMode {
    #[default]
    List,
    Board,
}

/// Row layout of the Reviews and Now lists (#383); `None` = comfortable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RowDensity {
    /// Two lines: title, then chips and meta.
    #[default]
    Comfortable,
    /// One 32px line.
    Compact,
}

/// A saved grouping this build no longer has (`step`, #565) reads as the default.
fn known_group<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<TicketGroupBy>, D::Error> {
    Ok(Option::<serde_json::Value>::deserialize(d)?.and_then(|v| serde_json::from_value(v).ok()))
}

/// Pane content; serde tag `kind`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PaneContent {
    Terminal {
        session_id: SessionId,
    },
    Web {
        tool_instance_id: ToolInstanceId,
    },
    PluginScreen {
        plugin_id: PluginId,
        screen_id: String,
        instance_id: ScreenInstanceId,
        params: serde_json::Value,
    },
    Tickets {
        scope: Scope,
        view_id: Option<String>,
        /// `[[sources]]` id the list narrows to (`view_id` then narrows inside it); `None` = every
        /// source of the scope.
        #[serde(default)]
        #[ts(optional = nullable)]
        source_id: Option<String>,
        mode: TicketsMode,
        #[serde(default)]
        who: Option<Who>,
        /// `None` = flow.
        #[serde(default, deserialize_with = "known_group")]
        #[ts(optional = nullable)]
        group: Option<TicketGroupBy>,
        /// `None` = priority.
        #[serde(default)]
        #[ts(optional = nullable)]
        sort: Option<TicketSort>,
        /// Assignee user id narrowing the list client-side; `None` = everyone of the who.
        #[serde(default)]
        #[ts(optional = nullable)]
        person: Option<String>,
    },
    TicketDetail {
        ticket: TicketRef,
    },
    Reviews {
        scope: Scope,
        /// The tab shown before #401 put every section on one list; kept so saved layouts load.
        #[serde(default)]
        #[ts(optional = nullable)]
        tab: Option<ReviewKind>,
        #[serde(default)]
        #[ts(optional = nullable)]
        density: Option<RowDensity>,
    },
    ReviewDetail {
        review: ReviewRef,
    },
    Inbox {
        #[serde(default)]
        #[ts(optional = nullable)]
        density: Option<RowDensity>,
    },
    WorkItem {
        id: WorkItemId,
    },
    Settings {
        section: Option<String>,
    },
    Diagnostics,
    /// The Workflows view (#564): one Claude Code workflow's runs by phase.
    WorkflowBoard {
        #[serde(default)]
        #[ts(optional = nullable)]
        workflow: Option<String>,
    },
    /// The Overview view (#573; #575 fills it): every session and run that needs you, works or ended.
    Overview,
    Welcome,
    /// Also what a saved pane of a kind this build dropped reads as (`claude_runs`, #646).
    #[serde(other)]
    Empty,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Placement {
    #[default]
    NewTab,
    SplitRight,
    SplitDown,
    ReplaceFocused,
    /// Focus an existing pane with the same content if any.
    Focused,
    // A new tab that takes no focus and leaves the active tab as it is (quick capture, #578).
    Background,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct OpenPaneRequest {
    pub content: PaneContent,
    pub placement: Placement,
    pub focus: bool,
    #[serde(default)]
    pub tab_title: Option<String>,
    #[serde(default)]
    pub work_item_id: Option<WorkItemId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PaneRef {
    pub project_id: ProjectId,
    pub tab_id: TabId,
    pub pane_id: PaneId,
}

// ---------------------------------------------------------------------------------------------
// Work items (SPEC §3.1)
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum WorkKind {
    #[default]
    Ticket,
    Review,
    Branch,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WorkState {
    #[default]
    Planned,
    Starting,
    /// Worktree ready, waiting for a Claude slot (`claude.max_live`); lowest `pos` starts first.
    Queued {
        pos: i32,
    },
    Active,
    PrOpen,
    /// The PR was merged on the host. `detail`: why the ticket was not moved to Done yet
    /// ("choose Done status", or a failed transition); `None` = moved, or nothing to move.
    Merged {
        #[serde(default)]
        detail: Option<String>,
    },
    /// The PR was closed without merge.
    PrClosed,
    Finished,
    Failed {
        step: String,
        message: String,
    },
}

impl WorkState {
    /// The PR is merged or closed: only Finish is left to do.
    pub fn pr_done(&self) -> bool {
        matches!(self, Self::Merged { .. } | Self::PrClosed)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum StepStatus {
    Pending,
    Running,
    Done,
    Failed,
    Skipped,
}

/// Saga step ids in order (L6 journals each in `work_steps`).
pub const WORK_STEPS: &[&str] = &[
    "before_start",
    "fetch_ticket",
    "fetch_base",
    "worktree",
    "include_files",
    "claude_files",
    "layout",
    "setup",
    "editor",
    "claude",
    "tracker_side_effects",
    "persist",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WorkStepStatus {
    pub step: String,
    pub status: StepStatus,
    pub detail: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct WorkItem {
    pub id: WorkItemId,
    pub project_id: ProjectId,
    pub kind: WorkKind,
    pub ticket: Option<TicketRef>,
    pub review: Option<ReviewRef>,
    pub repo_id: String,
    pub worktree: PathBuf,
    pub branch: String,
    pub base: String,
    pub claude_uuid: Option<String>,
    pub nvim_socket: Option<PathBuf>,
    pub session_ids: Vec<SessionId>,
    pub tab_id: Option<TabId>,
    pub pr_url: Option<String>,
    pub state: WorkState,
    pub steps: Vec<WorkStepStatus>,
    pub created_at: String,
    /// Scratch items: first line of the task, 72 chars max (tab, rows, PR title).
    #[serde(default)]
    pub title: Option<String>,
    /// Set by `work_link` on an item with a PR: the next Ship/Push prefixes the ticket key to the PR
    /// title unless it already carries one (`kelta_work::pr_title_with_key`), then clears it.
    #[serde(default)]
    pub pr_title_needs_key: bool,
    /// Claude stopped with changes Louis has not looked at (FLOW §2.3). Set only from a real `Stop`
    /// hook; cleared by `UserPromptSubmit`, UI Ship/Push, Finish and `work_mark_reviewed`.
    #[serde(default)]
    pub review_due: bool,
    /// Claude stopped without changes (ended its turn in prose). Cleared by `UserPromptSubmit`, Finish and `work_seen` (its tab shown, #489).
    #[serde(default)]
    pub claude_replied: bool,
    /// When Claude last stopped or asked for input (RFC 3339), from hooks only; orders Now's rows.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub claude_at: Option<String>,
    /// Review thread ids handed to Claude by the last Fix with Claude (resolved on request).
    #[serde(default)]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub sent_threads: Vec<String>,
    /// Newest review comment time (host's RFC 3339) shown in the last Fix with Claude send: a comment
    /// newer than it is new (#208). `None`: never sent, every unresolved thread awaiting me is new.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub feedback_at: Option<String>,
    /// Kelta-driven rebase in progress, or done and awaiting its force push.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub rebase: Option<Box<RebaseState>>,
    /// Claude spend of the item's ended sessions (USD), summed across sessions and resumes.
    #[serde(default)]
    pub cost_usd: f64,
    /// Claude's full final message of its last `Stop` (the session preview keeps 200 chars).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub claude_message: Option<String>,
    /// Shape of `refs/kelta/wi/<id>/reviewed..last` at the last `Stop`; `None` when empty or reviewed.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub delta: Option<ReviewDelta>,
    /// Louis's own `next:` note (`work_set_note`).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub next_note: Option<String>,
    /// When Louis last left the item's tab (RFC 3339, `work_left`); drives the return strip.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub left_at: Option<String>,
    /// First of the item's `PORT_BLOCK` ports (`[ports] range`); `None` = range off, or finished.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub port_base: Option<u16>,
    /// Merge when ready armed (`work_arm_merge`): the host merges the PR, then Kelta runs Finish once.
    #[serde(default)]
    pub auto_finish: bool,
    #[serde(default)]
    pub deploy_after_merge: bool,
    /// When Park (`work_park`, #142) stopped the item's Claude; cleared when that Claude spawns again.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub parked_at: Option<String>,
    /// Unsaved nvim buffers that kept nvim running at the last park (0 = nvim parked too, or none).
    #[serde(default)]
    pub nvim_kept: u32,
    /// Claimed by a background run (MCP `claim_ticket`, #235): the item adopts the run's worktree and
    /// branch, which Finish never removes.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub run: Option<RunClaim>,
    /// `[[sources]]` id the ticket was started from (rule 4 of SPEC §3.1); `None` for older items.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub ticket_source: Option<String>,
    /// One of 2 or 3 attempts of a task (#672); `None` = a plain item, or the attempt that was kept.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub attempt: Option<Attempt>,
}

/// A work item's place among the attempts of one task (#672, `work_attempts_start`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Attempt {
    /// Attempt 1's item id: names the task's attempts.
    pub group: WorkItemId,
    /// 1, 2 or 3 (never A/B/C).
    pub n: u8,
    /// How many attempts the task started with.
    pub of: u8,
    /// Another attempt was kept (`work_attempt_keep`): hidden, untouched until `work_attempts_commit`.
    #[serde(default)]
    pub dropped: bool,
}

/// A background run's claim on a ticket and how far it got (MCP `claim_ticket` / `report_progress`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RunClaim {
    /// Workflow name (`kelta-ticket-pass`).
    pub name: Option<String>,
    pub run_id: Option<String>,
    /// The claiming Claude session; `None` from the global `/mcp`.
    pub session_id: Option<SessionId>,
    /// Free text from the workflow (its phase titles).
    pub phase: Option<String>,
    pub state: RunState,
    pub note: Option<String>,
    pub sha: Option<String>,
}

/// A work item's status in words (#666, #644 DECISIONS Copy): state word first, at most one "·".
/// Outcome events (`work_events`) store the ReviewReady (PR opened, then each CI change), Merged,
/// Released, Failed, FinishedNoChanges and Stopped ones.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WorkStatus {
    Working {
        #[serde(default)]
        #[ts(optional = nullable)]
        phase: Option<String>,
        #[serde(default)]
        #[ts(optional = nullable)]
        step: Option<u32>,
        #[serde(default)]
        #[ts(optional = nullable)]
        steps: Option<u32>,
    },
    Needs {
        question: String,
    },
    Turn,
    Stalled,
    Failed {
        phase: String,
        reason: String,
    },
    /// PR opened (`ci` None), then CI passing (`Success`) or failing (`Failure`/`Error`, first failing `check`).
    ReviewReady {
        pr: u64,
        url: String,
        #[serde(default)]
        #[ts(optional = nullable)]
        ci: Option<CiState>,
        #[serde(default)]
        #[ts(optional = nullable)]
        check: Option<String>,
    },
    Merged {
        #[serde(default)]
        #[ts(optional = nullable)]
        sha: Option<String>,
    },
    Released {
        tag: String,
    },
    FinishedNoChanges,
    Stopped,
}

/// First non-empty line of `s`, trimmed and cut to 80 characters (a git or IO error runs to many lines).
fn one_line(s: &str) -> String {
    let l = s.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or_default();
    match l.char_indices().nth(80) {
        Some((i, _)) => format!("{}…", &l[..i]),
        None => l.to_owned(),
    }
}

impl WorkStatus {
    // shortcut: English only (like core toasts, i18n.rs); translate through the i18n table when #658/#668 render them.
    /// The one formatter every surface shows.
    pub fn words(&self) -> String {
        match self {
            Self::Working { phase: None, .. } => "Working".into(),
            Self::Working { phase: Some(p), step: Some(n), steps: Some(m) } => {
                format!("Working · {p}, step {n} of {m}")
            }
            Self::Working { phase: Some(p), .. } => format!("Working · {p}"),
            Self::Needs { question } => format!("Needs you: {}", one_line(question)),
            Self::Turn => "Your turn".into(),
            Self::Stalled => "Stalled".into(),
            Self::Failed { phase, reason } => {
                let (phase, reason) = (one_line(phase), one_line(reason));
                match (phase.is_empty(), reason.is_empty()) {
                    (true, true) => "Failed".into(),
                    (true, false) => format!("Failed: {reason}"),
                    (false, true) => format!("Failed at {phase}"),
                    (false, false) => format!("Failed at {phase}: {reason}"),
                }
            }
            Self::ReviewReady { pr, ci, check, .. } => match ci {
                Some(CiState::Success) => format!("Review ready · PR #{pr}, CI passing"),
                Some(CiState::Failure | CiState::Error) => match check.as_deref().map(one_line) {
                    Some(c) if !c.is_empty() => format!("Review ready · PR #{pr}, CI failing: {c}"),
                    _ => format!("Review ready · PR #{pr}, CI failing"),
                },
                _ => format!("Review ready · PR #{pr}"),
            },
            Self::Merged { .. } => "Merged".into(),
            Self::Released { tag } => format!("Released in {}", one_line(tag)),
            Self::FinishedNoChanges => "Finished, no changes".into(),
            Self::Stopped => "Stopped".into(),
        }
    }
}

/// One outcome of a work item, in record order (`work_since`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WorkEvent {
    pub seq: i64,
    pub work_item_id: WorkItemId,
    pub project_id: ProjectId,
    /// Item title, else ticket key.
    #[ts(optional = nullable)]
    pub title: Option<String>,
    pub at: String,
    pub status: WorkStatus,
    /// `status.words()`, filled by core.
    pub words: String,
}

/// `work_since`: the outcomes after the "Since you looked" cursor, and that cursor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SinceYouLooked {
    pub cursor: i64,
    pub events: Vec<WorkEvent>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    #[default]
    Running,
    Blocked,
    Failed,
    Done,
    /// The claiming session is no longer live while the run is `running`: computed when shown
    /// (`work_list`, `work.updated`), not stored by new code.
    Orphaned,
}

/// What changed since Louis's last look (the Ready for review chip). Lockfiles, generated files
/// (`linguist-generated`, `-diff`) and `reviews.ignore_globs` count in `generated` only.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ReviewDelta {
    /// Added + deleted lines of the real files.
    pub lines: u32,
    pub files: u32,
    /// Real files that are tests.
    pub tests: u32,
    /// Added + deleted lines of lockfiles and generated files.
    pub generated: u32,
    /// Every file, for `+N/−M since you reviewed`.
    pub insertions: u32,
    pub deletions: u32,
}

/// `work_delta_files`: one file of `reviewed..last` (renames keep their new path; a binary file
/// counts 0 lines). `generated`: a lockfile or generated file, folded into one row by the UI.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct DeltaFile {
    pub path: String,
    pub insertions: u32,
    pub deletions: u32,
    pub test: bool,
    pub generated: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FileDiff {
    pub path: String,
    pub text: String,
}

/// Lifecycle of a review note: `sent` with the next message to Claude, then `touched` /
/// `untouched` after its next `Stop` (a heuristic: a change within 5 lines of the anchor).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum NoteState {
    #[default]
    Open,
    Sent,
    Touched,
    Untouched,
    Resolved,
}

/// Louis's review note on a work item, anchored at `path:line_start-line_end` (#133).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ReviewNote {
    /// 0 until stored.
    pub id: i64,
    pub work_item_id: WorkItemId,
    /// Relative to the worktree.
    pub path: String,
    pub line_start: u32,
    pub line_end: u32,
    pub body: String,
    /// `nvim` | `pr`.
    pub source: String,
    /// Id of the note on its source (a PR comment); `None` for nvim notes.
    pub ext_ref: Option<String>,
    pub state: NoteState,
    /// RFC 3339.
    pub sent_at: Option<String>,
}

/// `work_notes`: the notes of an item and what changed since they were last sent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ReviewNotes {
    pub worktree: PathBuf,
    pub notes: Vec<ReviewNote>,
    /// `+N/−M since feedback` (worktree against the snapshot taken when the notes were sent).
    pub since: Option<ReviewDelta>,
}

/// A ticket in my Next up list, or snoozed (#145). Local to Kelta, never written to a tracker.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct NextUpItem {
    pub project_id: ProjectId,
    pub ticket: TicketRef,
    /// Fractional order, lowest first; `None` = not in the list, only snoozed.
    pub rank: Option<f64>,
    /// RFC 3339; hidden from Next up and grooming until then.
    pub snoozed_until: Option<String>,
}

/// A workflow a run can use: a saved Claude Code workflow (#233), a `*.js` file whose
/// `export const meta` names it, or a `[[workflows]]` entry of the config (#355).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WorkflowInfo {
    /// What `workflow_run` takes: the meta `name`, or the config `id`.
    pub name: String,
    /// The config `label`; the `name` for a `*.js` workflow.
    pub label: String,
    pub description: String,
    /// The `*.js` file; `None` for a config workflow.
    pub path: Option<PathBuf>,
    pub source: WorkflowSource,
}

/// Where a workflow lives: the project's primary repo (`.claude/workflows/`), `~/.claude/workflows/`
/// or the config (`[[workflows]]`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum WorkflowSource {
    Repo,
    Home,
    Config,
}

/// A workflow run started, or the one already running on the same ticket or PR (`running`), which
/// the UI opens instead (#355).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct WorkflowStart {
    pub session: SessionInfo,
    pub running: bool,
}

/// A Claude Code session Kelta did not start (another terminal, a multiplexer, a script), seen
/// through the user-scope hook relay (`kelta-ctl hook --outside`, #345). Keyed by Claude's session id.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct OutsideSession {
    /// Claude's session uuid.
    pub id: String,
    pub cwd: Option<PathBuf>,
    /// The first prompt's first line, else the cwd's last component.
    pub title: String,
    pub status: SessionStatus,
    /// The Claude process, when the relay found it: the entry goes when it exits.
    pub pid: Option<u32>,
    /// Checked-out branch of the cwd's repo when first seen.
    pub branch: Option<String>,
    /// A listed ticket whose `branch_key` the branch or cwd carries.
    pub ticket: Option<TicketRef>,
    /// Last `Stop` preview.
    pub preview: Option<String>,
    pub updated_at: String,
}

/// A Claude Code `Workflow` run inside a Kelta session (#272), read from Claude's undocumented
/// on-disk files under `~/.claude/projects/<slug>/<claude session>/`; every field is best effort.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ClaudeRun {
    /// `wf_<id>`.
    pub run_id: String,
    pub session_id: SessionId,
    /// Workflow name (`kelta-ticket-pass`), from the final record or the script file name.
    pub name: Option<String>,
    /// `running` until the final record exists, then its `status` (`completed`, `killed`, ...).
    pub status: String,
    /// In first-seen order; agents in spawn order.
    pub phases: Vec<ClaudeRunPhase>,
    pub duration_ms: Option<u64>,
    pub total_tokens: Option<u64>,
    pub total_tool_calls: Option<u64>,
    /// The run's result (pretty JSON unless a string), truncated.
    pub result: Option<String>,
    pub logs: Vec<String>,
    /// The final record's error, first line without `Error: ` (as `WorkflowBoardRun.error`).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClaudeRunPhase {
    pub title: String,
    pub agents: Vec<ClaudeRunAgent>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClaudeRunAgent {
    pub id: String,
    /// The agent's label (`implement-#202`).
    pub label: String,
    pub done: bool,
}

/// One line of an agent transcript's tail (`claude_run_tail`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TranscriptLine {
    /// `text` (assistant prose), `tool` (a tool call) or `result` (a tool result; `error` when failed).
    pub kind: String,
    pub text: String,
}

/// `workflow_board` (#564): one Claude Code workflow's phases and its runs of the last 24 h on this
/// machine, read from the script and Claude's run files (ARCHITECTURE §7.7); nothing stored in Kelta.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct WorkflowBoard {
    /// Every `*.js` workflow: home, then each project's primary repo; one per name.
    pub workflows: Vec<WorkflowInfo>,
    /// The one shown: asked for, else that of the newest run, else the first; `None` without workflows.
    pub workflow: Option<String>,
    pub description: String,
    /// The script declares `meta.phases`.
    pub declared: bool,
    /// The declared phases, then the undeclared ones its runs report.
    pub phases: Vec<WorkflowBoardPhase>,
    pub runs: Vec<WorkflowBoardRun>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WorkflowBoardPhase {
    pub title: String,
    pub detail: String,
    pub declared: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct WorkflowBoardRun {
    /// `wf_<id>`.
    pub run_id: String,
    /// Claude's session uuid: the run's session dir.
    pub session_uuid: String,
    /// The phase of the last agent started (`Other` without one), the first column before any.
    pub phase: String,
    /// The current agent's label.
    pub agent: Option<String>,
    /// Epoch ms.
    pub started_at_ms: u64,
    pub last_activity_ms: u64,
    pub ended_at_ms: Option<u64>,
    pub duration_ms: Option<u64>,
    /// The final record's `status`; `None` = running.
    pub status: Option<String>,
    pub outcome: RunOutcome,
    /// The final record's `error`, its first line without `Error: ` (#651): why a failed run failed.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub error: Option<String>,
    /// The last `subject` fact's `key`.
    pub ticket_key: Option<String>,
    /// The last `subject` fact's `title`.
    pub title: Option<String>,
    /// The last `pr` fact.
    pub pr: Option<RunPr>,
    /// The badge text.
    pub project: Option<String>,
    pub project_id: Option<ProjectId>,
    /// Link targets, set only when they resolve.
    pub ticket: Option<TicketRef>,
    pub review: Option<ReviewRef>,
}

/// How a run stands, whatever its workflow (docs/workflow-contract.md).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RunOutcome {
    #[default]
    Running,
    Stopped,
    Failed,
    NeedsYou,
    Done,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RunPr {
    pub url: String,
    pub state: Option<PrState>,
}

/// `workflow_run_detail`: one run read on demand from Claude's files, whatever its workflow.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct WorkflowRunDetail {
    pub run: WorkflowRecentRun,
    /// The run's args, pretty JSON (a string arg as is), at most 4000 chars.
    pub args: Option<String>,
    pub steps: Vec<RunStep>,
    pub facts: Vec<RunFact>,
    /// Facts dropped as invalid, or over the cap of 500.
    pub ignored_facts: u32,
    /// The return value without its `kelta` key, at most 4000 chars.
    pub result: Option<String>,
    /// Final only.
    pub logs: Vec<String>,
    pub error: Option<String>,
    pub total_tokens: Option<u64>,
    pub total_tool_calls: Option<u64>,
    pub duration_ms: Option<u64>,
    /// The diff stat of the last worktree fact's checkout against the project's base; `None` when it cannot be read.
    pub changed: Option<RunChanges>,
    /// The run's script copy (`workflows/scripts/<name>-<run>.js`), the `scriptPath` a resume names.
    pub script: Option<String>,
    /// The script copy declares `meta.kelta.steer: true` (docs/workflow-contract.md): it honours `args.steer`.
    pub steerable: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RunChanges {
    pub files: u32,
    pub insertions: u32,
    pub deletions: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RunStepState {
    Pending,
    Running,
    Failed,
    Stopped,
    Done,
}

/// A declared phase, or an undeclared one its agents report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct RunStep {
    pub title: String,
    pub detail: String,
    pub declared: bool,
    pub state: RunStepState,
    pub started_at_ms: Option<u64>,
    pub ended_at_ms: Option<u64>,
    pub agents: Vec<RunAgent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RunAgentState {
    Running,
    Done,
    Stopped,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct RunAgent {
    pub id: String,
    pub label: String,
    pub step: String,
    pub model: Option<String>,
    pub state: RunAgentState,
    pub started_at_ms: Option<u64>,
    pub ended_at_ms: Option<u64>,
    pub tokens: Option<u64>,
    pub tool_calls: Option<u64>,
    /// The last assistant text, at most 300 chars.
    pub doing: Option<String>,
    /// The last 20 Bash calls.
    pub commands: Vec<RunCommand>,
    /// The journal result without its `kelta` key, at most 2000 chars.
    pub result: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RunCommand {
    pub command: String,
    /// `None` while the call has no result.
    pub ok: Option<bool>,
    pub at_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FactSource {
    Args,
    Agent { id: String, label: String, step: String },
    Result,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RunFact {
    pub source: FactSource,
    pub at_ms: Option<u64>,
    pub fact: Fact,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FactCheckStatus {
    Passed,
    Failed,
    Running,
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FindingSeverity {
    High,
    Medium,
    Low,
}

/// One fact of the report channel, validated (docs/workflow-contract.md).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Fact {
    Subject { key: String, url: Option<String>, title: Option<String>, project: Option<String> },
    Pr { url: String, title: Option<String>, state: Option<PrState> },
    Worktree { path: Option<String>, branch: Option<String> },
    Check { name: String, status: FactCheckStatus, command: Option<String>, output: Option<String> },
    Decision { what: String, why: Option<String> },
    Finding { text: String, severity: Option<FindingSeverity>, resolved: bool },
    Question { text: String, options: Vec<String> },
    Failure { reason: String, step: Option<String>, details: Option<String> },
    Note { text: String },
}

/// `workflow_runs_recent` (#598): one run of the last 24 h, of any workflow, with that workflow's phase titles.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct WorkflowRecentRun {
    pub workflow: String,
    /// The script's `meta.phases` titles, each once; empty when it declares none or is not found.
    pub phases: Vec<String>,
    #[serde(flatten)]
    pub run: WorkflowBoardRun,
}

/// `next_up_list`: the list and snoozes, plus the tickets I have seen (`account:key`, the `New` badge).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct NextUp {
    pub items: Vec<NextUpItem>,
    pub seen: Vec<String>,
}

/// `tags_get` / `tags_set` (#349): my local tags and what carries them, kept in Kelta's store and never
/// sent to a tracker or code host. Items are keyed `account:key` (tickets) and `account:repo#number`
/// (pull requests); their lists hold tag names.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct LocalTags {
    pub tags: Vec<LocalTag>,
    pub tickets: BTreeMap<String, Vec<String>>,
    pub prs: BTreeMap<String, Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct LocalTag {
    pub name: String,
    /// `theme:<slot>` or `#rrggbb`, like a project colour; `None` = neutral.
    pub color: Option<String>,
}

/// Ports per work item: `KELTA_PORT` plus `KELTA_PORT_1..9`.
pub const PORT_BLOCK: u16 = 10;

impl WorkItem {
    /// #497: `sid` holds this item: its run's session or, with no run, one of its own sessions (the
    /// Claude that Start work gave it).
    pub fn claimed_by(&self, sid: Option<&SessionId>) -> bool {
        sid.is_some_and(|s| match &self.run {
            Some(r) => r.session_id.as_ref() == Some(s),
            None => self.session_ids.contains(s),
        })
    }

    /// `claim_ticket` of `self` against `held`, an unfinished item of the same ticket: an orphaned
    /// claim, or one of the same run (equal `run_id`s), is taken over (same id, the new run's
    /// worktree); so is a `done`, `blocked` or `failed` one, whose lane has ended (#544: a done run has
    /// handed its work over, any session may take it), and the holder's own
    /// re-claim (#497: `claimed_by` the claiming session, run ids equal or one missing; the lanes of
    /// one orchestrator share a session, so two different run ids still conflict). Anything else wins
    /// and comes back as `Err`.
    pub fn claim_over(self, held: Option<WorkItem>) -> Result<WorkItem, Box<WorkItem>> {
        let Some(mut h) = held else { return Ok(self) };
        let new = self.run.as_ref();
        let held_id = h.run.as_ref().and_then(|r| r.run_id.as_ref());
        let new_id = new.and_then(|n| n.run_id.as_ref());
        let ended = h.run.as_ref().is_some_and(|r| {
            matches!(r.state, RunState::Orphaned | RunState::Blocked | RunState::Failed | RunState::Done)
        });
        let same_run = held_id.is_some() && held_id == new_id;
        let mine = h.claimed_by(new.and_then(|n| n.session_id.as_ref()))
            && !matches!((held_id, new_id), (Some(a), Some(b)) if a != b);
        if !(ended || same_run || mine) {
            return Err(Box::new(h));
        }
        (h.repo_id, h.worktree, h.branch, h.base, h.run) =
            (self.repo_id, self.worktree, self.branch, self.base, self.run);
        Ok(h)
    }

    /// Env of every process of the item: `KELTA_PORT`, `KELTA_PORT_1..9` (when it has a block) and
    /// `COMPOSE_PROJECT_NAME=kelta-<key-slug>` so parallel worktrees get their own containers.
    pub fn env(&self) -> BTreeMap<String, String> {
        let key = self.ticket.as_ref().map_or(self.branch.as_str(), |t| t.key.as_str());
        let mut slug = String::new();
        for c in key.chars().map(|c| c.to_ascii_lowercase()) {
            if c.is_ascii_alphanumeric() {
                slug.push(c);
            } else if !slug.is_empty() && !slug.ends_with('-') {
                slug.push('-');
            }
        }
        let mut env = BTreeMap::from([(
            "COMPOSE_PROJECT_NAME".to_owned(),
            format!("kelta-{}", slug.trim_end_matches('-')),
        )]);
        if let Some(base) = self.port_base {
            env.insert("KELTA_PORT".into(), base.to_string());
            for i in 1..PORT_BLOCK {
                env.insert(format!("KELTA_PORT_{i}"), (base + i).to_string());
            }
        }
        env
    }
}

/// `work_rebase` bookkeeping (FLOW §4.4). `pre_head` is the last HEAD that contained the remote
/// tip `remote_sha`, so a force push can prove it only rewrites the user's own commits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RebaseState {
    /// Ref rebased onto (`origin/main`, `origin/feat/x`).
    pub onto: String,
    pub pre_head: String,
    /// Remote branch tip before the rebase; `None` when the branch was never pushed.
    pub remote_sha: Option<String>,
    /// Conflicted files (worktree-relative); empty when the rebase is not stopped.
    pub conflicts: Vec<PathBuf>,
    pub step: u32,
    pub total: u32,
}

/// What `work_rebase{op: start}` rebases onto.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RebaseOnto {
    /// `<remote>/<base>`.
    Base,
    /// `<remote>/<branch>`: take commits pushed by others (suggestions, Update branch).
    RemoteBranch,
}

/// `{"kind":"start","onto":"base","no_fetch":false}` | `{"kind":"continue"}` | `{"kind":"abort"}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RebaseOp {
    Start {
        onto: RebaseOnto,
        /// Rebase onto the last fetched ref (after a failed fetch).
        #[serde(default)]
        no_fetch: bool,
    },
    Continue,
    Abort,
}

/// A file `work_send` writes into the item's private Claude run dir.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SendFile {
    /// Plain file name (`feedback.md`).
    pub name: String,
    pub content: String,
}

/// `{"kind":"ticket","ticket":{..}}` | `{"kind":"review","review":{..}}` |
/// `{"kind":"branch","name":"..","task":"..","repo":".."}` (scratch work, FLOW §2.1).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WorkSource {
    Ticket {
        ticket: TicketRef,
    },
    Review {
        review: ReviewRef,
    },
    /// Empty `name` → `work.scratch_branch_template` with `{slug}` from the task's first line.
    /// `task` is the first Claude prompt (`{task}`); `repo` defaults to the project's primary repo.
    Branch {
        name: String,
        #[serde(default)]
        task: Option<String>,
        #[serde(default)]
        repo: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum BranchChoice {
    #[default]
    Reuse,
    Suffix,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BranchExists {
    pub has_worktree: bool,
    pub choice: BranchChoice,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClaudePlan {
    pub profile: String,
    pub model: String,
    pub effort: ClaudeEffort,
    /// `None` = the remembered mode, else Claude's own default (no `--permission-mode`).
    pub permission_mode: Option<PermissionMode>,
    /// Rendered prompt (editable).
    pub prompt: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SideEffects {
    pub assign_me: bool,
    pub transition_to: Option<TransitionTarget>,
    pub comment: Option<String>,
    pub run_setup: bool,
}

/// The live example under a template setting (#479, `template_preview`): the template rendered for
/// the sample ticket KEL-214 the way Start work renders it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TemplatePreview {
    pub text: String,
    /// Branch name templates only: `false` when git refuses the rendered name and `text` is the
    /// cleaned-up name Kelta uses instead.
    pub git_ok: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct StartWorkPlan {
    pub project_id: ProjectId,
    pub source: WorkSource,
    pub repo_id: String,
    /// Repos the user may pick from (picker shown when > 1).
    pub repo_choices: Vec<String>,
    /// Projects the user may pick from (picker shown when > 1), filled by `Core::work_plan`.
    #[serde(default)]
    pub project_choices: Vec<ProjectId>,
    /// `project_id` is only the active project: the sheet always shows so the user confirms it.
    #[serde(default)]
    pub project_guessed: bool,
    /// `[[sources]]` id of the ticket, set by `Core::work_plan`; copied to the work item at start.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub ticket_source: Option<String>,
    pub base: String,
    pub branch: String,
    pub branch_exists: Option<BranchExists>,
    pub worktree_path: PathBuf,
    pub template_id: String,
    pub claude: ClaudePlan,
    pub side_effects: SideEffects,
    /// Existing work item → the sheet becomes "Resume".
    pub existing: Option<WorkItemId>,
    /// Own PR made outside Kelta: the item is a scratch item on the PR's head branch, linked to
    /// this PR URL (FLOW §2.1).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub adopt_pr: Option<String>,
    /// My open PRs naming the ticket (#453): `adopt_pr` is the first; the sheet picks among several.
    #[serde(default)]
    pub pr_choices: Vec<PrChoice>,
    /// Start another PR (#456): a new item beside the ticket's unfinished ones, never a Resume.
    #[serde(default)]
    pub another: bool,
    /// Options picked per ticket (#357), set by `Core::work_plan`; `claude.prompt` has them applied.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub options: Option<PlanOptions>,
}

/// An open PR of mine a ticket's Start work can resume: its head branch on `repo_id`, from `base`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PrChoice {
    pub url: String,
    pub number: u64,
    pub title: String,
    pub repo_id: String,
    pub branch: String,
    pub base: String,
}

/// The start options of a plan: the route's, else the template's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PlanOptions {
    /// What remembers the picks: `route:<source>:<index>` or `template:<id>`.
    pub key: String,
    pub declared: Vec<StartOption>,
    /// Picked values, at most one per option.
    pub picked: Vec<String>,
    /// The prompt before the options, with `{options}` where they go (none = at the end).
    pub prompt: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FinishOpts {
    pub remove_worktree: bool,
    pub delete_branch: bool,
    pub force: bool,
    #[serde(default)]
    pub transition_to: Option<TransitionTarget>,
}

/// Who asked for a PR (`work_create_pr`, FLOW §4.5): the UI (Ship) or Claude through the MCP
/// `create_pr` tool. Only a UI Ship clears `WorkItem.review_due`; an MCP ship sets it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ShipOrigin {
    Ui,
    Mcp,
}

/// `work_finish_merged` result.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct FinishMergedReport {
    pub finished: Vec<WorkItem>,
    /// Merged items left for a single Finish (dirty worktree, Done status to choose, busy).
    pub skipped: Vec<SkippedItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SkippedItem {
    pub id: WorkItemId,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct GitStatus {
    /// Commits on HEAD not in `<remote>/<base>`.
    pub ahead: u32,
    /// Commits on `<remote>/<base>` not in HEAD.
    pub behind: u32,
    pub dirty: bool,
    pub unpushed: bool,
    /// Own rewrite: the remote tip is in the pre-rebase HEAD but not in HEAD (force push allowed).
    #[serde(default)]
    #[ts(as = "Option<bool>", optional)]
    pub diverged: bool,
    /// Commits on `<remote>/<branch>` the local work does not have (suggestions, Update branch).
    #[serde(default)]
    #[ts(as = "Option<u32>", optional)]
    pub remote_new: u32,
    /// Diffstat from the merge base with `<remote>/<base>` to the working tree (untracked files
    /// count in `files` only).
    #[serde(default)]
    pub files: u32,
    #[serde(default)]
    pub insertions: u32,
    #[serde(default)]
    pub deletions: u32,
    /// The worktree directory is gone (deleted outside Kelta).
    #[serde(default)]
    pub missing: bool,
}

/// `{"kind":"session","id":..}` | `{"kind":"work_item","id":..}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EditorTarget {
    Session { id: SessionId },
    WorkItem { id: WorkItemId },
}

/// Placeholder context passed from the UI (tools, templates, commands); see SETTINGS §6.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TemplateCtx {
    #[serde(default)]
    pub repo_id: Option<String>,
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    #[serde(default)]
    pub session_id: Option<SessionId>,
    #[serde(default)]
    pub work_item_id: Option<WorkItemId>,
    #[serde(default)]
    pub ticket: Option<TicketRef>,
    #[serde(default)]
    pub review: Option<ReviewRef>,
    /// Extra string placeholders.
    #[serde(default)]
    pub extra: BTreeMap<String, String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words_ok(s: WorkStatus, want: &str) {
        let w = s.words();
        assert_eq!(w, want);
        assert!(w.matches('·').count() <= 1);
    }

    #[test]
    fn status_words_working() {
        words_ok(WorkStatus::Working { phase: None, step: None, steps: None }, "Working");
        words_ok(
            WorkStatus::Working { phase: Some("code".into()), step: None, steps: None },
            "Working · code",
        );
        words_ok(
            WorkStatus::Working { phase: Some("code".into()), step: Some(4), steps: Some(9) },
            "Working · code, step 4 of 9",
        );
    }

    #[test]
    fn status_words_needs_you() {
        words_ok(WorkStatus::Needs { question: "  Which base?\nmore".into() }, "Needs you: Which base?");
        words_ok(WorkStatus::Needs { question: "x".repeat(81) }, &format!("Needs you: {}…", "x".repeat(80)));
    }

    #[test]
    fn status_words_your_turn() {
        words_ok(WorkStatus::Turn, "Your turn");
    }

    #[test]
    fn status_words_stalled() {
        words_ok(WorkStatus::Stalled, "Stalled");
    }

    #[test]
    fn status_words_failed() {
        words_ok(
            WorkStatus::Failed { phase: "gate".into(), reason: "2 tests".into() },
            "Failed at gate: 2 tests",
        );
        words_ok(WorkStatus::Failed { phase: String::new(), reason: "boom".into() }, "Failed: boom");
        words_ok(WorkStatus::Failed { phase: "gate".into(), reason: String::new() }, "Failed at gate");
        words_ok(
            WorkStatus::Failed {
                phase: "worktree".into(),
                reason: format!("\n fatal: not a repo\nhint: {}", "x".repeat(90)),
            },
            "Failed at worktree: fatal: not a repo",
        );
        words_ok(
            WorkStatus::Failed { phase: "gate".into(), reason: "y".repeat(100) },
            &format!("Failed at gate: {}…", "y".repeat(80)),
        );
    }

    #[test]
    fn status_words_review_ready() {
        let r = |ci, check: Option<&str>| WorkStatus::ReviewReady {
            pr: 641,
            url: "u".into(),
            ci,
            check: check.map(Into::into),
        };
        words_ok(r(None, None), "Review ready · PR #641");
        words_ok(r(Some(CiState::Pending), None), "Review ready · PR #641");
        words_ok(r(Some(CiState::Success), None), "Review ready · PR #641, CI passing");
        words_ok(
            r(Some(CiState::Failure), Some("ci / test")),
            "Review ready · PR #641, CI failing: ci / test",
        );
        words_ok(r(Some(CiState::Error), None), "Review ready · PR #641, CI failing");
    }

    #[test]
    fn status_words_merged() {
        words_ok(WorkStatus::Merged { sha: None }, "Merged");
    }

    #[test]
    fn status_words_released() {
        words_ok(WorkStatus::Released { tag: "v1.21.2".into() }, "Released in v1.21.2");
    }

    #[test]
    fn status_words_finished_no_changes() {
        words_ok(WorkStatus::FinishedNoChanges, "Finished, no changes");
    }

    #[test]
    fn status_words_stopped() {
        words_ok(WorkStatus::Stopped, "Stopped");
    }

    fn item(id: &str, sid: Option<&str>, run_id: Option<&str>, worktree: &str) -> WorkItem {
        WorkItem {
            id: WorkItemId::new(id),
            worktree: worktree.into(),
            run: Some(RunClaim {
                session_id: sid.map(SessionId::new),
                run_id: run_id.map(Into::into),
                ..RunClaim::default()
            }),
            ..WorkItem::default()
        }
    }

    #[test]
    fn a_tickets_pane_saved_with_step_grouping_loads_with_the_default() {
        let c: PaneContent = serde_json::from_value(
            serde_json::json!({"kind":"tickets","scope":{"kind":"all"},"view_id":null,"mode":"board"}),
        )
        .unwrap();
        assert!(matches!(c, PaneContent::Tickets { group: None, .. }));
        let c: PaneContent = serde_json::from_value(serde_json::json!({"kind":"tickets","scope":{"kind":"all"},"view_id":null,"mode":"board","group":"step","steps":"a,b"})).unwrap();
        assert!(matches!(c, PaneContent::Tickets { group: None, .. }));
        let c: PaneContent = serde_json::from_value(serde_json::json!({"kind":"tickets","scope":{"kind":"all"},"view_id":null,"mode":"board","group":"sprint"})).unwrap();
        assert!(matches!(c, PaneContent::Tickets { group: Some(TicketGroupBy::Sprint), .. }));
    }

    #[test]
    fn a_claude_runs_pane_saved_before_646_loads_as_empty() {
        let c: PaneContent =
            serde_json::from_value(serde_json::json!({"kind":"claude_runs","session_id":"a"})).unwrap();
        assert_eq!(c, PaneContent::Empty);
    }

    #[test]
    fn claim_over_gives_the_holder_session_its_item_but_not_another_lane() {
        let held = |sid, run_id| item("held", sid, run_id, "/old");
        let new = |sid, run_id| item("new", sid, run_id, "/new");
        // The holder's own re-claim: same run id, or either one missing.
        for (h, n) in [(Some("r1"), Some("r1")), (Some("r1"), None), (None, Some("r1"))] {
            let got = new(Some("a"), n).claim_over(Some(held(Some("a"), h))).unwrap();
            assert_eq!((got.id, got.worktree), (WorkItemId::new("held"), "/new".into()));
        }
        // The item's own Claude (an item with no run) claims it: `run` is set.
        let mut start = item("held", None, None, "/old");
        (start.run, start.session_ids) = (None, vec![SessionId::new("a")]);
        let got = new(Some("a"), None).claim_over(Some(start.clone())).unwrap();
        assert!(got.run.is_some());
        assert!(new(Some("b"), None).claim_over(Some(start)).is_err());
        // #544: a done run has ended: any session takes the claim over.
        let mut done = held(Some("a"), Some("r1"));
        done.run.as_mut().unwrap().state = RunState::Done;
        assert!(new(Some("b"), Some("r2")).claim_over(Some(done)).is_ok());
        // Another lane of one session, another session, and unowned claims still conflict.
        assert!(new(Some("a"), Some("r2")).claim_over(Some(held(Some("a"), Some("r1")))).is_err());
        assert!(new(Some("b"), None).claim_over(Some(held(Some("a"), None))).is_err());
        assert!(new(None, None).claim_over(Some(held(None, None))).is_err());
    }
}
