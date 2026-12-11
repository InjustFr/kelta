pub mod bench;
pub mod bridge;
pub mod shutdown;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use kelta_core::Core;
use kelta_core::sessions::QuitPlan;
use kelta_proto::api::CoreApi;
use kelta_proto::api::SettingsSource;
use kelta_proto::api::UiBridge;
use kelta_proto::ctl::CtlCommand;
use kelta_proto::dirs::CliArgs;
use kelta_proto::events::{BusEvent, Toast, UiEvent, bus};
use kelta_proto::ids::{ProjectId, TabId};
use kelta_proto::settings::Decorations;
use tauri::webview::{PageLoadEvent, PageLoadPayload};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

use crate::platform::decorations;
use crate::platform::geometry::{self, Geometry};
use bridge::TauriBridge;

pub const MAIN_WINDOW: &str = "main";

pub const DETACHED_PREFIX: &str = "detached-";

static EFFECTIVE_DECORATIONS: parking_lot::Mutex<Option<decorations::Effective>> =
    parking_lot::Mutex::new(None);

pub fn effective_decorations() -> Option<Decorations> {
    EFFECTIVE_DECORATIONS.lock().map(|e| match e {
        decorations::Effective::Native => Decorations::Native,
        decorations::Effective::None => Decorations::None,
        decorations::Effective::Custom => Decorations::Custom,
    })
}

pub(crate) fn core(app: &AppHandle) -> Option<Arc<Core>> {
    app.try_state::<Arc<Core>>().map(|s| s.inner().clone())
}

fn env(k: &str) -> Option<String> {
    std::env::var(k).ok()
}

fn background_mode(app: &AppHandle) -> bool {
    core(app).is_some_and(|c| {
        decorations::closes_to_background(
            c.config().effective(None).window.close_behavior,
            cfg!(target_os = "macos"),
        )
    })
}

pub fn setup(app: &mut tauri::App, core: Arc<Core>) -> Result<(), Box<dyn std::error::Error>> {
    let _ = &core;
    bench::started();
    kelta_proto::i18n::set_os_language(os_language());
    #[cfg(target_os = "macos")]
    {
        app.set_menu(app_menu(app.handle(), core.config().effective(None).app.language)?)?;
        // The predefined Quit item calls NSApp terminate:, which exits without RunEvent::Exit
        // (no Core::shutdown). Route our own item through app.exit instead.
        app.on_menu_event(|app, ev| match ev.id().as_ref() {
            "quit" if !quit_asks(app) => quit(app),
            "close_window" => {
                let windows = app.webview_windows();
                let focused = windows.values().find(|w| w.is_focused().unwrap_or(false));
                if let Some(w) = focused.or_else(|| windows.get(MAIN_WINDOW)) {
                    let _ = w.close();
                }
            }
            _ => {}
        });
        // Dock Quit and logout send terminate:: ask like Cmd+Q (#311). Only the question cancels it:
        // cancelling a logout aborts the logout. Otherwise the terminate waits (the run loop keeps
        // answering the window getters) while the shutdown runs off the main thread, then the process ends.
        let handle = app.handle().clone();
        crate::platform::dock::on_should_terminate(move || {
            use crate::platform::dock::Reply;
            if shutdown::started() {
                Reply::Later
            } else if quit_asks(&handle) {
                Reply::Cancel
            } else {
                quit_ending(&handle, shutdown::End::Terminate);
                Reply::Later
            }
        });
    }
    create(app.handle())?;
    restore_detached(app.handle());
    Ok(())
}

fn on_page_load(w: WebviewWindow, p: PageLoadPayload<'_>) {
    if matches!(p.event(), PageLoadEvent::Started)
        && let Some(b) = w.app_handle().try_state::<Arc<TauriBridge>>()
    {
        b.clear_subscribers(w.label());
        if let Some(c) = core(w.app_handle()) {
            c.detach_views_of(w.label());
        }
    }
}

fn create(app: &AppHandle) -> Result<WebviewWindow, Box<dyn std::error::Error>> {
    let core = core(app).ok_or("core not started")?;
    let s = core.config().effective(None);
    let eff = decorations::decide(s.window.decorations, cfg!(target_os = "linux"), &env);

    let mut b = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
        .title("Kelta")
        .inner_size(geometry::DEFAULT_WIDTH, geometry::DEFAULT_HEIGHT)
        .min_inner_size(geometry::MIN_WIDTH, geometry::MIN_HEIGHT)
        .decorations(!eff.undecorated())
        .on_page_load(on_page_load);
    // The native handler eats in-page dragover/drop on macOS (#341, #480): file drops come through platform::webview's
    // hook there (#549); on Linux it only takes file drops (#524).
    #[cfg(target_os = "macos")]
    {
        b = b.disable_drag_drop_handler();
    }

    #[cfg(target_os = "macos")]
    if eff == decorations::Effective::Custom {
        b = b.decorations(true).title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    }

    let saved = s.window.restore_geometry.then(|| geometry::load(&core.dirs().data)).flatten();
    let maximized = saved.is_some_and(|g| g.maximized);
    if let Some(g) = saved.filter(|g| g.visible_on(&monitors(app))) {
        b = b.inner_size(g.width, g.height).position(g.x, g.y);
    }
    let win = b.build()?;
    *EFFECTIVE_DECORATIONS.lock() = Some(eff);
    if maximized {
        let _ = win.maximize();
    }
    crate::platform::webview::configure(&win);
    tracing::info!(decorations = eff.as_str(), "main window created");
    Ok(win)
}

/// Window label of a detached tab (labels take `a-zA-Z0-9-/:_`).
fn detached_label(tab: &TabId) -> String {
    let id: String =
        tab.as_str().chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
    format!("{DETACHED_PREFIX}{id}")
}

pub(crate) fn open_detached(
    app: &AppHandle,
    project: &ProjectId,
    tab: &TabId,
) -> Result<(), Box<dyn std::error::Error>> {
    let label = detached_label(tab);
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let core = core(app).ok_or("core not started")?;
    let title = core.layout_get(project).ok().and_then(|l| l.tabs.into_iter().find(|t| &t.id == tab));
    let shows = serde_json::json!({ "project_id": project, "tab_id": tab });
    let mut b = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(title.map_or_else(|| "Kelta".to_owned(), |t| format!("{} — Kelta", t.title)))
        .inner_size(geometry::DEFAULT_WIDTH, geometry::DEFAULT_HEIGHT)
        .min_inner_size(geometry::MIN_WIDTH, geometry::MIN_HEIGHT)
        .initialization_script(format!("window.__KELTA_DETACHED__ = {shows};"))
        .on_page_load(on_page_load);
    #[cfg(target_os = "macos")]
    {
        b = b.disable_drag_drop_handler();
    }
    let saved = core
        .config()
        .effective(None)
        .window
        .restore_geometry
        .then(|| geometry::load_detached(&core.dirs().data).remove(&label))
        .flatten();
    if let Some(g) = saved.filter(|g| g.visible_on(&monitors(app))) {
        b = b.inner_size(g.width, g.height).position(g.x, g.y);
    }
    let win = b.build()?;
    if saved.is_some_and(|g| g.maximized) {
        let _ = win.maximize();
    }
    crate::platform::webview::configure(&win);
    Ok(())
}

fn restore_detached(app: &AppHandle) {
    let Some(c) = core(app) else { return };
    for p in c.project_list().into_iter().filter(|p| p.open) {
        let Ok(l) = c.layout_get(&p.id) else { continue };
        for t in l.tabs.iter().filter(|t| t.detached) {
            if let Err(e) = open_detached(app, &p.id, &t.id) {
                tracing::warn!(tab = %t.id, "cannot reopen a detached window: {e}");
            }
        }
    }
}

fn monitors(app: &AppHandle) -> Vec<(f64, f64, f64, f64)> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let f = m.scale_factor();
            let (p, s) = (m.position(), m.size());
            (f64::from(p.x) / f, f64::from(p.y) / f, f64::from(s.width) / f, f64::from(s.height) / f)
        })
        .collect()
}

pub(crate) fn quit(app: &AppHandle) {
    quit_ending(app, shutdown::End::Exit);
}

fn quit_ending(app: &AppHandle, end: shutdown::End) {
    save_geometries(app); // app.exit does not send CloseRequested
    match core(app) {
        Some(c) => shutdown::begin(app, c, end),
        None => app.exit(0),
    }
}

fn quit_asks(app: &AppHandle) -> bool {
    let Some(c) = core(app) else { return false };
    match c.quit_plan() {
        QuitPlan::Keep => false,
        QuitPlan::Stop => {
            c.stop_sessions_on_quit();
            false
        }
        QuitPlan::Ask { live, busy } => {
            let Some(b) = app.try_state::<Arc<TauriBridge>>() else { return false };
            b.emit(UiEvent::QuitRequested { live, busy });
            true
        }
    }
}

/// The UI's close handler (it prevents the default close, which Tauri would otherwise finish
/// right after the handler whatever Rust does in `CloseRequested`): the quit question, or close.
/// Out of background mode, closing the main window quits even with detached windows open.
pub(crate) fn close_requested(app: &AppHandle) {
    if background_mode(app) {
        if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
            let _ = w.destroy();
        }
    } else if !quit_asks(app) {
        quit(app);
    }
}

fn save_main_geometry(app: &AppHandle) {
    if let Some(c) = core(app)
        && c.config().effective(None).window.restore_geometry
        && let Some(w) = app.get_webview_window(MAIN_WINDOW)
        && let Some(g) = geometry_of(&w.as_ref().window(), geometry::load(&c.dirs().data))
    {
        geometry::save(&c.dirs().data, &g);
    }
}

fn save_geometries(app: &AppHandle) {
    save_main_geometry(app);
    let Some(c) = core(app) else { return };
    if !c.config().effective(None).window.restore_geometry {
        return;
    }
    let data = &c.dirs().data;
    let mut prev = geometry::load_detached(data);
    let map = app
        .webview_windows()
        .into_iter()
        .filter(|(label, _)| label.starts_with(DETACHED_PREFIX))
        .filter_map(|(label, w)| {
            let g = geometry_of(&w.as_ref().window(), prev.remove(&label))?;
            Some((label, g))
        })
        .collect();
    geometry::save_detached(data, &map);
}

fn geometry_of(win: &Window, prev: Option<Geometry>) -> Option<Geometry> {
    let (Ok(pos), Ok(size), Ok(f)) = (win.outer_position(), win.inner_size(), win.scale_factor()) else {
        return None;
    };
    let maximized = win.is_maximized().unwrap_or(false);
    Some(match (maximized, prev) {
        (true, Some(p)) => Geometry { maximized: true, ..p },
        _ => {
            let PhysicalPosition { x, y } = pos;
            let PhysicalSize { width, height } = size;
            Geometry {
                x: f64::from(x) / f,
                y: f64::from(y) / f,
                width: f64::from(width) / f,
                height: f64::from(height) / f,
                maximized,
            }
        }
    })
}

pub(crate) fn raise(app: &AppHandle) {
    let Some(w) = app.get_webview_window(MAIN_WINDOW) else {
        if let Err(e) = create(app) {
            tracing::error!("cannot recreate window: {e}");
        }
        return;
    };
    let _ = w.show();
    let _ = w.unminimize();
    // shortcut: focus request only; an XDG activation token is consumed by GTK at process start,
    // so a hotkey-launched second instance cannot pass it to the running one. Upgrade when
    // CtlCommand::Toggle carries the token.
    let _ = w.set_focus();
}

pub(crate) fn toggle(app: &AppHandle) {
    match app.get_webview_window(MAIN_WINDOW) {
        Some(w) if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) => {
            let _ = w.hide();
        }
        _ => raise(app),
    }
}

pub(crate) fn reload_url(current: Option<Url>, safe: bool) -> Option<Url> {
    let mut url = current?;
    let has_safe = url.query_pairs().any(|(k, _)| k == "safe");
    if safe == has_safe {
        return None;
    }
    let keep: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| k != "safe")
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    url.set_query(None);
    {
        let mut q = url.query_pairs_mut();
        q.extend_pairs(keep.iter().map(|(k, v)| (k.as_str(), v.as_str())));
        if safe {
            q.append_pair("safe", "1");
        }
    }
    if url.query() == Some("") {
        url.set_query(None);
    }
    Some(url)
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    if window.label() != MAIN_WINDOW {
        match event {
            WindowEvent::Destroyed => {
                if let Some(b) = app.try_state::<Arc<TauriBridge>>() {
                    b.clear_subscribers(window.label());
                }
                if let Some(c) = core(app) {
                    c.detach_views_of(window.label());
                }
            }
            WindowEvent::Focused(focused) => {
                if let Some(c) = core(app) {
                    c.publish(BusEvent::new(
                        bus::APP_FOCUS_CHANGED,
                        serde_json::json!({ "focused": focused }),
                    ));
                }
            }
            _ => {}
        }
        return;
    }
    match event {
        // The UI's close handler decides (`close_requested`): Tauri already prevents the close
        // while it listens, and finishes it itself unless the handler prevents the default.
        WindowEvent::CloseRequested { .. } => save_main_geometry(app),
        WindowEvent::Focused(focused) => {
            if let Some(c) = core(app) {
                c.publish(BusEvent::new(bus::APP_FOCUS_CHANGED, serde_json::json!({ "focused": focused })));
            }
            if *focused {
                crate::platform::update::auto_check(app);
            }
        }
        WindowEvent::Destroyed => {
            if bench::enabled() {
                bench::mark("window_closed", 1.0);
            }
            if let Some(b) = app.try_state::<Arc<TauriBridge>>() {
                b.clear_subscribers(MAIN_WINDOW);
            }
            if let Some(c) = core(app) {
                if app.webview_windows().keys().all(|l| l == MAIN_WINDOW) {
                    c.detach_all_views();
                } else {
                    c.detach_views_of(MAIN_WINDOW);
                }
            }
        }
        _ => {}
    }
}

pub fn on_run_event(app: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::ExitRequested { code: None, api, .. } if background_mode(app) => api.prevent_exit(),
        RunEvent::ExitRequested { .. } => save_geometries(app),
        RunEvent::Exit => {
            if let Some(c) = core(app) {
                shutdown::block_on_shutdown(c);
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => raise(app),
        _ => {}
    }
}

fn second_instance_paths(argv: &[String], cwd: &str) -> Vec<PathBuf> {
    CliArgs::parse(argv.get(1..).unwrap_or_default())
        .open
        .into_iter()
        .map(|p| if p.is_absolute() { p } else { Path::new(cwd).join(p) })
        .collect()
}

pub fn on_second_instance(app: &AppHandle, argv: Vec<String>, cwd: String) {
    crate::platform::launch_succeeded();
    raise(app);
    let Some(c) = core(app) else { return };
    let paths = second_instance_paths(&argv, &cwd);
    if paths.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        for path in paths {
            if let Err(e) = c.ctl(CtlCommand::Open { path }).await {
                c.toast(Toast::error(format!("Opening the folder failed: {}", e.message)));
            }
        }
    });
}

/// The OS language tag for `Language::System`: AppKit's first preferred language on macOS (a Finder launch
/// has no `LANG`), else `LC_ALL` / `LANG`.
fn os_language() -> String {
    #[cfg(target_os = "macos")]
    {
        use objc2::{class, msg_send, rc::Retained};
        use objc2_foundation::{NSArray, NSString};
        // SAFETY: plain Foundation class methods; `preferredLanguages` is a non-nil NSArray of NSString.
        let first = unsafe {
            let langs: Retained<NSArray<NSString>> = msg_send![class!(NSLocale), preferredLanguages];
            langs.firstObject().map(|s| s.to_string())
        };
        if let Some(tag) = first {
            return tag;
        }
    }
    ["LC_ALL", "LANG"]
        .iter()
        .find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty()))
        .unwrap_or_default()
}

/// macOS app menu replacing Tauri's default (Cmd+H/M/Q are intentional). AppKit gives menu key
/// equivalents before the webview sees the keydown, so a menu key shadows the keymap: Cmd+W is
/// left to `pane.close` (#324) and Close Window takes Cmd+Shift+W (see `MENU_KEYS`).
#[cfg(target_os = "macos")]
fn app_menu(
    app: &AppHandle,
    lang: kelta_proto::settings::Language,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use kelta_proto::i18n::tr;
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem as P, Submenu};
    let kelta = Submenu::with_items(
        app,
        "Kelta",
        true,
        &[
            &P::about(app, None, None)?,
            &P::separator(app)?,
            &P::hide(app, None)?,
            &P::hide_others(app, None)?,
            &P::show_all(app, None)?,
            &P::separator(app)?,
            &MenuItem::with_id(app, "quit", tr(lang, "Quit Kelta"), true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        tr(lang, "Edit"),
        true,
        &[
            &P::undo(app, None)?,
            &P::redo(app, None)?,
            &P::separator(app)?,
            &P::cut(app, None)?,
            &P::copy(app, None)?,
            &P::paste(app, None)?,
            &P::select_all(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        tr(lang, "Window"),
        true,
        &[
            &P::minimize(app, None)?,
            &P::maximize(app, None)?,
            &MenuItem::with_id(
                app,
                "close_window",
                tr(lang, "Close Window"),
                true,
                Some("CmdOrCtrl+Shift+W"),
            )?,
        ],
    )?;
    Menu::with_items(app, &[&kelta, &edit, &window])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Key equivalents of `app_menu` that never reach the webview, in keymap chord syntax (the
    /// Edit items are left out: they send copy:/paste:/… to the webview itself).
    const MENU_KEYS: &[&str] = &["cmd+q", "cmd+h", "cmd+alt+h", "cmd+m", "cmd+shift+w"];

    #[test]
    fn app_menu_keys_leave_default_bindings_to_the_keymap() {
        for a in kelta_proto::actions::ACTIONS {
            for k in a.mac {
                assert!(!MENU_KEYS.contains(k), "{k} of {} is eaten by the app menu", a.id);
            }
        }
        assert!(kelta_proto::actions::find("pane.close").is_some_and(|a| a.mac == ["cmd+w"]));
    }

    fn u(s: &str) -> Option<Url> {
        Url::parse(s).ok()
    }

    #[test]
    fn reload_url_adds_and_drops_safe() {
        let plain = u("tauri://localhost/index.html");
        let safe = u("tauri://localhost/index.html?safe=1");
        assert_eq!(reload_url(plain.clone(), true), safe);
        assert_eq!(reload_url(safe.clone(), false), plain);
        assert_eq!(reload_url(plain, false), None);
        assert_eq!(reload_url(safe, true), None);
        assert_eq!(reload_url(u("http://x/?a=1"), true), u("http://x/?a=1&safe=1"));
        assert_eq!(reload_url(None, true), None);
    }

    #[test]
    fn detached_labels_fit_the_capability() {
        assert_eq!(detached_label(&TabId::new("tab-1a2b")), "detached-tab-1a2b");
        assert_eq!(detached_label(&TabId::new("t.x/é")), "detached-t_x__");
    }

    /// macOS leaves drag and drop to the page (#341 pane moves, #480): the native handler would eat it there.
    /// Linux keeps it for file drops onto terminals (#524): wry's GTK handler only takes file-list drags.
    /// macOS file drops reach terminals through `platform::webview::configure`'s `performDragOperation:` hook,
    /// installed per window (#549).
    #[test]
    fn macos_windows_leave_drag_and_drop_to_the_page() {
        let src = include_str!("mod.rs").split("#[cfg(test)]").next().unwrap();
        let builders: Vec<&str> = src.split("WebviewWindowBuilder::new(").skip(1).collect();
        assert_eq!(builders.len(), 2, "main and detached windows");
        for b in builders {
            let (setup, after) = b.split_at(b.find(".build()?").unwrap());
            assert_eq!(
                setup.matches("disable_drag_drop_handler").count(),
                1,
                "one handler switch per window"
            );
            let at = setup
                .find("b = b.disable_drag_drop_handler();")
                .expect("a window keeps Tauri's drag-drop handler on macOS");
            let before = setup[..at].trim_end().strip_suffix('{').expect("the call sits in a block");
            assert!(
                before.trim_end().ends_with("#[cfg(target_os = \"macos\")]"),
                "the drag-drop handler is off outside macOS too"
            );
            let built = &after[..after.find("Ok(").unwrap()];
            assert!(
                built.contains("crate::platform::webview::configure(&win);"),
                "the macOS file-drop hook is installed on this window (#549)"
            );
        }
    }

    #[test]
    fn second_instance_paths_are_absolute() {
        let argv = ["kelta", "--safe-graphics", "repo", "/abs"].map(String::from);
        assert_eq!(
            second_instance_paths(&argv, "/work"),
            [PathBuf::from("/work/repo"), PathBuf::from("/abs")]
        );
    }
}
