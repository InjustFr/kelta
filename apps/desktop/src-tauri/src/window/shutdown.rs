//! The quit runs `Core::shutdown` off the main thread, which keeps pumping events: the window getters
//! the shutdown's traffic triggers (#932) are answered instead of waiting for it. A watchdog thread
//! ends the process when the shutdown still has not finished after `BUDGET`.

use std::future::Future;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use kelta_core::Core;
use tauri::AppHandle;

/// Longer than the 3 s nvim save plus the 2 s kill grace.
pub const BUDGET: Duration = Duration::from_secs(8);
#[cfg(target_os = "macos")]
const SAMPLE_BUDGET: Duration = Duration::from_secs(3);

static STARTED: AtomicBool = AtomicBool::new(false);

pub fn started() -> bool {
    STARTED.load(Ordering::SeqCst)
}

fn claim() -> bool {
    !STARTED.swap(true, Ordering::SeqCst)
}

/// What the getters of `TauriBridge` do once the quit started: no call that waits for the main thread.
pub fn window_getter<T: Default>(ask: impl FnOnce() -> T) -> T {
    if started() { T::default() } else { ask() }
}

/// How the process ends once the shutdown is done. `Terminate` answers a macOS `terminate:` that was
/// told to wait (`NSTerminateLater`): `app.exit` would stop a nested modal loop unreliably there.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum End {
    Exit,
    Restart,
    Terminate,
}

/// Quits through `Core::shutdown` without blocking the main thread, then ends the process. The
/// first request wins: a second one while the shutdown runs does nothing.
pub fn begin(app: &AppHandle, core: Arc<Core>, end: End) {
    if !claim() {
        return;
    }
    let (c, logs) = (core.clone(), core.dirs().logs.clone());
    let app = app.clone();
    run(
        BUDGET,
        async move {
            if let Err(e) = core.shutdown().await {
                tracing::error!("shutdown: {e}");
            }
        },
        move || on_hang(&c, &logs),
        move || match end {
            End::Exit => app.exit(0),
            End::Restart => app.request_restart(),
            End::Terminate => exit_now(),
        },
    );
}

/// The shutdown of an exit that did not come through `begin` (the last window closed, `NSApp
/// terminate:`): it blocks the main thread, so only the watchdog covers it.
pub fn block_on_shutdown(core: Arc<Core>) {
    if !claim() {
        return;
    }
    let (c, logs) = (core.clone(), core.dirs().logs.clone());
    watchdog(BUDGET, move || on_hang(&c, &logs));
    if let Err(e) = tauri::async_runtime::block_on(core.shutdown()) {
        tracing::error!("shutdown: {e}");
    }
}

fn run<F>(
    budget: Duration,
    shutdown: F,
    on_hang: impl FnOnce() + Send + 'static,
    done: impl FnOnce() + Send + 'static,
) where
    F: Future<Output = ()> + Send + 'static,
{
    watchdog(budget, on_hang);
    tauri::async_runtime::spawn(async move {
        shutdown.await;
        done();
    });
}

#[allow(clippy::disallowed_methods)]
fn watchdog(budget: Duration, on_hang: impl FnOnce() + Send + 'static) {
    let spawned = std::thread::Builder::new().name("kelta-quit-watchdog".into()).spawn(move || {
        // allowlisted: the watchdog must not depend on tokio, a lock or the main thread, which are what hangs.
        std::thread::sleep(budget);
        on_hang();
    });
    if let Err(e) = spawned {
        tracing::warn!("quit watchdog not started: {e}");
    }
}

fn on_hang(core: &Core, logs: &Path) {
    let stop = core.quit_stops_sessions();
    tracing::warn!(
        step = core.quit_step(),
        stop,
        budget_secs = BUDGET.as_secs(),
        "quit: still running; sampled, ending keltad on stop, and exiting"
    );
    sample(logs);
    if stop && let Some(pid) = core.kill_keltad() {
        tracing::warn!(pid, "quit: keltad killed");
    }
    exit_now();
}

#[cfg(target_os = "macos")]
#[allow(clippy::disallowed_methods)]
fn sample(logs: &Path) {
    use std::time::Instant;
    let child = kelta_proto::term::command("/usr/bin/sample")
        .arg(std::process::id().to_string())
        .arg("1")
        .arg("-file")
        .arg(logs.join("quit-hang.txt"))
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
    let Ok(mut child) = child else { return };
    let end = Instant::now() + SAMPLE_BUDGET;
    while Instant::now() < end && child.try_wait().is_ok_and(|s| s.is_none()) {
        // allowlisted: runs on the watchdog thread.
        std::thread::sleep(Duration::from_millis(20));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(not(target_os = "macos"))]
fn sample(_logs: &Path) {}

/// `_exit`: the atexit handlers of a half-torn-down webview app are what could hang again.
pub fn exit_now() -> ! {
    // SAFETY: `_exit` takes no pointer and never returns.
    unsafe { libc::_exit(0) }
}

// allowlisted: tests.
#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::Instant;

    const CHILD: &str = "KELTA_QUIT_WATCHDOG_CHILD";

    #[test]
    fn hung_shutdown_ends_the_process_within_the_budget() {
        if std::env::var_os(CHILD).is_some() {
            let rt = crate::build_runtime().unwrap();
            tauri::async_runtime::set(rt.handle().clone());
            let blocked = || async {
                loop {
                    std::thread::park();
                }
            };
            rt.spawn(blocked());
            rt.spawn(blocked());
            run(Duration::from_millis(300), blocked(), || exit_now(), || std::process::abort());
            std::thread::park();
            return;
        }
        let start = Instant::now();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "window::shutdown::tests::hung_shutdown_ends_the_process_within_the_budget",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let status = loop {
            if let Some(s) = child.try_wait().unwrap() {
                break s;
            }
            if start.elapsed() > Duration::from_secs(10) {
                child.kill().unwrap();
                panic!("the child outlived the watchdog");
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(status.success(), "{status}");
        assert!((Duration::from_millis(250)..Duration::from_secs(5)).contains(&start.elapsed()));
    }

    #[test]
    fn a_finished_shutdown_calls_done_and_not_the_watchdog() {
        let (tx, rx) = mpsc::channel();
        run(Duration::from_secs(60), async {}, || {}, move || tx.send(()).unwrap());
        assert!(rx.recv_timeout(Duration::from_secs(5)).is_ok());
    }

    #[test]
    fn window_getters_never_wait_once_the_quit_started() {
        STARTED.store(true, Ordering::SeqCst);
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let blocked_forever = || -> bool {
                std::thread::park();
                true
            };
            tx.send(window_getter(blocked_forever)).unwrap();
        });
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok(false));
    }
}
