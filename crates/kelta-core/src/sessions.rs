//! SessionRegistry (ARCHITECTURE §7.2, §7.5, §7.6): SpawnRequest → PtySpawnSpec, Dormant/lazy
//! restore on attach, restore policies, quit flow, hooks-inactive one-shot + heuristic status,
//! status/attention from `TerminalEvents` and hooks, OSC 52 policy, `seen` handling.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use base64::Engine as _;
use kelta_proto::api::{FrameSink, TerminalEvents, TerminalHost};
use kelta_proto::error::{ErrorCode, KeltaError};
use kelta_proto::events::{BusEvent, Notification, Toast, ToastAction, UiEvent, bus};
use kelta_proto::ext::Urgency;
use kelta_proto::ids::{ProjectId, SessionId, WorkItemId};
use kelta_proto::model::{
    AttachInfo, Attention, ClaudeMeta, ClaudeQuestion, ClaudeUsage, CloseOnExit, EditorMeta, Lifecycle,
    RestorePolicy, SessionInfo, SessionKind, SessionStatus, SpawnRequest, StatusChange, StatusSource,
    WorkItem, WorkState,
};
use kelta_proto::settings::{
    BellMode, ClaudeHost, HookTransport, Osc52, QuitSessions, RestoreMode, SessionHost, ShellIntegration,
};
use kelta_proto::store::SessionRow;
use kelta_proto::term::{ClipboardKind, HistoryHit, KillSignal, PtySpawnSpec, TerminalEvent};
use kelta_proto::tracker::TicketRef;

use crate::Core;
use crate::projects::repo_path;
use crate::rt::OneShot;
use crate::spawn_env::{self, EnvInputs};
use crate::status::{self, Decision, Heuristic, NotifyKind, SessState};
use crate::store::q;

const PING_DEADLINE: Duration = Duration::from_secs(2);
const RELOAD_INTERVAL: Duration = Duration::from_secs(300);

pub(crate) struct Ping {
    window: Option<String>,
    tx: tokio::sync::oneshot::Sender<()>,
}

/// No `SessionStart` within this delay → hooks inactive, heuristic status.
pub const HOOKS_GRACE: Duration = Duration::from_secs(10);
/// Heuristic: quiet after output → Done.
pub const QUIET_AFTER_OUTPUT: Duration = Duration::from_secs(3);
/// Quit: SIGHUP → this grace → SIGKILL.
pub const QUIT_GRACE: Duration = Duration::from_secs(2);
/// Quit (#550): a keltad call not answered within this skips every later keltad call of the quit.
pub const QUIT_CALL_TIMEOUT: Duration = Duration::from_secs(1);
/// What `Core::quit_step` names, in the order `quit_flow` reaches them (index 0 before it starts).
pub(crate) const QUIT_STEPS: [&str; 11] = [
    "not started",
    "flush_cost",
    "quit_hook",
    "text_tail",
    "kill",
    "wait_exit",
    "stats",
    "history_delete",
    "terminal_shutdown",
    "ide_close_all",
    "store_flush",
];

/// A `--resume` Claude exiting non-zero this fast is retried with `--continue`.
pub const RESUME_FAIL_WINDOW: Duration = Duration::from_secs(5);
/// Persisted text tail (lines).
pub const TEXT_TAIL_LINES: u32 = 200;

/// [`Core::quit_plan`]: what a user quit (Cmd+Q, a window close that quits) does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QuitPlan {
    /// Quit; keltad keeps the restorable sessions running (or nothing would survive anyway).
    Keep,
    /// Quit and stop keltad and its sessions ([`Core::stop_sessions_on_quit`]).
    Stop,
    /// Ask first: `live` sessions keltad would keep, the names of the busy ones.
    Ask { live: u32, busy: Vec<String> },
}

#[derive(Default)]
pub struct SessionTimers {
    pub hooks: OneShot,
    pub quiet: OneShot,
    /// Auto-park (#142, `crate::park`).
    pub park: OneShot,
    /// Publishes the latest activity once the 1 s throttle is up (#670).
    pub activity: OneShot,
}

impl SessionTimers {
    fn cancel(&self) {
        self.hooks.cancel();
        self.quiet.cancel();
        self.park.cancel();
        self.activity.cancel();
    }
}

/// Minimum gap between two OSC 9/777 or long-command notifications of one session.
const PROGRAM_NOTIFY_INTERVAL: Duration = Duration::from_secs(5);

/// A shell command at least this long notifies when it ends (#527).
// shortcut: fixed threshold; make it a setting (Ghostty's notify-on-command-finish-after) if users ask.
const LONG_COMMAND: Duration = Duration::from_secs(10);

fn long_command(started: Instant, now: Instant) -> bool {
    now.saturating_duration_since(started) >= LONG_COMMAND
}

pub struct SessionEntry {
    pub info: SessionInfo,
    /// The original request (resolved cwd), replayed by restore policies.
    pub spec: SpawnRequest,
    pub restore: RestorePolicy,
    pub hook_token: String,
    pub mcp_token: Option<String>,
    pub ticket: Option<TicketRef>,
    /// Persisted text tail (Dormant sessions).
    pub text_tail: Option<String>,
    pub spawned_at: Option<Instant>,
    /// Spawned with `--resume` (fallback to `--continue` on a quick failure).
    pub resume_attempt: bool,
    pub kill_requested: bool,
    pub restarting: bool,
    /// Park (#142) killed it: its exit makes it Dormant instead of Exited.
    pub parking: bool,
    /// Live-claimed by `restore_session` but the PTY may not exist yet; attach waits on `exits`.
    pub restoring: bool,
    pub http_ref: bool,
    /// Hooks inactive → heuristic status.
    pub heuristic: bool,
    /// Last delivered OSC 9/777 notification (rate limit).
    pub last_program_notify: Option<Instant>,
    pub activity_at: Option<Instant>,
    /// When the shell's current command started (OSC 133 C, #527).
    pub command_started: Option<Instant>,
    pub timers: Arc<SessionTimers>,
    /// Claude `Workflow` runs seen in its hooks (#272).
    pub claude_runs: crate::claude_runs::Runs,
    /// Its last Claude permission mode: the launch flag, then what its hooks report (#277).
    pub permission_mode: Option<kelta_proto::settings::PermissionMode>,
}

impl SessionEntry {
    fn state(&self, visible: bool) -> SessState {
        SessState { status: self.info.status, attention: self.info.attention, seen: self.info.seen, visible }
    }

    fn hooks_active(&self) -> bool {
        self.info.claude.as_ref().is_some_and(|c| c.hooks_active)
    }

    fn row(&self, lifecycle: &str) -> Result<SessionRow, KeltaError> {
        Ok(SessionRow {
            id: self.info.id.clone(),
            project_id: self.info.project_id.clone(),
            kind_json: serde_json::to_string(&self.info.kind)?,
            spec_json: serde_json::to_string(&self.spec)?,
            name: self.info.name.clone(),
            work_item_id: self.info.work_item_id.clone(),
            restore_json: serde_json::to_string(&self.restore)?,
            cwd: self.info.cwd.clone(),
            lifecycle: lifecycle.to_owned(),
            text_tail: self.text_tail.clone(),
            tasks_json: match self.info.claude.as_ref().map(|c| &c.tasks) {
                Some(t) if !t.is_empty() => Some(serde_json::to_string(t)?),
                _ => None,
            },
            status_at_ms: self.info.status_at_ms,
            updated_at: kelta_proto::now_rfc3339(),
        })
    }
}

/// Spend between two statusline costs of one session; a drop means Claude reset its counter
/// (`/clear`, a new process), so the new value is all new spend.
fn cost_growth(prev: f64, now: f64) -> f64 {
    if now >= prev { now - prev } else { now }
}

fn lifecycle_str(l: Lifecycle) -> &'static str {
    match l {
        Lifecycle::Dormant => "dormant",
        Lifecycle::Live => "live",
        Lifecycle::Exited => "exited",
    }
}

/// Forwards `TerminalEvents` from reader threads to core.
struct EventSink {
    core: Weak<Core>,
}

impl TerminalEvents for EventSink {
    fn on_event(&self, id: &SessionId, ev: TerminalEvent) {
        if let Some(core) = self.core.upgrade() {
            core.on_terminal_event(id, ev);
        }
    }
}

/// What to exec (restore policies rewrite the original request).
pub struct Launch {
    pub program: Option<String>,
    pub args: Vec<String>,
    pub resume_attempt: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpawnMode {
    New,
    Restore,
    Restart,
}

/// Default restore policy when the request says `None` (ARCHITECTURE §7.5 "Next start").
pub fn default_restore(
    kind: &SessionKind,
    requested: &RestorePolicy,
    claude_uuid: Option<&str>,
    nvim_session: PathBuf,
) -> RestorePolicy {
    if *requested != RestorePolicy::None {
        return requested.clone();
    }
    match kind {
        SessionKind::Shell => RestorePolicy::ShellInCwd,
        SessionKind::Claude => match claude_uuid {
            Some(u) => RestorePolicy::ClaudeResume { uuid: u.to_owned(), profile: None },
            None => RestorePolicy::Relaunch,
        },
        SessionKind::Editor { adapter } if adapter == "nvim" => {
            RestorePolicy::Editor { session_file: Some(nvim_session) }
        }
        SessionKind::Editor { .. } | SessionKind::Tool { .. } => RestorePolicy::Relaunch,
        SessionKind::Setup | SessionKind::Custom => RestorePolicy::None,
    }
}

/// Launch for a restore policy; `mode` = the `--permission-mode` a resumed Claude starts in.
pub fn restore_launch(
    spec: &SpawnRequest,
    policy: &RestorePolicy,
    claude_binary: &str,
    use_continue: bool,
    mode: Option<&str>,
) -> Launch {
    let exists = |p: &Path| p.exists();
    match policy {
        RestorePolicy::ShellInCwd => Launch { program: None, args: Vec::new(), resume_attempt: false },
        RestorePolicy::ClaudeResume { uuid, .. } => Launch {
            program: Some(spec.program.clone().unwrap_or_else(|| claude_binary.to_owned())),
            args: spawn_env::claude_restore_args(&spec.args, uuid, use_continue, mode, &exists),
            resume_attempt: !use_continue,
        },
        RestorePolicy::Editor { session_file } => Launch {
            program: spec.program.clone(),
            args: spawn_env::editor_restore_args(&spec.args, session_file.as_deref(), &exists),
            resume_attempt: false,
        },
        RestorePolicy::Relaunch | RestorePolicy::None => {
            Launch { program: spec.program.clone(), args: spec.args.clone(), resume_attempt: false }
        }
    }
}

fn default_name(kind: &SessionKind, program: Option<&str>, shell: &Path) -> String {
    match kind {
        SessionKind::Shell => match program {
            Some(p) => Path::new(p)
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| p.to_owned()),
            None => {
                shell.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "shell".into())
            }
        },
        SessionKind::Claude => "claude".into(),
        SessionKind::Editor { adapter } => adapter.clone(),
        SessionKind::Tool { tool_id } => tool_id.to_string(),
        SessionKind::Setup => "setup".into(),
        SessionKind::Custom => program
            .and_then(|p| Path::new(p).file_name().map(|s| s.to_string_lossy().into_owned()))
            .unwrap_or_else(|| "session".into()),
    }
}

/// OSC 52 reply: `ESC ] 52 ; c|p ; <base64> BEL`.
pub fn osc52_reply(kind: ClipboardKind, text: &str) -> Vec<u8> {
    let sel = if kind == ClipboardKind::Primary { 'p' } else { 'c' };
    format!("\x1b]52;{sel};{}\x07", base64::engine::general_purpose::STANDARD.encode(text.as_bytes()))
        .into_bytes()
}

/// Input that answers a permission prompt (#303): a single Enter, `1`-`9`, `y`/`n`, or a lone Esc,
/// raw or as a kitty CSI-u press (#306). Other escape sequences (arrows, Shift+Tab, DA/DSR replies,
/// mouse reports, bracketed paste) only move or report, and a multi-byte chunk is a paste (#317).
fn answers_prompt(bytes: &[u8]) -> bool {
    match bytes {
        [0x1b] => true,
        [0x1b, b'[', params @ .., b'u'] => kitty_answer(params),
        [b] => matches!(b, b'\r' | b'\n' | b'1'..=b'9' | b'y' | b'n'),
        _ => false,
    }
}

/// Esc or Ctrl+C, raw or as a kitty CSI-u press: Claude ends the turn (on a prompt, Esc rejects it).
fn interrupts(bytes: &[u8]) -> bool {
    match bytes {
        [0x1b] | [0x03] => true,
        // shortcut: kitty Ctrl+C with Caps/Num Lock isn't matched, parse its mods if that bites.
        [0x1b, b'[', params @ .., b'u'] => {
            params == b"99;5" || (params.starts_with(b"27") && kitty_answer(params))
        }
        _ => false,
    }
}

/// `code[:alternates][;mods[:event]][;text]`: an answer key pressed with no modifiers other than
/// Caps/Num Lock (#317) (Claude Code pushes DISAMBIGUATE, so Esc arrives as `ESC [ 27 u`). Repeat
/// (`:2`) and release (`:3`) events don't count.
fn kitty_answer(params: &[u8]) -> bool {
    let mut fields = std::str::from_utf8(params).unwrap_or_default().split(';');
    let code = fields.next().and_then(|f| f.split(':').next()?.parse::<u32>().ok());
    let mut mods = fields.next().unwrap_or("1").split(':');
    // The field is 1 + modifier bits; Caps Lock (64) and Num Lock (128) don't change the key.
    let unmodified =
        mods.next().and_then(|m| m.parse::<u32>().ok()?.checked_sub(1)).is_some_and(|m| m & !(64 | 128) == 0);
    matches!(code, Some(13 | 27 | 49..=57 | 89 | 78 | 121 | 110))
        && unmodified
        && matches!(mods.next(), None | Some("1"))
}

fn tail_lines(text: &str, max: u32) -> String {
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(max as usize)..].join("\n")
}

impl Core {
    // =========================================================================================
    // Startup / persistence
    // =========================================================================================

    pub(crate) fn load_sessions(&self) -> Result<(), KeltaError> {
        let rows = self.store.call_blocking(|c| q::sessions(c))?;
        let mode = self.cfg.effective(None).app.restore_mode;
        let mut kept: BTreeMap<SessionId, SessionEntry> = BTreeMap::new();
        for row in rows {
            let restore: RestorePolicy = serde_json::from_str(&row.restore_json).unwrap_or_default();
            let spec: Option<SpawnRequest> = serde_json::from_str(&row.spec_json).ok();
            let kind: Option<SessionKind> = serde_json::from_str(&row.kind_json).ok();
            let (Some(spec), Some(kind)) = (spec, kind) else {
                self.delete_row(&row.id);
                continue;
            };
            if restore == RestorePolicy::None
                || mode == RestoreMode::None
                || row.lifecycle == "exited"
                || !self.project_exists(&row.project_id)
            {
                self.delete_row(&row.id);
                continue;
            }
            let claude = matches!(kind, SessionKind::Claude).then(|| ClaudeMeta {
                session_uuid: match &restore {
                    RestorePolicy::ClaudeResume { uuid, .. } => uuid.clone(),
                    _ => String::new(),
                },
                model: spawn_env::arg_value(&spec.args, "--model"),
                host: Some(crate::claude_host::host_of(
                    &self.cfg.effective(Some(&row.project_id)).session_templates,
                    spec.template_id.as_deref(),
                ))
                .filter(|h| *h != ClaudeHost::Builtin),
                tasks: row
                    .tasks_json
                    .as_deref()
                    .and_then(|j| serde_json::from_str(j).ok())
                    .unwrap_or_default(),
                ..ClaudeMeta::default()
            });
            let editor = match &kind {
                SessionKind::Editor { adapter } => Some(EditorMeta {
                    adapter: adapter.clone(),
                    socket: spawn_env::arg_value(&spec.args, "--listen").map(PathBuf::from),
                }),
                _ => None,
            };
            let info = SessionInfo {
                id: row.id.clone(),
                project_id: row.project_id.clone(),
                kind,
                name: row.name.clone(),
                title: None,
                cwd: row.cwd.clone(),
                status: SessionStatus::Unknown,
                status_source: StatusSource::None,
                attention: Attention::None,
                seen: true,
                lifecycle: Lifecycle::Dormant,
                pid: None,
                exit_code: None,
                last_output_ms: None,
                status_at_ms: row.status_at_ms,
                stopped: false,
                hosts_run: spec.template_id.as_deref() == Some(crate::workflows::RUN_TEMPLATE),
                work_item_id: row.work_item_id.clone(),
                claude,
                editor,
                cols: spec.cols,
                rows: spec.rows,
                created_at: row.updated_at.clone(),
            };
            let entry = SessionEntry {
                info,
                permission_mode: crate::permission_mode::launched_with(&spec.args),
                spec,
                restore,
                hook_token: spawn_env::token(),
                mcp_token: None,
                ticket: None,
                text_tail: row.text_tail.clone(),
                spawned_at: None,
                resume_attempt: false,
                kill_requested: false,
                restarting: false,
                parking: false,
                restoring: false,
                http_ref: false,
                heuristic: false,
                last_program_notify: None,
                activity_at: None,
                command_started: None,
                timers: Arc::new(SessionTimers::default()),
                claude_runs: Default::default(),
            };
            if let Ok(r) = entry.row("dormant") {
                self.store.exec("session_dormant", move |c| q::session_put(c, &r));
            }
            kept.insert(row.id, entry);
        }
        let ids: HashSet<SessionId> = kept.keys().cloned().collect();
        *self.sessions.lock() = kept;
        self.prune_layouts(&ids);
        Ok(())
    }

    /// keltad: sessions that kept running while the app was closed come back Live (same process,
    /// same hook token) instead of respawning from Dormant; what keltad holds that core does not
    /// know any more is killed.
    pub(crate) fn adopt_live_sessions(&self) {
        if !self.terminal.persistent() {
            return;
        }
        let ids: Vec<SessionId> = self.sessions.lock().keys().cloned().collect();
        let mut adopted = HashSet::new();
        let mut failed = false;
        let mut held: Vec<(SessionId, u16)> = Vec::new();
        for id in ids {
            let env = match self.terminal.adopt(&id, Arc::new(EventSink { core: self.me.clone() })) {
                Ok(Some(env)) => env,
                Ok(None) => continue,
                Err(e) => {
                    tracing::warn!(error = %e, session = %id, "keltad adopt failed");
                    failed = true;
                    continue;
                }
            };
            let hook = env.get("KELTA_HOOK_TOKEN").cloned().unwrap_or_default();
            let mcp = env.get("KELTA_MCP_TOKEN").cloned();
            if let Some(e) = self.sessions.lock().get_mut(&id) {
                e.info.lifecycle = Lifecycle::Live;
                e.hook_token = hook.clone();
                e.mcp_token = mcp.clone();
                // Its hooks still reach this ctl socket, but its SessionStart (what sets the flag) is past.
                // shortcut: a Claude whose hooks never worked loses the "Live status off" badge once adopted; persist the flag if that bites.
                if let Some(c) = e.info.claude.as_mut() {
                    c.hooks_active = true;
                }
            }
            self.server.register_session(&id, &hook, mcp.as_deref());
            // It held an HTTP reference in the previous run (as `spawn_with` takes one): keep the server on its port.
            if let Some(port) = env.get("KELTA_MCP_URL").and_then(|u| crate::claude_mcp::registered_port(u)) {
                held.push((id.clone(), port));
            }
            self.persist_session(&id);
            adopted.insert(id);
        }
        if !held.is_empty() {
            let me = self.me.clone();
            // boot may run outside the runtime: queued ahead of `start_async`, so it binds before any other consumer.
            self.rt.spawn(async move {
                if let Some(core) = me.upgrade() {
                    core.hold_adopted_http(held).await;
                }
            });
        }
        // A failed adopt may be a slow reply for a session core keeps: never kill on a guess.
        if failed {
            return;
        }
        for s in self.terminal.stats().sessions {
            if !adopted.contains(&s.id) {
                let _ = self.terminal.kill(&s.id, KillSignal::Kill);
            }
        }
    }

    /// Take back the HTTP consumer each adopted Claude held in the previous run, on its port when free.
    async fn hold_adopted_http(&self, held: Vec<(SessionId, u16)>) {
        let mut stale = Vec::new();
        for (id, port) in held {
            let got = match self.server.ensure_http_at(Some(port)).await {
                Ok(p) => p,
                Err(e) => {
                    tracing::warn!(error = %e, session = %id, "http server unavailable for an adopted Claude");
                    continue;
                }
            };
            let name = {
                let mut s = self.sessions.lock();
                // Exited, or respawned with its own reference, before this ran: give ours back.
                s.get_mut(&id).filter(|e| e.info.lifecycle == Lifecycle::Live && !e.http_ref).map(|e| {
                    e.http_ref = true;
                    e.info.name.clone()
                })
            };
            let Some(name) = name else {
                self.server.release_http();
                continue;
            };
            self.http_refs.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            if got != port {
                stale.push(format!("{name} ({id})"));
            }
        }
        if !stale.is_empty() {
            tracing::warn!(sessions = %stale.join(", "), "previous HTTP port taken: MCP and http hooks of these Claudes fail until they restart");
        }
    }

    fn delete_row(&self, id: &SessionId) {
        self.terminal.history_delete(id);
        self.forget_row(id);
    }

    /// The session row only (the quit deletes history logs itself, bounded).
    fn forget_row(&self, id: &SessionId) {
        let id = id.clone();
        self.store.exec("session_delete", move |c| q::session_delete(c, &id));
    }

    pub(crate) fn persist_session(&self, id: &SessionId) {
        let row = {
            let s = self.sessions.lock();
            s.get(id).map(|e| e.row(lifecycle_str(e.info.lifecycle)))
        };
        match row {
            Some(Ok(r)) => self.store.exec("session_put", move |c| q::session_put(c, &r)),
            Some(Err(e)) => tracing::warn!(error = %e, "cannot serialize session"),
            None => {}
        }
    }

    /// `restore_mode = eager`: spawn every Dormant session at startup.
    pub(crate) async fn eager_restore(&self) {
        if self.cfg.effective(None).app.restore_mode != RestoreMode::Eager {
            return;
        }
        let dormant: Vec<(SessionId, u16, u16)> = self
            .sessions
            .lock()
            .values()
            .filter(|e| e.info.lifecycle == Lifecycle::Dormant)
            .map(|e| (e.info.id.clone(), e.info.cols, e.info.rows))
            .collect();
        for (id, cols, rows) in dormant {
            if let Err(e) = self.restore_session(&id, cols, rows, false).await {
                tracing::warn!(error = %e, session = %id, "eager restore failed");
            }
        }
    }

    // =========================================================================================
    // Queries
    // =========================================================================================

    pub fn list_sessions(&self, project: Option<&ProjectId>) -> Vec<SessionInfo> {
        let mut v: Vec<SessionInfo> = self
            .sessions
            .lock()
            .values()
            .filter(|e| project.is_none_or(|p| &e.info.project_id == p))
            .map(|e| e.info.clone())
            .collect();
        v.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
        v
    }

    fn get_info(&self, id: &SessionId) -> Result<SessionInfo, KeltaError> {
        self.sessions
            .lock()
            .get(id)
            .map(|e| e.info.clone())
            .ok_or_else(|| KeltaError::not_found(format!("session {id}")))
    }

    /// Sessions on screen: active project's active tab (main window visible) and every detached tab.
    pub fn visible_sessions(&self) -> HashSet<SessionId> {
        if !self.bridge.window_state().exists {
            return HashSet::new();
        }
        let active = self.active_project();
        let main = self.bridge.main_window_visible();
        self.layouts
            .lock()
            .iter()
            .flat_map(|(p, l)| crate::layout::visible_sessions(l, main && *p == active))
            .collect()
    }

    pub(crate) fn is_visible(&self, id: &SessionId) -> bool {
        self.visible_sessions().contains(id)
    }

    /// Any Claude session Working/NeedsInput (quit confirmation, `app.confirm_quit_with_running`).
    pub fn quit_needs_confirm(&self) -> bool {
        let cfg = self.cfg.effective(None);
        // Same rule as quit_flow: keltad keeps restorable sessions running, the rest are killed.
        let survives = self.quit_persistent() && cfg.app.restore_mode != RestoreMode::None;
        cfg.app.confirm_quit_with_running
            && self.sessions.lock().values().any(|e| {
                !(survives && e.restore != RestorePolicy::None)
                    && matches!(e.info.kind, SessionKind::Claude)
                    && e.info.lifecycle == Lifecycle::Live
                    && matches!(e.info.status, SessionStatus::Working | SessionStatus::NeedsInput)
            })
    }

    /// What a user quit does with the sessions keltad would keep running (`app.quit_sessions`).
    pub fn quit_plan(&self) -> QuitPlan {
        let cfg = self.cfg.effective(None);
        // Same rule as quit_flow: nothing survives without keltad or with restore_mode none.
        if !self.quit_persistent() || cfg.app.restore_mode == RestoreMode::None {
            return QuitPlan::Keep;
        }
        let (mut live, mut busy) = (0, Vec::new());
        for e in self.sessions.lock().values() {
            if e.info.lifecycle == Lifecycle::Live && e.restore != RestorePolicy::None {
                live += 1;
                if matches!(e.info.status, SessionStatus::Working | SessionStatus::NeedsInput) {
                    busy.push(e.info.name.clone());
                }
            }
        }
        match cfg.app.quit_sessions {
            _ if live == 0 => QuitPlan::Keep,
            QuitSessions::Keep => QuitPlan::Keep,
            QuitSessions::Stop => QuitPlan::Stop,
            QuitSessions::Ask => QuitPlan::Ask { live, busy },
        }
    }

    /// The next quit ends every session and keltad instead of leaving them running.
    pub fn stop_sessions_on_quit(&self) {
        self.quit_stop.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    // =========================================================================================
    // Spawn
    // =========================================================================================

    /// Reserves `id`'s sid8 under one lock so concurrent spawns / templates never share a runtime
    /// dir. False when the id or its sid8 is already in use.
    fn reserve_session_id(&self, id: &SessionId) -> bool {
        let mut taken = self.sid8_taken.lock();
        let sid8 = id.sid8();
        if taken.contains(&sid8) || self.sessions.lock().keys().any(|k| k == id || k.sid8() == sid8) {
            return false;
        }
        taken.insert(sid8);
        true
    }

    fn new_session_id(&self) -> SessionId {
        loop {
            let id = SessionId::generate();
            if self.reserve_session_id(&id) {
                return id;
            }
        }
    }

    pub(crate) async fn spawn_session(&self, req: SpawnRequest) -> Result<SessionInfo, KeltaError> {
        let id = match req.id.clone() {
            Some(id) if uuid::Uuid::parse_str(id.as_str()).is_err() => {
                return Err(KeltaError::invalid(format!("session id {id} is not a uuid")));
            }
            Some(id) if !self.reserve_session_id(&id) => {
                return Err(KeltaError::conflict(format!("session id {id} is already in use")));
            }
            Some(id) => id,
            None => self.new_session_id(),
        };
        let launch = Launch { program: req.program.clone(), args: req.args.clone(), resume_attempt: false };
        let res = self.spawn_with(id.clone(), req, launch, SpawnMode::New).await;
        // A failed spawn frees its sid8 so the caller can retry with the same id.
        let unused = res.is_err() && !self.sessions.lock().contains_key(&id);
        if unused {
            self.sid8_taken.lock().remove(&id.sid8());
        }
        res
    }

    /// Spawn with a pre-chosen id (templates write per-session files first).
    pub(crate) async fn spawn_session_with_id(
        &self,
        id: SessionId,
        req: SpawnRequest,
    ) -> Result<SessionInfo, KeltaError> {
        let launch = Launch { program: req.program.clone(), args: req.args.clone(), resume_attempt: false };
        self.spawn_with(id, req, launch, SpawnMode::New).await
    }

    pub(crate) fn fresh_session_id(&self) -> SessionId {
        self.new_session_id()
    }

    pub(crate) async fn work_get(&self, id: &WorkItemId) -> Option<WorkItem> {
        let w = id.clone();
        self.store.call(move |c| q::work_get(c, &w)).await.ok().flatten()
    }

    pub(crate) async fn spawn_with(
        &self,
        id: SessionId,
        mut spec: SpawnRequest,
        mut launch: Launch,
        mode: SpawnMode,
    ) -> Result<SessionInfo, KeltaError> {
        if !self.project_exists(&spec.project_id) {
            return Err(KeltaError::not_found(format!("project {}", spec.project_id)));
        }
        let settings = self.cfg.effective(Some(&spec.project_id));
        let home = self.home_dir();
        let default_cwd = self.project_cwd(&spec.project_id, None);
        let cwd = match &spec.cwd {
            Some(c) => {
                let p = repo_path(&c.to_string_lossy(), &home);
                if p.is_dir() {
                    p
                } else if mode == SpawnMode::New {
                    return Err(KeltaError::not_found(format!("directory {} does not exist", p.display())));
                } else {
                    default_cwd
                }
            }
            None => default_cwd,
        };
        spec.cwd = Some(cwd.clone());
        if spec.cols == 0 || spec.rows == 0 {
            spec.cols = spec.cols.max(80);
            spec.rows = spec.rows.max(24);
        }

        // Claude session uuid (resume needs it).
        let is_claude = matches!(spec.kind, SessionKind::Claude);
        let mut claude_uuid = None;
        if is_claude {
            claude_uuid = spawn_env::claude_uuid_from_args(&spec.args).or_else(|| match &spec.restore {
                RestorePolicy::ClaudeResume { uuid, .. } => Some(uuid.clone()),
                _ => None,
            });
            let selects =
                spec.args.iter().any(|a| matches!(a.as_str(), "--continue" | "-c" | "--resume" | "-r"));
            if claude_uuid.is_none() && !selects && mode == SpawnMode::New {
                let u = uuid::Uuid::new_v4().to_string();
                spec.args.splice(0..0, ["--session-id".to_owned(), u.clone()]);
                launch.args.splice(0..0, ["--session-id".to_owned(), u.clone()]);
                claude_uuid = Some(u);
            }
        }

        // Existing entry (restore / restart) keeps identity and metadata.
        let (ticket, prev_restore, created_at, name) = {
            let s = self.sessions.lock();
            match s.get(&id) {
                Some(e) => (
                    e.ticket.clone(),
                    Some(e.restore.clone()),
                    Some(e.info.created_at.clone()),
                    Some(e.info.name.clone()),
                ),
                None => (None, None, None, None),
            }
        };
        let restore = match (&prev_restore, mode) {
            (Some(r), SpawnMode::Restore | SpawnMode::Restart) => r.clone(),
            _ => default_restore(
                &spec.kind,
                &spec.restore,
                claude_uuid.as_deref(),
                self.dirs.data.join("sessions").join(format!("{id}.vim")),
            ),
        };
        let work = match &spec.work_item_id {
            Some(w) => self.work_get(w).await,
            None => None,
        };
        let ticket_key =
            ticket.as_ref().or_else(|| work.as_ref().and_then(|w| w.ticket.as_ref())).map(|t| t.key.clone());

        // Lazy HTTP server for MCP / http hooks.
        let mut http_ref = false;
        let mut mcp_url = None;
        if is_claude && (settings.claude.mcp || settings.claude.hook_transport == HookTransport::Http) {
            match self.server.ensure_http().await {
                Ok(port) => {
                    http_ref = true;
                    self.http_refs.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    mcp_url = Some(format!("http://127.0.0.1:{port}/mcp/{id}"));
                    // The port changes per server start: a restored Claude's `mcp.json` still names the old one.
                    if let Some(f) = launch.args.windows(2).find(|w| w[0] == "--mcp-config").map(|w| &w[1])
                        && Path::new(f).is_file()
                        && let Err(e) =
                            std::fs::write(f, kelta_work::claude::mcp_json(port, id.as_str()).to_string())
                    {
                        tracing::warn!(error = %e, "mcp.json not refreshed");
                    }
                }
                Err(e) => tracing::debug!(error = %e, "http server unavailable"),
            }
        }
        let hook_token = spawn_env::token();
        let mcp_token = is_claude.then(spawn_env::token);
        let mut env = spawn_env::assemble_env(&EnvInputs {
            login: &self.login_env.vars,
            terminal_env: &settings.terminal.env,
            project_env: &settings.env,
            request_env: &spec.env,
            version: kelta_proto::VERSION,
            session_id: id.as_str(),
            project_id: spec.project_id.as_str(),
            ctl_sock: &self.dirs.ctl_socket(),
            hook_token: &hook_token,
            ticket: ticket_key.as_deref(),
            mcp_token: mcp_token.as_deref(),
            mcp_url: mcp_url.as_deref(),
        });
        // `kelta-ctl statusline` runs the user's own statusline after relaying Claude's JSON.
        if is_claude && let Some(cmd) = spawn_env::user_statusline(&env, &cwd) {
            env.insert("KELTA_USER_STATUSLINE".into(), cmd);
        }
        // Kelta vars layer: the item's port block and compose namespace.
        env.extend(work.iter().flat_map(WorkItem::env));
        // Claude IDE bridge: the lock file goes where this claude process looks (its own env).
        if is_claude && settings.claude.ide_bridge {
            let opened = spawn_env::claude_config_dir(&env)
                .ok_or_else(|| KeltaError::internal("HOME is not set"))
                .and_then(|dir| self.server.ide_open(&id, &dir, vec![cwd.clone()]));
            match opened {
                Ok(port) => {
                    env.insert("CLAUDE_CODE_SSE_PORT".into(), port.to_string());
                    env.insert("ENABLE_IDE_INTEGRATION".into(), "true".into());
                }
                Err(e) => tracing::warn!(error = %e, "claude ide bridge unavailable"),
            }
        }
        let shell = spawn_env::default_shell(&settings.terminal.shell, &self.login_env.vars);
        let resolved = match &launch.program {
            None => Ok((
                shell.clone(),
                std::iter::once("-l".to_owned()).chain(launch.args.iter().cloned()).collect::<Vec<_>>(),
            )),
            Some(p) => spawn_env::resolve_program(p, env.get("PATH").map(String::as_str), &cwd)
                .map(|path| (path, launch.args.clone())),
        };
        let (mut program, mut args) = match resolved {
            Ok(x) => x,
            Err(e) => {
                self.release_http_ref(http_ref);
                self.server.ide_close(&id);
                return Err(e);
            }
        };
        // #526: zsh/bash/fish report their folder (OSC 7) and command marks (OSC 133).
        if launch.program.is_none() && settings.terminal.shell_integration == ShellIntegration::Auto {
            let dir = self.dirs.data.join("shell");
            match spawn_env::write_shell_scripts(&dir) {
                Ok(()) => {
                    spawn_env::shell_integration(&program, &dir, &mut env, &mut args);
                }
                Err(e) => tracing::warn!(error = %e, "shell integration scripts not written"),
            }
        }
        let host = if is_claude {
            crate::claude_host::host_of(&settings.session_templates, spec.template_id.as_deref())
        } else {
            ClaudeHost::Builtin
        };

        let mut info = SessionInfo {
            id: id.clone(),
            project_id: spec.project_id.clone(),
            kind: spec.kind.clone(),
            name: spec
                .name
                .clone()
                .filter(|n| !n.trim().is_empty())
                .or(name)
                .unwrap_or_else(|| default_name(&spec.kind, spec.program.as_deref(), &shell)),
            title: None,
            cwd: cwd.clone(),
            status: SessionStatus::Starting,
            status_source: StatusSource::None,
            attention: Attention::None,
            seen: true,
            lifecycle: Lifecycle::Live,
            pid: None,
            exit_code: None,
            last_output_ms: None,
            status_at_ms: None,
            stopped: false,
            hosts_run: spec.template_id.as_deref() == Some(crate::workflows::RUN_TEMPLATE),
            work_item_id: spec.work_item_id.clone(),
            claude: is_claude.then(|| ClaudeMeta {
                session_uuid: claude_uuid.clone().unwrap_or_default(),
                model: spawn_env::arg_value(&args, "--model"),
                host: (host != ClaudeHost::Builtin).then_some(host),
                ..ClaudeMeta::default()
            }),
            editor: match &spec.kind {
                SessionKind::Editor { adapter } => Some(EditorMeta {
                    adapter: adapter.clone(),
                    socket: spawn_env::arg_value(&args, "--listen").map(PathBuf::from),
                }),
                _ => None,
            },
            cols: spec.cols,
            rows: spec.rows,
            created_at: match mode {
                SpawnMode::Restore => created_at.unwrap_or_else(kelta_proto::now_rfc3339),
                _ => kelta_proto::now_rfc3339(),
            },
        };
        // #347: the pane runs a wrapper that opens the host and lives as long as Claude there.
        if host != ClaudeHost::Builtin {
            let dir = self.dirs.session_runtime(&id.sid8());
            let name = work.as_ref().map_or(spec.project_id.as_str(), |w| w.repo_id.as_str());
            let wrapper = kelta_work::files::private_dir(&dir).and_then(|()| {
                crate::claude_host::prepare(&crate::claude_host::HostLaunch {
                    host,
                    terminal_command: &settings.claude.terminal_command,
                    name,
                    dir: &dir,
                    cwd: &cwd,
                    shell: &shell,
                    program: &program,
                    args: &args,
                    env: &env,
                    login: &self.login_env.vars,
                })
            });
            match wrapper {
                Ok(w) => (program, args) = (PathBuf::from("/bin/sh"), vec!["-c".to_owned(), w]),
                Err(e) => {
                    self.release_http_ref(http_ref);
                    self.server.ide_close(&id);
                    return Err(e);
                }
            }
        }
        let scrollback = settings.terminal.scrollback.for_kind(spec.kind.name());
        let pty = PtySpawnSpec {
            id: id.clone(),
            program,
            args,
            cwd,
            env,
            cols: spec.cols,
            rows: spec.rows,
            scrollback_lines: scrollback,
            kind: spec.kind.clone(),
            events: Arc::new(EventSink { core: self.me.clone() }),
        };
        let previous = {
            let mut s = self.sessions.lock();
            // killed/removed while this restore/restart awaited: do not resurrect it
            if mode != SpawnMode::New && !s.contains_key(&id) {
                drop(s);
                self.release_http_ref(http_ref);
                self.server.ide_close(&id);
                return Err(KeltaError::not_found(format!("session {id}")));
            }
            // A restored or restarted Claude keeps its task list (#406).
            if let (Some(c), Some(prev)) =
                (info.claude.as_mut(), s.get(&id).and_then(|e| e.info.claude.as_ref()))
            {
                c.tasks = prev.tasks.clone();
            }
            let entry = SessionEntry {
                info: info.clone(),
                spec: spec.clone(),
                restore,
                hook_token: hook_token.clone(),
                mcp_token: mcp_token.clone(),
                ticket,
                text_tail: s.get(&id).and_then(|e| e.text_tail.clone()),
                spawned_at: Some(Instant::now()),
                resume_attempt: launch.resume_attempt,
                kill_requested: false,
                restarting: false,
                parking: false,
                restoring: s.get(&id).is_some_and(|e| e.restoring),
                http_ref,
                heuristic: false,
                last_program_notify: None,
                activity_at: None,
                command_started: None,
                timers: Arc::new(SessionTimers::default()),
                claude_runs: Default::default(),
                permission_mode: crate::permission_mode::launched_with(&launch.args),
            };
            s.insert(id.clone(), entry)
        };
        if let Err(e) = self.terminal.spawn(pty) {
            let mut s = self.sessions.lock();
            match previous {
                Some(mut p) => {
                    p.info.lifecycle =
                        if mode == SpawnMode::Restore { Lifecycle::Dormant } else { p.info.lifecycle };
                    s.insert(id.clone(), p);
                }
                None => {
                    s.remove(&id);
                }
            }
            drop(s);
            self.release_http_ref(http_ref);
            self.server.ide_close(&id);
            return Err(e);
        }
        self.server.register_session(&id, &hook_token, mcp_token.as_deref());
        self.persist_session(&id);
        let info = self.get_info(&id)?;
        self.emit(UiEvent::SessionUpdated { session: Box::new(info.clone()) });
        self.publish_ev(
            BusEvent::new(bus::SESSION_SPAWNED, serde_json::json!({ "session": info }))
                .with_project(info.project_id.clone())
                .with_session(id.clone()),
        );
        if is_claude {
            self.arm_hooks_timer(&id);
            // A parked item (#142) is back once its Claude runs again (resume, restart, send).
            if let Some(w) = info.work_item_id.clone() {
                let work = self.work.clone();
                self.rt.spawn(async move {
                    if let Err(e) = work.set_parked(&w, None).await {
                        tracing::debug!(work_item = %w, error = %e.message, "parked flag not cleared");
                    }
                });
            }
        }
        self.refresh_attention();
        Ok(info)
    }

    fn release_http_ref(&self, had: bool) {
        if had {
            self.http_refs.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
            self.server.release_http();
        }
    }

    /// Dormant → Live (lazy restore on attach, eager restore, `--continue` fallback).
    pub(crate) async fn restore_session(
        &self,
        id: &SessionId,
        cols: u16,
        rows: u16,
        use_continue: bool,
    ) -> Result<SessionInfo, KeltaError> {
        let (spec, policy) = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            // the --continue fallback runs from Dormant too, so it never bypasses this guard
            if e.restoring || e.info.lifecycle == Lifecycle::Live {
                return Ok(e.info.clone());
            }
            // claim (a concurrent attach sees `restoring` and waits)
            e.info.lifecycle = Lifecycle::Live;
            e.restoring = true;
            let mut spec = e.spec.clone();
            spec.cwd = Some(e.info.cwd.clone());
            spec.cols = if cols > 0 { cols } else { e.info.cols };
            spec.rows = if rows > 0 { rows } else { e.info.rows };
            (spec, e.restore.clone())
        };
        let launch = self.relaunch(id, &spec, &policy, use_continue).await;
        let res = self.spawn_with(id.clone(), spec, launch, SpawnMode::Restore).await;
        if let Some(x) = self.sessions.lock().get_mut(id) {
            x.restoring = false;
            if res.is_err() {
                x.info.lifecycle = Lifecycle::Dormant;
            }
        }
        self.exits.notify_waiters();
        res
    }

    // =========================================================================================
    // Terminal passthroughs
    // =========================================================================================

    /// Launch for a restore or restart under the same id.
    async fn relaunch(
        &self,
        id: &SessionId,
        spec: &SpawnRequest,
        policy: &RestorePolicy,
        use_continue: bool,
    ) -> Launch {
        use kelta_proto::settings::PermissionMode;
        let settings = self.cfg.effective(Some(&spec.project_id));
        let claude = &settings.claude;
        // #304/#318: the new-session rule re-read from the launch profile, not the launch-time mode.
        let remembered = *self.claude_mode.lock();
        let mode = match (policy, crate::permission_mode::launched_with(&spec.args)) {
            (RestorePolicy::ClaudeResume { profile: Some(p), .. }, _) => {
                crate::templates::launch_mode(claude, Some(p), remembered)
            }
            // shortcut: no stored profile (raw spawn, older session), so a launch-time plan is kept and
            // other modes follow the default profile; store the profile in that spawn if it matters.
            (_, Some(PermissionMode::Plan)) => Some(PermissionMode::Plan),
            _ => crate::templates::launch_mode(claude, None, remembered),
        }
        .map(|m| kelta_work::claude::enum_str(&m));
        let mut launch = restore_launch(spec, policy, &claude.binary, use_continue, mode.as_deref());
        // A work item's Claude needs its per-session files regenerated (the runtime dir does not
        // survive a reboot): kelta-work builds the full argv. With `use_continue` (resume refused)
        // it starts a fresh `--session-id` Claude instead of `--continue` (#498).
        if matches!(policy, RestorePolicy::ClaudeResume { .. }) && spec.work_item_id.is_some() {
            match self.work.claude_restore_request(id, use_continue, None).await {
                Ok(Some(req)) => {
                    launch = Launch { program: req.program, args: req.args, resume_attempt: !use_continue };
                }
                Ok(None) => {}
                Err(e) => {
                    tracing::warn!(error = %e, session = %id, "work item Claude restore files not written")
                }
            }
        }
        launch
    }

    /// `session_attach`: Dormant sessions spawn here (lazy restore).
    pub async fn session_attach(
        &self,
        id: &SessionId,
        cols: u16,
        rows: u16,
        sink: Box<dyn FrameSink>,
    ) -> Result<AttachInfo, KeltaError> {
        self.rt.capture();
        // a restore in flight (eager restore, double attach) → wait for its PTY
        let lifecycle = loop {
            let notified = self.exits.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            let (lifecycle, restoring) = {
                let s = self.sessions.lock();
                let e = s.get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
                (e.info.lifecycle, e.restoring)
            };
            if !restoring {
                break lifecycle;
            }
            notified.await;
        };
        if lifecycle == Lifecycle::Dormant {
            self.restore_session(id, cols, rows, false).await?;
        }
        let info = self.terminal.attach(id, cols, rows, sink)?;
        if let Some(e) = self.sessions.lock().get_mut(id) {
            e.info.cols = info.cols;
            e.info.rows = info.rows;
        }
        Ok(info)
    }

    pub fn session_detach(&self, id: &SessionId, generation: u32) {
        self.terminal.detach(id, generation);
    }

    /// The window is gone: drop every view so sessions release their view-side memory (background mode).
    pub fn detach_all_views(&self) {
        let ids: Vec<SessionId> = self.sessions.lock().keys().cloned().collect();
        for id in &ids {
            self.terminal.detach(id, kelta_proto::api::ANY_VIEW);
        }
    }

    pub(crate) fn write_session(&self, id: &SessionId, bytes: &[u8]) -> Result<(), KeltaError> {
        let (info, timers, state) = {
            let s = self.sessions.lock();
            let e = s.get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            // Visibility doesn't matter to `Heuristic::Input`.
            (e.info.clone(), e.timers.clone(), e.state(false))
        };
        // Any input restarts the auto-park clock (#142); focus reports are the view, not Louis typing.
        let typed = bytes != b"\x1b[I" && bytes != b"\x1b[O";
        if typed {
            self.auto_park_status(&info, false, &timers);
        }
        if info.lifecycle != Lifecycle::Live {
            return Err(KeltaError::new(ErrorCode::Conflict, format!("session {id} is not running")));
        }
        self.terminal.write(id, bytes)?;
        // Only once the answer reached Claude (#367). Terminal replies (DA/DSR, mouse, paste
        // markers) start with ESC; text and Enter don't.
        if typed && bytes.first() != Some(&0x1b) {
            self.clear_question(id);
            if !interrupts(bytes) {
                self.clear_stopped(id);
            }
        }
        // No hook fires when a permission prompt is answered (#278) or a turn is interrupted: the
        // keystroke itself is the signal.
        let ev = match info.status {
            SessionStatus::Working | SessionStatus::NeedsInput if interrupts(bytes) => {
                Some(Heuristic::Interrupt)
            }
            SessionStatus::NeedsInput if answers_prompt(bytes) => Some(Heuristic::Input),
            _ => None,
        };
        if let Some(ev) = ev
            && matches!(info.kind, SessionKind::Claude)
        {
            let d = status::apply_heuristic(&state, ev);
            self.apply_decision(id, d, info.status_source, None);
        }
        Ok(())
    }

    pub fn session_resize(&self, id: &SessionId, cols: u16, rows: u16) -> Result<(), KeltaError> {
        let lifecycle = self.get_info(id)?.lifecycle;
        if let Some(e) = self.sessions.lock().get_mut(id) {
            e.info.cols = cols;
            e.info.rows = rows;
        }
        if lifecycle == Lifecycle::Live { self.terminal.resize(id, cols, rows) } else { Ok(()) }
    }

    pub fn session_ack(&self, id: &SessionId, generation: u32, bytes: u32) {
        self.terminal.ack(id, generation, bytes);
    }

    // =========================================================================================
    // Kill / remove / restart
    // =========================================================================================

    pub(crate) fn kill_session(&self, id: &SessionId, force: bool) -> Result<(), KeltaError> {
        let lifecycle = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            e.kill_requested = true;
            e.info.lifecycle
        };
        if lifecycle != Lifecycle::Live {
            self.remove_session(id);
            return Ok(());
        }
        let sig = if force { KillSignal::Kill } else { KillSignal::Hup };
        match self.terminal.kill(id, sig) {
            Ok(()) => Ok(()),
            Err(e) if e.code == ErrorCode::NotFound => {
                self.remove_session(id);
                Ok(())
            }
            Err(e) => Err(e),
        }
    }

    /// `session_stop` (#654): Ctrl+C to the PTY (SIGINT to its foreground job; Claude ends its turn through `interrupts`), and the session reads Finished/Stopped until the next input.
    pub fn session_stop(&self, id: &SessionId) -> Result<(), KeltaError> {
        self.write_session(id, b"\x03")?; // Conflict when not live
        let info = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return Ok(()) };
            e.info.stopped = true;
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
        Ok(())
    }

    pub(crate) fn remove_session(&self, id: &SessionId) {
        let Some(entry) = self.sessions.lock().remove(id) else { return };
        // A closed session's id may be spawned again (a parked item's Claude resumes under it).
        self.sid8_taken.lock().remove(&id.sid8());
        // Close it in the host too (frees the model; keltad drops the route). NotFound when Dormant.
        let _ = self.terminal.kill(id, KillSignal::Kill);
        entry.timers.cancel();
        self.server.unregister_session(id);
        self.release_http_ref(entry.http_ref);
        self.delete_row(id);
        let changed: Vec<ProjectId> = {
            let mut layouts = self.layouts.lock();
            layouts
                .iter_mut()
                .filter_map(|(p, l)| {
                    crate::layout::remove_session(l, id).then(|| {
                        l.rev += 1;
                        p.clone()
                    })
                })
                .collect()
        };
        for p in changed {
            self.layout_changed(&p);
        }
        self.view_owners.lock().remove(id);
        self.emit(UiEvent::SessionRemoved { id: id.clone() });
        self.refresh_attention();
    }

    /// Wait (≤ `QUIT_GRACE`) until the session left `Live`.
    pub(crate) async fn wait_exit(&self, ids: &[SessionId]) -> bool {
        let deadline = tokio::time::Instant::now() + QUIT_GRACE;
        loop {
            let notified = self.exits.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            let pending = {
                let s = self.sessions.lock();
                ids.iter().any(|i| s.get(i).is_some_and(|e| e.info.lifecycle == Lifecycle::Live))
            };
            if !pending {
                return true;
            }
            tokio::select! {
                _ = &mut notified => {}
                // one-shot: quit / restart grace, armed by the kill request.
                _ = tokio::time::sleep_until(deadline) => return false,
            }
        }
    }

    /// `session_restart`: same id, same request (a work item's Claude gets its restore argv).
    pub async fn session_restart(&self, id: &SessionId) -> Result<SessionInfo, KeltaError> {
        self.rt.capture();
        let (spec, lifecycle, restore) = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            e.info.stopped = false;
            if e.info.lifecycle == Lifecycle::Live {
                e.restarting = true;
            }
            (e.spec.clone(), e.info.lifecycle, e.restore.clone())
        };
        match lifecycle {
            Lifecycle::Dormant => return self.restore_session(id, 0, 0, false).await,
            Lifecycle::Live => {
                let _ = self.terminal.kill(id, KillSignal::Hup);
                if !self.wait_exit(std::slice::from_ref(id)).await {
                    let _ = self.terminal.kill(id, KillSignal::Kill);
                    self.wait_exit(std::slice::from_ref(id)).await;
                }
            }
            Lifecycle::Exited => {}
        }
        // Claude: `--resume <uuid>` (replaying `--session-id` + the first prompt would be refused).
        let policy = if matches!(restore, RestorePolicy::ClaudeResume { .. }) {
            restore
        } else {
            RestorePolicy::Relaunch
        };
        let launch = self.relaunch(id, &spec, &policy, false).await;
        self.spawn_with(id.clone(), spec, launch, SpawnMode::Restart).await
    }

    // =========================================================================================
    // Metadata
    // =========================================================================================

    pub(crate) fn update_info(
        &self,
        id: &SessionId,
        f: impl FnOnce(&mut SessionEntry),
    ) -> Result<SessionInfo, KeltaError> {
        let info = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            f(e);
            e.info.clone()
        };
        self.persist_session(id);
        self.emit(UiEvent::SessionUpdated { session: Box::new(info.clone()) });
        Ok(info)
    }

    /// Mark a just-spawned Claude Working through the normal status path (bus event, auto-park, attention).
    pub(crate) fn start_working(&self, id: &SessionId) -> Result<SessionInfo, KeltaError> {
        let visible = self.is_visible(id);
        let state = {
            let s = self.sessions.lock();
            s.get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?.state(visible)
        };
        self.apply_decision(id, status::started_working(&state), StatusSource::None, None);
        let s = self.sessions.lock();
        Ok(s.get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?.info.clone())
    }

    pub fn session_rename(&self, id: &SessionId, name: &str) -> Result<SessionInfo, KeltaError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(KeltaError::invalid("session name cannot be empty"));
        }
        self.update_info(id, |e| {
            e.info.name = name.to_owned();
            e.spec.name = Some(name.to_owned());
        })
    }

    pub fn session_link(
        &self,
        id: &SessionId,
        work_item_id: Option<WorkItemId>,
        ticket: Option<TicketRef>,
    ) -> Result<SessionInfo, KeltaError> {
        self.update_info(id, |e| {
            if let Some(w) = work_item_id {
                e.info.work_item_id = Some(w.clone());
                e.spec.work_item_id = Some(w);
            }
            if ticket.is_some() {
                e.ticket = ticket;
            }
        })
    }

    /// #925: a session still linked to a finished work item (left by an old adopting claim) is unlinked, and the item lets go of it.
    pub async fn unlink_finished_work(&self) {
        let items = match self.work.list(None).await {
            Ok(items) => items,
            Err(e) => return tracing::warn!(error = %e.message, "finished work not listed"),
        };
        for w in items.iter().filter(|w| w.state == WorkState::Finished) {
            let linked: Vec<SessionId> = self
                .sessions
                .lock()
                .values()
                .filter(|e| e.info.work_item_id.as_ref() == Some(&w.id))
                .map(|e| e.info.id.clone())
                .collect();
            for id in linked {
                if let Err(e) = self.session_unlink(&id) {
                    tracing::warn!(work = %w.id, error = %e.message, "finished item's Claude not unlinked");
                }
                if let Err(e) = self.work.detach_session(&w.id, &id).await {
                    tracing::warn!(work = %w.id, error = %e.message, "finished item keeps its Claude");
                }
            }
        }
    }

    pub fn session_unlink(&self, id: &SessionId) -> Result<SessionInfo, KeltaError> {
        self.update_info(id, |e| {
            e.info.work_item_id = None;
            e.spec.work_item_id = None;
            e.ticket = None;
        })
    }

    pub fn session_mark_seen(&self, id: &SessionId) -> Result<(), KeltaError> {
        let (state, source) = {
            let s = self.sessions.lock();
            let e = s.get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            (e.state(true), e.info.status_source)
        };
        self.apply_decision(id, status::mark_seen(&state), source, None);
        Ok(())
    }

    pub fn session_text_tail(&self, id: &SessionId, max_lines: u32) -> Result<String, KeltaError> {
        let (lifecycle, stored) = {
            let s = self.sessions.lock();
            let e = s.get(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            (e.info.lifecycle, e.text_tail.clone())
        };
        if lifecycle == Lifecycle::Dormant {
            // The on-disk history log is newer than the tail stored at quit (and survives a crash).
            let disk = self.terminal.history_tail(id, max_lines).unwrap_or_default();
            if !disk.is_empty() {
                return Ok(disk);
            }
            return Ok(tail_lines(&stored.unwrap_or_default(), max_lines));
        }
        match self.terminal.text_tail(id, max_lines) {
            Ok(t) => Ok(t),
            Err(e) => stored.map(|t| tail_lines(&t, max_lines)).ok_or(e),
        }
    }

    /// Search the on-disk history of one session, or of every session of `project_id`.
    pub fn session_history_search(
        &self,
        project_id: &ProjectId,
        session_id: Option<&SessionId>,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HistoryHit>, KeltaError> {
        let ids: Vec<SessionId> = {
            let s = self.sessions.lock();
            if let Some(id) = session_id
                && !s.get(id).is_some_and(|e| &e.info.project_id == project_id)
            {
                return Err(KeltaError::not_found(format!("session {id} in project {project_id}")));
            }
            s.values()
                .filter(|e| &e.info.project_id == project_id && session_id.is_none_or(|id| &e.info.id == id))
                .map(|e| e.info.id.clone())
                .collect()
        };
        self.terminal.history_search(&ids, query, limit.clamp(1, 1000))
    }

    // =========================================================================================
    // Status / attention
    // =========================================================================================

    /// Fold a decision into the session and emit what changed.
    pub(crate) fn apply_decision(
        &self,
        id: &SessionId,
        mut d: Decision,
        source: StatusSource,
        preview: Option<String>,
    ) {
        let out = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            // An open `ask` question keeps the run needing input through Stop/Done and mark_seen (#356).
            if e.info.claude.as_ref().is_some_and(|c| c.question.is_some())
                && !matches!(d.status, SessionStatus::Error | SessionStatus::Exited)
            {
                d.attention = Attention::NeedsInput;
            }
            let prev = e.info.status;
            let was_parkable = crate::park::parkable(&e.info);
            let mut changed =
                e.info.status != d.status || e.info.attention != d.attention || e.info.seen != d.seen;
            if e.info.status != d.status || e.info.attention != d.attention {
                e.info.status_at_ms = Some(crate::workflow_board::ms(std::time::SystemTime::now()));
            }
            e.info.status = d.status;
            e.info.attention = d.attention;
            e.info.seen = d.seen;
            if prev != d.status && e.info.status_source != source {
                e.info.status_source = source;
                changed = true;
            }
            if let (Some(h), Some(c)) = (d.hooks_active, e.info.claude.as_mut())
                && c.hooks_active != h
            {
                c.hooks_active = h;
                changed = true;
            }
            if let (Some(p), Some(c)) = (preview.clone(), e.info.claude.as_mut())
                && c.preview.as_ref() != Some(&p)
            {
                c.preview = Some(p);
                changed = true;
            }
            (prev, e.info.clone(), changed, was_parkable, e.timers.clone())
        };
        let (prev, info, changed, was_parkable, timers) = out;
        self.auto_park_status(&info, was_parkable, &timers);
        if changed {
            self.emit(UiEvent::SessionUpdated { session: Box::new(info.clone()) });
        }
        if prev != info.status {
            let src = match source {
                StatusSource::Hook => "hook",
                StatusSource::Heuristic => "heuristic",
                StatusSource::None => "none",
            };
            self.publish_ev(
                BusEvent::new(
                    bus::SESSION_STATUS_CHANGED,
                    serde_json::json!({ "status": info.status, "previous": prev, "source": src, "preview": preview }),
                )
                .with_project(info.project_id.clone())
                .with_session(info.id.clone()),
            );
        }
        if let Some(kind) = d.notify {
            self.maybe_notify(kind, &info, preview.as_deref());
        }
        self.refresh_attention();
    }

    /// Apply the notification rules for a session event.
    pub(crate) fn maybe_notify(&self, kind: NotifyKind, info: &SessionInfo, body: Option<&str>) {
        // kelta-work sends "KEY ready to review" / "Claude replied" for hook-driven work item Claude.
        if kind == NotifyKind::ClaudeDone
            && info.work_item_id.is_some()
            && info.status_source == StatusSource::Hook
        {
            return;
        }
        let settings = self.cfg.effective(Some(&info.project_id));
        let visible = self.is_visible(&info.id);
        let window = self.bridge.window_state();
        if !crate::notifier::should_notify(
            kind,
            &settings.notifications,
            window,
            visible,
            crate::notifier::local_minute_of_day(),
        ) {
            return;
        }
        let project = self.project_info(&info.project_id).map(|p| p.name).unwrap_or_default();
        let tr = |en| kelta_proto::i18n::tr(settings.app.language, en).replace("{}", &info.name);
        let (title, urgency) = match kind {
            NotifyKind::ClaudeNeedsInput => (tr("Needs you: {}"), Urgency::Critical),
            NotifyKind::ClaudeDone => (tr("Your turn: {}"), Urgency::Normal),
            NotifyKind::BellBackground => (tr("Bell in {}"), Urgency::Low),
            _ => (info.name.clone(), Urgency::Normal),
        };
        let body = body.map(str::to_owned).or_else(|| (!project.is_empty()).then(|| project.clone()));
        self.deliver(Notification {
            title,
            body,
            urgency,
            project_id: Some(info.project_id.clone()),
            session_id: Some(info.id.clone()),
            run_id: None,
        });
    }

    /// Desktop notification, falling back to an in-app toast when the daemon is missing.
    pub(crate) fn deliver(&self, n: Notification) {
        if let Err(e) = self.bridge.notify(n.clone()) {
            tracing::debug!(error = %e, "notification failed; toast instead");
            let text = match &n.body {
                Some(b) => format!("{} — {b}", n.title),
                None => n.title.clone(),
            };
            let mut toast = Toast::info(text);
            // secondary, not action: an action would take toast.run_last (#482)
            toast.secondary = Some(ToastAction {
                label: "Notification settings".into(),
                command: "settings.open".into(),
                args: Some(serde_json::json!({ "section": "notifications" })),
            });
            self.emit(UiEvent::Toast { toast });
        }
    }

    /// `CoreApi::notify` (plugins, MCP `notify`): enabled + quiet hours.
    pub(crate) fn notify_rules(&self, n: Notification) -> Result<(), KeltaError> {
        let settings = self.cfg.effective(n.project_id.as_ref());
        let ns = &settings.notifications;
        if !ns.enabled
            || crate::notifier::in_quiet_hours(&ns.quiet_hours, crate::notifier::local_minute_of_day())
        {
            return Ok(());
        }
        // About a session Louis is looking at right now: nothing to tell.
        let w = self.bridge.window_state();
        if ns.only_when_unfocused
            && w.exists
            && w.visible
            && w.focused
            && n.session_id.as_ref().is_some_and(|s| self.is_visible(s))
        {
            return Ok(());
        }
        self.deliver(n);
        Ok(())
    }

    /// `session_apply_hook`.
    pub(crate) fn apply_hook(&self, id: &SessionId, change: StatusChange) -> Result<(), KeltaError> {
        if let Some(u) = &change.session_uuid {
            self.learn_claude_uuid(id, u);
        }
        let visible = self.is_visible(id);
        let (state, timers) = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            if let (Some(f), Some(c)) = (&change.file_edited, e.info.claude.as_mut())
                && !c.files_touched.contains(f)
            {
                c.files_touched.push(f.clone());
                if c.files_touched.len() > 100 {
                    c.files_touched.remove(0);
                }
            }
            e.heuristic = false;
            (e.state(visible), e.timers.clone())
        };
        let d = status::apply_hook(&state, &change);
        if d.hooks_active == Some(true) {
            timers.hooks.cancel();
            timers.quiet.cancel();
        }
        // A background task can start a new turn after a stop: a new prompt or a permission ask ends Stopped.
        if d.status == SessionStatus::NeedsInput
            || change.raw_event == kelta_proto::hooks::names::USER_PROMPT_SUBMIT
        {
            self.clear_stopped(id);
        }
        self.apply_decision(id, d, StatusSource::Hook, change.preview.clone());
        Ok(())
    }

    /// Claude's task list from a hook (#406): published with the session and persisted.
    pub(crate) fn apply_tasks(&self, id: &SessionId, p: &kelta_proto::hooks::HookPayload) {
        if matches!(p.tool_name.as_deref(), Some("TodoWrite" | "TaskCreate" | "TaskUpdate")) {
            tracing::debug!(session = %id, input = ?p.tool_input, response = ?p.extra.get("tool_response"), "claude task hook");
        }
        let info = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            let Some(c) = e.info.claude.as_mut() else { return };
            if !status::apply_tasks(&mut c.tasks, p) {
                return;
            }
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
        self.persist_session(id);
    }

    pub(crate) fn apply_tests(&self, id: &SessionId, p: &kelta_proto::hooks::HookPayload) {
        let info = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            let Some(c) = e.info.claude.as_mut() else { return };
            let now_ms = crate::workflow_board::ms(std::time::SystemTime::now());
            let tests = status::apply_tests(&mut c.tests, p, now_ms);
            if !(status::apply_first_prompt(&mut c.first_prompt, p) | tests) {
                return;
            }
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
    }

    pub(crate) fn apply_claude_activity(&self, id: &SessionId, p: &kelta_proto::hooks::HookPayload) {
        let (wait, info, timers) = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            let Some(c) = e.info.claude.as_mut() else { return };
            let Some(wait) = status::claude_activity(&mut c.activity, &mut e.activity_at, p, Instant::now())
            else {
                return;
            };
            (wait, e.info.clone(), e.timers.clone())
        };
        if wait.is_zero() {
            self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
            return;
        }
        let weak = self.me.clone();
        let sid = id.clone();
        timers.activity.arm(&self.rt, wait, async move {
            let Some(core) = weak.upgrade() else { return };
            let info = core.sessions.lock().get(&sid).map(|e| e.info.clone());
            if let Some(info) = info {
                core.emit(UiEvent::SessionUpdated { session: Box::new(info) });
            }
        });
    }

    /// Keep the last statusline snapshot; the growth of its cost since the previous one is unsaved spend.
    pub(crate) fn set_usage(&self, id: &SessionId, mut usage: ClaudeUsage) -> Result<(), KeltaError> {
        let info = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            let Some(c) = e.info.claude.as_mut() else { return Ok(()) };
            // The first snapshot of a process is its baseline (a resumed Claude restores its old cost).
            usage.unsaved_usd =
                c.usage.as_ref().map_or(0.0, |p| p.unsaved_usd + cost_growth(p.cost_usd, usage.cost_usd));
            if c.usage.as_ref() == Some(&usage) {
                return Ok(());
            }
            c.usage = Some(usage);
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
        Ok(())
    }

    /// Typed input after a stop means the session goes on: drops the `stopped` flag.
    fn clear_stopped(&self, id: &SessionId) {
        let info = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id).filter(|e| e.info.stopped) else { return };
            e.info.stopped = false;
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
    }

    /// Any typed input answers an `ask` question, a button or the terminal alike.
    fn clear_question(&self, id: &SessionId) {
        let info = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            if e.info.claude.as_mut().and_then(|c| c.question.take()).is_none() {
                return;
            }
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
    }

    /// MCP `ask` (#356): keep the question until the next input (`write_session`) and ask for attention.
    pub(crate) fn ask(&self, id: &SessionId, q: ClaudeQuestion) -> Result<(), KeltaError> {
        let visible = self.is_visible(id);
        let preview = status::truncate_preview(&q.question);
        let (state, source) = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id).ok_or_else(|| KeltaError::not_found(format!("session {id}")))?;
            let c = e.info.claude.as_mut().ok_or_else(|| KeltaError::invalid("not a Claude session"))?;
            c.question = Some(Box::new(q));
            (e.state(visible), e.info.status_source)
        };
        // The preview carries the question (notification body, row detail) and emits the change.
        self.apply_decision(id, status::asked(&state), source, Some(preview));
        Ok(())
    }

    /// Move a session's unsaved Claude spend to its work item (`cost_usd`): SessionEnd and quit.
    pub(crate) async fn flush_cost(&self, id: &SessionId) -> Result<(), KeltaError> {
        let taken = self.sessions.lock().get_mut(id).and_then(|e| {
            let item = e.info.work_item_id.clone()?;
            let usd = std::mem::take(&mut e.info.claude.as_mut()?.usage.as_mut()?.unsaved_usd);
            Some((item, usd, e.info.clone()))
        });
        let Some((item, usd, info)) = taken.filter(|t| t.1 > 0.0) else { return Ok(()) };
        if let Err(e) = self.work.add_cost(&item, usd).await {
            // Keep the spend for the next flush.
            if let Some(u) =
                self.sessions.lock().get_mut(id).and_then(|e| e.info.claude.as_mut()?.usage.as_mut())
            {
                u.unsaved_usd += usd;
            }
            return Err(e);
        }
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
        Ok(())
    }

    /// Update the Claude uuid learned from a hook payload (resume policy follows it).
    pub(crate) fn learn_claude_uuid(&self, id: &SessionId, uuid: &str) {
        let changed = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            let Some(c) = e.info.claude.as_mut() else { return };
            if c.session_uuid == uuid {
                false
            } else {
                c.session_uuid = uuid.to_owned();
                match &mut e.restore {
                    RestorePolicy::ClaudeResume { uuid: u, .. } => *u = uuid.to_owned(),
                    RestorePolicy::Relaunch => {
                        e.restore = RestorePolicy::ClaudeResume { uuid: uuid.to_owned(), profile: None }
                    }
                    _ => {}
                }
                true
            }
        };
        if changed {
            self.persist_session(id);
        }
    }

    fn arm_hooks_timer(&self, id: &SessionId) {
        let Some(timers) = self.sessions.lock().get(id).map(|e| e.timers.clone()) else { return };
        let weak = self.me.clone();
        let sid = id.clone();
        timers.hooks.arm(&self.rt, HOOKS_GRACE, async move {
            if let Some(core) = weak.upgrade() {
                core.hooks_timeout(&sid);
            }
        });
    }

    /// No SessionStart within the grace: hooks inactive → heuristic status.
    pub(crate) fn hooks_timeout(&self, id: &SessionId) {
        let info = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            if e.hooks_active() || e.info.lifecycle != Lifecycle::Live {
                return;
            }
            e.heuristic = true;
            e.info.status_source = StatusSource::Heuristic;
            if let Some(c) = e.info.claude.as_mut() {
                c.hooks_active = false;
            }
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
    }

    fn heuristic(&self, id: &SessionId, ev: Heuristic) {
        let visible = self.is_visible(id);
        let Some((state, timers)) =
            self.sessions.lock().get(id).map(|e| (e.state(visible), e.timers.clone()))
        else {
            return;
        };
        let d = status::apply_heuristic(&state, ev);
        if ev == Heuristic::Output {
            let weak = self.me.clone();
            let sid = id.clone();
            timers.quiet.arm(&self.rt, QUIET_AFTER_OUTPUT, async move {
                if let Some(core) = weak.upgrade() {
                    core.heuristic(&sid, Heuristic::Quiet);
                }
            });
        }
        self.apply_decision(id, d, StatusSource::Heuristic, None);
    }

    // =========================================================================================
    // Terminal events
    // =========================================================================================

    pub(crate) fn on_terminal_event(&self, id: &SessionId, ev: TerminalEvent) {
        let Some((project, kind, heuristic, hooked)) = self
            .sessions
            .lock()
            .get(id)
            .map(|e| (e.info.project_id.clone(), e.info.kind.clone(), e.heuristic, e.hooks_active()))
        else {
            return;
        };
        let is_claude = matches!(kind, SessionKind::Claude);
        match ev {
            TerminalEvent::Title(t) => {
                if let Some(info) = self.update_title(id, &t) {
                    self.publish_ev(
                        BusEvent::new(bus::SESSION_TITLE_CHANGED, serde_json::json!({ "title": t }))
                            .with_project(info.project_id)
                            .with_session(id.clone()),
                    );
                }
            }
            TerminalEvent::Cwd(p) => {
                let info = {
                    let mut s = self.sessions.lock();
                    let Some(e) = s.get_mut(id) else { return };
                    if e.info.cwd == p {
                        return;
                    }
                    e.info.cwd = p.clone();
                    e.info.clone()
                };
                let sid = id.clone();
                self.store.exec("session_cwd", move |c| q::session_set_cwd(c, &sid, &p));
                self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
            }
            TerminalEvent::Bell => {
                self.publish_ev(
                    BusEvent::new(bus::SESSION_BELL, serde_json::json!({}))
                        .with_project(project.clone())
                        .with_session(id.clone()),
                );
                if is_claude && heuristic {
                    self.heuristic(id, Heuristic::Alert);
                } else if self.cfg.effective(Some(&project)).terminal.bell == BellMode::Attention {
                    let visible = self.is_visible(id);
                    let Some(state) = self.sessions.lock().get(id).map(|e| e.state(visible)) else { return };
                    let source =
                        self.sessions.lock().get(id).map(|e| e.info.status_source).unwrap_or_default();
                    self.apply_decision(id, status::apply_bell(&state), source, None);
                }
            }
            TerminalEvent::Notify { title, body } => {
                if is_claude && heuristic {
                    self.heuristic(id, Heuristic::Alert);
                    return;
                }
                self.program_notify(id, title, body);
            }
            TerminalEvent::CommandStarted => {
                if let Some(e) = self.sessions.lock().get_mut(id) {
                    e.command_started = Some(Instant::now());
                }
            }
            TerminalEvent::CommandFinished { code } => {
                // Own statement: the sessions lock must be released before program_notify locks it.
                let started = self.sessions.lock().get_mut(id).and_then(|e| e.command_started.take());
                if started.is_some_and(|t| long_command(t, Instant::now())) {
                    let body = match code {
                        Some(c) if c != 0 => format!("Command failed (exit {c})"),
                        _ => "Command finished".to_owned(),
                    };
                    self.program_notify(id, None, body);
                }
            }
            TerminalEvent::ClipboardStore { kind: ck, text } => {
                if self.cfg.effective(Some(&project)).terminal.osc52 != Osc52::Off {
                    let clip = self.clip.clone();
                    self.rt.spawn(async move {
                        if let Err(e) = clip.write(ck, &text) {
                            tracing::debug!(error = %e, "osc52 store failed");
                        }
                    });
                }
            }
            TerminalEvent::ClipboardLoad { kind: ck } => {
                if self.cfg.effective(Some(&project)).terminal.osc52 == Osc52::ReadWrite {
                    let me = self.me.clone();
                    let sid = id.clone();
                    self.rt.spawn(async move {
                        let Some(core) = me.upgrade() else { return };
                        // A GTK read waits on the main thread (up to 2 s): `clipboard_read` keeps it off the async workers.
                        let text = core.clipboard_read(ck).await.unwrap_or_default();
                        if let Err(e) = core.terminal.write(&sid, &osc52_reply(ck, &text)) {
                            tracing::debug!(error = %e, "osc52 reply failed");
                        }
                    });
                }
            }
            TerminalEvent::Activity => {
                if is_claude && heuristic && !hooked {
                    self.heuristic(id, Heuristic::Output);
                } else {
                    let visible = self.is_visible(id);
                    let Some((state, source)) =
                        self.sessions.lock().get(id).map(|e| (e.state(visible), e.info.status_source))
                    else {
                        return;
                    };
                    self.apply_decision(id, status::apply_activity(&state, is_claude), source, None);
                }
            }
            TerminalEvent::Output => {
                let info = {
                    let mut s = self.sessions.lock();
                    let Some(e) = s.get_mut(id) else { return };
                    e.info.last_output_ms = Some(crate::workflow_board::ms(std::time::SystemTime::now()));
                    e.info.clone()
                };
                self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
            }
            TerminalEvent::Exited { code, signal } => self.on_exited(id, code, signal),
            TerminalEvent::AckTimeout { generation } => self.on_ack_timeout(id, generation),
            TerminalEvent::MemoryCapReached { cap_mb } => self.emit(UiEvent::Toast {
                toast: Toast {
                    action: Some(ToastAction {
                        label: "Open setting".into(),
                        command: "settings.open".into(),
                        args: Some(serde_json::json!({ "key": "terminal.memory_cap_mb" })),
                    }),
                    ..Toast::warn(format!(
                        "Terminal scrollback reached the {cap_mb} MB cap (terminal.memory_cap_mb): \
                         the least recently viewed sessions keep their last {} lines.",
                        kelta_term::SHRINK_FLOOR
                    ))
                },
            }),
        }
    }

    /// OSC 9/777 or a long shell command: attention like a bell, and a notification unless the pane
    /// is visible (`should_notify`) or one went out less than PROGRAM_NOTIFY_INTERVAL ago.
    fn program_notify(&self, id: &SessionId, title: Option<String>, body: String) {
        let visible = self.is_visible(id);
        let Some((state, source, info)) =
            self.sessions.lock().get(id).map(|e| (e.state(visible), e.info.status_source, e.info.clone()))
        else {
            return;
        };
        let mut d = status::apply_bell(&state);
        d.notify = None;
        self.apply_decision(id, d, source, None);
        let settings = self.cfg.effective(Some(&info.project_id));
        // A log full of OSC 9 must not flood Notification Center: status above still updates.
        let recent = self
            .sessions
            .lock()
            .get(id)
            .and_then(|e| e.last_program_notify)
            .is_some_and(|t| t.elapsed() < PROGRAM_NOTIFY_INTERVAL);
        if !recent
            && crate::notifier::should_notify(
                NotifyKind::Program,
                &settings.notifications,
                self.bridge.window_state(),
                visible,
                crate::notifier::local_minute_of_day(),
            )
        {
            if let Some(e) = self.sessions.lock().get_mut(id) {
                e.last_program_notify = Some(Instant::now());
            }
            self.deliver(Notification {
                title: title.unwrap_or_else(|| info.name.clone()),
                body: Some(body),
                urgency: Urgency::Normal,
                project_id: Some(info.project_id.clone()),
                session_id: Some(id.clone()),
                run_id: None,
            });
        }
    }

    /// The updated session, or None when it is gone or the title did not change.
    fn update_title(&self, id: &SessionId, t: &str) -> Option<SessionInfo> {
        let info = {
            let mut s = self.sessions.lock();
            let e = s.get_mut(id)?;
            let title = (!t.is_empty()).then(|| t.to_owned());
            if e.info.title == title {
                return None;
            }
            e.info.title = title;
            e.info.clone()
        };
        self.emit(UiEvent::SessionUpdated { session: Box::new(info.clone()) });
        Some(info)
    }

    fn on_ack_timeout(&self, id: &SessionId, generation: u32) {
        let w = self.bridge.window_state();
        if !(w.exists && w.visible) {
            return;
        }
        let me = self.me.clone();
        let id = id.clone();
        self.rt.spawn(async move {
            if let Some(core) = me.upgrade() {
                core.handle_ack_timeout(&id, generation).await;
            }
        });
    }

    async fn handle_ack_timeout(&self, id: &SessionId, generation: u32) {
        let owner = self.view_owners.lock().get(id).cloned();
        if self.page_alive(owner.as_deref()).await {
            self.terminal.detach(id, generation);
            self.emit(UiEvent::SessionViewDropped { id: id.clone() });
            tracing::warn!(session = %id, "ack timeout: the page answers, its view was dropped");
            return;
        }
        let reload = {
            let mut last = self.last_reload.lock();
            let due = last.is_none_or(|t| t.elapsed() >= RELOAD_INTERVAL);
            if due {
                *last = Some(tokio::time::Instant::now());
            }
            due
        };
        if !reload {
            tracing::warn!(session = %id, "ack timeout: the page does not answer, not reloaded again so soon");
            return;
        }
        tracing::warn!(session = %id, "ack timeout: the page does not answer, reloaded");
        let screens = self.plugins.open_screens();
        self.bridge.reload_webview(true, owner.as_deref());
        if screens > 0 {
            self.emit(UiEvent::Toast {
                toast: Toast::warn("A plugin screen stopped responding and was closed"),
            });
        }
    }

    async fn page_alive(&self, window: Option<&str>) -> bool {
        let nonce = self.ping_nonce.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let (tx, rx) = tokio::sync::oneshot::channel();
        self.pings.lock().insert(nonce, Ping { window: window.map(str::to_owned), tx });
        self.emit(UiEvent::Ping { nonce });
        let answered = matches!(tokio::time::timeout(PING_DEADLINE, rx).await, Ok(Ok(())));
        self.pings.lock().remove(&nonce);
        answered
    }

    /// `ui_pong`: the page of `window` answers the probe `nonce`.
    pub fn ui_pong(&self, nonce: u64, window: &str) {
        let mut pings = self.pings.lock();
        if pings.get(&nonce).is_some_and(|p| p.window.as_deref().is_none_or(|w| w == window))
            && let Some(p) = pings.remove(&nonce)
        {
            let _ = p.tx.send(());
        }
    }

    /// `window` attached the terminal view of `id`.
    pub fn note_view_owner(&self, id: &SessionId, window: &str) {
        self.view_owners.lock().insert(id.clone(), window.to_owned());
    }

    /// The page of `window` is loading again: its views are dead, a reload starts clean.
    pub fn detach_views_of(&self, window: &str) {
        let ids: Vec<SessionId> = {
            let mut owners = self.view_owners.lock();
            let ids = owners.iter().filter(|(_, w)| w.as_str() == window).map(|(id, _)| id.clone()).collect();
            owners.retain(|_, w| w != window);
            ids
        };
        for id in &ids {
            self.terminal.detach(id, kelta_proto::api::ANY_VIEW);
        }
    }

    fn on_exited(&self, id: &SessionId, code: Option<i32>, signal: Option<i32>) {
        let quitting = self.quitting.load(std::sync::atomic::Ordering::SeqCst);
        enum Next {
            Nothing,
            Remove,
            Keep,
            Continue(u16, u16),
        }
        let (next, info, http_ref, cost) = {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(id) else { return };
            e.timers.cancel();
            e.info.lifecycle = Lifecycle::Exited;
            e.info.status = SessionStatus::Exited;
            e.info.status_at_ms = Some(crate::workflow_board::ms(std::time::SystemTime::now()));
            e.info.exit_code = code.or(signal.map(|_| -1));
            if e.info.attention == Attention::NeedsInput {
                e.info.attention = Attention::None;
            }
            let http_ref = std::mem::take(&mut e.http_ref);
            // Save spend no SessionEnd flushed (crash, SIGKILL) before Remove/restart drops the entry.
            let cost = e.info.work_item_id.clone().zip(
                e.info
                    .claude
                    .as_mut()
                    .and_then(|c| c.usage.as_mut())
                    .map(|u| std::mem::take(&mut u.unsaved_usd)),
            );
            let next = if quitting {
                Next::Nothing
            } else if e.restarting {
                e.restarting = false;
                Next::Nothing
            } else if e.parking {
                // Parked (#142): Dormant as after a restart, the next attach resumes it.
                e.parking = false;
                e.info.lifecycle = Lifecycle::Dormant;
                e.info.status = SessionStatus::Unknown;
                e.info.attention = Attention::None;
                e.info.seen = true;
                e.info.exit_code = None;
                Next::Keep
            } else if e.resume_attempt
                && !e.kill_requested
                && code != Some(0)
                && e.spawned_at.is_some_and(|t| t.elapsed() < RESUME_FAIL_WINDOW)
            {
                e.resume_attempt = false;
                e.info.lifecycle = Lifecycle::Dormant;
                Next::Continue(e.info.cols, e.info.rows)
            } else if e.kill_requested
                || e.spec.close_on_exit == CloseOnExit::Always
                || (e.spec.close_on_exit == CloseOnExit::OnSuccess && code == Some(0))
            {
                Next::Remove
            } else {
                Next::Keep
            };
            (next, e.info.clone(), http_ref, cost)
        };
        if let Some((item, usd)) = cost.filter(|c| c.1 > 0.0) {
            let work = self.work.clone();
            self.rt.spawn(async move {
                if let Err(e) = work.add_cost(&item, usd).await {
                    tracing::warn!(error = %e, "claude cost not saved");
                }
            });
        }
        self.exits.notify_waiters();
        self.release_http_ref(http_ref);
        if quitting {
            return;
        }
        self.server.unregister_session(id);
        self.publish_ev(
            BusEvent::new(bus::SESSION_EXITED, serde_json::json!({ "code": code, "signal": signal }))
                .with_project(info.project_id.clone())
                .with_session(id.clone()),
        );
        match next {
            Next::Nothing => {}
            Next::Remove => self.remove_session(id),
            Next::Keep => {
                self.persist_session(id);
                self.emit(UiEvent::SessionUpdated { session: Box::new(info) });
            }
            Next::Continue(cols, rows) => {
                tracing::info!(session = %id, "claude --resume refused; retrying (--continue, or a fresh Claude for a work item)");
                let weak = self.me.clone();
                let sid = id.clone();
                self.rt.spawn(async move {
                    if let Some(core) = weak.upgrade()
                        && !core.work.refused_resume_kept(&sid, code).await
                        && let Err(e) = core.restore_session(&sid, cols, rows, true).await
                    {
                        tracing::warn!(error = %e, "claude --continue fallback failed");
                    }
                });
            }
        }
        self.refresh_attention();
    }

    // =========================================================================================
    // Quit
    // =========================================================================================

    /// The next run adopts keltad's sessions: the host is keltad and the (restart-only)
    /// `terminal.session_host` still says so, else kept sessions would run twice.
    fn quit_persistent(&self) -> bool {
        self.terminal.persistent() && self.cfg.effective(None).terminal.session_host == SessionHost::Daemon
    }

    fn quit_at(&self, step: &str) {
        let i = QUIT_STEPS.iter().position(|s| *s == step);
        debug_assert!(i.is_some(), "unknown quit step {step}");
        self.quit_step.store(i.unwrap_or(0), std::sync::atomic::Ordering::Relaxed);
    }

    /// A keltad call of the quit, off the async workers (#550). One not answered within
    /// QUIT_CALL_TIMEOUT means keltad is hung: it and every later one are skipped (`None`), so the
    /// quit never waits on keltad longer than that.
    async fn quit_call<R, F>(&self, gave_up: &mut Option<&'static str>, step: &'static str, f: F) -> Option<R>
    where
        R: Send + 'static,
        F: FnOnce(&dyn TerminalHost) -> R + Send + 'static,
    {
        if gave_up.is_some() {
            return None;
        }
        self.quit_at(step);
        let t = self.terminal.clone();
        // one-shot: bounds one keltad call of the quit (#550).
        match tokio::time::timeout(QUIT_CALL_TIMEOUT, self.rt.blocking(move || f(&*t))).await {
            Ok(r) => Some(r),
            Err(_) => {
                *gave_up = Some(step);
                None
            }
        }
    }

    pub(crate) async fn quit_flow(&self) -> Result<(), KeltaError> {
        if self.quitting.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return Ok(());
        }
        self.quit_at("flush_cost");
        let ids: Vec<SessionId> = self.sessions.lock().keys().cloned().collect();
        for id in ids {
            if let Err(e) = self.flush_cost(&id).await {
                tracing::warn!(error = %e, session = %id, "claude cost not saved");
            }
        }
        self.quit_at("quit_hook");
        if let Err(e) = self.work.quit_hook().await {
            tracing::warn!(error = %e, "work quit hook failed");
        }
        // keltad: kept sessions stay running and are adopted on the next start. Stopping them
        // quits as without keltad: killed, restored per restore_mode.
        let stop = self.quit_stop.load(std::sync::atomic::Ordering::SeqCst);
        let persistent = self.quit_persistent() && !stop;
        let restoring = self.cfg.effective(None).app.restore_mode != RestoreMode::None;
        let live: Vec<(SessionId, bool)> = self
            .sessions
            .lock()
            .values()
            .filter(|e| e.info.lifecycle != Lifecycle::Dormant)
            .map(|e| {
                let keep = e.info.lifecycle == Lifecycle::Live && e.restore != RestorePolicy::None;
                (e.info.id.clone(), keep && (restoring || !persistent))
            })
            .collect();
        let mut gave_up = None;
        let mut to_kill = Vec::new();
        for (id, keep) in &live {
            if *keep {
                let sid = id.clone();
                let tail = self
                    .quit_call(&mut gave_up, "text_tail", move |t| t.text_tail(&sid, TEXT_TAIL_LINES).ok())
                    .await
                    .flatten();
                let row = {
                    let mut s = self.sessions.lock();
                    s.get_mut(id).map(|e| {
                        if tail.is_some() {
                            e.text_tail = tail;
                        }
                        e.row("dormant")
                    })
                };
                if let Some(Ok(r)) = row {
                    self.store.exec("session_dormant", move |c| q::session_put(c, &r));
                }
            } else {
                self.forget_row(id);
            }
            let is_live = self.sessions.lock().get(id).is_some_and(|e| e.info.lifecycle == Lifecycle::Live);
            if is_live && !(persistent && *keep) {
                to_kill.push(id.clone());
            }
        }
        for id in &to_kill {
            let sid = id.clone();
            let _ = self.quit_call(&mut gave_up, "kill", move |t| t.kill(&sid, KillSignal::Hup)).await;
        }
        // No grace when the kills never went out.
        self.quit_at("wait_exit");
        if gave_up.is_none() && !self.wait_exit(&to_kill).await {
            for id in &to_kill {
                let live = self.sessions.lock().get(id).is_some_and(|e| e.info.lifecycle == Lifecycle::Live);
                if live {
                    let sid = id.clone();
                    let _ =
                        self.quit_call(&mut gave_up, "kill", move |t| t.kill(&sid, KillSignal::Kill)).await;
                }
            }
        }
        if persistent {
            // close what keltad would otherwise hold for nobody (exited and killed sessions)
            let kept: HashSet<&SessionId> = live.iter().filter(|(_, k)| *k).map(|(id, _)| id).collect();
            let stats = self.quit_call(&mut gave_up, "stats", |t| t.stats()).await.unwrap_or_default();
            for s in stats.sessions {
                if !kept.contains(&s.id) {
                    let _ =
                        self.quit_call(&mut gave_up, "kill", move |t| t.kill(&s.id, KillSignal::Kill)).await;
                }
            }
        }
        // Sessions that do not survive the quit lose their history log; deleted after the kills
        // because their readers wrote the screen at exit.
        // shortcut: a reader still exiting after the SIGKILL fallback can leave an orphan log (the
        // global cap removes it eventually); sweep logs without a session row at startup if they pile up.
        for (id, keep) in &live {
            if !keep {
                let sid = id.clone();
                self.quit_call(&mut gave_up, "history_delete", move |t| t.history_delete(&sid)).await;
            }
        }
        if let Some(step) = gave_up {
            tracing::warn!(
                step,
                keltad = if stop { "shutdown, then killed unless it exits" } else { "left running" },
                "quit: keltad did not answer; skipped its remaining calls"
            );
        }
        if stop {
            self.quit_at("terminal_shutdown");
            self.terminal.shutdown();
        }
        self.quit_at("ide_close_all");
        // shortcut: sessions kept by keltad lose their IDE bridge at quit; re-open it on adoption if missed.
        self.server.ide_close_all();
        self.quit_at("store_flush");
        self.store.flush().await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn osc52_reply_is_base64() {
        assert_eq!(osc52_reply(ClipboardKind::Clipboard, "hi"), b"\x1b]52;c;aGk=\x07".to_vec());
    }

    #[test]
    fn long_command_threshold() {
        let t = Instant::now();
        assert!(!long_command(t, t + Duration::from_secs(9)));
        assert!(long_command(t, t + LONG_COMMAND));
        assert!(!long_command(t + Duration::from_secs(1), t));
    }
}
