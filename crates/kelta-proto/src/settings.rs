use std::collections::BTreeMap;
use std::path::PathBuf;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::codehost::MergeMethod;
use crate::ext::{CommandDef, EmbedMode, ToolDef, TriggerDef, WorkflowDef};
use crate::ids::{AccountId, PluginId, ProjectId};
use crate::model::SplitDir;
use crate::secret::SecretRef;
use crate::tracker::{StatusCategory, Ticket, TrackerKind, Who, is_blocked_status};

/// Configuration layer (low → high precedence).
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, TS, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum Layer {
    Default,
    Plugin,
    Global,
    Project,
    Repo,
    Runtime,
}

/// Effective (merged) settings. Also the schema of the global `config.toml`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
#[schemars(title = "Kelta settings")]
pub struct Settings {
    pub app: AppSettings,
    pub window: WindowSettings,
    pub keys: KeysSettings,
    pub terminal: TerminalSettings,
    #[schemars(extend(
        "x-kelta-scope" = ["global"],
        "x-kelta-restart" = true
    ))]
    pub linux: LinuxSettings,
    pub polling: PollingSettings,
    pub notifications: NotificationSettings,
    pub claude: ClaudeSettings,
    pub editor: EditorSettings,
    #[schemars(extend(
        "x-kelta-scope" = ["global", "project", "repo"]
    ))]
    pub worktree: WorktreeSettings,
    pub work: WorkSettings,
    pub ports: PortsSettings,
    pub reviews: ReviewsSettings,
    pub tickets: TicketsSettings,
    pub web: WebSettings,
    pub performance: PerformanceSettings,
    #[schemars(extend(
        "x-kelta-scope" = ["global"]
    ))]
    pub accounts: BTreeMap<AccountId, AccountConfig>,
    #[schemars(extend(
        "x-kelta-scope" = ["global"]
    ))]
    pub oauth: OAuthSettings,
    #[schemars(extend(
        "x-kelta-scope" = ["global", "project", "repo"],
        "x-kelta-merge" = "by_id",
        "x-kelta-exec" = true
    ))]
    pub session_templates: Vec<SessionTemplate>,
    /// Ticket boards, each feeding zero or more projects (SETTINGS §2).
    #[schemars(extend(
        "x-kelta-scope" = ["global"],
        "x-kelta-merge" = "by_id"
    ))]
    pub sources: Vec<Source>,
    #[schemars(extend(
        "x-kelta-scope" = ["global"],
        "x-kelta-merge" = "by_id",
        "x-kelta-exec" = true
    ))]
    pub tools: Vec<ToolDef>,
    #[schemars(extend(
        "x-kelta-scope" = ["global", "project", "repo"],
        "x-kelta-merge" = "by_id",
        "x-kelta-exec" = true
    ))]
    pub triggers: Vec<TriggerDef>,
    #[schemars(extend(
        "x-kelta-scope" = ["global"],
        "x-kelta-merge" = "by_id",
        "x-kelta-exec" = true
    ))]
    pub commands: Vec<CommandDef>,
    /// Prompt or slash command workflows run on a ticket, a PR or with no ticket.
    #[schemars(extend(
        "x-kelta-scope" = ["global"],
        "x-kelta-merge" = "by_id",
        "x-kelta-exec" = true
    ))]
    pub workflows: Vec<WorkflowDef>,
    pub plugins: PluginsSettings,
    /// Environment added to every session of the project (project/repo files).
    #[schemars(extend(
        "x-kelta-scope" = ["global", "project", "repo"],
        "x-kelta-exec" = true
    ))]
    pub env: BTreeMap<String, String>,
    /// User colour themes, named by `app.dark_theme` / `app.light_theme` (a built-in id is overridden).
    #[schemars(extend(
        "x-kelta-scope" = ["global"]
    ))]
    pub themes: BTreeMap<String, ThemeDef>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    #[default]
    System,
    Dark,
    Light,
}

/// Interface language (`app.language`, #344); `system` follows the OS language.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Language {
    #[default]
    System,
    En,
    Fr,
    De,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum RestoreMode {
    #[default]
    Lazy,
    Eager,
    None,
}

/// What quitting does with the sessions keltad keeps running (`app.quit_sessions`, #305).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum QuitSessions {
    #[default]
    Ask,
    Keep,
    Stop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum LogLevel {
    Error,
    Warn,
    #[default]
    Info,
    Debug,
    Trace,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct AppSettings {
    pub theme: Theme,
    /// Interface language; System follows the OS language.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub language: Language,
    /// Dormant session respawn policy.
    pub restore_mode: RestoreMode,
    /// Ask before quitting while Claude is working or waiting for you.
    pub confirm_quit_with_running: bool,
    /// On quit with sessions keltad keeps running: ask, keep them running, or stop them and keltad.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub quit_sessions: QuitSessions,
    #[schemars(extend("x-kelta-restart" = true, "x-kelta-scope" = ["global"]))]
    pub log_level: LogLevel,
    /// Theme id used in dark mode (`bezel-dark` or a `[themes.<id>]` with `base = "dark"`).
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub dark_theme: String,
    /// Theme id used in light mode (`bezel-light` or a `[themes.<id>]` with `base = "light"`).
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub light_theme: String,
    /// Check for updates automatically (on start and on focus, at most every 6 h); "Check now" works either way.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub updates: bool,
    /// Motion that shows what changed: loaders, rows moving, menus and sheets opening. Auto is on, and reduced in safe graphics mode; reduced keeps fades and loaders only.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub animations: Animations,
    /// Adds Queue, Tickets and Pull requests to the sidebar, with their keys, palette commands and the ticket steps of a work item.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub tracker_views: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: Theme::System,
            language: Language::System,
            restore_mode: RestoreMode::Lazy,
            confirm_quit_with_running: true,
            quit_sessions: QuitSessions::Ask,
            log_level: LogLevel::Info,
            dark_theme: "bezel-dark".into(),
            light_theme: "bezel-light".into(),
            updates: true,
            animations: Animations::Auto,
            tracker_views: false,
        }
    }
}

/// How much the interface animates (`app.animations`, #398). The OS "reduce motion" preference always
/// turns animations off.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Animations {
    #[default]
    Auto,
    On,
    Reduced,
    Off,
}

/// Bezel palette a theme overrides; also the mode its slot must be.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ThemeBase {
    Dark,
    Light,
}

/// A named, partial set of colour overrides on top of a Bezel base (`[themes.<id>]`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ThemeDef {
    pub name: String,
    pub base: ThemeBase,
    #[serde(default)]
    pub ui: ThemeUi,
    #[serde(default)]
    pub terminal: ThemeTerminal,
}

/// Chrome colours of a theme: the UI keeps its own tokens, `well` and `fg` back the terminal colours
/// and `accent` is only a hue for the project colour fallback.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ThemeUi {
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub bezel: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub bezel_raised: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub well: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub bg_float: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub fg: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub fg_muted: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub fg_subtle: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub fg_chrome: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub border: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub border_strong: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub danger: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub warn: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub ok: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub info: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub accent: Option<String>,
}

/// Terminal colours; background/foreground fall back to `ui.well` / `ui.fg`, then the Bezel base.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ThemeTerminal {
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub background: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub foreground: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub cursor: Option<String>,
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub selection: Option<String>,
    /// All 16 ANSI colours (black..white, then the bright variants) or none.
    #[schemars(length(min = 16, max = 16), inner(regex(pattern = r"^#[0-9a-fA-F]{6}$")))]
    pub ansi: Option<Vec<String>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Decorations {
    #[default]
    Auto,
    Native,
    None,
    Custom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CloseBehavior {
    #[default]
    Auto,
    Background,
    Quit,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct WindowSettings {
    /// auto = none on Hyprland/Sway, native elsewhere.
    #[schemars(extend("x-kelta-restart" = true, "x-kelta-scope" = ["global"]))]
    pub decorations: Decorations,
    /// auto = background on macOS, quit on Linux.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub close_behavior: CloseBehavior,
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub restore_geometry: bool,
}

impl Default for WindowSettings {
    fn default() -> Self {
        Self { decorations: Decorations::Auto, close_behavior: CloseBehavior::Auto, restore_geometry: true }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct KeysSettings {
    /// App-prefix chord or `"off"`.
    pub prefix: String,
    #[schemars(range(min = 200, max = 5000))]
    pub prefix_timeout_ms: u32,
    /// Pause after the prefix before a panel lists the next keys; `0` turns the panel off.
    #[schemars(range(max = 5000))]
    pub prefix_hint_ms: u32,
    /// ActionId → chords. Overrides only: unlisted actions use the platform defaults of the
    /// ActionId catalog (`ui/src/lib/gen/actions.ts`); `[]` unbinds.
    pub bindings: BTreeMap<String, Vec<String>>,
    /// ActionId → single key after the prefix.
    pub prefix_bindings: BTreeMap<String, String>,
    /// Single-key shortcuts in lists/boards.
    pub list_keys: bool,
    /// Deprecated and ignored: lists no longer have a key hint line, `?` opens their key panel.
    #[schemars(extend("deprecated" = true))]
    pub hints: bool,
    /// Linux, focused terminal: who gets a plain `ctrl+<letter>` bound in Kelta.
    pub linux_terminal: LinuxTerminalKeys,
    /// Linux: the stand-in for Cmd. `ctrl_shift`: every Kelta chord holds Ctrl+Shift; `super`: the macOS keymap with Super for Cmd. Plain Ctrl always reaches the terminal program.
    pub linux_modifier: LinuxModifier,
}

/// `terminal_first`: the terminal gets the key and the action stays on `ctrl+shift+<letter>`;
/// `kelta_first`: Kelta runs the action.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum LinuxTerminalKeys {
    #[default]
    TerminalFirst,
    KeltaFirst,
}

/// `ctrl_shift`: Cmd → Ctrl+Shift (`ActionMeta::linux`); `super`: the Mac set with Super for Cmd (#541).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum LinuxModifier {
    #[default]
    CtrlShift,
    Super,
}

impl Default for KeysSettings {
    fn default() -> Self {
        Self {
            prefix: "ctrl+shift+space".into(),
            prefix_timeout_ms: 1000,
            prefix_hint_ms: 400,
            bindings: BTreeMap::new(),
            prefix_bindings: crate::actions::default_prefix_bindings(),
            list_keys: true,
            hints: true,
            linux_terminal: LinuxTerminalKeys::TerminalFirst,
            linux_modifier: LinuxModifier::CtrlShift,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Renderer {
    #[default]
    Auto,
    Webgl,
    Dom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CursorStyle {
    #[default]
    Block,
    Bar,
    Underline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum OptionAsMeta {
    None,
    Left,
    Right,
    #[default]
    Both,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum Osc52 {
    Off,
    #[default]
    Write,
    ReadWrite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum BellMode {
    #[default]
    Attention,
    Visual,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum ShiftEnter {
    #[default]
    Passthrough,
    EscCr,
    Newline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum KeyboardProtocol {
    // Kitty keyboard protocol: mode stack in the Rust model, keys encoded by the view.
    #[default]
    Kitty,
    Legacy,
}

/// `terminal.shell_integration`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ShellIntegration {
    /// zsh, bash and fish load Kelta's scripts: folder (OSC 7) and command marks (OSC 133).
    #[default]
    Auto,
    /// Shells spawn untouched.
    Off,
}

/// Rust-model scrollback lines per session kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ScrollbackSettings {
    pub shell: u32,
    pub claude: u32,
    pub editor: u32,
    pub tool: u32,
    pub setup: u32,
    pub custom: u32,
}

impl Default for ScrollbackSettings {
    fn default() -> Self {
        Self { shell: 3000, claude: 3000, editor: 500, tool: 500, setup: 1000, custom: 3000 }
    }
}

impl ScrollbackSettings {
    /// Lines for a session kind name (`SessionKind::name()`).
    pub fn for_kind(&self, kind: &str) -> u32 {
        match kind {
            "shell" => self.shell,
            "claude" => self.claude,
            "editor" => self.editor,
            "tool" => self.tool,
            "setup" => self.setup,
            _ => self.custom,
        }
    }
}

/// Where terminal sessions live.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SessionHost {
    /// PTYs in the app process: quitting ends them.
    Inprocess,
    /// PTYs in `keltad`: sessions survive quit and re-attach on the next start.
    #[default]
    Daemon,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct TerminalSettings {
    /// System fonts only.
    pub font_family: String,
    #[schemars(range(min = 6.0, max = 40.0))]
    pub font_size: f64,
    #[schemars(range(min = 1.0, max = 2.0))]
    pub line_height: f64,
    pub letter_spacing: f64,
    /// auto = webgl on macOS, dom on Linux.
    pub renderer: Renderer,
    pub cursor_style: CursorStyle,
    /// Focused pane only.
    pub cursor_blink: bool,
    pub scrollback: ScrollbackSettings,
    #[schemars(range(min = 100, max = 10000))]
    pub view_scrollback: u32,
    #[schemars(range(min = 1, max = 12))]
    pub max_live_views: u32,
    #[schemars(range(min = 32, max = 2048))]
    pub memory_cap_mb: u32,
    /// Append scrolled-off lines (plain text) to an on-disk log per session: search + restore.
    pub history_log: bool,
    /// Per-session log cap (two rotated halves).
    #[schemars(range(min = 1, max = 1024))]
    pub history_log_mb: u32,
    /// Cap of all session logs; oldest files are deleted first.
    #[schemars(range(min = 16, max = 65536))]
    pub history_log_total_mb: u32,
    /// macOS.
    pub option_as_meta: OptionAsMeta,
    pub copy_on_select: bool,
    /// Linux: select → PRIMARY, middle-click paste.
    pub primary_selection: bool,
    /// Only when bracketed paste is off.
    pub confirm_multiline_paste: bool,
    pub osc52: Osc52,
    pub bell: BellMode,
    /// Session kind name (or `default`) → Shift+Enter handling.
    pub shift_enter: BTreeMap<String, ShiftEnter>,
    pub keyboard_protocol: KeyboardProtocol,
    /// Empty = `$SHELL`.
    pub shell: String,
    /// zsh, bash, fish: report the folder (OSC 7) and command marks (OSC 133) via Kelta's scripts.
    pub shell_integration: ShellIntegration,
    #[schemars(extend("x-kelta-exec" = true))]
    pub env: BTreeMap<String, String>,
    pub minimum_contrast_ratio: f64,
    /// Lets screen readers such as VoiceOver or Orca read terminal output.
    pub screen_reader_mode: bool,
    /// `daemon` = sessions survive quit (keltad).
    #[schemars(extend("x-kelta-restart" = true, "x-kelta-scope" = ["global"]))]
    pub session_host: SessionHost,
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            font_family: "JetBrains Mono, Menlo, DejaVu Sans Mono, monospace".into(),
            font_size: 13.0,
            line_height: 1.15,
            letter_spacing: 0.0,
            renderer: Renderer::Auto,
            cursor_style: CursorStyle::Block,
            cursor_blink: false,
            scrollback: ScrollbackSettings::default(),
            view_scrollback: 1000,
            max_live_views: 2,
            memory_cap_mb: 160,
            history_log: true,
            history_log_mb: 16,
            history_log_total_mb: 512,
            option_as_meta: OptionAsMeta::Both,
            copy_on_select: false,
            primary_selection: true,
            confirm_multiline_paste: true,
            osc52: Osc52::Write,
            bell: BellMode::Attention,
            shift_enter: BTreeMap::from([
                ("claude".to_owned(), ShiftEnter::EscCr),
                ("default".to_owned(), ShiftEnter::Passthrough),
            ]),
            keyboard_protocol: KeyboardProtocol::Kitty,
            shell: String::new(),
            shell_integration: ShellIntegration::Auto,
            env: BTreeMap::new(),
            minimum_contrast_ratio: 1.0,
            screen_reader_mode: false,
            session_host: SessionHost::Daemon,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum GraphicsProfile {
    #[default]
    Auto,
    Default,
    Safe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum GdkBackend {
    #[default]
    Auto,
    Wayland,
    X11,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct LinuxSettings {
    pub graphics: LinuxGraphics,
}

/// `[linux.graphics]`, read by `platform::pre_init` through `kelta_config::early::linux_graphics`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct LinuxGraphics {
    /// safe = all workarounds.
    pub profile: GraphicsProfile,
    /// NVIDIA proprietary → dmabuf off + explicit sync off.
    pub auto_nvidia: bool,
    /// `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
    pub disable_dmabuf: bool,
    /// `WEBKIT_DISABLE_COMPOSITING_MODE=1`.
    pub disable_compositing: bool,
    /// `__NV_DISABLE_EXPLICIT_SYNC=1`.
    pub nvidia_disable_explicit_sync: bool,
    /// `GDK_BACKEND`.
    pub gdk_backend: GdkBackend,
}

impl Default for LinuxGraphics {
    fn default() -> Self {
        Self {
            profile: GraphicsProfile::Auto,
            auto_nvidia: true,
            disable_dmabuf: false,
            disable_compositing: false,
            nvidia_disable_explicit_sync: false,
            gdk_backend: GdkBackend::Auto,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum WhenClosed {
    #[default]
    Off,
    Background,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct PollingSettings {
    pub focused_secs: u32,
    /// Window unfocused; 0 = off.
    pub background_secs: u32,
    pub when_closed: WhenClosed,
    /// Kelta polls Redmine at most once a minute.
    #[schemars(range(min = 30))]
    pub min_secs: u32,
}

impl Default for PollingSettings {
    fn default() -> Self {
        Self { focused_secs: 120, background_secs: 600, when_closed: WhenClosed::Off, min_secs: 30 }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct NotificationSettings {
    pub enabled: bool,
    /// Claude asks a question or replied without changes.
    pub claude_blocked: bool,
    /// Claude is ready for review or finished.
    pub claude_done: bool,
    /// Keeps review subscriptions polling in background.
    pub review_requested: bool,
    pub ci_failed_mine: bool,
    pub pr_approved: bool,
    pub pr_changes_requested: bool,
    pub bell_background: bool,
    /// Or pane hidden.
    pub only_when_unfocused: bool,
    /// `"HH:MM-HH:MM"` local time, or empty.
    pub quiet_hours: String,
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            claude_blocked: true,
            claude_done: false,
            review_requested: true,
            ci_failed_mine: true,
            pr_approved: true,
            pr_changes_requested: true,
            bell_background: false,
            only_when_unfocused: true,
            quiet_hours: String::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum HookTransport {
    #[default]
    Command,
    Http,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ClaudeEffort {
    Low,
    Medium,
    #[default]
    High,
    Xhigh,
    Max,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum PermissionMode {
    Default,
    #[default]
    AcceptEdits,
    Plan,
    Auto,
    DontAsk,
    BypassPermissions,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ClaudeProfile {
    pub model: String,
    pub effort: ClaudeEffort,
    /// Forced with `--permission-mode`; unset = the last mode a Claude session reported, else Claude's
    /// own `permissions.defaultMode`.
    pub permission_mode: Option<PermissionMode>,
}

impl Default for ClaudeProfile {
    fn default() -> Self {
        Self { model: "opus".into(), effort: ClaudeEffort::High, permission_mode: None }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ClaudeSettings {
    /// Resolved in the login PATH.
    #[schemars(extend("x-kelta-exec" = true))]
    pub binary: String,
    /// Semver; older → warning, hooks still attempted.
    pub min_version: String,
    /// SessionStart always uses a command hook.
    pub hook_transport: HookTransport,
    /// Kelta MCP server for Claude sessions.
    pub mcp: bool,
    /// Board-wide MCP writes (move, comment, edit, close any ticket by key); off = read-only board tools.
    pub mcp_board_writes: bool,
    /// At startup, offer to register Kelta's MCP in Claude Code (user scope); false = never ask.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub mcp_offer: bool,
    /// At startup, offer to register Kelta's hook relay in Claude Code's user settings, so sessions
    /// Kelta did not start show on Home (#345); false = never ask.
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub hooks_offer: bool,
    /// Passed via `--allowedTools`.
    pub allowed_tools: Vec<String>,
    /// Appended to the generated `context.md`.
    /// Steers the session (which may auto-approve tools): inert from an untrusted repo file.
    #[schemars(extend("x-kelta-scope" = ["global", "project", "repo"], "x-kelta-exec" = true))]
    pub append_system_prompt: String,
    /// Appended before the prompt.
    #[schemars(extend("x-kelta-exec" = true))]
    pub extra_args: Vec<String>,
    /// Merged into the generated `--settings` hooks.
    #[schemars(extend("x-kelta-exec" = true))]
    pub extra_hooks: BTreeMap<String, serde_json::Value>,
    pub profiles: BTreeMap<String, ClaudeProfile>,
    pub prompt_templates: BTreeMap<String, String>,
    /// Claude IDE bridge: Claude sessions see Kelta as their IDE (ARCHITECTURE §8.5).
    pub ide_bridge: bool,
    /// Spend per work item (USD) past which its cost chip turns red; set it per project.
    pub budget_usd: Option<f64>,
    /// Live Claude processes start work may run at once; past it items wait `Queued` (0 = no cap).
    pub max_live: u32,
    /// Hold the queue while the 5h rate-limit usage (%) is at or above this; none = never hold.
    pub queue_hold_pct: Option<f64>,
    /// Park a work item's Claude once it has been done and seen, with no input, this long (min, 0 = off).
    pub auto_park_after_mins: u32,
    /// Opens a template's Claude when its host is `terminal`: `{command}` (the script to run), `{cwd}`,
    /// `{shell}`. Empty = Terminal on macOS, `x-terminal-emulator -e` on Linux.
    #[schemars(extend("x-kelta-exec" = true))]
    pub terminal_command: Vec<String>,
}

impl Default for ClaudeSettings {
    fn default() -> Self {
        let plan = ClaudeProfile {
            model: "opus".into(),
            effort: ClaudeEffort::High,
            permission_mode: Some(PermissionMode::Plan),
        };
        Self {
            binary: "claude".into(),
            min_version: "2.1.200".into(),
            hook_transport: HookTransport::Command,
            mcp: true,
            mcp_board_writes: true,
            mcp_offer: true,
            hooks_offer: true,
            allowed_tools: vec!["mcp__kelta__*".into()],
            append_system_prompt: String::new(),
            extra_args: Vec::new(),
            extra_hooks: BTreeMap::new(),
            profiles: BTreeMap::from([
                ("default".to_owned(), ClaudeProfile::default()),
                ("review".to_owned(), plan.clone()),
                ("plan".to_owned(), plan),
            ]),
            prompt_templates: BTreeMap::from([
                (
                    "ticket".to_owned(),
                    "Work on {ticket.key}: {ticket.title}. The full ticket is in {run}/ticket.md. Read it, then propose a short plan before editing.".to_owned(),
                ),
                (
                    "review".to_owned(),
                    "Review PR {pr.url} ({pr.head} → {pr.base}). Focus on correctness, tests and risks. Do not edit files.".to_owned(),
                ),
                ("standalone".to_owned(), "{task}".to_owned()),
                (
                    "workflow".to_owned(),
                    "Run the saved workflow \"{workflow}\" with the JSON in {args} as its args. The ticket is {ticket.key}: {ticket.title}; its full text is in {file}.".to_owned(),
                ),
                (
                    "feedback".to_owned(),
                    "The review of {pr.url} left feedback, collected in {file}. Address each item (or say why not), run the tests, and commit the fixes. Do not push.".to_owned(),
                ),
                (
                    "checks".to_owned(),
                    "Checks failed on {pr.url}. Their names, links and log tails are in {file}. Reproduce each failure locally, fix it, run the tests, and commit the fixes. Do not push.".to_owned(),
                ),
                (
                    "conflicts".to_owned(),
                    "The rebase of {branch} onto {onto} stopped at commit {step} of {total} with conflicts, listed in {file}. Resolve them, `git add` the files, then run `GIT_EDITOR=true git rebase --continue` until the rebase is done. Do not push.".to_owned(),
                ),
            ]),
            ide_bridge: false,
            budget_usd: None,
            max_live: 4,
            queue_hold_pct: None,
            terminal_command: Vec::new(),
            auto_park_after_mins: 45,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum FollowEdits {
    Off,
    #[default]
    Reload,
    Open,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum EditorOpenMode {
    Rpc,
    Keys,
    Command,
    #[default]
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum EditorRestore {
    Mksession,
    #[default]
    None,
}

/// Placeholders: `{sock}`, `{path}`, `{file}`, `{line}`, `{cwd}`, `{sid8}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct EditorPreset {
    pub id: String,
    pub label: String,
    pub command: String,
    pub args: Vec<String>,
    pub open: EditorOpenMode,
    pub open_keys: Option<String>,
    pub open_cmd: Option<Vec<String>>,
    /// Launched outside Kelta (the template's editor pane becomes a shell).
    pub external: bool,
    pub restore: EditorRestore,
    pub enabled: bool,
}

impl Default for EditorPreset {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            command: String::new(),
            args: Vec::new(),
            open: EditorOpenMode::None,
            open_keys: None,
            open_cmd: None,
            external: false,
            restore: EditorRestore::None,
            enabled: true,
        }
    }
}

fn s(v: &str) -> String {
    v.to_owned()
}

fn sv(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| (*x).to_owned()).collect()
}

/// SETTINGS §2.1.
pub fn default_editor_presets() -> Vec<EditorPreset> {
    vec![
        EditorPreset {
            id: s("nvim"),
            label: s("Neovim"),
            command: s("nvim"),
            args: sv(&["--listen", "{sock}", "{path}"]),
            open: EditorOpenMode::Rpc,
            restore: EditorRestore::Mksession,
            ..EditorPreset::default()
        },
        EditorPreset {
            id: s("vim"),
            label: s("Vim"),
            command: s("vim"),
            args: sv(&["{path}"]),
            open: EditorOpenMode::Keys,
            open_keys: Some(s("<C-\\><C-N>:edit +{line} {file}<CR>")),
            ..EditorPreset::default()
        },
        EditorPreset {
            id: s("helix"),
            label: s("Helix"),
            command: s("hx"),
            args: sv(&["{path}"]),
            open: EditorOpenMode::None,
            ..EditorPreset::default()
        },
        EditorPreset {
            id: s("emacs"),
            label: s("Emacs"),
            command: s("emacs"),
            args: sv(&[
                "-nw",
                "--eval",
                "(progn (setq server-name \"kelta-{sid8}\") (server-start))",
                "{path}",
            ]),
            open: EditorOpenMode::Command,
            open_cmd: Some(sv(&["emacsclient", "-s", "kelta-{sid8}", "-n", "+{line}", "{file}"])),
            ..EditorPreset::default()
        },
        EditorPreset {
            id: s("vscode"),
            label: s("VS Code"),
            external: true,
            command: s("code"),
            args: sv(&["{path}"]),
            open: EditorOpenMode::Command,
            open_cmd: Some(sv(&["code", "-g", "{file}:{line}"])),
            ..EditorPreset::default()
        },
        EditorPreset {
            id: s("zed"),
            label: s("Zed"),
            external: true,
            command: s("zed"),
            args: sv(&["{path}"]),
            open: EditorOpenMode::Command,
            open_cmd: Some(sv(&["zed", "{file}:{line}"])),
            ..EditorPreset::default()
        },
    ]
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct EditorSettings {
    /// Preset id.
    pub default: String,
    pub follow_claude_edits: FollowEdits,
    /// The diff editor's arguments: appended for review sessions and used by Review diff on own work
    /// items, e.g. `["-c","DiffviewOpen {range}"]` (`{range}` = `<remote>/<base>` for own items, merge
    /// base to working tree; `<remote>/<base>...HEAD` for review checkouts). Empty: `git diff` in a shell.
    #[schemars(extend("x-kelta-scope" = ["global", "project", "repo"], "x-kelta-exec" = true))]
    pub review_args: Vec<String>,
    #[schemars(extend("x-kelta-merge" = "by_id", "x-kelta-exec" = true))]
    pub presets: Vec<EditorPreset>,
}

impl Default for EditorSettings {
    fn default() -> Self {
        Self {
            default: "nvim".into(),
            follow_claude_edits: FollowEdits::Reload,
            review_args: Vec::new(),
            presets: default_editor_presets(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Cleanup {
    #[default]
    Ask,
    Auto,
    Never,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct WorktreeSettings {
    /// Template; outside the repo.
    pub root: String,
    /// Validated with `git check-ref-format --branch`.
    pub branch_template: String,
    /// Issue type (lowercased) → `{type}`.
    pub type_map: BTreeMap<String, String>,
    pub slug_max: u32,
    /// Globs copied from the main checkout; `.worktreeinclude` patterns appended.
    pub include: Vec<String>,
    /// Each run in the visible setup pane.
    #[schemars(extend("x-kelta-exec" = true))]
    pub setup: Vec<String>,
    /// Claude waits for setup exit 0.
    pub setup_blocking: bool,
    pub fetch_timeout_secs: u32,
    pub cleanup: Cleanup,
    /// Worktree file ending in `.kelta` (e.g. `.env.kelta`), rendered at start work to the same path
    /// without `.kelta` (`{port}`, `{port.1}`…`{port.9}`); an existing different file is kept.
    pub env_template: String,
    /// Run in a visible pane on Finish, in the worktree; failure stops the Finish.
    #[schemars(extend("x-kelta-exec" = true))]
    pub teardown: String,
}

impl Default for WorktreeSettings {
    fn default() -> Self {
        Self {
            root: "~/.kelta-worktrees/{project}/{repo}/{key}-{slug}".into(),
            branch_template: "{type}/{key}-{slug}".into(),
            type_map: BTreeMap::from([
                (s("bug"), s("fix")),
                (s("story"), s("feat")),
                (s("task"), s("feat")),
                (s("feature"), s("feat")),
                (s("default"), s("chore")),
            ]),
            slug_max: 40,
            include: sv(&[".env", ".env.*"]),
            setup: Vec::new(),
            setup_blocking: true,
            fetch_timeout_secs: 20,
            cleanup: Cleanup::Ask,
            env_template: String::new(),
            teardown: String::new(),
        }
    }
}

/// `{ category = "in_progress" }` or `{ name = "In Progress" }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(untagged)]
pub enum TransitionTarget {
    Category { category: StatusCategory },
    Name { name: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct OnStart {
    pub assign_me: bool,
    /// Ticket move when work starts; a source's `status_map.start` wins.
    pub transition_to: Option<TransitionTarget>,
    /// Comment posted when work starts.
    pub comment: Option<String>,
}

impl Default for OnStart {
    fn default() -> Self {
        Self {
            assign_me: true,
            transition_to: Some(TransitionTarget::Category { category: StatusCategory::InProgress }),
            comment: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct OnPr {
    /// Ticket move when a pull request opens; a source's `status_map.review` wins.
    pub transition_to: Option<TransitionTarget>,
    /// Comment posted when a pull request opens.
    pub comment: Option<String>,
}

impl Default for OnPr {
    fn default() -> Self {
        Self {
            transition_to: Some(TransitionTarget::Category { category: StatusCategory::InReview }),
            comment: Some("PR: {pr.url}".into()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct OnMerge {
    /// Ticket move on merge; a source's `status_map.done` wins.
    pub transition_to: Option<TransitionTarget>,
    pub offer_cleanup: bool,
}

impl Default for OnMerge {
    fn default() -> Self {
        Self {
            transition_to: Some(TransitionTarget::Category { category: StatusCategory::Done }),
            offer_cleanup: true,
        }
    }
}

/// What enters a step of a ticket's flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PipelineEvent {
    WorkStarted,
    PrOpened,
    Merged,
}

/// One step of a ticket's flow (#565): entering it (`on`) moves the ticket and posts the comment, once per work item.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StepDef {
    pub id: &'static str,
    pub on: PipelineEvent,
    pub transition_to: Option<TransitionTarget>,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct PrSettings {
    pub title_template: String,
    /// `{closes}` = `Closes #n` for GitHub issues.
    pub body_template: String,
    pub draft: bool,
    /// Default of the Merge when ready picker.
    pub merge_method: MergeMethod,
}

impl Default for PrSettings {
    fn default() -> Self {
        Self {
            title_template: "{ticket.key}: {ticket.title}".into(),
            body_template: "{ticket.url}\n\n{closes}".into(),
            draft: false,
            merge_method: MergeMethod::Squash,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct WorkSettings {
    /// Show the StartWorkPlan sheet.
    pub plan_preview: bool,
    /// Starting a new work item while other work is unfinished lists that work first.
    pub finish_first: bool,
    pub default_template: String,
    pub review_template: String,
    pub on_start: OnStart,
    pub on_pr: OnPr,
    pub on_merge: OnMerge,
    pub pr: PrSettings,
    /// I work alone: my open, pushed pull request with passing checks reads Ready to merge, not In review.
    pub solo: bool,
    /// Branch of a scratch work item (New work item, `kelta-ctl start --task`); `{slug}` = slug of
    /// the task's first line.
    pub scratch_branch_template: String,
    /// Refocusing a work item after this many minutes away shows the return strip (`next:` note,
    /// Claude's last message, the delta since review). 0 turns it off.
    pub return_brief_after_mins: u32,
}

impl Default for WorkSettings {
    fn default() -> Self {
        Self {
            plan_preview: true,
            finish_first: true,
            default_template: "claude+editor".into(),
            review_template: "review".into(),
            on_start: OnStart::default(),
            on_pr: OnPr::default(),
            on_merge: OnMerge::default(),
            pr: PrSettings::default(),
            solo: false,
            scratch_branch_template: "wip/{slug}".into(),
            return_brief_after_mins: 20,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ReviewsSettings {
    pub include_team_requests: bool,
    pub include_drafts: bool,
    /// Linked tickets regex over branch + title.
    pub ticket_key_regex: String,
    pub repos_allow: Vec<String>,
    pub repos_deny: Vec<String>,
    /// Paths (globs) the Ready for review chip counts as generated, next to `linguist-generated`
    /// and `-diff` attributes.
    pub ignore_globs: Vec<String>,
    /// Hours a PR of mine may wait on a reviewer before its chip turns amber.
    pub sla_hours: u32,
    /// Comment ping of the nudge action (`n` on my PR); `{reviewers}` = `@anna @bob`.
    pub nudge_template: String,
}

impl Default for ReviewsSettings {
    fn default() -> Self {
        Self {
            include_team_requests: true,
            include_drafts: false,
            ticket_key_regex: "[A-Z][A-Z0-9]+-\\d+|#\\d+".into(),
            repos_allow: Vec::new(),
            repos_deny: Vec::new(),
            ignore_globs: ["*.lock", "package-lock.json", "pnpm-lock.yaml", "go.sum", "*.min.js", "*.snap"]
                .map(String::from)
                .to_vec(),
            sla_hours: 24,
            nudge_template: "{reviewers} friendly ping: this is waiting on your review.".into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct PortsSettings {
    /// `first-last`: each work item gets the next free block of 10 (`KELTA_PORT`, `KELTA_PORT_1..9`);
    /// empty = no ports.
    pub range: String,
}

impl Default for PortsSettings {
    fn default() -> Self {
        Self { range: "20000-29999".into() }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct TicketsSettings {
    /// Soft WIP limit: the Doing group header warns above it; blocks nothing.
    pub wip_limit: u32,
}

impl Default for TicketsSettings {
    fn default() -> Self {
        Self { wip_limit: 3 }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct WebSettings {
    pub embed_default: EmbedMode,
    /// Keep hidden iframes.
    pub keep_alive: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct PerformanceSettings {
    /// Memory HUD.
    pub hud: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum AccountKind {
    Jira,
    Redmine,
    Github,
    Gitlab,
    Linear,
    /// Bitbucket Cloud: code host only (its issue tracker was removed in August 2026).
    Bitbucket,
    /// Gitea / Forgejo (self-hosted, `base_url` required): issues and pull requests.
    Gitea,
    /// Tracker served by a process (KPP) plugin; `plugin` names it (PLUGINS §9).
    PluginTracker,
    /// Code host served by a process (KPP) plugin; `plugin` names it (PLUGINS §9).
    PluginCodehost,
}

impl AccountKind {
    pub fn is_code_host(self) -> bool {
        matches!(self, Self::Github | Self::Gitlab | Self::Bitbucket | Self::Gitea | Self::PluginCodehost)
    }

    pub fn is_tracker(self) -> bool {
        !matches!(self, Self::Bitbucket | Self::PluginCodehost)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum JiraFlavor {
    #[default]
    Auto,
    Cloud,
    Dc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum AuthKind {
    Basic,
    Bearer,
    ApiKey,
    Token,
    /// Bearer token from "Sign in with browser" (device flow), refreshed before it expires.
    Oauth,
}

/// OAuth apps used by "Sign in with browser" (device flow, GitHub and GitLab).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct OAuthSettings {
    /// Client id of the GitHub OAuth App or application id of the GitLab application, per host (`github.com`, `gitlab.com`, `gitlab.acme.example`). Public values; a host without one only offers pasted tokens.
    pub client_ids: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum TextFormat {
    #[default]
    Textile,
    Markdown,
}

/// One tracker / code-host account (global scope only).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AccountConfig {
    pub kind: AccountKind,
    /// github: `https://api.github.com`; gitlab: `https://gitlab.com`; linear: `https://api.linear.app`; bitbucket: `https://api.bitbucket.org/2.0`; required for jira/redmine/gitea.
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub flavor: JiraFlavor,
    /// Default per kind: jira cloud `basic`, dc `bearer`, redmine `api_key`, github/gitlab/gitea `token`, bitbucket `basic` (account `email` + API token; `bearer` for repository/workspace access tokens), linear raw API key (`bearer` for OAuth).
    #[serde(default)]
    pub auth: Option<AuthKind>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub user: Option<String>,
    /// Default github `gh-cli`, gitlab `glab-cli`.
    #[serde(default)]
    #[schemars(extend("x-kelta-secret" = true))]
    pub secret: Option<SecretRef>,
    #[serde(default)]
    pub text_format: TextFormat,
    #[serde(default)]
    pub poll_secs: Option<u32>,
    /// Browser links (GHE/GitLab); derived when absent.
    #[serde(default)]
    pub web_url: Option<String>,
    /// `plugin_tracker` / `plugin_codehost`: id of the plugin whose `[provider]` serves this account.
    #[serde(default)]
    pub plugin: Option<String>,
}

impl AccountConfig {
    /// `base_url` with per-kind defaults.
    pub fn effective_base_url(&self) -> Option<String> {
        self.base_url.clone().or_else(|| match self.kind {
            AccountKind::Github => Some("https://api.github.com".into()),
            AccountKind::Gitlab => Some("https://gitlab.com".into()),
            AccountKind::Linear => Some("https://api.linear.app".into()),
            AccountKind::Bitbucket => Some("https://api.bitbucket.org/2.0".into()),
            _ => None,
        })
    }

    /// `secret` with per-kind defaults.
    pub fn effective_secret(&self) -> Option<SecretRef> {
        self.secret.clone().or_else(|| match self.kind {
            AccountKind::Github => Some(SecretRef::new("gh-cli")),
            AccountKind::Gitlab => Some(SecretRef::new("glab-cli")),
            _ => None,
        })
    }
}

/// `{ split = "row", ratios = [..], children = [..] }` | `{ session = "claude", ... }`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(untagged)]
pub enum TemplateNode {
    Split {
        split: SplitDir,
        ratios: Vec<f32>,
        children: Vec<TemplateNode>,
    },
    Session {
        /// `claude` | `editor` | `shell` | `setup` | `tool:<id>`.
        session: String,
        #[serde(default)]
        name: Option<String>,
        /// Claude profile.
        #[serde(default)]
        profile: Option<String>,
        /// Shell: run this then stay interactive.
        #[serde(default)]
        command: Option<String>,
    },
}

impl Default for TemplateNode {
    fn default() -> Self {
        Self::session("shell")
    }
}

impl TemplateNode {
    pub fn session(kind: &str) -> Self {
        Self::Session { session: kind.to_owned(), name: None, profile: None, command: None }
    }
}

/// Where a template's Claude runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ClaudeHost {
    /// In a Kelta terminal pane.
    #[default]
    Builtin,
    /// In a window of your terminal (`claude.terminal_command`).
    Terminal,
    /// In a new window of the repository's tmux session, created when missing.
    Multiplexer,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct SessionTemplate {
    pub id: String,
    pub label: String,
    pub layout: TemplateNode,
    pub enabled: bool,
    /// Where its Claude runs; Kelta still writes its hooks and MCP and follows its state.
    pub claude_host: ClaudeHost,
    /// Picked per ticket in the Start sheet, unless the ticket's route declares its own.
    pub options: Vec<StartOption>,
}

impl Default for SessionTemplate {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            layout: TemplateNode::default(),
            enabled: true,
            claude_host: ClaudeHost::Builtin,
            options: Vec::new(),
        }
    }
}

/// A start option: one value is a checkbox, several a single choice. The picked values go
/// to the Claude prompt's `{options}`, else after it, in the declared order.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct StartOption {
    pub label: String,
    /// e.g. `["--auto"]`, or `["--mode=quick", "--mode=skip"]`.
    pub values: Vec<String>,
}

/// SETTINGS §2 defaults.
pub fn default_session_templates() -> Vec<SessionTemplate> {
    let t = |id: &str, label: &str, layout: TemplateNode| SessionTemplate {
        id: id.to_owned(),
        label: label.to_owned(),
        layout,
        options: Vec::new(),
        ..SessionTemplate::default()
    };
    vec![
        t(
            "claude+editor",
            "Claude + editor",
            TemplateNode::Split {
                split: SplitDir::Row,
                ratios: vec![0.5, 0.5],
                children: vec![TemplateNode::session("claude"), TemplateNode::session("editor")],
            },
        ),
        t(
            "review",
            "Review",
            TemplateNode::Split {
                split: SplitDir::Row,
                ratios: vec![0.5, 0.5],
                children: vec![
                    TemplateNode::Session {
                        session: s("claude"),
                        name: None,
                        profile: Some(s("review")),
                        command: None,
                    },
                    TemplateNode::Split {
                        split: SplitDir::Column,
                        ratios: vec![0.75, 0.25],
                        children: vec![
                            TemplateNode::session("editor"),
                            TemplateNode::Session {
                                session: s("shell"),
                                name: None,
                                profile: None,
                                command: Some(s("git diff --stat origin/{base}...HEAD")),
                            },
                        ],
                    },
                ],
            },
        ),
        t("claude", "Claude", TemplateNode::session("claude")),
        t("editor", "Editor", TemplateNode::session("editor")),
        t("shell", "Shell", TemplateNode::session("shell")),
    ]
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
pub struct PluginsSettings {
    /// Unpacked plugin dirs loaded in dev mode (global only; still require grants).
    #[schemars(extend("x-kelta-scope" = ["global"]))]
    pub dev_paths: Vec<PathBuf>,
    pub disabled: Vec<PluginId>,
    /// `plugins.<id>` tables validated against each plugin's settings schema.
    #[serde(flatten)]
    pub settings: BTreeMap<String, serde_json::Value>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            app: AppSettings::default(),
            window: WindowSettings::default(),
            keys: KeysSettings::default(),
            terminal: TerminalSettings::default(),
            linux: LinuxSettings::default(),
            polling: PollingSettings::default(),
            notifications: NotificationSettings::default(),
            claude: ClaudeSettings::default(),
            editor: EditorSettings::default(),
            worktree: WorktreeSettings::default(),
            work: WorkSettings::default(),
            ports: PortsSettings::default(),
            reviews: ReviewsSettings::default(),
            tickets: TicketsSettings::default(),
            web: WebSettings::default(),
            performance: PerformanceSettings::default(),
            accounts: BTreeMap::new(),
            oauth: OAuthSettings::default(),
            session_templates: default_session_templates(),
            sources: Vec::new(),
            tools: Vec::new(),
            triggers: Vec::new(),
            commands: Vec::new(),
            workflows: Vec::new(),
            plugins: PluginsSettings::default(),
            env: BTreeMap::new(),
            themes: BTreeMap::new(),
        }
    }
}

impl Settings {
    /// Compiled defaults (the `Default` layer).
    pub fn defaults() -> Self {
        Self::default()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CodeHostBinding {
    pub account: AccountId,
    /// `"acme/shop"` | `"grp/sub/proj"`.
    pub repo: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct RepoConfig {
    pub id: String,
    /// `~` expanded.
    pub path: String,
    pub primary: bool,
    pub remote: String,
    pub base: String,
    pub code_host: Option<CodeHostBinding>,
}

impl Default for RepoConfig {
    fn default() -> Self {
        Self {
            id: String::new(),
            path: String::new(),
            primary: false,
            remote: "origin".into(),
            base: "main".into(),
            code_host: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ProjectV2Ref {
    pub owner: String,
    pub number: u32,
    #[serde(default = "default_status_field")]
    pub status_field: String,
}

fn default_status_field() -> String {
    "Status".into()
}

/// Tracker view; fields used depend on the account kind (SETTINGS §3).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct TrackerView {
    pub id: String,
    pub label: String,
    /// jira (required for jira).
    pub jql: Option<String>,
    /// jira: the board's filter narrows the view (ANDed with `jql`); columns from the board config.
    pub board_id: Option<u64>,
    /// jira: only tickets in these statuses (names); none or empty = every status the query lists.
    pub statuses: Option<Vec<String>>,
    /// redmine.
    pub project_id: Option<String>,
    /// redmine.
    pub query_id: Option<u64>,
    /// redmine: `me` (default) | `any`.
    pub assigned_to: Option<String>,
    /// redmine: `open` (default) | `closed` | `*`.
    pub status: Option<String>,
    /// github: `owner/name`.
    pub repo: Option<String>,
    /// github: search query.
    pub search: Option<String>,
    /// github Projects v2.
    pub project_v2: Option<ProjectV2Ref>,
    /// gitlab: `group/sub/proj`; gitea: `owner/name`; linear: project name.
    pub project: Option<String>,
    /// linear: team key (`ENG`).
    pub team: Option<String>,
    /// gitlab, gitea: `assigned_to_me` | `all`; linear: `assigned_to_me` (default) | `all`.
    pub scope: Option<String>,
    /// gitlab, gitea, linear (label names).
    pub labels: Option<Vec<String>>,
    /// gitlab scoped-label scope (default `workflow`).
    pub workflow_scope: Option<String>,
    /// Whose tickets; `None` = the provider fields above decide.
    pub who: Option<Who>,
    /// Only the current sprint / cycle / iteration (providers that support it).
    pub current_iteration: bool,
    /// Account of this view; `None` = the binding's account.
    pub account: Option<AccountId>,
    /// The source's `fields`, filled by kelta-core for the list call (not configured per view, #351).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[schemars(skip)]
    #[ts(skip)]
    pub fields: Vec<SourceField>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ColumnSpec {
    pub id: String,
    pub label: String,
    pub categories: Vec<StatusCategory>,
    pub names: Vec<String>,
}

/// `start` / `review` / `done` → TransitionTarget; overrides `work.on_*` targets for this board.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct StatusMap {
    pub start: Option<TransitionTarget>,
    pub review: Option<TransitionTarget>,
    pub done: Option<TransitionTarget>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct RepoMatch {
    pub component: Option<String>,
    pub label: Option<String>,
    #[serde(rename = "type")]
    pub kind: Option<String>,
}

impl RepoMatch {
    /// Every field set matches the ticket (case-insensitive); an empty match never matches.
    pub fn matches(&self, kind: Option<&str>, labels: &[String]) -> bool {
        if self.component.is_none() && self.label.is_none() && self.kind.is_none() {
            return false;
        }
        let has_label = |l: &str| labels.iter().any(|x| x.eq_ignore_ascii_case(l));
        self.component.as_deref().is_none_or(has_label)
            && self.label.as_deref().is_none_or(has_label)
            && self.kind.as_deref().is_none_or(|k| kind.is_some_and(|tk| tk.eq_ignore_ascii_case(k)))
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct RepoRule {
    #[serde(rename = "match")]
    pub r#match: RepoMatch,
    pub repo: String,
}

/// `[sources.tracker]`, and the deprecated `[project.tracker]`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct TrackerBinding {
    pub account: AccountId,
    pub views: Vec<TrackerView>,
    pub columns: Vec<ColumnSpec>,
    pub status_map: StatusMap,
    /// `[project.tracker]` only; a source uses `routes`.
    pub repo_rules: Vec<RepoRule>,
}

impl TrackerBinding {
    /// The account of a source built from this (deprecated `[project.tracker]`) block: its own, else
    /// its first view's; `None` when it names none at all (no source, so no tickets, anywhere).
    pub fn source_account(&self) -> Option<AccountId> {
        let views = self.views.iter().filter_map(|v| v.account.clone());
        std::iter::once(self.account.clone()).chain(views).find(|a| !a.as_str().is_empty())
    }
}

/// The steps of a board's tickets (#565): start, PR opened and merged, each moving to the `status_map`
/// target, else the `work.on_*` one (a `status_map` key wins, as Start work, `on_pr` and the merge resolve it).
pub fn effective_pipeline(tracker: &TrackerBinding, work: &WorkSettings) -> Vec<StepDef> {
    let map = &tracker.status_map;
    vec![
        StepDef {
            id: "implementing",
            on: PipelineEvent::WorkStarted,
            transition_to: map.start.clone().or_else(|| work.on_start.transition_to.clone()),
            comment: work.on_start.comment.clone(),
        },
        StepDef {
            id: "pr",
            on: PipelineEvent::PrOpened,
            transition_to: map.review.clone().or_else(|| work.on_pr.transition_to.clone()),
            comment: work.on_pr.comment.clone(),
        },
        StepDef {
            id: "done",
            on: PipelineEvent::Merged,
            transition_to: map.done.clone().or_else(|| work.on_merge.transition_to.clone()),
            comment: None,
        },
    ]
}

/// `[[sources.routes]]`: tickets matching `match` start in `project`'s `repo`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct SourceRoute {
    #[serde(rename = "match")]
    pub r#match: RepoMatch,
    /// Must be listed in the source's `projects`.
    pub project: ProjectId,
    pub repo: String,
    /// Picked per ticket in the Start sheet; replace the template's options.
    pub options: Vec<StartOption>,
}

/// `[[sources]]`: a ticket board, global, feeding zero or more projects (SETTINGS §2).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Source {
    pub id: String,
    pub label: String,
    /// Projects this board feeds; may be empty.
    pub projects: Vec<ProjectId>,
    /// `repo_rules` must stay empty: `routes` replace them.
    pub tracker: TrackerBinding,
    pub routes: Vec<SourceRoute>,
    /// Status name (as the tracker spells it) → colour of its chip, like a project `color`; unmapped
    /// statuses keep their category colour. A bad colour is dropped with a warning.
    #[schemars(extend("additionalProperties" = {"type": "string", "pattern": COLOR_PATTERN}))]
    pub status_colors: BTreeMap<String, String>,
    /// How this tracker marks a ticket blocked; unset follows the provider: flag on Jira, relation on
    /// Linear, status elsewhere.
    #[ts(optional)]
    pub blocked: Option<BlockedMarker>,
    /// Tracker fields shown on this source's tickets, rows and detail, when they have a value. An entry
    /// without an id is dropped with a warning.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<SourceField>>", optional)]
    pub fields: Vec<SourceField>,
    /// Status names (as the tracker spells them) that count as done for the Queue: my part is over, the
    /// ticket waits on something else (a deployment). Left out of Up next, Next up and New for you;
    /// Tickets still lists them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub waiting_statuses: Vec<String>,
    /// Status names (as the tracker spells them) where the ticket waits on someone else's review (QA,
    /// UAT): the Queue lists it, and its work item, under In flight. A status also in
    /// `waiting_statuses` waits to deploy.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub in_flight_statuses: Vec<String>,
}

/// A tracker field to show on the tickets.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SourceField {
    /// The tracker's field: a Jira field id (`customfield_10042`), a GitHub project field name.
    #[schemars(length(min = 1))]
    pub id: String,
    /// Shown before the value; empty shows the value alone.
    #[serde(default)]
    pub label: String,
}

/// How the tracker marks a ticket blocked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum BlockedMarker {
    /// The status name reads blocked, on hold, waiting or impediment.
    Status,
    /// The Jira flag (Impediment).
    Flag,
    /// A Linear blocked-by relation to an open issue.
    Relation,
    /// This label (case-insensitive).
    Label(String),
}

impl BlockedMarker {
    /// Flag on Jira, relation on Linear, status elsewhere.
    pub fn default_for(kind: TrackerKind) -> Self {
        match kind {
            TrackerKind::Jira => Self::Flag,
            TrackerKind::Linear => Self::Relation,
            _ => Self::Status,
        }
    }

    /// Whether `t` carries this marker; flag and relation are the provider's `Ticket.blocked`.
    pub fn on(&self, t: &Ticket) -> bool {
        match self {
            Self::Status => is_blocked_status(&t.status.name),
            Self::Flag | Self::Relation => t.blocked,
            Self::Label(l) => t.labels.iter().any(|x| x.eq_ignore_ascii_case(l)),
        }
    }

    /// Kelta can set and clear it on `kind`: statuses by transition, the rest by `Tracker::set_blocked`.
    pub fn writable(&self, kind: TrackerKind) -> bool {
        match self {
            Self::Status => true,
            Self::Flag => kind == TrackerKind::Jira,
            Self::Relation => false,
            Self::Label(_) => matches!(
                kind,
                TrackerKind::Jira
                    | TrackerKind::GithubIssues
                    | TrackerKind::GitlabIssues
                    | TrackerKind::GiteaIssues
            ),
        }
    }
}

impl Source {
    /// The binding a project sees: the tracker with this project's routes as `repo_rules`.
    pub fn binding_for(&self, project: &ProjectId) -> TrackerBinding {
        let rules = self.routes.iter().filter(|r| &r.project == project);
        TrackerBinding {
            repo_rules: rules
                .map(|r| RepoRule { r#match: r.r#match.clone(), repo: r.repo.clone() })
                .collect(),
            ..self.tracker.clone()
        }
    }
}

/// Same account and same set of views, each with its account resolved (what `tickets_key` hashes).
fn same_views(a: &TrackerBinding, b: &TrackerBinding) -> bool {
    let views = |t: &TrackerBinding| -> Vec<(AccountId, TrackerView)> {
        t.views.iter().map(|v| (v.account.clone().unwrap_or_else(|| t.account.clone()), v.clone())).collect()
    };
    let (x, y) = (views(a), views(b));
    a.account == b.account && x.len() == y.len() && x.iter().all(|v| y.contains(v))
}

fn same_board(a: &TrackerBinding, b: &TrackerBinding) -> bool {
    same_views(a, b) && a.columns == b.columns && a.status_map == b.status_map
}

/// Lowercase `[a-z0-9-]*`: runs of anything else become one `-`, none at either end (empty when
/// nothing is left; callers pick their own fallback).
pub fn slug(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_matches('-').to_owned()
}

/// `existing` plus the projects' deprecated `[project.tracker]` blocks (the migration and the read
/// path): a board equal to a source's (account, views, columns, status_map) joins it, the
/// project and its `repo_rules` as routes; another becomes a new source, labelled after its only
/// view or its account, plus ` · <project name>` when another source has the same views but
/// other columns or status_map. Ids are the label's slug, made unique with `-2`, `-3`, ….
/// An account-less block takes `source_account`; one without any account is skipped.
pub fn sources_from_trackers(existing: &[Source], projects: &[ProjectConfig]) -> Vec<Source> {
    let mut out = existing.to_vec();
    for p in projects {
        let Some(t) = &p.tracker else { continue };
        let Some(account) = t.source_account() else { continue };
        let tracker = TrackerBinding { account, repo_rules: Vec::new(), ..t.clone() };
        let i = match out.iter().position(|s| same_board(&s.tracker, &tracker)) {
            Some(i) => i,
            None => {
                out.push(Source { tracker, ..Source::default() });
                out.len() - 1
            }
        };
        let s = &mut out[i];
        if !s.projects.contains(&p.id) {
            s.projects.push(p.id.clone());
        }
        for r in &t.repo_rules {
            let route = SourceRoute {
                r#match: r.r#match.clone(),
                project: p.id.clone(),
                repo: r.repo.clone(),
                ..SourceRoute::default()
            };
            if !s.routes.contains(&route) {
                s.routes.push(route);
            }
        }
    }
    for i in existing.len()..out.len() {
        let t = &out[i].tracker;
        let mut label = match t.views.as_slice() {
            [v] if !v.label.is_empty() => v.label.clone(),
            [v] if !v.id.is_empty() => v.id.clone(),
            _ => t.account.to_string(),
        };
        if out.iter().enumerate().any(|(j, s)| j != i && same_views(&s.tracker, t)) {
            let first = projects.iter().find(|p| out[i].projects.first() == Some(&p.id));
            let name = first.map(|p| if p.name.is_empty() { p.id.to_string() } else { p.name.clone() });
            label = format!("{label} · {}", name.unwrap_or_default());
        }
        let base = Some(slug(&label)).filter(|s| !s.is_empty()).unwrap_or_else(|| "source".into());
        let (mut id, mut n) = (base.clone(), 2);
        while out.iter().any(|s| s.id == id) {
            id = format!("{base}-{n}");
            n += 1;
        }
        out[i].id = id;
        out[i].label = label;
    }
    out
}

/// A status or tag colour: `theme:<slot>` or a hex.
const COLOR_PATTERN: &str =
    r"^(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|theme:(bright-)?(red|green|yellow|blue|magenta|cyan))$";

/// A project colour (#650): its line (`line:<hue>`, `-cased` from the 7th project on), or a slot or hex
/// still read as before (a slot moves to its nearest line at startup).
const PROJECT_COLOR_PATTERN: &str = r"^(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|theme:(bright-)?(red|green|yellow|blue|magenta|cyan)|line:(teal|azure|cobalt|violet|orchid|silver)(-cased)?)$";

/// `[project]` table.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ProjectConfig {
    /// Must equal the file stem.
    pub id: ProjectId,
    pub name: String,
    /// The project's line: teal, azure, cobalt, violet, orchid or silver as `line:<hue>` (`line:<hue>-cased` when
    /// every hue is taken), set at creation in creation order. A legacy `theme:<slot>` or `#rrggbb` hex moves to
    /// its nearest line at startup, and the UI snaps it at read time until then (`#rgb` reads as `#rrggbb`).
    #[schemars(regex(pattern = PROJECT_COLOR_PATTERN))]
    pub color: Option<String>,
    /// 1-2 chars or sprite icon name.
    pub icon: Option<String>,
    pub default_template: Option<String>,
    /// Unset: the project has no deploy step (no "Then deploy to production" on approve); otherwise that checkbox's default.
    pub deploy_after_merge: Option<bool>,
    pub repos: Vec<RepoConfig>,
    /// Deprecated: boards live in the global `[[sources]]`. Still read for one release, and moved
    /// there at startup (SETTINGS §3).
    #[schemars(extend("deprecated" = true))]
    pub tracker: Option<TrackerBinding>,
}

/// Whole `projects/<id>.toml`: the `[project]` table plus project-scoped overrides of global keys.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[schemars(title = "Kelta project")]
pub struct ProjectFile {
    pub project: ProjectConfig,
    #[serde(flatten)]
    pub overrides: Settings,
}

/// Repo-local `.kelta/config.toml` allowed top-level keys (SETTINGS §4).
pub const REPO_ALLOWED_KEYS: &[&str] = &[
    "triggers",
    "session_templates",
    "commands",
    "worktree.include",
    "worktree.setup",
    "worktree.setup_blocking",
    "worktree.branch_template",
    "env",
    "claude.append_system_prompt",
    "editor.review_args",
];

/// Repo-local keys that are inert until trusted (`x-kelta-exec`).
pub const REPO_EXEC_KEYS: &[&str] = &[
    "triggers",
    "session_templates",
    "commands",
    "worktree.setup",
    "env",
    "claude.append_system_prompt",
    "editor.review_args",
];

/// Runtime overrides (env `KELTA__SECTION__KEY=value`, CLI `--set key=value`, `--safe-graphics`, `--config-dir`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RuntimeOverrides {
    /// Dotted key → TOML value text, in application order.
    pub sets: Vec<(String, String)>,
    pub safe_graphics: bool,
    pub config_dir: Option<PathBuf>,
}

impl RuntimeOverrides {
    /// Collect `KELTA__A__B=value` env vars (keys lowercased, `__` → `.`) plus CLI args.
    pub fn from_env_and_cli(
        env: impl IntoIterator<Item = (String, String)>,
        cli: &crate::dirs::CliArgs,
    ) -> Self {
        let mut sets: Vec<(String, String)> = env
            .into_iter()
            .filter_map(|(k, v)| {
                k.strip_prefix("KELTA__").map(|rest| (rest.to_lowercase().replace("__", "."), v))
            })
            .collect();
        sets.sort();
        for kv in &cli.sets {
            if let Some((k, v)) = kv.split_once('=') {
                sets.push((k.trim().to_owned(), v.trim().to_owned()));
            }
        }
        Self { sets, safe_graphics: cli.safe_graphics, config_dir: cli.config_dir.clone() }
    }
}

/// `settings_effective` result.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct EffectiveSettings {
    pub value: serde_json::Value,
    /// Dotted path → winning layer.
    pub sources: BTreeMap<String, Layer>,
}

/// `settings_layer_get` result.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct LayerDoc {
    pub path: PathBuf,
    pub value: serde_json::Value,
    pub text: String,
    /// Repo layer only.
    pub trusted: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ValidationIssue {
    pub path: String,
    pub message: String,
    pub line: Option<u32>,
    pub col: Option<u32>,
    /// A warning never blocks loading or saving the file.
    #[serde(default)]
    pub severity: Severity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    #[default]
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TrustInfo {
    pub path: PathBuf,
    pub hash: String,
    pub trusted: bool,
}

/// Change notification from `ConfigService::watch` (→ `settings.changed`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SettingsDiff {
    pub layers: Vec<Layer>,
    pub paths: Vec<String>,
    pub requires_restart: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocked_marker_parses_and_matches() {
        let s: Settings = toml::from_str(
            "[[sources]]\nid = \"a\"\nblocked = \"flag\"\n[[sources]]\nid = \"b\"\nblocked = { label = \"Blocked\" }\n[[sources]]\nid = \"c\"\n",
        )
        .unwrap();
        let m: Vec<_> = s.sources.iter().map(|s| s.blocked.clone()).collect();
        assert_eq!(m, [Some(BlockedMarker::Flag), Some(BlockedMarker::Label("Blocked".into())), None]);
        let mut t = Ticket { labels: vec!["blocked".into()], ..Ticket::default() };
        assert!(BlockedMarker::Label("Blocked".into()).on(&t));
        assert!(!BlockedMarker::Flag.on(&t));
        t.blocked = true;
        assert!(BlockedMarker::Flag.on(&t));
        t.status.name = "On hold".into();
        assert!(BlockedMarker::Status.on(&t));
        t.status.name = "In Progress".into();
        assert!(!BlockedMarker::Status.on(&t));
        assert_eq!(BlockedMarker::default_for(TrackerKind::Jira), BlockedMarker::Flag);
        assert_eq!(BlockedMarker::default_for(TrackerKind::GithubIssues), BlockedMarker::Status);
        assert!(!BlockedMarker::Relation.writable(TrackerKind::Linear));
        assert!(!BlockedMarker::Label("x".into()).writable(TrackerKind::Redmine));
    }

    #[test]
    fn work_solo_defaults_off_and_parses() {
        assert!(!WorkSettings::default().solo);
        let s: Settings = toml::from_str("[work]\nsolo = true\n").unwrap();
        assert!(s.work.solo);
    }

    #[test]
    fn tracker_views_defaults_off_and_round_trips() {
        assert!(!AppSettings::default().tracker_views);
        let s: Settings = toml::from_str("[app]\ntheme = \"dark\"\n").unwrap();
        assert!(!s.app.tracker_views);
        let s: Settings = toml::from_str("[app]\ntracker_views = true\n").unwrap();
        assert!(s.app.tracker_views);
        assert_eq!(serde_json::from_value::<Settings>(serde_json::to_value(&s).unwrap()).unwrap(), s);
    }

    #[test]
    fn effective_pipeline_falls_back_to_status_map_and_on_targets() {
        let targets = |p: &[StepDef]| p.iter().map(|d| d.transition_to.clone()).collect::<Vec<_>>();
        let cat = |category| Some(TransitionTarget::Category { category });
        let name = |n: &str| Some(TransitionTarget::Name { name: n.into() });
        let work = WorkSettings::default();
        let p = effective_pipeline(&TrackerBinding::default(), &work);
        assert_eq!(p.iter().map(|d| d.id).collect::<Vec<_>>(), ["implementing", "pr", "done"]);
        assert_eq!(
            targets(&p),
            [cat(StatusCategory::InProgress), cat(StatusCategory::InReview), cat(StatusCategory::Done)]
        );
        assert_eq!((p[0].comment.as_deref(), p[1].comment.as_deref()), (None, Some("PR: {pr.url}")));
        assert_eq!(p[2].on, PipelineEvent::Merged);
        let set = TrackerBinding {
            status_map: StatusMap { start: None, review: name("In Review"), done: name("Shipped") },
            ..TrackerBinding::default()
        };
        assert_eq!(
            targets(&effective_pipeline(&set, &work)),
            [cat(StatusCategory::InProgress), name("In Review"), name("Shipped")]
        );
    }

    #[test]
    fn defaults_serialize_and_parse_back() {
        let d = Settings::defaults();
        let v = serde_json::to_value(&d).unwrap();
        let back: Settings = serde_json::from_value(v).unwrap();
        assert_eq!(back, d);
        assert_eq!(d.terminal.max_live_views, 2);
        assert_eq!(d.editor.presets.len(), 6);
        assert_eq!(d.session_templates.len(), 5);
    }

    #[test]
    fn linux_modifier_defaults_to_ctrl_shift_and_reads_super() {
        assert_eq!(KeysSettings::default().linux_modifier, LinuxModifier::CtrlShift);
        assert_eq!(serde_json::to_value(LinuxModifier::CtrlShift).unwrap(), "ctrl_shift");
        let k: KeysSettings =
            serde_json::from_value(serde_json::json!({ "linux_modifier": "super" })).unwrap();
        assert_eq!(k.linux_modifier, LinuxModifier::Super);
        assert_eq!(serde_json::to_value(LinuxModifier::Super).unwrap(), "super");
    }

    #[test]
    fn example_global_config_parses() {
        let text = r#"
[app]
theme = "system"

[window]
decorations = "auto"

[keys]
prefix = "ctrl+shift+space"
[keys.bindings]
"palette.open" = ["mod+k"]

[terminal]
font_family = "JetBrains Mono, monospace"
font_size = 13
renderer = "auto"
max_live_views = 4
shift_enter = { claude = "esc-cr", default = "passthrough" }
osc52 = "read-write"

[linux.graphics]
auto_nvidia = true

[notifications]
quiet_hours = "22:00-08:00"

[claude]
binary = "claude"
[claude.profiles.default]
model = "opus"
effort = "high"
permission_mode = "acceptEdits"

[editor]
default = "nvim"
follow_claude_edits = "reload"

[accounts.jira-acme]
kind = "jira"
base_url = "https://acme.atlassian.net"
email = "me@acme.com"
secret = "keyring:jira-acme"

[accounts.github-work]
kind = "github"
secret = "gh-cli"

[[tools]]
id = "lazydocker"
label = "Docker"
kind = "pty"
command = "lazydocker"
cwd = "{repo.path|project.root}"
check = ["lazydocker", "--version"]
install_hint = "brew install lazydocker"

[[tools]]
id = "isl"
label = "Sapling ISL"
kind = "web"
start = { command = "sl", args = ["web", "--no-open", "--foreground", "--json", "--port", "{port}", "--cwd", "{repo.path}"], ready = { stdout_json = "url" }, ready_timeout_ms = 10000, stop = { signal = "TERM", grace_ms = 3000 } }
embed = "auto"
url_is_secret = true

[[triggers]]
id = "claude-needs-me"
on = "session.status_changed"
match = { "payload.status" = ["needs_input", "waiting_user"], "session.visible" = false }
do = [ { action = "notify", title = "{project.name}", body = "{payload.preview}", urgency = "critical" } ]

[[triggers]]
id = "done-on-merge"
on = "pr.merged"
match = { "payload.linked_tickets" = "re:.+" }
do = [
  { action = "transition_ticket", to_category = "done" },
  { action = "prompt", text = "Remove worktree?", yes = [ { action = "command", id = "kelta.work.finish" } ] },
]

[plugins]
dev_paths = []
[plugins.sprint-burndown]
view_id = "sprint"
"#;
        let s: Settings = toml::from_str(text).unwrap();
        assert_eq!(s.terminal.osc52, Osc52::ReadWrite);
        assert_eq!(s.accounts.len(), 2);
        assert_eq!(s.triggers.len(), 2);
        assert!(s.plugins.settings.contains_key("sprint-burndown"));
        assert_eq!(s.claude.profiles["default"].permission_mode, Some(PermissionMode::AcceptEdits));
    }

    #[test]
    fn example_orchestrator_config_parses() {
        let s: Settings = toml::from_str(include_str!("../../../examples/orchestrator/config.toml")).unwrap();
        assert_eq!(
            s.workflows.iter().map(|w| w.id.as_str()).collect::<Vec<_>>(),
            ["build-ticket", "fan-out"]
        );
        assert_eq!(s.workflows[1].on, crate::ext::WorkflowOn::Global);
        assert_eq!(s.triggers.len(), 4);
    }

    #[test]
    fn example_project_file_parses() {
        let text = r##"
[project]
id = "shop"
name = "Shop"
color = "#e07a5f"
icon = "S"
default_template = "claude+editor"

[[project.repos]]
id = "api"
path = "~/code/shop-api"
primary = true
remote = "origin"
base = "main"
code_host = { account = "github-work", repo = "acme/shop-api" }

[project.tracker]
account = "jira-acme"
views = [
  { id = "mine", label = "My open", jql = "project = SHOP" },
]
columns = [
  { id = "todo", label = "To do", categories = ["todo"] },
  { id = "review", label = "Review", names = ["In Review", "Code Review"] },
]
status_map = { start = { category = "in_progress" }, review = { name = "In Review" }, done = { category = "done" } }
repo_rules = [ { match = { component = "frontend" }, repo = "web" } ]

[env]
DATABASE_URL = "postgres://localhost/shop_dev"
[worktree]
setup = ["pnpm install --frozen-lockfile"]
[claude.profiles.default]
model = "sonnet"
[[tools]]
id = "lazydocker"
enabled = true
"##;
        let p: ProjectFile = toml::from_str(text).unwrap();
        assert_eq!(p.project.id.as_str(), "shop");
        assert_eq!(p.overrides.worktree.setup.len(), 1);
        assert_eq!(p.overrides.claude.profiles["default"].model, "sonnet");
        let tracker = p.project.tracker.unwrap();
        assert_eq!(tracker.status_map.review, Some(TransitionTarget::Name { name: "In Review".into() }));
    }

    #[test]
    fn repo_match_on_component_label_and_type() {
        let labels = vec!["Frontend".to_owned()];
        let m = |c: Option<&str>, l: Option<&str>, k: Option<&str>| RepoMatch {
            component: c.map(Into::into),
            label: l.map(Into::into),
            kind: k.map(Into::into),
        };
        assert!(m(Some("frontend"), None, None).matches(None, &labels), "components match labels");
        assert!(m(None, Some("FRONTEND"), None).matches(None, &labels));
        assert!(m(None, None, Some("bug")).matches(Some("Bug"), &[]));
        assert!(!m(None, None, Some("bug")).matches(None, &labels));
        assert!(!m(Some("frontend"), None, Some("bug")).matches(Some("Story"), &labels), "every field");
        assert!(!m(None, None, None).matches(Some("Bug"), &labels), "an empty match never matches");
    }

    fn tracked(id: &str, name: &str, t: TrackerBinding) -> ProjectConfig {
        ProjectConfig {
            id: ProjectId::new(id),
            name: name.into(),
            tracker: Some(t),
            ..ProjectConfig::default()
        }
    }

    #[test]
    fn same_board_merges_into_one_source_with_both_projects_and_routes() {
        let a = crate::samples::tracker_binding();
        let mut b = a.clone();
        b.repo_rules[0].repo = "api".into();
        let out = sources_from_trackers(&[], &[tracked("web", "Web", a.clone()), tracked("api", "Api", b)]);
        assert_eq!(out.len(), 1, "{out:?}");
        let s = &out[0];
        assert_eq!(s.projects, vec![ProjectId::new("web"), ProjectId::new("api")]);
        assert_eq!((s.label.as_str(), s.id.as_str()), ("My open", "my-open"));
        assert!(s.tracker.repo_rules.is_empty());
        assert_eq!(s.routes.len(), 2);
        assert_eq!(s.binding_for(&ProjectId::new("web")), a);
        assert_eq!(s.binding_for(&ProjectId::new("api")).repo_rules[0].repo, "api");
    }

    #[test]
    fn same_views_other_columns_stay_two_labelled_sources() {
        let a = crate::samples::tracker_binding();
        let mut b = a.clone();
        b.columns.clear();
        let mut c = a.clone();
        c.status_map.done = None;
        let out = sources_from_trackers(
            &[],
            &[tracked("web", "Web", a), tracked("api", "Api", b), tracked("cli", "", c)],
        );
        let labels: Vec<(&str, &str)> = out.iter().map(|s| (s.id.as_str(), s.label.as_str())).collect();
        assert_eq!(
            labels,
            vec![
                ("my-open-web", "My open · Web"),
                ("my-open-api", "My open · Api"),
                ("my-open-cli", "My open · cli")
            ]
        );
    }

    #[test]
    fn multi_view_source_is_labelled_after_its_account_and_ids_stay_unique() {
        let mut a = crate::samples::tracker_binding();
        a.views.push(TrackerView { id: "team".into(), label: "Team".into(), ..TrackerView::default() });
        let taken = Source { id: "jira-acme".into(), label: "x".into(), ..Source::default() };
        let out = sources_from_trackers(std::slice::from_ref(&taken), &[tracked("web", "Web", a)]);
        assert_eq!((out[1].id.as_str(), out[1].label.as_str()), ("jira-acme-2", "jira-acme"));
    }

    #[test]
    fn an_account_less_block_takes_its_first_view_account_and_one_with_none_is_skipped() {
        let mut a = crate::samples::tracker_binding();
        let acc = a.account.clone();
        a.account = AccountId::default();
        a.views[0].account = Some(acc.clone());
        let out = sources_from_trackers(&[], &[tracked("web", "Web", a.clone())]);
        assert_eq!(out[0].tracker.account, acc);
        assert_eq!(sources_from_trackers(&out, &[tracked("web", "Web", a.clone())]), out, "idempotent");
        a.views[0].account = None;
        assert!(sources_from_trackers(&[], &[tracked("web", "Web", a)]).is_empty());
    }

    #[test]
    fn existing_equal_source_absorbs_the_project_and_a_rerun_is_a_no_op() {
        let a = crate::samples::tracker_binding();
        let first = sources_from_trackers(&[], &[tracked("web", "Web", a.clone())]);
        assert_eq!(sources_from_trackers(&first, &[tracked("web", "Web", a.clone())]), first);
        let joined = sources_from_trackers(&first, &[tracked("api", "Api", a)]);
        assert_eq!(joined.len(), 1);
        assert_eq!(joined[0].id, first[0].id);
        assert_eq!(joined[0].projects, vec![ProjectId::new("web"), ProjectId::new("api")]);
    }
}
