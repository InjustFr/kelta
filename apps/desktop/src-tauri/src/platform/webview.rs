//! Per-webview platform hooks (ARCHITECTURE §12.4, §13):
//! - Linux: WebKitGTK `CacheModel::DocumentViewer` (smaller resident caches) and a
//!   `web-process-terminated` reload.
//! - Linux: Super sets GDK_META_MASK on key events, so the page sees it as `metaKey` (#541).
//! - macOS: a `webViewWebContentProcessDidTerminate:` handler added to wry's navigation delegate
//!   (reload) and the WebContent pid (via `_webProcessIdentifier`) for `perf_snapshot`.
//! - macOS: file drops (#549): wry's `performDragOperation:` is wrapped so a drop carrying Finder paths also reaches
//!   the page as `kelta:file-drop` (Tauri's handler stays off, #480).

use std::time::{Duration, Instant};

use parking_lot::Mutex;

use tauri::{Runtime, WebviewWindow};

/// Reloads allowed after WebContent terminations before giving up (a crash loop would otherwise
/// spin; the launch crash guard and the diagnostics pane take over).
pub const MAX_AUTO_RELOADS: u32 = 5;

/// A page that survived this long since the last auto reload ends the crash streak.
const STABLE: Duration = Duration::from_secs(60);

/// (reloads in the current streak, time of the last one)
static RELOADS: Mutex<(u32, Option<Instant>)> = Mutex::new((0, None));

/// True while another automatic reload is still allowed.
pub fn allow_reload() -> bool {
    budget(&mut RELOADS.lock(), Instant::now())
}

fn budget(st: &mut (u32, Option<Instant>), now: Instant) -> bool {
    if st.1.is_some_and(|t| now.duration_since(t) > STABLE) {
        st.0 = 0;
    }
    st.1 = Some(now);
    st.0 += 1;
    st.0 <= MAX_AUTO_RELOADS
}

/// GDK modifier bits (`gdk/gdktypes.h`).
const MOD4_MASK: u32 = 1 << 6;
const SUPER_MASK: u32 = 1 << 26;
const META_MASK: u32 = 1 << 28;

/// Key event state as WebKitGTK must see it: WebKit reads `metaKey` from META only, while GTK's Wayland
/// backend reports Super as MOD4 | SUPER (and X11 can put META on Alt). META exactly when Super is held.
pub fn meta_from_super(state: u32) -> u32 {
    if state & (SUPER_MASK | MOD4_MASK) != 0 { state | META_MASK } else { state & !META_MASK }
}

/// Page script for a native file drop (#549): `None` when the drag carries no file paths, so in-page drags stay WKWebView's.
/// `x`, `y` are CSS px from the webview's top-left.
pub fn file_drop_script(paths: &[String], x: f64, y: f64) -> Option<String> {
    if paths.is_empty() {
        return None;
    }
    let detail = serde_json::json!({ "paths": paths, "x": x, "y": y });
    Some(format!("window.dispatchEvent(new CustomEvent('kelta:file-drop',{{detail:{detail}}}))"))
}

/// Called once per created main webview.
#[cfg(target_os = "linux")]
pub fn configure<R: Runtime>(win: &WebviewWindow<R>) {
    let _ = win.with_webview(|wv| {
        use webkit2gtk::{CacheModel, WebContextExt, WebViewExt};
        let view = wv.inner();
        if let Some(ctx) = view.context() {
            ctx.set_cache_model(CacheModel::DocumentViewer);
        }
        view.connect_web_process_terminated(|v, _reason| {
            if allow_reload() {
                v.reload();
            }
        });
        fn meta_hook(_: &webkit2gtk::WebView, ev: &gtk::gdk::EventKey) -> gtk::glib::Propagation {
            use gtk::glib::translate::ToGlibPtr;
            let raw: *const gtk::gdk::ffi::GdkEventKey = ev.to_glib_none().0;
            // SAFETY: the live event GTK is dispatching; WebKit's class handler (RUN_LAST) reads the same struct after us.
            unsafe { (*raw.cast_mut()).state = meta_from_super((*raw).state) };
            gtk::glib::Propagation::Proceed
        }
        use gtk::prelude::WidgetExt;
        view.connect_key_press_event(meta_hook);
        view.connect_key_release_event(meta_hook);
    });
}

#[cfg(target_os = "macos")]
pub fn configure<R: Runtime>(win: &WebviewWindow<R>) {
    let _ = win.with_webview(|wv| {
        // SAFETY: runs on the main thread; `inner()` is the live WKWebView of this window.
        unsafe {
            macos::install_terminate_handler(wv.inner());
            macos::install_file_drop(wv.inner());
        }
    });
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn configure<R: Runtime>(_win: &WebviewWindow<R>) {}

/// Pids of WebKit helper processes belonging to this app.
#[cfg(target_os = "macos")]
pub fn helper_pids<R: Runtime>(win: &WebviewWindow<R>) -> Vec<u32> {
    let (tx, rx) = std::sync::mpsc::channel();
    let sent = win.with_webview(move |wv| {
        // SAFETY: main thread, live WKWebView.
        let pid = unsafe { macos::web_process_id(wv.inner()) };
        let _ = tx.send(pid);
    });
    if sent.is_err() {
        return Vec::new();
    }
    // one-shot: the main thread answers within a frame; never block a worker longer than this
    match rx.recv_timeout(std::time::Duration::from_millis(500)) {
        Ok(pid) if pid > 0 => vec![pid],
        _ => Vec::new(),
    }
}

/// Pids of WebKit helper processes belonging to this app (children named `WebKit*`).
#[cfg(not(target_os = "macos"))]
pub fn helper_pids<R: Runtime>(_win: &WebviewWindow<R>) -> Vec<u32> {
    #[cfg(target_os = "linux")]
    {
        linux_helpers(std::process::id())
    }
    #[cfg(not(target_os = "linux"))]
    {
        Vec::new()
    }
}

#[cfg(target_os = "linux")]
fn linux_helpers(me: u32) -> Vec<u32> {
    let Ok(rd) = std::fs::read_dir("/proc") else { return Vec::new() };
    rd.filter_map(|e| {
        let e = e.ok()?;
        let pid: u32 = e.file_name().to_str()?.parse().ok()?;
        let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let (comm, ppid) = parse_stat(&stat)?;
        (ppid == me && comm.starts_with("WebKit")).then_some(pid)
    })
    .collect()
}

/// `(comm, ppid)` from `/proc/<pid>/stat` (the comm may contain spaces and parentheses).
pub fn parse_stat(stat: &str) -> Option<(String, u32)> {
    let open = stat.find('(')?;
    let close = stat.rfind(')')?;
    let comm = stat.get(open + 1..close)?.to_owned();
    let rest = stat.get(close + 1..)?.split_whitespace().collect::<Vec<_>>();
    let ppid = rest.get(1)?.parse().ok()?;
    Some((comm, ppid))
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    use objc2::ffi::class_addMethod;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Bool, Imp, Sel};
    use objc2::{msg_send, sel};
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSString};

    type PerformDrag = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> Bool;
    /// wry's `-[WryWebView performDragOperation:]`, saved once by `install_file_drop`.
    static WRY_PERFORM: OnceLock<PerformDrag> = OnceLock::new();

    unsafe extern "C-unwind" fn perform_drag(this: *mut AnyObject, sel: Sel, info: *mut AnyObject) -> Bool {
        let Some(wry) = WRY_PERFORM.get() else { return Bool::NO };
        // SAFETY: AppKit's own arguments, forwarded: the page still gets its drop (in-page drags, no navigation, #480).
        let done = unsafe { wry(this, sel, info) };
        // SAFETY: main thread; `this` is the live WryWebView and `info` its NSDraggingInfo. Paths are read as in wry's
        // `collect_paths` (wkwebview/drag_drop.rs), position as in its `perform_drag_operation` (points, top-left origin).
        unsafe {
            let pb: *mut AnyObject = msg_send![info, draggingPasteboard];
            let list: Option<Retained<AnyObject>> =
                msg_send![pb, propertyListForType: &*NSString::from_str("NSFilenamesPboardType")];
            let paths: Vec<String> = list
                .and_then(|l| l.downcast::<NSArray>().ok())
                .map(|a| {
                    a.iter().filter_map(|p| p.downcast::<NSString>().ok()).map(|s| s.to_string()).collect()
                })
                .unwrap_or_default();
            let at: NSPoint = msg_send![info, draggingLocation];
            let frame: NSRect = msg_send![this, frame];
            if let Some(js) = super::file_drop_script(&paths, at.x, frame.size.height - at.y) {
                let _: () = msg_send![
                    this,
                    evaluateJavaScript: &*NSString::from_str(&js),
                    completionHandler: std::ptr::null::<AnyObject>()
                ];
            }
        }
        done
    }

    /// Wraps `performDragOperation:` of the webview's class (wry's WryWebView, shared by every window) once.
    ///
    /// # Safety
    /// `wk` must be a live `WKWebView*`; call on the main thread.
    pub unsafe fn install_file_drop(wk: *mut c_void) {
        let wk = wk.cast::<AnyObject>();
        if wk.is_null() || WRY_PERFORM.get().is_some() {
            return;
        }
        // SAFETY: caller contract; the class lives for the process lifetime.
        let class = unsafe { (*wk).class() };
        let Some(m) = class.instance_method(sel!(performDragOperation:)) else { return };
        // SAFETY: wry declares it as `-(BOOL)performDragOperation:(id<NSDraggingInfo>)`, the signature of PerformDrag.
        let _ = WRY_PERFORM.set(unsafe { std::mem::transmute::<Imp, PerformDrag>(m.implementation()) });
        let ours: PerformDrag = perform_drag;
        // SAFETY: same signature; WRY_PERFORM is set before the swap.
        unsafe { m.set_implementation(std::mem::transmute::<PerformDrag, Imp>(ours)) };
    }

    unsafe extern "C" fn did_terminate(_this: *mut AnyObject, _sel: Sel, web_view: *mut AnyObject) {
        if super::allow_reload() && !web_view.is_null() {
            // SAFETY: WebKit passes the live WKWebView.
            let _: () = unsafe { msg_send![web_view, reload] };
        }
    }

    /// Adds `webViewWebContentProcessDidTerminate:` to the class of the webview's navigation
    /// delegate (wry's), unless it already implements it.
    ///
    /// # Safety
    /// `wk` must be a live `WKWebView*`; call on the main thread.
    pub unsafe fn install_terminate_handler(wk: *mut c_void) {
        let wk = wk.cast::<AnyObject>();
        if wk.is_null() {
            return;
        }
        // SAFETY: caller contract.
        let delegate: *mut AnyObject = unsafe { msg_send![wk, navigationDelegate] };
        if delegate.is_null() {
            return;
        }
        // SAFETY: `delegate` is a live object; its class is valid for the process lifetime.
        let class = unsafe { (*delegate).class() };
        let imp: unsafe extern "C" fn(*mut AnyObject, Sel, *mut AnyObject) = did_terminate;
        // SAFETY: the type encoding `v@:@` matches `did_terminate`'s signature.
        unsafe {
            class_addMethod(
                std::ptr::from_ref(class).cast_mut().cast(),
                sel!(webViewWebContentProcessDidTerminate:),
                std::mem::transmute::<
                    unsafe extern "C" fn(*mut AnyObject, Sel, *mut AnyObject),
                    unsafe extern "C-unwind" fn(),
                >(imp),
                c"v@:@".as_ptr(),
            );
        }
    }

    /// WebContent process id (`-[WKWebView _webProcessIdentifier]`, 0 when not running).
    ///
    /// # Safety
    /// `wk` must be a live `WKWebView*`; call on the main thread.
    pub unsafe fn web_process_id(wk: *mut c_void) -> u32 {
        let wk = wk.cast::<AnyObject>();
        if wk.is_null() {
            return 0;
        }
        // SAFETY: caller contract; the selector is checked first.
        unsafe {
            let responds: bool = msg_send![wk, respondsToSelector: sel!(_webProcessIdentifier)];
            if !responds {
                return 0;
            }
            let pid: i32 = msg_send![wk, _webProcessIdentifier];
            u32::try_from(pid).unwrap_or(0)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_stat_with_awkward_comm() {
        let line = "4242 (WebKitWebProcess) S 1000 4242 4242 0 -1 4194560";
        assert_eq!(parse_stat(line), Some(("WebKitWebProcess".into(), 1000)));
        let odd = "7 (we (ird) name) R 55 7 7 0";
        assert_eq!(parse_stat(odd), Some(("we (ird) name".into(), 55)));
        assert_eq!(parse_stat("garbage"), None);
    }

    #[test]
    fn super_sets_meta_and_alt_alone_clears_it() {
        const CTRL: u32 = 1 << 2;
        const MOD1: u32 = 1 << 3;
        assert_eq!(meta_from_super(SUPER_MASK | MOD4_MASK), SUPER_MASK | MOD4_MASK | META_MASK); // Wayland Super
        assert_eq!(meta_from_super(MOD4_MASK | CTRL), MOD4_MASK | CTRL | META_MASK);
        assert_eq!(meta_from_super(MOD1), MOD1); // Alt alone: no Meta
        assert_eq!(meta_from_super(MOD1 | META_MASK), MOD1); // X11 Alt carrying the Meta virtual modifier
    }

    #[test]
    fn file_drop_goes_to_the_page_only_with_paths() {
        assert_eq!(file_drop_script(&[], 3.0, 4.5), None); // in-page text/plain drag: WKWebView's alone
        assert_eq!(
            file_drop_script(&["/a b".into(), "/x\"y".into()], 3.0, 4.5).as_deref(),
            Some(
                r#"window.dispatchEvent(new CustomEvent('kelta:file-drop',{detail:{"paths":["/a b","/x\"y"],"x":3.0,"y":4.5}}))"#
            )
        );
    }

    #[test]
    fn crash_loop_is_capped_until_page_is_stable() {
        let mut st = (0, None);
        let t0 = Instant::now();
        // dies 1s after every reload: must stop at the cap
        let allowed = (0..20).filter(|i| budget(&mut st, t0 + Duration::from_secs(*i))).count();
        assert_eq!(allowed, MAX_AUTO_RELOADS as usize);
        assert!(budget(&mut st, t0 + Duration::from_secs(200)));
    }
}
