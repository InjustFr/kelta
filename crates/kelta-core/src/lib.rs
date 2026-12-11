//! # kelta-core (L3)
//!
//! Composition root and `CoreApi` implementation: ProjectRegistry, SessionRegistry, layouts, Store
//! (SQLite + migrations, `WorkStore`/`GrantStore`/`TrustStore`), EventBus, attention, Scheduler,
//! ProviderRegistry + aggregation + caches + seen_reviews, notifier, clipboard, ctl dispatch,
//! perf snapshot.
//!
//! Every lane service is constructed with `Weak<dyn CoreApi>` and consumed only through the scaffold
//! signatures. [`Core::start_with`] lets tests inject the `kelta_proto_testing` fakes.

pub mod attention;
pub mod bus;
mod claude_host;
pub mod claude_mcp;
mod claude_runs;
pub mod clipboard;
pub mod ctl;
pub mod detect;
pub mod feeds;
pub mod layout;
pub mod layout_store;
pub mod notifier;
pub mod oauth;
mod outcomes;
pub mod outside;
mod outside_jump;
mod park;
pub mod perf;
mod permission_mode;
pub mod projects;
pub mod providers;
mod refine;
pub mod rt;
mod run_facts;
pub mod scheduler;
pub mod sessions;
mod setup;
pub mod spawn_env;
mod start;
pub mod status;
pub mod store;
mod tags;
pub mod team;
pub mod templates;
mod workflow_board;
mod workflows;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};
use std::time::Duration;

use async_trait::async_trait;
use kelta_config::ConfigService;
use kelta_http::{HttpClient, ProviderFactory};
use kelta_plugins::{PluginHost, Wiring};
use kelta_proto::api::{
    CodeHost, CoreApi, GrantStore, PluginSettingsSource, SecretResolver, SettingsSource, TerminalHost,
    Tracker, TrustStore, UiBridge, WorkStore,
};
use kelta_proto::codehost::{PrDraft, ReviewItem, ReviewKind};
use kelta_proto::ctl::CtlCommand;
use kelta_proto::dirs::{CliArgs, Dirs};
use kelta_proto::error::KeltaError;
use kelta_proto::events::{BUS_CAPACITY, BusEvent, Notification, Toast, ToastAction, UiEvent};
use kelta_proto::ext::{BlockingOutcome, ProxiedRequest, ProxiedResponse, ToolHandle};
use kelta_proto::ids::{AccountId, ProjectId, SessionId, ToolId, WorkItemId};
use kelta_proto::ipc::AppInfo;
use kelta_proto::model::{
    ClaudeQuestion, ClaudeUsage, EditorTarget, OpenPaneRequest, PaneRef, Placement, ProjectDraft,
    ProjectInfo, ProjectPatch, Scope, SessionInfo, ShipOrigin, SpawnRequest, StatusChange, TemplateCtx,
    WorkItem,
};
use kelta_proto::settings::{Layer, ProjectConfig, RuntimeOverrides, SessionHost, Settings, SettingsDiff};
use kelta_proto::term::{LoginEnv, TerminalLimits};
use kelta_proto::tracker::{Assignee, Cursor, Ticket, TicketDetail, TicketItem, TicketPage, TicketRef};
use kelta_secrets::{SECRETS_FILE, Secrets, SecretsOptions};
use kelta_server::Server;
use kelta_term::PtyTerminalHost;
use kelta_term::daemon::DaemonTerminalHost;
/// For the app's `main` (keltad calls it from kelta-term).
pub use kelta_term::limit_malloc_arenas;
use kelta_work::{WorkHost, WorkService};
use parking_lot::Mutex;
use tokio::sync::broadcast;

use crate::clipboard::{ClipboardBackend, SystemClipboard};
use crate::rt::Rt;
use crate::store::Store;

/// Inputs of [`Core::start`].
pub struct CoreConfig {
    pub dirs: Dirs,
    pub cli: CliArgs,
    pub bridge: Arc<dyn UiBridge>,
}

/// Settings + project-file CRUD as core consumes them. Implemented by `ConfigService`; tests
/// provide an in-memory implementation.
pub trait ConfigBackend: SettingsSource {
    fn project_create(&self, draft: &ProjectDraft) -> Result<Arc<ProjectConfig>, KeltaError>;
    fn project_update(&self, id: &ProjectId, patch: &ProjectPatch) -> Result<Arc<ProjectConfig>, KeltaError>;
    fn project_remove(&self, id: &ProjectId) -> Result<(), KeltaError>;
    fn watch(&self, on_change: Box<dyn Fn(SettingsDiff) + Send + Sync>);
}

impl ConfigBackend for ConfigService {
    fn project_create(&self, draft: &ProjectDraft) -> Result<Arc<ProjectConfig>, KeltaError> {
        ConfigService::project_create(self, draft)
    }
    fn project_update(&self, id: &ProjectId, patch: &ProjectPatch) -> Result<Arc<ProjectConfig>, KeltaError> {
        ConfigService::project_update(self, id, patch)
    }
    fn project_remove(&self, id: &ProjectId) -> Result<(), KeltaError> {
        ConfigService::project_remove(self, id)
    }
    fn watch(&self, on_change: Box<dyn Fn(SettingsDiff) + Send + Sync>) {
        ConfigService::watch(self, on_change)
    }
}

/// Injection points of [`Core::start_with`]; `None` = the real implementation.
pub struct CoreDeps {
    pub dirs: Dirs,
    pub cli: CliArgs,
    pub bridge: Arc<dyn UiBridge>,
    pub config: Option<Arc<dyn ConfigBackend>>,
    pub terminal: Option<Arc<dyn TerminalHost>>,
    pub secrets: Option<Arc<dyn SecretResolver>>,
    pub trackers: Option<Arc<dyn ProviderFactory>>,
    pub code_hosts: Option<Arc<dyn ProviderFactory>>,
    pub login_env: Option<LoginEnv>,
    pub clipboard: Option<Arc<dyn ClipboardBackend>>,
    /// Use an in-memory database instead of `<data>/kelta.db`.
    pub in_memory_store: bool,
    /// Install the stable `kelta-ctl` copy at startup (off in tests).
    pub install_ctl: bool,
    /// Bind the ctl socket and run `WorkService::startup` (off in tests).
    pub start_services: bool,
}

impl CoreDeps {
    pub fn new(dirs: Dirs, cli: CliArgs, bridge: Arc<dyn UiBridge>) -> Self {
        Self {
            dirs,
            cli,
            bridge,
            config: None,
            terminal: None,
            secrets: None,
            trackers: None,
            code_hosts: None,
            login_env: None,
            clipboard: None,
            in_memory_store: false,
            install_ctl: true,
            start_services: true,
        }
    }
}

/// The application core. Commands reach services through the accessors.
pub struct Core {
    me: Weak<Core>,
    dirs: Dirs,
    cli: CliArgs,
    bridge: Arc<dyn UiBridge>,
    config: Arc<ConfigService>,
    cfg: Arc<dyn ConfigBackend>,
    secrets: Arc<Secrets>,
    resolver: Arc<dyn SecretResolver>,
    terminal: Arc<dyn TerminalHost>,
    login_env: LoginEnv,
    http: HttpClient,
    trackers: Arc<dyn ProviderFactory>,
    code_hosts: Arc<dyn ProviderFactory>,
    work: Arc<WorkService>,
    server: Arc<Server>,
    plugins: Arc<PluginHost>,
    store: Arc<Store>,
    bus: broadcast::Sender<BusEvent>,
    pub(crate) rt: Rt,
    pub(crate) clip: Arc<dyn ClipboardBackend>,
    pub(crate) projects: Mutex<projects::ProjectsState>,
    pub(crate) layouts: Mutex<std::collections::HashMap<ProjectId, kelta_proto::model::Layout>>,
    pub(crate) sessions: Mutex<std::collections::BTreeMap<SessionId, sessions::SessionEntry>>,
    /// shortcut: sid8s handed out are never freed (8 bytes per spawn), prune on remove if spawns reach 1e5+.
    pub(crate) sid8_taken: Mutex<std::collections::HashSet<String>>,
    pub(crate) attention: Mutex<attention::AttentionState>,
    pub(crate) providers: providers::ProviderRegistry,
    pub(crate) scheduler: scheduler::Scheduler,
    pub(crate) feeds: feeds::Feeds,
    pub(crate) exits: tokio::sync::Notify,
    pub(crate) quitting: AtomicBool,
    /// The quit stops keltad and its sessions instead of leaving them running (#305).
    pub(crate) quit_stop: AtomicBool,
    pub(crate) quit_step: std::sync::atomic::AtomicUsize,
    pub(crate) http_refs: std::sync::atomic::AtomicU32,
    pub(crate) last_reload: Mutex<Option<tokio::time::Instant>>,
    /// Window label of the page that attached each session's terminal view.
    pub(crate) view_owners: Mutex<std::collections::HashMap<SessionId, String>>,
    pub(crate) pings: Mutex<std::collections::HashMap<u64, sessions::Ping>>,
    pub(crate) ping_nonce: std::sync::atomic::AtomicU64,
    pub(crate) claude_ver: Mutex<Option<kelta_proto::ipc::ToolVersion>>,
    /// Device-flow sign-ins between start and finish, by user code.
    pub(crate) oauth: Mutex<std::collections::HashMap<String, oauth::Pending>>,
    /// Device-flow sign-ins being polled, by user code; `oauth_device_cancel` notifies.
    pub(crate) oauth_polling: Mutex<std::collections::HashMap<String, Arc<tokio::sync::Notify>>>,
    /// Running refines (Tickets T10): their MCP sid → the ticket `get_ticket` returns.
    pub(crate) refines: Mutex<std::collections::HashMap<SessionId, TicketRef>>,
    /// Config workflow runs on a PR (#355): `account:repo#number` → the run's session.
    pub(crate) pr_runs: Mutex<std::collections::HashMap<String, SessionId>>,
    /// The registration Kelta serves while the global `/mcp` holds an HTTP server reference (Claude Code
    /// registration, ticket #234); locked for a whole install / remove so concurrent ones take one reference
    /// and one token (#294).
    pub(crate) claude_mcp_ref: tokio::sync::Mutex<Option<claude_mcp::Registration>>,
    /// Held across `adopt_claiming_session`'s check and adoption: lanes sharing one `/mcp/<sid>` claim at once (#494).
    pub(crate) adopt_lock: tokio::sync::Mutex<()>,
    /// Re-checks a registration just written, in case a concurrent Claude Code save dropped it (#322).
    pub(crate) claude_mcp_recheck: rt::OneShot,
    /// The last Claude permission mode a session switched to (#277), persisted in `ui_state`.
    pub(crate) claude_mode: Mutex<Option<kelta_proto::settings::PermissionMode>>,
    /// Claude sessions Kelta did not start, by Claude session id (#345).
    pub(crate) outside: Mutex<std::collections::BTreeMap<String, kelta_proto::model::OutsideSession>>,
    /// Workflow board reads (#564), shared with its blocking scan.
    pub(crate) board: Arc<Mutex<workflow_board::Cache>>,
    /// Startup toasts held until `app_ready`: the bridge drops events while no window listens.
    boot_toast: Mutex<Vec<Toast>>,
    started: AtomicBool,
    start_services: bool,
    install_ctl: bool,
}

/// `terminal.session_host`: keltad (sessions survive quit) or PTYs in this process.
fn terminal_host(dirs: &Dirs, settings: &Settings) -> Arc<dyn TerminalHost> {
    let limits = TerminalLimits::from_settings(&settings.terminal);
    if settings.terminal.session_host == SessionHost::Daemon {
        // Launched from a stable copy: the AppImage mount (or an updated bundle) goes away on quit.
        let daemon = ctl::bundled("keltad")
            .and_then(|src| ctl::install_stable_bin(&src, &dirs.bin, kelta_proto::VERSION))
            .and_then(|exe| {
                DaemonTerminalHost::connect_or_launch(
                    &dirs.keltad_socket(),
                    &exe,
                    &dirs.logs.join("keltad.log"),
                    &dirs.data.join("history"),
                )
            });
        match daemon {
            Ok(d) => {
                d.set_limits(limits);
                return d;
            }
            Err(e) => tracing::warn!(error = %e, "keltad unavailable; sessions run in-process"),
        }
    }
    Arc::new(PtyTerminalHost::with_history_dir(
        limits,
        kelta_term::backend::default_backend(),
        dirs.data.join("history"),
    ))
}

impl Core {
    /// Construct every service (each lane service receives `Weak<dyn CoreApi>`).
    pub fn start(cfg: CoreConfig) -> Result<Arc<Core>, KeltaError> {
        Self::start_with(CoreDeps::new(cfg.dirs, cfg.cli, cfg.bridge))
    }

    /// [`Core::start`] with injectable services (tests).
    pub fn start_with(deps: CoreDeps) -> Result<Arc<Core>, KeltaError> {
        let CoreDeps {
            dirs,
            cli,
            bridge,
            config: cfg_override,
            terminal,
            secrets: resolver,
            trackers,
            code_hosts,
            login_env,
            clipboard,
            in_memory_store,
            install_ctl,
            start_services,
        } = deps;
        let overrides = RuntimeOverrides::from_env_and_cli(std::env::vars(), &cli);
        let config = ConfigService::load(&dirs, overrides)?;
        let cfg: Arc<dyn ConfigBackend> = match cfg_override {
            Some(c) => c,
            None => config.clone(),
        };
        let settings_source: Arc<dyn SettingsSource> = cfg.clone();
        let secrets = Secrets::with_options(
            settings_source.clone(),
            SecretsOptions { file: Some(dirs.data.join(SECRETS_FILE)), ..SecretsOptions::default() },
        );
        let resolver: Arc<dyn SecretResolver> = resolver.unwrap_or_else(|| secrets.clone());
        let settings = settings_source.effective(None);
        let login_env = login_env.unwrap_or_else(|| kelta_term::resolve_login_env(Duration::from_secs(3)));
        let terminal: Arc<dyn TerminalHost> = match terminal {
            Some(t) => t,
            None => terminal_host(&dirs, &settings),
        };
        let mut store_error = None;
        let store = if in_memory_store {
            Store::open_in_memory()?
        } else {
            match Store::open_with_sources(&dirs.db_path(), settings.sources.clone()) {
                Ok(s) => s,
                Err(e) => {
                    tracing::error!(error = %e, "cannot open the state database; using an in-memory store");
                    store_error = Some(e.to_string());
                    Store::open_in_memory()?
                }
            }
        };
        // Repo trust lives in SQLite (D10): load it before anything reads the repo layers.
        futures::executor::block_on(config.set_trust_store(store.clone()));
        let (bus, _) = broadcast::channel(BUS_CAPACITY);
        let http = HttpClient::new(&kelta_http::default_user_agent());
        let trackers: Arc<dyn ProviderFactory> =
            trackers.unwrap_or_else(|| Arc::new(kelta_trackers::TrackerFactory));
        let code_hosts: Arc<dyn ProviderFactory> =
            code_hosts.unwrap_or_else(|| Arc::new(kelta_codehosts::CodeHostFactory));
        let clip: Arc<dyn ClipboardBackend> =
            clipboard.unwrap_or_else(|| Arc::new(SystemClipboard::default()));
        let rt = Rt::new();
        let gauge = rt.timers.clone();

        let core = Arc::new_cyclic(|weak: &Weak<Core>| {
            let api: Weak<dyn CoreApi> = weak.clone();
            let work_store: Arc<dyn WorkStore> = store.clone();
            let grant_store: Arc<dyn GrantStore> = store.clone();
            let refresher: Weak<dyn scheduler::Refresher> = weak.clone();
            let plugins = PluginHost::new(api.clone(), dirs.clone(), grant_store);
            // plugin_tracker / plugin_codehost accounts are served by provider plugins (KPP)
            let kpp = |inner: &Arc<dyn ProviderFactory>| -> Arc<dyn ProviderFactory> {
                Arc::new(kelta_plugins::kpp::KppFactory::new(inner.clone(), Arc::downgrade(&plugins)))
            };
            Core {
                me: weak.clone(),
                work: WorkService::new(api.clone(), work_store, dirs.clone()),
                server: Server::new(api, dirs.clone()),
                providers: providers::ProviderRegistry::new(
                    http.clone(),
                    kpp(&trackers),
                    kpp(&code_hosts),
                    resolver.clone(),
                ),
                plugins,
                scheduler: scheduler::Scheduler::new(refresher, gauge),
                dirs,
                cli,
                bridge,
                config,
                cfg,
                secrets,
                resolver,
                terminal,
                login_env,
                http,
                trackers,
                code_hosts,
                store,
                bus,
                rt,
                clip,
                projects: Mutex::new(projects::ProjectsState::default()),
                layouts: Mutex::new(std::collections::HashMap::new()),
                sessions: Mutex::new(std::collections::BTreeMap::new()),
                sid8_taken: Mutex::default(),
                attention: Mutex::new(attention::AttentionState::default()),
                feeds: feeds::Feeds::default(),
                exits: tokio::sync::Notify::new(),
                quitting: AtomicBool::new(false),
                quit_step: std::sync::atomic::AtomicUsize::new(0),
                quit_stop: AtomicBool::new(false),
                http_refs: std::sync::atomic::AtomicU32::new(0),
                last_reload: Mutex::new(None),
                view_owners: Mutex::default(),
                pings: Mutex::default(),
                ping_nonce: std::sync::atomic::AtomicU64::new(0),
                claude_ver: Mutex::new(None),
                oauth: Mutex::default(),
                oauth_polling: Mutex::default(),
                refines: Mutex::default(),
                pr_runs: Mutex::default(),
                claude_mcp_ref: tokio::sync::Mutex::new(None),
                adopt_lock: tokio::sync::Mutex::new(()),
                claude_mcp_recheck: rt::OneShot::default(),
                claude_mode: Mutex::new(None),
                outside: Mutex::default(),
                board: Arc::default(),
                boot_toast: Mutex::default(),
                started: AtomicBool::new(false),
                start_services,
                install_ctl,
            }
        });
        core.boot()?;
        if let Some(e) = store_error {
            core.boot_toast.lock().push(Toast::error(format!(
                "State database could not be opened ({e}); changes this session will not be saved."
            )));
        }
        Ok(core)
    }

    /// Synchronous startup: state from SQLite (before window creation), config watch, Dormant
    /// sessions; async services are queued until the runtime is reachable.
    fn boot(self: &Arc<Self>) -> Result<(), KeltaError> {
        self.migrate_trackers();
        if let Err(e) = self.config.migrate_project_lines() {
            tracing::warn!(error = %e, "project colours not stored as lines");
        }
        self.load_projects()?;
        self.load_layouts()?;
        self.load_sessions()?;
        self.load_permission_mode()?;
        self.adopt_live_sessions();
        match self.store.call_blocking(|c| crate::store::q::work_unreadable(c)) {
            Ok(0) => {}
            Ok(n) => self.boot_toast.lock().push(Toast::warn(format!(
                "{n} work item{} could not be read",
                if n == 1 { "" } else { "s" }
            ))),
            Err(e) => tracing::warn!(error = %e, "cannot count unreadable work items"),
        }
        let weak = self.me.clone();
        self.cfg.watch(Box::new(move |diff| {
            if let Some(core) = weak.upgrade() {
                core.on_settings_changed(diff);
            }
        }));
        self.work.set_host(Arc::new(CoreWorkHost(self.me.clone())));
        let settings: Arc<dyn SettingsSource> = self.cfg.clone();
        let config = self.config.clone();
        self.plugins.wire(Wiring {
            ui: Some(self.bridge.clone()),
            settings: Some(settings),
            settings_writer: Some(Arc::new(move |id: &kelta_proto::ids::PluginId, key: &str, value| {
                config.layer_set(Layer::Global, None, None, &format!("plugins.{id}.{key}"), value).map(|_| ())
            })),
            secrets: Some(self.resolver.clone()),
        });
        self.sync_plugin_schemas();
        apply_ticket_key_regex(&self.cfg.effective(None));
        // The migration runs once (it empties the project files), so this toast shows once.
        if self.config.tools_migrated() > 0 {
            let mut t = Toast::info("Tools moved to your global settings");
            t.action = Some(ToastAction {
                label: "Review".into(),
                command: "settings.open".into(),
                args: Some(serde_json::json!({ "section": "tools" })),
            });
            self.emit(UiEvent::Toast { toast: t });
        }
        let weak = self.me.clone();
        self.rt.spawn(async move {
            if let Some(core) = weak.upgrade() {
                core.start_async().await;
            }
        });
        Ok(())
    }

    /// `[project.tracker]` → global `[[sources]]` (#238), before the first ticket subscription. It
    /// empties the project files, so the toast shows once (at `app_ready`); a failure keeps them
    /// (read path).
    fn migrate_trackers(&self) {
        let toast = match self.config.migrate_project_trackers() {
            Ok(0) => return,
            Ok(n) => {
                tracing::info!(blocks = n, "project trackers moved to ticket sources");
                let mut t = Toast::info("Ticket sources moved out of your projects");
                t.action = Some(kelta_proto::events::ToastAction {
                    label: "Review".into(),
                    command: "settings.open".into(),
                    args: Some(serde_json::json!({ "section": "sources" })),
                });
                t
            }
            Err(e) => {
                tracing::error!(error = %e, "project trackers not moved to ticket sources");
                Toast::error(format!("Ticket sources not moved out of your projects: {}", e.message))
            }
        };
        self.boot_toast.lock().push(toast);
    }

    /// Async startup (runs once the runtime is reachable).
    async fn start_async(self: Arc<Self>) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        self.plugins.start();
        self.scheduler.run(&self.rt);
        self.resubscribe();
        if self.start_services {
            if let Err(e) = self.server.start_ctl().await {
                tracing::warn!(error = %e, "ctl socket not started");
            }
            if let Err(e) = self.work.startup().await {
                tracing::warn!(error = %e, "work startup hook failed");
            }
            self.unlink_finished_work().await;
            // Merges and closes that happened while Kelta was closed (FLOW §3.6).
            let weak = self.me.clone();
            self.rt.spawn(async move {
                if let Some(core) = weak.upgrade()
                    && let Err(e) = core.check_work_prs().await
                {
                    tracing::warn!(error = %e.message, "work PR check failed");
                }
            });
            let probe =
                ctl::probe_claude(self.login_env.clone(), self.cfg.effective(None).claude.clone()).await;
            *self.claude_ver.lock() = probe;
            let weak = self.me.clone();
            self.rt.spawn(async move {
                if let Some(core) = weak.upgrade() {
                    core.claude_mcp_startup().await;
                    core.claude_hooks_startup().await;
                }
            });
        }
        if self.install_ctl {
            let dirs = self.dirs.clone();
            let r = self.rt.blocking(move || ctl::install_stable_ctl(&dirs)).await;
            if let Err(e) = r {
                tracing::warn!(error = %e, "kelta-ctl stable copy not installed");
            }
        }
        self.publish(BusEvent::new(
            kelta_proto::events::bus::APP_STARTED,
            serde_json::json!({ "version": kelta_proto::VERSION }),
        ));
        self.eager_restore().await;
    }

    // ---- accessors used by commands -------------------------------------------------------------

    pub fn dirs(&self) -> &Dirs {
        &self.dirs
    }
    pub fn cli(&self) -> &CliArgs {
        &self.cli
    }
    pub fn bridge(&self) -> &Arc<dyn UiBridge> {
        &self.bridge
    }
    pub fn config(&self) -> &Arc<ConfigService> {
        &self.config
    }
    pub fn secrets(&self) -> &Arc<Secrets> {
        &self.secrets
    }
    pub fn secret_resolver(&self) -> Arc<dyn SecretResolver> {
        self.resolver.clone()
    }
    pub fn terminal(&self) -> Arc<dyn TerminalHost> {
        self.terminal.clone()
    }
    pub fn http(&self) -> &HttpClient {
        &self.http
    }
    pub fn tracker_factory(&self) -> &Arc<dyn ProviderFactory> {
        &self.trackers
    }
    pub fn code_host_factory(&self) -> &Arc<dyn ProviderFactory> {
        &self.code_hosts
    }
    pub fn work(&self) -> &Arc<WorkService> {
        &self.work
    }
    pub fn server(&self) -> &Arc<Server> {
        &self.server
    }
    pub fn plugins(&self) -> &Arc<PluginHost> {
        &self.plugins
    }
    /// The SQLite store (also `WorkStore`/`GrantStore`/`TrustStore`).
    pub fn store(&self) -> &Arc<Store> {
        &self.store
    }
    /// `TrustStore` view of the store (repo trust, used by settings commands).
    pub fn trust_store(&self) -> Arc<dyn TrustStore> {
        self.store.clone()
    }
    /// The settings source core reads (the `ConfigService` in production).
    pub fn settings_source(&self) -> Arc<dyn SettingsSource> {
        self.cfg.clone()
    }
    pub fn login_env(&self) -> &LoginEnv {
        &self.login_env
    }
    /// Hand the enabled plugins' settings schema fragments to kelta-config (Plugin-defaults
    /// layer). Called at boot and after plugin install / uninstall / enable.
    pub fn sync_plugin_schemas(&self) {
        self.config.set_plugin_schemas(self.plugins.fragments());
    }
    /// Scheduler state (subscriptions, armed deadline, paused accounts).
    pub fn scheduler_snapshot(&self) -> scheduler::SchedulerSnapshot {
        self.scheduler.snapshot()
    }

    /// `app_info`.
    pub fn app_info(&self) -> AppInfo {
        AppInfo {
            version: kelta_proto::VERSION.to_owned(),
            platform: kelta_proto::dirs::Os::current().as_str().to_owned(),
            arch: std::env::consts::ARCH.to_owned(),
            data_dir: self.dirs.data.clone(),
            config_dir: self.dirs.config.clone(),
            runtime_dir: self.dirs.runtime.clone(),
            claude: self.claude_ver.lock().clone(),
            safe_graphics: self.cli.safe_graphics,
            // The desktop shell resolves `auto` against the compositor.
            decorations: self.cfg.effective(None).window.decorations,
        }
    }

    /// `app_ready`: binds the runtime, kicks deferred startup work (the desktop shell clears its
    /// launch crash guard).
    pub async fn app_ready(&self, t_ms: f64) -> Result<(), KeltaError> {
        self.rt.capture();
        tracing::info!(t_ms, "app ready");
        let toasts = std::mem::take(&mut *self.boot_toast.lock());
        for toast in toasts {
            self.emit(UiEvent::Toast { toast });
        }
        self.on_window_changed();
        self.scheduler.kick(None);
        Ok(())
    }

    /// `open_external` (http/https/mailto only).
    pub async fn open_external(&self, url: &str) -> Result<(), KeltaError> {
        self.rt.capture();
        ctl::open_external(url).await
    }

    /// `notify_test`: bypasses the rules, reports the daemon error.
    pub async fn notify_test(&self) -> Result<(), KeltaError> {
        self.rt.capture();
        self.bridge.notify(Notification {
            title: "Kelta".into(),
            body: Some("Test notification".into()),
            urgency: kelta_proto::ext::Urgency::Normal,
            project_id: None,
            session_id: None,
            run_id: None,
        })
    }

    pub(crate) fn emit(&self, ev: UiEvent) {
        self.bridge.emit(ev);
    }

    /// Settings hot reload: terminal limits, providers, subscriptions, projects.
    pub(crate) fn on_settings_changed(&self, diff: SettingsDiff) {
        let settings = self.cfg.effective(None);
        self.terminal.set_limits(TerminalLimits::from_settings(&settings.terminal));
        self.emit(UiEvent::SettingsChanged {
            layers: diff.layers.clone(),
            paths: diff.paths.clone(),
            requires_restart: diff.requires_restart.clone(),
        });
        self.publish(BusEvent::new(
            kelta_proto::events::bus::SETTINGS_CHANGED,
            serde_json::json!({ "paths": diff.paths, "layers": diff.layers }),
        ));
        self.providers.invalidate_changed(&settings.accounts);
        apply_ticket_key_regex(&settings);
        self.scheduler.resume_all();
        self.emit_all_projects();
        self.resubscribe();
    }

    /// Window focus / visibility changed (bus `app.focus_changed` or `app_ready`).
    pub fn on_window_changed(&self) {
        let w = self.bridge.window_state();
        self.scheduler.window_changed(w);
    }

    /// The step the quit has reached, readable from any thread without a lock (the quit watchdog).
    pub fn quit_step(&self) -> &'static str {
        sessions::QUIT_STEPS[self.quit_step.load(std::sync::atomic::Ordering::Relaxed)]
    }

    /// The quit ends keltad and its sessions (the user chose Stop).
    pub fn quit_stops_sessions(&self) -> bool {
        self.quit_stop.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// Ends keltad by its pid, without its protocol or an async runtime. Its pid when it was ended.
    pub fn kill_keltad(&self) -> Option<i32> {
        kelta_term::daemon::kill_keltad(&self.dirs().keltad_socket())
    }

    /// Called by the desktop shell on quit: nvim mksession, persist Dormant sessions, SIGHUP →
    /// 2 s → SIGKILL.
    pub async fn shutdown(&self) -> Result<(), KeltaError> {
        self.rt.capture();
        self.quit_flow().await
    }
}

#[async_trait]
impl CoreApi for Core {
    fn login_path(&self) -> Option<String> {
        self.login_env.path().map(str::to_owned)
    }
    fn claude_config_dir(&self, project: Option<&ProjectId>) -> Option<std::path::PathBuf> {
        // Same layering as `assemble_env`; the per-request env is not stored, so it is not seen here.
        let s = self.cfg.effective(project);
        let env = self.login_env.vars.iter().chain(&s.terminal.env).chain(&s.env);
        spawn_env::claude_config_dir(&env.map(|(k, v)| (k.clone(), v.clone())).collect())
    }
    async fn session_spawn(&self, req: SpawnRequest) -> Result<SessionInfo, KeltaError> {
        self.rt.capture();
        self.spawn_session(req).await
    }
    async fn session_write(&self, id: &SessionId, bytes: &[u8]) -> Result<(), KeltaError> {
        self.write_session(id, bytes)
    }
    async fn session_kill(&self, id: &SessionId, force: bool) -> Result<(), KeltaError> {
        self.rt.capture();
        self.kill_session(id, force)
    }
    fn session_get(&self, id: &SessionId) -> Option<SessionInfo> {
        self.sessions.lock().get(id).map(|e| e.info.clone())
    }
    fn session_list(&self, project: Option<&ProjectId>) -> Vec<SessionInfo> {
        self.list_sessions(project)
    }
    async fn session_apply_hook(&self, id: &SessionId, change: StatusChange) -> Result<(), KeltaError> {
        self.rt.capture();
        let end = change.raw_event == kelta_proto::hooks::names::SESSION_END;
        self.apply_hook(id, change)?;
        if end { self.flush_cost(id).await } else { Ok(()) }
    }
    async fn session_set_usage(&self, id: &SessionId, usage: ClaudeUsage) -> Result<(), KeltaError> {
        self.set_usage(id, usage)
    }
    fn session_ask(
        &self,
        id: &SessionId,
        question: String,
        options: Vec<String>,
        body_md: Option<String>,
    ) -> Result<(), KeltaError> {
        let body_html = body_md.map(|md| kelta_http::markdown::to_html(&md));
        self.ask(id, ClaudeQuestion { question, options, body_html })
    }
    fn session_claude_runs_hook(&self, id: &SessionId, payload: &kelta_proto::hooks::HookPayload) {
        self.remember_permission_mode(id, payload);
        self.claude_runs_hook(id, payload);
        self.apply_tasks(id, payload);
        self.apply_tests(id, payload);
        self.apply_claude_activity(id, payload);
    }
    fn claude_permission_mode(&self) -> Option<kelta_proto::settings::PermissionMode> {
        *self.claude_mode.lock()
    }
    async fn layout_open(&self, project: &ProjectId, req: OpenPaneRequest) -> Result<PaneRef, KeltaError> {
        self.rt.capture();
        self.open_pane(project, req)
    }
    fn project(&self, id: &ProjectId) -> Option<ProjectInfo> {
        self.project_info(id)
    }
    fn settings(&self, project: Option<&ProjectId>) -> Arc<Settings> {
        self.cfg.effective(project)
    }
    fn project_list(&self) -> Vec<ProjectInfo> {
        Core::project_list(self)
    }
    fn project_add(&self, path: &Path) -> Result<(ProjectInfo, ProjectDraft), KeltaError> {
        let draft = self.project_detect(path)?;
        // Claude adds projects mid-setup: keep the user on the setup tab instead of jumping to each one.
        let prev = self.active_project();
        let created = self.project_create(&draft)?;
        self.project_activate(&prev)?;
        let info = self.project_info(&created.id).unwrap_or(created);
        Ok((info, draft))
    }
    fn settings_write(
        &self,
        layer: Layer,
        project: Option<&ProjectId>,
        path: &str,
        value: serde_json::Value,
    ) -> Result<(), KeltaError> {
        self.config.layer_set(layer, project, None, path, value).map(drop)
    }
    async fn account_test(
        &self,
        account: &AccountId,
    ) -> Result<kelta_proto::ipc::AccountTestResult, KeltaError> {
        Ok(self.test_account(account).await)
    }
    async fn tracker_for(&self, account: &AccountId) -> Result<Arc<dyn Tracker>, KeltaError> {
        self.rt.capture();
        self.providers.tracker(account, &self.cfg.effective(None).accounts)
    }
    async fn code_host_for(&self, account: &AccountId) -> Result<Arc<dyn CodeHost>, KeltaError> {
        self.rt.capture();
        self.providers.code_host(account, &self.cfg.effective(None).accounts)
    }
    async fn review_list(&self, scope: Scope, kind: ReviewKind) -> Result<Vec<ReviewItem>, KeltaError> {
        self.rt.capture();
        Ok(self.review_page(scope, kind, false).await?.items)
    }
    async fn ticket_transition(
        &self,
        ticket: &TicketRef,
        transition_id: &str,
        fields: Option<serde_json::Value>,
        session: Option<&SessionId>,
    ) -> Result<Ticket, KeltaError> {
        self.tracker_transition(ticket, transition_id, fields, session).await
    }
    async fn ticket_comment(
        &self,
        ticket: &TicketRef,
        markdown: &str,
        session: Option<&SessionId>,
    ) -> Result<(), KeltaError> {
        self.tracker_comment(ticket, markdown, session).await
    }
    async fn ticket_close(&self, ticket: &TicketRef) -> Result<Ticket, KeltaError> {
        self.tracker_close(ticket).await
    }
    async fn ticket_assign(&self, ticket: &TicketRef, who: Assignee) -> Result<Ticket, KeltaError> {
        self.tracker_assign(ticket, who).await
    }
    async fn ticket_list(
        &self,
        scope: Scope,
        view_id: Option<String>,
        cursor: Option<Cursor>,
        refresh: bool,
    ) -> Result<TicketPage, KeltaError> {
        self.tracker_list(scope, None, view_id, None, cursor, refresh).await
    }
    async fn local_tags(&self) -> Result<kelta_proto::model::LocalTags, KeltaError> {
        self.tags_get().await
    }
    async fn ticket_by_key(
        &self,
        key: &str,
        account: Option<&AccountId>,
    ) -> Result<Option<TicketItem>, KeltaError> {
        Ok(self.tracker_find(key, account).await)
    }
    async fn ticket_get(&self, ticket: &TicketRef) -> Result<TicketDetail, KeltaError> {
        self.tracker_get(ticket).await
    }
    async fn work_for_session(&self, id: &SessionId) -> Option<WorkItem> {
        self.work.for_session(id).await
    }
    async fn ticket_for_session(&self, id: &SessionId) -> Option<TicketRef> {
        // A refine run, a session linked to a ticket (a workflow run, #233), else its work item's.
        let refine = self.refines.lock().get(id).cloned();
        let linked = refine.or_else(|| self.sessions.lock().get(id).and_then(|e| e.ticket.clone()));
        match linked {
            Some(t) => Some(t),
            None => self.work.for_session(id).await.and_then(|w| w.ticket),
        }
    }
    async fn work_get(&self, id: &WorkItemId) -> Option<WorkItem> {
        self.work.get(id).await
    }
    async fn work_list(&self, project: Option<&ProjectId>) -> Result<Vec<WorkItem>, KeltaError> {
        self.work.list(project).await
    }
    async fn work_create_pr(
        &self,
        id: &WorkItemId,
        draft: PrDraft,
        origin: ShipOrigin,
    ) -> Result<WorkItem, KeltaError> {
        self.work.create_pr(id, draft, origin).await
    }
    async fn work_feedback(&self, id: &WorkItemId) -> Result<kelta_proto::codehost::Feedback, KeltaError> {
        self.work.feedback(id).await
    }
    async fn review(&self, r: &kelta_proto::codehost::ReviewRef) -> Option<kelta_proto::codehost::Review> {
        let cached = self.cached_reviews().await.into_iter().find(|rv| &rv.r#ref == r);
        match cached {
            Some(rv) => Some(rv),
            None => self.review_get(r).await.ok().map(|d| d.review),
        }
    }
    async fn cached_review(&self, url: &str) -> Option<kelta_proto::codehost::Review> {
        self.cached_reviews().await.into_iter().find(|rv| rv.url == url)
    }
    async fn work_fix_checks(&self, review: &kelta_proto::codehost::Review) -> Result<String, KeltaError> {
        self.work.fix_checks(review).await
    }
    async fn workflow_start(
        &self,
        project: Option<&ProjectId>,
        workflow: &str,
        ticket: Option<TicketRef>,
    ) -> Result<kelta_proto::model::WorkflowStart, KeltaError> {
        match (ticket, project) {
            (Some(t), _) => self.workflow_run(t, workflow).await,
            (None, Some(p)) => self.workflow_run_on(p.clone(), workflow, None).await,
            (None, None) => {
                Err(KeltaError::invalid("run_workflow without `ticket` needs an event with a project"))
            }
        }
    }
    async fn work_claim(
        &self,
        project: &ProjectId,
        ticket: TicketRef,
        worktree: Option<PathBuf>,
        branch: Option<String>,
        run: kelta_proto::model::RunClaim,
        adopt: bool,
    ) -> Result<WorkItem, KeltaError> {
        // #494: a holder's re-claim never adopts, so an `adopt: false` orchestrator's lanes keep its Claude out.
        let reclaim = self.work.held_by(&ticket, run.session_id.as_ref()).await?.is_some();
        let w = self.work.claim(project, ticket, worktree, branch, run).await?;
        Ok(if adopt && !reclaim { self.adopt_claiming_session(w).await } else { w })
    }
    async fn work_report(
        &self,
        key: &str,
        phase: Option<String>,
        state: kelta_proto::model::RunState,
        note: Option<String>,
        sha: Option<String>,
        caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        self.work.report(key, phase, state, note, sha, caller).await
    }
    async fn work_release(
        &self,
        key: &str,
        sha: Option<String>,
        caller: Option<&SessionId>,
    ) -> Result<WorkItem, KeltaError> {
        let released = self.work.release(key, sha, caller).await?;
        let detached: Vec<SessionId> = self
            .sessions
            .lock()
            .values()
            .filter(|e| e.info.work_item_id.as_ref() == Some(&released.id))
            .map(|e| e.info.id.clone())
            .filter(|id| !released.session_ids.contains(id))
            .collect();
        for id in detached {
            if let Err(e) = self.session_unlink(&id) {
                tracing::warn!(work = %released.id, error = %e.message, "released item's Claude not unlinked");
            }
        }
        Ok(released)
    }
    async fn work_link_pr(
        &self,
        project: &ProjectId,
        ticket: TicketRef,
        pr: kelta_proto::codehost::Review,
    ) -> Result<(WorkItem, bool), KeltaError> {
        self.work.link_ticket_pr(project, ticket, &pr).await
    }
    async fn editor_open(
        &self,
        target: EditorTarget,
        path: &Path,
        line: Option<u32>,
    ) -> Result<(), KeltaError> {
        self.work.editor_open(target, path, line).await
    }
    async fn editor_diff(
        &self,
        target: EditorTarget,
        old: &Path,
        proposed: &Path,
        close: bool,
    ) -> Result<(), KeltaError> {
        self.work.editor_diff(target, old, proposed, close).await
    }
    async fn tool_open(
        &self,
        project: &ProjectId,
        tool: &ToolId,
        ctx: TemplateCtx,
        placement: Placement,
    ) -> Result<ToolHandle, KeltaError> {
        self.plugins.tool_open(project, tool, ctx, placement).await
    }
    fn publish(&self, ev: BusEvent) {
        bus::publish(self, ev);
    }
    fn subscribe(&self) -> broadcast::Receiver<BusEvent> {
        self.bus.subscribe()
    }
    async fn notify(&self, n: Notification) -> Result<(), KeltaError> {
        self.rt.capture();
        self.notify_rules(n)
    }
    fn toast(&self, t: Toast) {
        self.emit(UiEvent::Toast { toast: t });
    }
    async fn clipboard_copy(&self, text: String) -> Result<(), KeltaError> {
        self.clipboard_write(kelta_proto::term::ClipboardKind::Clipboard, text).await
    }
    async fn http_fetch(&self, req: ProxiedRequest) -> Result<ProxiedResponse, KeltaError> {
        self.rt.capture();
        ctl::http_fetch(req).await
    }
    async fn ctl(&self, cmd: CtlCommand) -> Result<serde_json::Value, KeltaError> {
        self.rt.capture();
        self.dispatch_ctl(cmd).await
    }
}

/// `reviews.ticket_key_regex` → kelta-codehosts (process-wide; an invalid pattern keeps the previous).
fn apply_ticket_key_regex(settings: &Settings) {
    if let Err(e) = kelta_codehosts::set_ticket_key_regex(&settings.reviews.ticket_key_regex) {
        tracing::warn!(error = %e, "reviews.ticket_key_regex ignored");
    }
}

/// kelta-work's view of the HTTP server and the blocking trigger runner (weak: no cycle).
struct CoreWorkHost(Weak<Core>);

#[async_trait]
impl WorkHost for CoreWorkHost {
    async fn ensure_http(&self) -> Result<u16, KeltaError> {
        let core = self.0.upgrade().ok_or_else(|| KeltaError::internal("core is shutting down"))?;
        core.server.ensure_http().await
    }
    fn release_http(&self) {
        if let Some(core) = self.0.upgrade() {
            core.server.release_http();
        }
    }
    fn mcp_tools(&self) -> Vec<String> {
        self.0
            .upgrade()
            .map(|c| kelta_server::session_tool_names(&c.settings(None).claude))
            .unwrap_or_default()
    }
    async fn run_blocking(&self, ev: &BusEvent) -> Result<BlockingOutcome, KeltaError> {
        let core = self.0.upgrade().ok_or_else(|| KeltaError::internal("core is shutting down"))?;
        core.plugins.run_blocking(ev).await
    }
}
