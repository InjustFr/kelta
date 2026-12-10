//! Quit → Dormant persistence → lazy restore on first attach, for each restore policy; eager and
//! none modes; `--resume` refused → `--continue` fallback.

use std::sync::Arc;

use crate::common::*;
use kelta_proto::api::CoreApi;
use kelta_proto::ids::{ProjectId, SessionId};
use kelta_proto::model::{Lifecycle, RestorePolicy, SessionKind, SessionStatus, SpawnRequest, StatusChange};
use kelta_proto::settings::{RestoreMode, Settings};
use kelta_proto::term::TerminalEvent;
use kelta_proto_testing::{FakeTerminalHost, RecordingSink};

fn req(kind: SessionKind, program: Option<&str>, args: &[&str], restore: RestorePolicy) -> SpawnRequest {
    SpawnRequest {
        id: None,
        project_id: ProjectId::new("shop"),
        kind,
        name: None,
        program: program.map(str::to_owned),
        args: args.iter().map(|s| (*s).to_owned()).collect(),
        cwd: None,
        env: Default::default(),
        cols: 90,
        rows: 30,
        work_item_id: None,
        restore,
        close_on_exit: Default::default(),
        template_id: None,
    }
}

struct Seeded {
    shell: SessionId,
    claude: SessionId,
    editor: SessionId,
    tool: SessionId,
    setup: SessionId,
}

/// First run: spawn one session per policy, then quit.
async fn seed(root: &std::path::Path) -> Seeded {
    let h = start(root, Settings::defaults(), vec![project("shop", root)]);
    let shell = h.core.session_spawn(req(SessionKind::Shell, None, &[], RestorePolicy::None)).await.unwrap();
    let claude = h
        .core
        .session_spawn(req(
            SessionKind::Claude,
            Some("claude"),
            &["--session-id", "U-1", "-n", "x", "do it"],
            RestorePolicy::None,
        ))
        .await
        .unwrap();
    let editor = h
        .core
        .session_spawn(req(
            SessionKind::Editor { adapter: "nvim".into() },
            Some("nvim"),
            &["--listen", "/tmp/n.sock", "."],
            RestorePolicy::None,
        ))
        .await
        .unwrap();
    let tool = h
        .core
        .session_spawn(req(
            SessionKind::Tool { tool_id: "lazygit".into() },
            Some("lazygit"),
            &["-p", "."],
            RestorePolicy::None,
        ))
        .await
        .unwrap();
    let setup = h.core.session_spawn(req(SessionKind::Setup, None, &[], RestorePolicy::None)).await.unwrap();
    // Claude's task list (#406)
    let task = serde_json::json!({ "hook_event_name": "PostToolUse", "tool_name": "TaskCreate", "tool_input": { "subject": "Ship it" } });
    h.core.session_claude_runs_hook(&claude.id, &serde_json::from_value(task).unwrap());
    // OSC 7 moves the shell
    let cwd = root.join("home");
    h.term.emit(&shell.id, TerminalEvent::Cwd(cwd));
    h.term.set_text_tail(&shell.id, "line1\nline2\nline3");
    // nvim session file written by the quit hook (L6)
    let vim = root.join("data").join("sessions").join(format!("{}.vim", editor.id));
    std::fs::create_dir_all(vim.parent().unwrap()).unwrap();
    std::fs::write(&vim, "\" session").unwrap();
    h.core.shutdown().await.unwrap();
    for id in [&shell.id, &claude.id, &editor.id, &tool.id] {
        assert!(h.term.with_session(id, |s| s.killed).unwrap().is_some(), "quit kills {id}");
    }
    Seeded { shell: shell.id, claude: claude.id, editor: editor.id, tool: tool.id, setup: setup.id }
}

fn mode(m: RestoreMode) -> Settings {
    let mut s = Settings::defaults();
    s.app.restore_mode = m;
    s
}

#[tokio::test]
async fn dormant_sessions_spawn_on_first_attach() {
    let tmp = tempfile::tempdir().unwrap();
    let seeded = seed(tmp.path()).await;
    let term = FakeTerminalHost::new();
    let h = start_in(
        tmp.path(),
        MemConfig::new(mode(RestoreMode::Lazy), vec![project("shop", tmp.path())]),
        term.clone(),
        Arc::new(Factory::default()),
    );
    settle().await;
    let list = h.core.session_list(None);
    assert_eq!(list.len(), 4, "setup sessions are not restored");
    assert!(h.core.session_get(&seeded.setup).is_none());
    assert!(list.iter().all(|s| s.lifecycle == Lifecycle::Dormant));
    assert!(term.spawned_ids().is_empty(), "lazy: nothing spawned before attach");
    assert_eq!(h.core.session_text_tail(&seeded.shell, 2).unwrap(), "line2\nline3");
    // The on-disk history log wins over the tail stored at quit.
    term.set_history(&seeded.shell, "older\nline3\nafter-quit");
    assert_eq!(h.core.session_text_tail(&seeded.shell, 2).unwrap(), "line3\nafter-quit");

    // shell → login shell in the last OSC 7 cwd
    let info = h.core.session_attach(&seeded.shell, 132, 43, Box::new(RecordingSink::new())).await.unwrap();
    assert_eq!((info.cols, info.rows), (132, 43));
    let (args, cwd) =
        term.with_session(&seeded.shell, |s| (s.spec.args.clone(), s.spec.cwd.clone())).unwrap();
    assert_eq!(args, vec!["-l"]);
    assert_eq!(cwd, tmp.path().join("home"));
    assert_eq!(h.core.session_get(&seeded.shell).unwrap().lifecycle, Lifecycle::Live);
    assert_eq!(term.spawned_ids().len(), 1);

    // claude → --resume <uuid>, prompt and session selection dropped
    h.core.session_attach(&seeded.claude, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    let args = term.with_session(&seeded.claude, |s| s.spec.args.clone()).unwrap();
    assert_eq!(args, vec!["-n", "x", "--resume", "U-1"]);
    let tasks = h.core.session_get(&seeded.claude).unwrap().claude.unwrap().tasks;
    assert_eq!(
        tasks.iter().map(|t| t.title.as_str()).collect::<Vec<_>>(),
        ["Ship it"],
        "the task list survives"
    );

    // nvim → -S <session file>
    h.core.session_attach(&seeded.editor, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    let args = term.with_session(&seeded.editor, |s| s.spec.args.clone()).unwrap();
    assert_eq!(args[0], "-S");
    assert!(args[1].ends_with(&format!("{}.vim", seeded.editor)));
    assert_eq!(&args[2..], &["--listen", "/tmp/n.sock", "."]);

    // tool → relaunch as is
    h.core.session_attach(&seeded.tool, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    assert_eq!(term.with_session(&seeded.tool, |s| s.spec.args.clone()).unwrap(), vec!["-p", "."]);

    // a second attach does not respawn
    let gen1 = term.with_session(&seeded.tool, |s| s.generation).unwrap();
    h.core.session_attach(&seeded.tool, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    assert_eq!(term.with_session(&seeded.tool, |s| s.generation).unwrap(), gen1 + 1);
    assert_eq!(term.spawned_ids().len(), 4);
}

#[tokio::test]
async fn a_restored_session_keeps_its_last_status_time() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let claude = h
        .core
        .session_spawn(req(
            SessionKind::Claude,
            Some("claude"),
            &["--session-id", "U-1"],
            RestorePolicy::None,
        ))
        .await
        .unwrap();
    let never_ran = h
        .core
        .session_spawn(req(
            SessionKind::Claude,
            Some("claude"),
            &["--session-id", "U-2"],
            RestorePolicy::None,
        ))
        .await
        .unwrap();
    let change = StatusChange {
        status: SessionStatus::Done,
        preview: None,
        file_edited: None,
        raw_event: "t".into(),
        session_uuid: None,
    };
    h.core.session_apply_hook(&claude.id, change).await.unwrap();
    let at = h.core.session_get(&claude.id).unwrap().status_at_ms;
    assert!(at.is_some());
    h.core.shutdown().await.unwrap();

    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    settle().await;
    let restored = h.core.session_get(&claude.id).unwrap();
    assert_eq!(restored.lifecycle, Lifecycle::Dormant);
    assert_eq!(restored.status_at_ms, at);
    assert_eq!(h.core.session_get(&never_ran.id).unwrap().status_at_ms, None);
}

#[tokio::test]
async fn resume_refused_falls_back_to_continue() {
    let tmp = tempfile::tempdir().unwrap();
    let seeded = seed(tmp.path()).await;
    let term = FakeTerminalHost::new();
    let h = start_in(
        tmp.path(),
        MemConfig::new(Settings::defaults(), vec![project("shop", tmp.path())]),
        term.clone(),
        Arc::new(Factory::default()),
    );
    h.core.session_attach(&seeded.claude, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    term.emit(&seeded.claude, TerminalEvent::Exited { code: Some(1), signal: None });
    for _ in 0..50 {
        settle().await;
        if term.with_session(&seeded.claude, |s| s.spec.args.last().cloned()).flatten().as_deref()
            == Some("--continue")
        {
            break;
        }
    }
    let args = term.with_session(&seeded.claude, |s| s.spec.args.clone()).unwrap();
    assert_eq!(args.last().map(String::as_str), Some("--continue"));
    assert!(!args.contains(&"--resume".to_owned()));
    assert_eq!(h.core.session_get(&seeded.claude).unwrap().lifecycle, Lifecycle::Live);
}

#[tokio::test]
async fn eager_mode_spawns_at_start() {
    let tmp = tempfile::tempdir().unwrap();
    seed(tmp.path()).await;
    let term = FakeTerminalHost::new();
    let h = start_in(
        tmp.path(),
        MemConfig::new(mode(RestoreMode::Eager), vec![project("shop", tmp.path())]),
        term.clone(),
        Arc::new(Factory::default()),
    );
    for _ in 0..50 {
        settle().await;
        if term.spawned_ids().len() == 4 {
            break;
        }
    }
    assert_eq!(term.spawned_ids().len(), 4);
    assert!(h.core.session_list(None).iter().all(|s| s.lifecycle == Lifecycle::Live));
}

#[tokio::test]
async fn none_mode_drops_dormant_sessions() {
    let tmp = tempfile::tempdir().unwrap();
    seed(tmp.path()).await;
    let term = FakeTerminalHost::new();
    let h = start_in(
        tmp.path(),
        MemConfig::new(mode(RestoreMode::None), vec![project("shop", tmp.path())]),
        term.clone(),
        Arc::new(Factory::default()),
    );
    settle().await;
    assert!(h.core.session_list(None).is_empty());
    assert!(term.spawned_ids().is_empty());
}

#[tokio::test]
async fn concurrent_attaches_wait_for_the_restore() {
    let tmp = tempfile::tempdir().unwrap();
    let id = {
        let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
        let mut r = req(SessionKind::Shell, None, &[], RestorePolicy::None);
        // the restore awaits a store lookup for the work item before the PTY exists
        r.work_item_id = Some(kelta_proto::ids::WorkItemId::generate());
        let s = h.core.session_spawn(r).await.unwrap();
        h.core.shutdown().await.unwrap();
        s.id
    };
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let (a, b) = tokio::join!(
        h.core.session_attach(&id, 80, 24, Box::new(RecordingSink::new())),
        h.core.session_attach(&id, 80, 24, Box::new(RecordingSink::new())),
    );
    a.unwrap();
    b.unwrap();
    assert_eq!(h.term.spawned_ids().len(), 1);
}

#[tokio::test]
async fn kill_during_restore_leaves_no_session() {
    let tmp = tempfile::tempdir().unwrap();
    let id = {
        let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
        let mut r = req(SessionKind::Shell, None, &[], RestorePolicy::None);
        // the restore awaits a store lookup before the PTY exists: the kill lands in that gap
        r.work_item_id = Some(kelta_proto::ids::WorkItemId::generate());
        let s = h.core.session_spawn(r).await.unwrap();
        h.core.shutdown().await.unwrap();
        s.id
    };
    {
        let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
        // park the sqlite thread so the restore's store lookup cannot complete before the kill
        // (an idle store thread can answer before the attach future is first polled to Pending)
        let (open_gate, gate) = std::sync::mpsc::channel::<()>();
        h.core.store().exec("test gate", move |_| {
            let _ = gate.recv();
            Ok(())
        });
        let (attach, kill) =
            tokio::join!(h.core.session_attach(&id, 80, 24, Box::new(RecordingSink::new())), async {
                let r = h.core.session_kill(&id, false).await;
                drop(open_gate);
                r
            },);
        assert!(attach.is_err());
        kill.unwrap();
        assert!(h.core.session_list(None).is_empty());
        assert!(h.term.spawned_ids().is_empty());
        h.core.shutdown().await.unwrap();
    }
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    assert!(h.core.session_list(None).is_empty(), "row not persisted again");
}

#[tokio::test]
async fn claude_restart_resumes_instead_of_replaying_argv() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h
        .core
        .session_spawn(req(
            SessionKind::Claude,
            Some("claude"),
            &["--session-id", "U-1", "-n", "x", "do it"],
            RestorePolicy::None,
        ))
        .await
        .unwrap();
    h.term.emit(&s.id, TerminalEvent::Exited { code: Some(0), signal: None });
    settle().await;
    h.core.session_restart(&s.id).await.unwrap();
    let args = h.term.with_session(&s.id, |x| x.spec.args.clone()).unwrap();
    assert_eq!(args, vec!["-n", "x", "--resume", "U-1"]);
}

#[tokio::test]
async fn history_search_by_project_and_session_and_close_deletes() {
    let tmp = tempfile::tempdir().unwrap();
    let seeded = seed(tmp.path()).await;
    let term = FakeTerminalHost::new();
    let h = start_in(
        tmp.path(),
        MemConfig::new(mode(RestoreMode::Lazy), vec![project("shop", tmp.path())]),
        term.clone(),
        Arc::new(Factory::default()),
    );
    settle().await;
    term.set_history(&seeded.shell, "cargo build\nerror: E0308");
    term.set_history(&seeded.tool, "ERROR in tool");
    let shop = ProjectId::new("shop");
    let hits = h.core.session_history_search(&shop, None, "error", 10).unwrap();
    let mut found: Vec<&SessionId> = hits.iter().map(|x| &x.session_id).collect();
    found.sort();
    let mut want = vec![&seeded.shell, &seeded.tool];
    want.sort();
    assert_eq!(found, want);
    let hits = h.core.session_history_search(&shop, Some(&seeded.tool), "error", 10).unwrap();
    assert_eq!(hits.len(), 1);
    assert!(
        h.core.session_history_search(&ProjectId::new("other"), Some(&seeded.tool), "error", 10).is_err()
    );
    // Closing a session deletes its log.
    h.core.session_kill(&seeded.tool, false).await.unwrap();
    assert!(!term.has_history(&seeded.tool));
    assert!(term.has_history(&seeded.shell));
}

/// #496, #499: a restarted or restored (Dormant) Claude's `mcp.json` names the current HTTP port.
#[tokio::test]
async fn a_restored_claude_gets_an_mcp_json_for_the_current_port() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let shop = ProjectId::new("shop");
    let s = h
        .core
        .session_spawn_template(
            &shop,
            "claude+editor",
            kelta_proto::model::TemplateCtx::default(),
            kelta_proto::model::Placement::NewTab,
        )
        .await
        .unwrap()
        .remove(0);
    let file = h.core.dirs().session_runtime(&s.id.sid8()).join("mcp.json");
    std::fs::write(&file, r#"{"mcpServers":{"kelta":{"url":"http://127.0.0.1:1/mcp/x"}}}"#).unwrap();
    h.term.emit(&s.id, TerminalEvent::Exited { code: Some(0), signal: None });
    settle().await;
    h.core.session_restart(&s.id).await.unwrap();
    let got = std::fs::read_to_string(&file).unwrap();
    assert!(!got.contains("127.0.0.1:1/"), "{got}");
    assert!(got.contains(&format!("/mcp/{}", s.id)), "{got}");

    // Dormant restore after an app restart: the stale file is rewritten too.
    h.core.shutdown().await.unwrap();
    drop(h);
    std::fs::write(&file, r#"{"mcpServers":{"kelta":{"url":"http://127.0.0.1:1/mcp/x"}}}"#).unwrap();
    let h = start_in(
        tmp.path(),
        MemConfig::new(mode(RestoreMode::Lazy), vec![project("shop", tmp.path())]),
        FakeTerminalHost::new(),
        Arc::new(Factory::default()),
    );
    settle().await;
    assert_eq!(h.core.session_get(&s.id).unwrap().lifecycle, Lifecycle::Dormant);
    h.core.session_attach(&s.id, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    assert!(
        h.term.with_session(&s.id, |x| x.spec.args.clone()).unwrap().contains(&"--mcp-config".to_owned())
    );
    let port = h.core.server().http_port().unwrap();
    let got = std::fs::read_to_string(&file).unwrap();
    assert!(got.contains(&format!("127.0.0.1:{port}/mcp/{}", s.id)), "{got}");
}
