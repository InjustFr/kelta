use std::io;
use std::path::Path;
use std::sync::{Arc, Weak};
use std::time::Duration;

use kelta_proto::api::CoreApi;
use kelta_proto::ctl::{CTL_MAX_LINE, CTL_PROTOCOL_VERSION, CtlCommand, CtlRequest, CtlResponse};
use kelta_proto::error::KeltaError;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{UnixListener, UnixStream};

use crate::auth::{TokenKind, TokenTable};

const IDLE_DEADLINE: Duration = Duration::from_secs(30);

pub(crate) struct CtlCtx {
    pub(crate) core: Weak<dyn CoreApi>,
    pub(crate) tokens: Arc<TokenTable>,
}

pub(crate) fn bind(path: &Path) -> Result<UnixListener, KeltaError> {
    let l = kelta_proto::dirs::bind_private_socket(path)?;
    l.set_nonblocking(true)?;
    Ok(UnixListener::from_std(l)?)
}

pub(crate) async fn accept_loop(listener: UnixListener, ctx: Arc<CtlCtx>) {
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                tokio::spawn(serve_conn(stream, ctx.clone()));
            }
            Err(e) => {
                tracing::warn!(error = %e, "ctl accept failed");
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }
    }
}

enum LineRead {
    Line,
    Eof,
    TooLong,
}

async fn read_line<R: AsyncBufRead + Unpin>(
    r: &mut R,
    buf: &mut Vec<u8>,
    max: usize,
) -> io::Result<LineRead> {
    loop {
        let chunk = r.fill_buf().await?;
        if chunk.is_empty() {
            return Ok(if buf.is_empty() { LineRead::Eof } else { LineRead::Line });
        }
        let (take, done) = match chunk.iter().position(|&b| b == b'\n') {
            Some(i) => (i, true),
            None => (chunk.len(), false),
        };
        if buf.len() + take > max {
            return Ok(LineRead::TooLong);
        }
        buf.extend_from_slice(&chunk[..take]);
        r.consume(if done { take + 1 } else { take });
        if done {
            return Ok(LineRead::Line);
        }
    }
}

async fn write_response(w: &mut (impl AsyncWriteExt + Unpin), resp: &CtlResponse) -> io::Result<()> {
    let mut line = serde_json::to_vec(resp).map_err(io::Error::other)?;
    line.push(b'\n');
    w.write_all(&line).await?;
    w.flush().await
}

/// The peer's uid. macOS: tokio's `peer_cred` also asks for the pid, which fails (ENOTCONN) once a
/// client that wrote its line has closed (the statusline relay, #366); `getpeereid` reads the
/// credentials the kernel saved at connect.
#[cfg(target_os = "macos")]
fn peer_uid(stream: &UnixStream) -> io::Result<u32> {
    use std::os::fd::AsRawFd;
    let (mut uid, mut gid) = (0, 0);
    // SAFETY: a valid socket fd for the duration of the call; uid/gid are plain out-parameters.
    if unsafe { libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(uid)
}

/// The peer's uid (`SO_PEERCRED` still answers after the peer closed).
#[cfg(not(target_os = "macos"))]
fn peer_uid(stream: &UnixStream) -> io::Result<u32> {
    stream.peer_cred().map(|c| c.uid())
}

async fn serve_conn(stream: UnixStream, ctx: Arc<CtlCtx>) {
    match peer_uid(&stream) {
        Ok(uid) if uid == kelta_proto::dirs::my_uid() => {}
        Ok(uid) => {
            tracing::warn!(peer_uid = uid, "ctl: rejected connection from another uid");
            return;
        }
        Err(e) => {
            tracing::warn!(error = %e, "ctl: cannot read peer credentials; rejected");
            return;
        }
    }
    let (rd, mut wr) = stream.into_split();
    let mut rd = BufReader::new(rd);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let read = tokio::time::timeout(IDLE_DEADLINE, read_line(&mut rd, &mut buf, CTL_MAX_LINE)).await;
        let resp = match read {
            Ok(Ok(LineRead::Line)) => {
                if buf.iter().all(u8::is_ascii_whitespace) {
                    continue;
                }
                handle_line(&ctx, &buf).await
            }
            Ok(Ok(LineRead::TooLong)) => {
                let resp = CtlResponse::err(KeltaError::invalid(format!(
                    "frame too large (max {CTL_MAX_LINE} bytes)"
                )));
                let _ = write_response(&mut wr, &resp).await;
                return;
            }
            Ok(Ok(LineRead::Eof)) | Ok(Err(_)) | Err(_) => return,
        };
        if write_response(&mut wr, &resp).await.is_err() {
            return;
        }
    }
}

pub(crate) async fn handle_line(ctx: &CtlCtx, line: &[u8]) -> CtlResponse {
    let req: CtlRequest = match serde_json::from_slice(line) {
        Ok(r) => r,
        Err(e) => return CtlResponse::err(KeltaError::invalid(format!("bad ctl request: {e}"))),
    };
    if req.v != CTL_PROTOCOL_VERSION {
        return CtlResponse::err(KeltaError::invalid(format!(
            "unsupported ctl protocol version {} (expected {CTL_PROTOCOL_VERSION})",
            req.v
        )));
    }
    match dispatch(ctx, req.command).await {
        Ok(v) => CtlResponse::ok(v),
        Err(e) => CtlResponse::err(e),
    }
}

async fn dispatch(ctx: &CtlCtx, cmd: CtlCommand) -> Result<serde_json::Value, KeltaError> {
    if cmd == CtlCommand::Version {
        return Ok(serde_json::json!({
            "version": env!("CARGO_PKG_VERSION"),
            "protocol": CTL_PROTOCOL_VERSION,
        }));
    }
    let core = ctx.core.upgrade().ok_or_else(|| KeltaError::unsupported("kelta is shutting down"))?;
    match cmd {
        CtlCommand::Hook { session, token, payload } => {
            if !ctx.tokens.check(&session, TokenKind::Hook, &token) {
                tracing::warn!(session = %session, "ctl: hook with an invalid token rejected");
                return Err(KeltaError::permission_denied("invalid hook token"));
            }
            crate::hooks::ingest(&core, &session, *payload).await?;
            Ok(serde_json::Value::Null)
        }
        other => core.ctl(other).await,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn read_line_caps() {
        let data: &[u8] = b"abc\ndefgh\nlast";
        let mut r = BufReader::with_capacity(2, data);
        let mut buf = Vec::new();
        assert!(matches!(read_line(&mut r, &mut buf, 4).await.unwrap(), LineRead::Line));
        assert_eq!(buf, b"abc");
        buf.clear();
        assert!(matches!(read_line(&mut r, &mut buf, 4).await.unwrap(), LineRead::TooLong));
    }

    #[tokio::test]
    async fn read_line_eof() {
        let data: &[u8] = b"tail";
        let mut r = BufReader::new(data);
        let mut buf = Vec::new();
        assert!(matches!(read_line(&mut r, &mut buf, 10).await.unwrap(), LineRead::Line));
        buf.clear();
        assert!(matches!(read_line(&mut r, &mut buf, 10).await.unwrap(), LineRead::Eof));
    }
}
