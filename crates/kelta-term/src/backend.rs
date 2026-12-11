use std::collections::BTreeMap;
use std::ffi::CString;
use std::os::fd::{AsRawFd, OwnedFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::path::PathBuf;

use kelta_proto::error::KeltaError;

#[derive(Debug, Clone)]
pub struct SpawnRequest {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: BTreeMap<String, String>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug)]
pub struct PtyChild {
    pub master: OwnedFd,
    pub pid: i32,
}

pub trait PtyBackend: Send + Sync {
    fn name(&self) -> &'static str;
    fn spawn(&self, req: &SpawnRequest) -> Result<PtyChild, KeltaError>;
}

pub fn default_backend() -> std::sync::Arc<dyn PtyBackend> {
    if cfg!(feature = "rustix-pty") {
        std::sync::Arc::new(RustixPty)
    } else {
        std::sync::Arc::new(PortablePty)
    }
}

fn check_program(req: &SpawnRequest) -> Result<(), KeltaError> {
    if !req.program.is_absolute() {
        return Err(KeltaError::invalid(format!(
            "program must be an absolute path: {}",
            req.program.display()
        )));
    }
    match std::fs::metadata(&req.program) {
        Ok(m) if m.is_file() => Ok(()),
        Ok(_) => Err(KeltaError::invalid(format!("not a file: {}", req.program.display()))),
        Err(e) => Err(KeltaError::not_found(format!("{}: {e}", req.program.display()))),
    }
}

fn dup_cloexec(fd: RawFd) -> Result<OwnedFd, KeltaError> {
    // SAFETY: `fd` is a valid open descriptor owned by the caller for the duration of the call.
    let borrowed = unsafe { std::os::fd::BorrowedFd::borrow_raw(fd) };
    rustix::io::fcntl_dupfd_cloexec(borrowed, 3)
        .map_err(|e| KeltaError::internal(format!("dup pty master: {e}")))
}

pub(crate) fn set_nonblocking(fd: &OwnedFd) -> Result<(), KeltaError> {
    let flags = rustix::fs::fcntl_getfl(fd).map_err(|e| KeltaError::internal(format!("fcntl: {e}")))?;
    rustix::fs::fcntl_setfl(fd, flags | rustix::fs::OFlags::NONBLOCK)
        .map_err(|e| KeltaError::internal(format!("fcntl: {e}")))
}

#[derive(Debug, Default, Clone, Copy)]
pub struct PortablePty;

impl PtyBackend for PortablePty {
    fn name(&self) -> &'static str {
        "portable-pty"
    }

    fn spawn(&self, req: &SpawnRequest) -> Result<PtyChild, KeltaError> {
        use portable_pty::{CommandBuilder, PtySize};

        check_program(req)?;
        let pair = portable_pty::native_pty_system()
            .openpty(PtySize {
                rows: req.rows.max(1),
                cols: req.cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| KeltaError::internal(format!("openpty: {e}")))?;
        let mut cmd = CommandBuilder::new(req.program.as_os_str());
        cmd.args(&req.args);
        cmd.env_clear();
        for (k, v) in &req.env {
            cmd.env(k, v);
        }
        cmd.cwd(req.cwd.as_os_str());
        let child = pair.slave.spawn_command(cmd).map_err(|e| KeltaError::internal(format!("spawn: {e}")))?;
        // The slave must be closed in this process, or reads never see EOF/EIO after exit.
        drop(pair.slave);
        let pid = child
            .process_id()
            .and_then(|p| i32::try_from(p).ok())
            .ok_or_else(|| KeltaError::internal("no pid"))?;
        let raw = pair.master.as_raw_fd().ok_or_else(|| KeltaError::internal("pty master has no fd"))?;
        let master = dup_cloexec(raw)?;
        drop(pair.master);
        // The `std::process::Child` handle does not reap on drop; the reader thread waits on `pid`.
        drop(child);
        Ok(PtyChild { master, pid })
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct RustixPty;

fn cstring(s: &[u8]) -> Result<CString, KeltaError> {
    CString::new(s).map_err(|_| KeltaError::invalid("NUL byte in program, argument or environment"))
}

impl PtyBackend for RustixPty {
    fn name(&self) -> &'static str {
        "rustix"
    }

    fn spawn(&self, req: &SpawnRequest) -> Result<PtyChild, KeltaError> {
        use rustix::pty::{OpenptFlags, grantpt, openpt, ptsname, unlockpt};

        check_program(req)?;
        let master = openpt(OpenptFlags::RDWR | OpenptFlags::NOCTTY)
            .map_err(|e| KeltaError::internal(format!("openpt: {e}")))?;
        rustix::io::fcntl_setfd(&master, rustix::io::FdFlags::CLOEXEC)
            .map_err(|e| KeltaError::internal(format!("fcntl: {e}")))?;
        grantpt(&master).map_err(|e| KeltaError::internal(format!("grantpt: {e}")))?;
        unlockpt(&master).map_err(|e| KeltaError::internal(format!("unlockpt: {e}")))?;
        let slave_name =
            ptsname(&master, Vec::new()).map_err(|e| KeltaError::internal(format!("ptsname: {e}")))?;
        // Opened here, not in the child: macOS refuses ioctls on the master (TIOCSWINSZ, and on
        // some releases the FIONBIO behind O_NONBLOCK) until the slave has been opened.
        let slave = rustix::fs::open(
            &slave_name,
            rustix::fs::OFlags::RDWR | rustix::fs::OFlags::NOCTTY | rustix::fs::OFlags::CLOEXEC,
            rustix::fs::Mode::empty(),
        )
        .map_err(|e| KeltaError::internal(format!("open pty slave: {e}")))?;
        let ws = rustix::termios::Winsize {
            ws_row: req.rows.max(1),
            ws_col: req.cols.max(1),
            ws_xpixel: 0,
            ws_ypixel: 0,
        };
        rustix::termios::tcsetwinsize(&master, ws)
            .map_err(|e| KeltaError::internal(format!("TIOCSWINSZ: {e}")))?;

        // Everything the child needs is prepared before fork: after fork only async-signal-safe
        // calls are made.
        let program = cstring(req.program.as_os_str().as_bytes())?;
        let mut argv_owned = vec![program.clone()];
        for a in &req.args {
            argv_owned.push(cstring(a.as_bytes())?);
        }
        let mut envp_owned = Vec::with_capacity(req.env.len());
        for (k, v) in &req.env {
            envp_owned.push(cstring(format!("{k}={v}").as_bytes())?);
        }
        let cwd = cstring(req.cwd.as_os_str().as_bytes())?;
        let mut argv: Vec<*const libc::c_char> = argv_owned.iter().map(|c| c.as_ptr()).collect();
        argv.push(std::ptr::null());
        let mut envp: Vec<*const libc::c_char> = envp_owned.iter().map(|c| c.as_ptr()).collect();
        envp.push(std::ptr::null());
        // SAFETY: sysconf is always safe to call.
        let max_fd = match unsafe { libc::sysconf(libc::_SC_OPEN_MAX) } {
            n if n > 0 => n.min(65_536) as i32,
            _ => 1024,
        };

        // SAFETY: fork in a multithreaded process; the child only calls async-signal-safe
        // functions (setsid, ioctl, dup2, close, chdir, signal, sigprocmask, execve, _exit)
        // on data prepared above.
        let pid = unsafe { libc::fork() };
        if pid < 0 {
            return Err(KeltaError::internal(format!("fork: {}", std::io::Error::last_os_error())));
        }
        if pid == 0 {
            // SAFETY: child side of fork, see above.
            unsafe {
                child_exec(slave.as_raw_fd(), &argv, &envp, cwd.as_ptr(), max_fd);
            }
        }
        // The child holds the slave now; ours must close or reads never see EOF/EIO after exit.
        drop(slave);
        Ok(PtyChild { master, pid })
    }
}

/// Child side of [`RustixPty::spawn`]. Never returns.
///
/// # Safety
/// Must only be called in the child right after `fork`; `slave` must be the open PTY slave and all
/// pointers valid C strings / NULL-terminated arrays.
unsafe fn child_exec(
    slave: RawFd,
    argv: &[*const libc::c_char],
    envp: &[*const libc::c_char],
    cwd: *const libc::c_char,
    max_fd: i32,
) -> ! {
    // SAFETY: async-signal-safe libc calls in the forked child (see the caller).
    unsafe {
        for sig in [
            libc::SIGCHLD,
            libc::SIGHUP,
            libc::SIGINT,
            libc::SIGQUIT,
            libc::SIGTERM,
            libc::SIGALRM,
            libc::SIGPIPE,
        ] {
            libc::signal(sig, libc::SIG_DFL);
        }
        let mut empty: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut empty);
        libc::sigprocmask(libc::SIG_SETMASK, &empty, std::ptr::null_mut());
        if libc::setsid() < 0 {
            libc::_exit(126);
        }
        // The slave was opened with O_NOCTTY: make it the controlling terminal explicitly.
        libc::ioctl(slave, libc::TIOCSCTTY as _, 0);
        libc::dup2(slave, 0);
        libc::dup2(slave, 1);
        libc::dup2(slave, 2);
        for fd in 3..max_fd {
            libc::close(fd);
        }
        if libc::chdir(cwd) != 0 {
            let _ = libc::chdir(c"/".as_ptr());
        }
        libc::execve(argv[0], argv.as_ptr(), envp.as_ptr());
        libc::_exit(127);
    }
}
