//! Hook StatusChange → status / attention / notification decision tables; attention
//! max-aggregation; hooks-inactive one-shot and heuristic status; ctl hook dispatch;
//! OSC 52 policy.

use std::time::Duration;

use crate::common::*;
use kelta_core::notifier::should_notify;
use kelta_core::status::{Heuristic, NotifyKind, SessState, apply_heuristic, apply_hook, mark_seen};
use kelta_proto::api::CoreApi;
use kelta_proto::ctl::CtlCommand;
use kelta_proto::events::{Toast, ToastAction, UiEvent};
use kelta_proto::ids::ProjectId;
use kelta_proto::ipc::WindowState;
use kelta_proto::model::{
    Attention, OpenPaneRequest, PaneContent, Placement, SessionKind, SessionStatus, SpawnRequest,
    StatusChange, StatusSource,
};
use kelta_proto::settings::{NotificationSettings, Osc52, Settings};
use kelta_proto::term::{ClipboardKind, TerminalEvent};

use Attention as A;
use SessionStatus as S;

fn st(status: S, attention: A, seen: bool, visible: bool) -> SessState {
    SessState { status, attention, seen, visible }
}

fn ch(status: S) -> StatusChange {
    StatusChange { status, preview: None, file_edited: None, raw_event: "t".into(), session_uuid: None }
}

#[test]
fn hook_decision_table() {
    // (previous state, incoming status) → (status, attention, seen, notify)
    let rows: Vec<(SessState, S, S, A, bool, Option<NotifyKind>)> = vec![
        (st(S::Starting, A::None, true, false), S::Running, S::Running, A::None, true, None),
        (st(S::Working, A::None, true, false), S::Running, S::Working, A::None, true, None),
        (st(S::Running, A::None, true, false), S::Working, S::Working, A::Activity, false, None),
        (st(S::Running, A::None, true, true), S::Working, S::Working, A::None, true, None),
        (st(S::NeedsInput, A::NeedsInput, false, false), S::Working, S::Working, A::Activity, false, None),
        (
            st(S::Working, A::Activity, false, false),
            S::NeedsInput,
            S::NeedsInput,
            A::NeedsInput,
            false,
            Some(NotifyKind::ClaudeNeedsInput),
        ),
        (
            st(S::Working, A::None, true, true),
            S::NeedsInput,
            S::NeedsInput,
            A::NeedsInput,
            true,
            Some(NotifyKind::ClaudeNeedsInput),
        ),
        (
            st(S::Done, A::None, false, false),
            S::WaitingUser,
            S::WaitingUser,
            A::NeedsInput,
            false,
            Some(NotifyKind::ClaudeNeedsInput),
        ),
        (st(S::Done, A::None, true, false), S::WaitingUser, S::WaitingUser, A::None, true, None),
        (
            st(S::Working, A::Activity, false, false),
            S::Done,
            S::Done,
            A::Done,
            false,
            Some(NotifyKind::ClaudeDone),
        ),
        (st(S::Working, A::None, true, true), S::Done, S::Done, A::None, true, Some(NotifyKind::ClaudeDone)),
        (st(S::Working, A::None, true, true), S::Error, S::Error, A::Error, true, None),
        (st(S::NeedsInput, A::NeedsInput, false, false), S::Exited, S::Exited, A::None, false, None),
        (st(S::Working, A::Activity, false, false), S::Unknown, S::Working, A::Activity, false, None),
    ];
    for (prev, input, status, attention, seen, notify) in rows {
        let d = apply_hook(&prev, &ch(input));
        assert_eq!(
            (d.status, d.attention, d.seen, d.notify),
            (status, attention, seen, notify),
            "{prev:?} + {input:?}"
        );
    }
    assert_eq!(apply_hook(&st(S::Starting, A::None, true, false), &ch(S::Running)).hooks_active, Some(true));
    // mark_seen keeps a pending needs-input
    assert_eq!(mark_seen(&st(S::NeedsInput, A::NeedsInput, false, true)).attention, A::NeedsInput);
    assert_eq!(mark_seen(&st(S::Done, A::Done, false, true)).attention, A::None);
    // PostToolUse (any tool, a subagent's too) after a permission prompt → Working (#278)
    let tool = StatusChange { raw_event: "PostToolUse".into(), ..ch(S::Unknown) };
    let sub = StatusChange { raw_event: "PostToolUse:subagent".into(), ..ch(S::Unknown) };
    for t in [&tool, &sub] {
        let d = apply_hook(&st(S::NeedsInput, A::NeedsInput, false, true), t);
        assert_eq!((d.status, d.attention, d.notify), (S::Working, A::None, None));
    }
    // After Stop or idle: a main-thread tool means Claude resumed on its own; a background
    // subagent's tool doesn't.
    for prev in [st(S::WaitingUser, A::NeedsInput, false, false), st(S::Done, A::Done, false, false)] {
        let d = apply_hook(&prev, &tool);
        assert_eq!((d.status, d.attention, d.notify), (S::Working, A::Activity, None));
        let d = apply_hook(&prev, &sub);
        assert_eq!((d.status, d.attention, d.seen), (prev.status, prev.attention, prev.seen));
    }
    let d = apply_hook(&st(S::Running, A::None, true, false), &tool);
    assert_eq!(d.status, S::Running);
    // other "unchanged" changes (plugin set_attention None) don't clear NeedsInput
    assert_eq!(
        apply_hook(&st(S::NeedsInput, A::NeedsInput, false, true), &ch(S::Unknown)).status,
        S::NeedsInput
    );
    // heuristic
    assert_eq!(apply_heuristic(&st(S::Running, A::None, true, false), Heuristic::Output).status, S::Working);
    assert_eq!(apply_heuristic(&st(S::Working, A::None, true, false), Heuristic::Quiet).status, S::Done);
    assert_eq!(apply_heuristic(&st(S::Running, A::None, true, false), Heuristic::Quiet).status, S::Running);
    assert_eq!(
        apply_heuristic(&st(S::Working, A::None, true, false), Heuristic::Alert).attention,
        A::NeedsInput
    );
}

#[test]
fn notification_rules_table() {
    let n = NotificationSettings::default();
    let focused = WindowState { exists: true, visible: true, focused: true };
    let unfocused = WindowState { focused: false, ..focused };
    let closed = WindowState { exists: false, visible: false, focused: false };
    let noon = 12 * 60;
    // (kind, settings, window, pane visible) → fires
    // a blocked Claude by default, done opt-in (#433)
    let done = NotificationSettings { claude_done: true, ..n.clone() };
    let no_blocked = NotificationSettings { claude_blocked: false, ..done.clone() };
    let quiet = NotificationSettings { quiet_hours: "11:00-13:00".into(), ..done.clone() };
    let off = NotificationSettings { enabled: false, ..done.clone() };
    let always = NotificationSettings { only_when_unfocused: false, ..done.clone() };
    let rows = [
        (NotifyKind::ClaudeNeedsInput, &n, focused, true, false),
        (NotifyKind::ClaudeNeedsInput, &n, focused, false, true),
        (NotifyKind::ClaudeNeedsInput, &n, unfocused, true, true),
        (NotifyKind::ClaudeNeedsInput, &no_blocked, unfocused, false, false),
        (NotifyKind::ClaudeDone, &n, closed, false, false),
        (NotifyKind::ClaudeDone, &n, unfocused, false, false),
        (NotifyKind::ClaudeDone, &done, closed, false, true),
        (NotifyKind::ClaudeDone, &no_blocked, unfocused, false, true),
        (NotifyKind::ClaudeDone, &quiet, unfocused, false, false),
        (NotifyKind::ClaudeDone, &off, unfocused, false, false),
        (NotifyKind::ClaudeDone, &always, focused, true, true),
        (NotifyKind::BellBackground, &n, unfocused, false, false),
        (NotifyKind::ReviewRequested, &n, focused, false, true),
    ];
    for (kind, s, w, visible, fires) in rows {
        assert_eq!(should_notify(kind, s, w, visible, noon), fires, "{kind:?} {w:?} visible={visible}");
    }
}

fn claude_req() -> SpawnRequest {
    SpawnRequest {
        id: None,
        project_id: ProjectId::new("shop"),
        kind: SessionKind::Claude,
        name: Some("claude".into()),
        program: Some("claude".into()),
        args: vec![],
        cwd: None,
        env: Default::default(),
        cols: 80,
        rows: 24,
        work_item_id: None,
        restore: Default::default(),
        close_on_exit: Default::default(),
        template_id: None,
    }
}

fn attention_events(ui: &kelta_proto_testing::FakeUiBridge) -> Vec<(String, Attention, u32, u32)> {
    ui.events()
        .into_iter()
        .filter_map(|e| match e {
            UiEvent::AttentionChanged { project_id, level, needs_input_count, total_needs_input } => {
                Some((project_id.to_string(), level, needs_input_count, total_needs_input))
            }
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn hooks_drive_status_attention_and_notifications() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    h.core.project_activate(&ProjectId::new("shop")).unwrap();
    let a = h.core.session_spawn(claude_req()).await.unwrap();
    let b = h.core.session_spawn(claude_req()).await.unwrap();
    // a is on screen, b is a background session
    h.core
        .layout_open(
            &ProjectId::new("shop"),
            OpenPaneRequest {
                content: PaneContent::Terminal { session_id: a.id.clone() },
                placement: Placement::NewTab,
                focus: true,
                tab_title: None,
                work_item_id: None,
            },
        )
        .await
        .unwrap();
    let vis = h.core.visible_sessions();
    assert!(vis.contains(&a.id) && !vis.contains(&b.id));

    h.core.session_apply_hook(&a.id, ch(S::Running)).await.unwrap();
    let info = h.core.session_get(&a.id).unwrap();
    assert_eq!((info.status, info.status_source), (S::Running, StatusSource::Hook));
    assert!(info.claude.unwrap().hooks_active);

    // b needs input while the window is focused but b is hidden → notification
    h.core.session_apply_hook(&b.id, ch(S::NeedsInput)).await.unwrap();
    assert_eq!(h.core.session_get(&b.id).unwrap().attention, A::NeedsInput);
    assert_eq!(h.ui.notifications().len(), 1);
    assert_eq!(h.ui.notifications()[0].session_id.as_ref(), Some(&b.id));
    // a done while visible + focused → no attention, no notification
    h.core
        .session_apply_hook(&a.id, StatusChange { preview: Some("All done".into()), ..ch(S::Done) })
        .await
        .unwrap();
    let ai = h.core.session_get(&a.id).unwrap();
    assert_eq!((ai.status, ai.attention), (S::Done, A::None));
    assert_eq!(ai.claude.unwrap().preview.as_deref(), Some("All done"));
    assert_eq!(h.ui.notifications().len(), 1);
    // window unfocused: a errors → attention max-aggregates to NeedsInput (b) for the project
    h.ui.set_window_state(WindowState { exists: true, visible: true, focused: false });
    h.core.session_apply_hook(&a.id, ch(S::Error)).await.unwrap();
    let last = attention_events(&h.ui).last().cloned().unwrap();
    assert_eq!(last, ("shop".into(), A::NeedsInput, 1, 1));
    // b answered → project level drops to Error
    h.core.session_apply_hook(&b.id, ch(S::Working)).await.unwrap();
    assert_eq!(attention_events(&h.ui).last().cloned().unwrap(), ("shop".into(), A::Error, 0, 0));
    // PostToolUse: status unchanged, file recorded
    h.core
        .session_apply_hook(
            &b.id,
            StatusChange {
                file_edited: Some("/x/src/a.rs".into()),
                raw_event: "PostToolUse:Edit".into(),
                ..ch(S::Unknown)
            },
        )
        .await
        .unwrap();
    let bi = h.core.session_get(&b.id).unwrap();
    assert_eq!(bi.status, S::Working);
    assert_eq!(bi.claude.unwrap().files_touched, vec![std::path::PathBuf::from("/x/src/a.rs")]);
    // seen clears non-needs-input attention
    h.core.session_mark_seen(&a.id).unwrap();
    assert_eq!(h.core.session_get(&a.id).unwrap().attention, A::None);
}

#[tokio::test]
async fn answering_a_permission_prompt_clears_needs_input() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Running)).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::NeedsInput)).await.unwrap();
    assert_eq!(h.core.session_get(&s.id).unwrap().attention, A::NeedsInput);
    // Focus reports, arrows, Shift+Tab, DA/DSR replies, SGR and X10 mouse reports, paste markers,
    // kitty release/repeat/modified keys, unbracketed pastes: not answers (#303, #306, #317).
    let moves: [&[u8]; 15] = [
        b"\x1b[I",
        b"\x1b[A",
        b"\x1b[B",
        b"\x1bOA",
        b"\x1b[Z",
        b"\x1b[?1;2c",
        b"\x1b[12;40R",
        b"\x1b[<0;10;5M",
        b"\x1b[M #u",
        b"\x1b[200~",
        b"\x1b[13;1:3u",
        b"\x1b[13;1:2u",
        b"\x1b[121;5u",
        b"\x1b[121;69u",
        b"hello y\r",
    ];
    for bytes in moves {
        h.core.session_write(&s.id, bytes).await.unwrap();
        let info = h.core.session_get(&s.id).unwrap();
        assert_eq!((info.status, info.attention), (S::NeedsInput, A::NeedsInput), "{bytes:?}");
    }
    h.core.session_write(&s.id, b"1").await.unwrap();
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!((info.status, info.attention, info.status_source), (S::Working, A::None, StatusSource::Hook));
    // Raw keys, then their kitty CSI-u presses (#306).
    for answer in [
        &b"\r"[..],
        b"y",
        b"n",
        b"\x1b[13u",
        b"\x1b[49u",
        b"\x1b[121u",
        b"\x1b[13;1u",
        b"\x1b[110;1:1u",
        b"\x1b[13;65u",
        b"\x1b[121;129u",
    ] {
        h.core.session_apply_hook(&s.id, ch(S::NeedsInput)).await.unwrap();
        h.core.session_write(&s.id, answer).await.unwrap();
        assert_eq!(h.core.session_get(&s.id).unwrap().status, S::Working, "{answer:?}");
    }

    // Esc / Ctrl+C reject a prompt or interrupt a turn: no Stop hook comes, Claude waits.
    for (from, key) in [
        (S::NeedsInput, &b"\x1b"[..]),
        (S::NeedsInput, b"\x1b[27u"),
        (S::Working, b"\x1b"),
        (S::Working, b"\x1b[27;65u"),
        (S::Working, b"\x03"),
        (S::Working, b"\x1b[99;5u"),
    ] {
        h.core.session_apply_hook(&s.id, ch(from)).await.unwrap();
        h.core.session_write(&s.id, key).await.unwrap();
        let info = h.core.session_get(&s.id).unwrap();
        assert_eq!((info.status, info.attention), (S::WaitingUser, A::None), "{from:?} {key:?}");
    }
    // Esc release, other keys and text while working: still working.
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    for key in [&b"\x1b[27;1:3u"[..], b"\x1b[A", b"y", b"\r"] {
        h.core.session_write(&s.id, key).await.unwrap();
        assert_eq!(h.core.session_get(&s.id).unwrap().status, S::Working, "{key:?}");
    }

    // idle_prompt (Claude finished, unseen): typing the next prompt waits for UserPromptSubmit.
    h.core.session_apply_hook(&s.id, ch(S::Done)).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::WaitingUser)).await.unwrap();
    let before = h.core.session_get(&s.id).unwrap();
    assert_eq!((before.status, before.attention), (S::WaitingUser, A::NeedsInput));
    h.core.session_write(&s.id, b"next").await.unwrap();
    let after = h.core.session_get(&s.id).unwrap();
    assert_eq!((after.status, after.attention), (S::WaitingUser, A::NeedsInput));
}

#[tokio::test(start_paused = true)]
async fn ask_waits_on_the_session_until_typed_input() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    let options = vec!["A".to_owned(), "B".to_owned(), "C".to_owned()];
    let md = Some("**pick** <script>alert(1)</script>".to_owned());
    h.core.session_ask(&s.id, "Which one?".into(), options.clone(), md).unwrap();
    let info = h.core.session_get(&s.id).unwrap();
    let q = info.claude.unwrap().question.unwrap();
    assert_eq!((q.question.as_str(), q.options), ("Which one?", options));
    let body = q.body_html.unwrap();
    assert!(body.contains("<strong>pick</strong>") && !body.contains("script"), "{body}");
    // Needs input, but the status stays the hooks': only a real prompt disables the buttons.
    assert_eq!((info.status, info.attention), (S::Working, A::NeedsInput));
    for reply in [&b"\x1b[I"[..], b"\x1b[?1;2c", b"\x1b[200~"] {
        h.core.session_write(&s.id, reply).await.unwrap();
        assert!(h.core.session_get(&s.id).unwrap().claude.unwrap().question.is_some(), "{reply:?}");
    }
    h.core.session_write(&s.id, b"B").await.unwrap();
    assert!(h.core.session_get(&s.id).unwrap().claude.unwrap().question.is_none());
}

#[tokio::test(start_paused = true)]
async fn ask_caps_the_preview_and_keeps_the_question_when_the_write_fails() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    h.core.session_ask(&s.id, "x".repeat(10_000), vec!["A".into()], None).unwrap();
    let preview = h.core.session_get(&s.id).unwrap().claude.unwrap().preview.unwrap();
    assert_eq!(preview.chars().count(), kelta_core::status::PREVIEW_MAX);
    // The answer never reaches Claude: the question and its buttons stay.
    h.term.emit(&s.id, TerminalEvent::Exited { code: Some(1), signal: None });
    settle().await;
    assert!(h.core.session_write(&s.id, b"A").await.is_err());
    assert!(h.core.session_get(&s.id).unwrap().claude.unwrap().question.is_some());
}

#[tokio::test(start_paused = true)]
async fn ask_survives_the_stop_hook() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    h.core.session_ask(&s.id, "Which one?".into(), vec!["A".into()], None).unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Done)).await.unwrap();
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!((info.status, info.attention), (S::Done, A::NeedsInput));
}

#[tokio::test(start_paused = true)]
async fn output_stamps_the_last_output_time() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    assert_eq!(h.core.session_get(&s.id).unwrap().last_output_ms, None);
    let timers = h.core.perf_snapshot().timers_armed;
    h.term.emit(&s.id, TerminalEvent::Output);
    assert!(h.core.session_get(&s.id).unwrap().last_output_ms.is_some());
    assert_eq!(h.core.perf_snapshot().timers_armed, timers, "a stamp arms no timer");
}

#[tokio::test(start_paused = true)]
async fn a_status_change_stamps_the_status_time() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    assert_eq!(h.core.session_get(&s.id).unwrap().status_at_ms, None);
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    let at = h.core.session_get(&s.id).unwrap().status_at_ms;
    assert!(at.is_some());
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    assert_eq!(h.core.session_get(&s.id).unwrap().status_at_ms, at, "no change, no stamp");
    h.core.session_ask(&s.id, "Which one?".into(), vec!["A".into()], None).unwrap();
    let asked = h.core.session_get(&s.id).unwrap().status_at_ms;
    assert!(asked.is_some() && asked >= at);
}

#[tokio::test(start_paused = true)]
async fn hooks_inactive_falls_back_to_heuristics() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    assert_eq!(h.core.perf_snapshot().timers_armed, 1, "the 10 s hooks one-shot");
    tokio::time::sleep(Duration::from_secs(11)).await;
    settle().await;
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!(info.status_source, StatusSource::Heuristic);
    assert_eq!(h.core.perf_snapshot().timers_armed, 0);
    // output → Working (+ a 3 s quiet one-shot), quiet → Done
    h.term.emit(&s.id, TerminalEvent::Activity);
    assert_eq!(h.core.session_get(&s.id).unwrap().status, S::Working);
    assert_eq!(h.core.perf_snapshot().timers_armed, 1);
    tokio::time::sleep(Duration::from_secs(4)).await;
    settle().await;
    assert_eq!(h.core.session_get(&s.id).unwrap().status, S::Done);
    assert_eq!(h.core.perf_snapshot().timers_armed, 0);
    // BEL → needs input
    h.term.emit(&s.id, TerminalEvent::Bell);
    assert_eq!(h.core.session_get(&s.id).unwrap().attention, A::NeedsInput);

    // a session whose SessionStart arrives in time stays hook-driven
    let t = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&t.id, ch(S::Running)).await.unwrap();
    settle().await;
    tokio::time::sleep(Duration::from_secs(11)).await;
    settle().await;
    assert_eq!(h.core.session_get(&t.id).unwrap().status_source, StatusSource::Hook);
}

/// Ticket #366: a `Stop` whose client closed right after writing it (macOS dropped those) still
/// marks the background session done, with the "finished" notification (opt-in since #433).
#[tokio::test]
async fn stop_from_a_closed_client_marks_done_and_notifies() {
    let tmp = tempfile::tempdir().unwrap();
    let mut settings = Settings::defaults();
    settings.notifications.claude_done = true;
    let h = start(tmp.path(), settings, vec![project("shop", tmp.path())]);
    let sock = h.core.server().start_ctl().await.unwrap();
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    let token = h.term.with_session(&s.id, |x| x.spec.env["KELTA_HOOK_TOKEN"].clone()).unwrap();
    let hook = |event: &str| {
        serde_json::json!({ "v": 1, "cmd": "hook", "session": s.id, "token": token,
            "payload": { "hook_event_name": event, "last_assistant_message": "All done" } })
    };
    assert_eq!(ctl_send(&sock, hook("UserPromptSubmit")).await["ok"], true);
    assert!(!h.core.visible_sessions().contains(&s.id));
    let mut c = std::os::unix::net::UnixStream::connect(&sock).unwrap();
    std::io::Write::write_all(&mut c, format!("{}\n", hook("Stop")).as_bytes()).unwrap();
    drop(c);
    let t0 = std::time::Instant::now();
    while h.core.session_get(&s.id).unwrap().status != S::Done && t0.elapsed() < Duration::from_secs(1) {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!((info.status, info.attention), (S::Done, A::Done), "Stop not applied within a second");
    let n = h.ui.notifications();
    assert_eq!(n.len(), 1);
    assert_eq!((n[0].title.as_str(), n[0].body.as_deref()), ("Your turn: claude", Some("All done")));
    assert_eq!(n[0].session_id.as_ref(), Some(&s.id));
}

#[tokio::test]
async fn ctl_hook_through_the_server() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let sock = h.core.server().start_ctl().await.unwrap();
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    let token = h.term.with_session(&s.id, |x| x.spec.env["KELTA_HOOK_TOKEN"].clone()).unwrap();
    let hook = |token: &str, payload: serde_json::Value| serde_json::json!({ "v": 1, "cmd": "hook", "session": s.id, "token": token, "payload": payload });
    let mut rx = h.core.subscribe();
    let bad =
        ctl_send(&sock, hook("nope", serde_json::json!({ "hook_event_name": "PermissionRequest" }))).await;
    assert_eq!(bad["ok"], false, "{bad}");
    // `/clear` starts a new Claude conversation: the resume uuid must follow it.
    let r = ctl_send(
        &sock,
        hook(
            &token,
            serde_json::json!({ "hook_event_name": "PermissionRequest", "session_id": "claude-uuid-2" }),
        ),
    )
    .await;
    assert_eq!(r["ok"], true, "{r}");
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!(info.status, S::NeedsInput);
    assert_eq!(info.claude.unwrap().session_uuid, "claude-uuid-2");
    let edit = serde_json::json!({
        "hook_event_name": "PostToolUse",
        "session_id": "claude-uuid-2",
        "tool_name": "Edit",
        "tool_input": { "file_path": "/x/a.rs" },
    });
    assert_eq!(ctl_send(&sock, hook(&token, edit)).await["ok"], true);
    h.core.publish(kelta_proto::events::BusEvent::new("custom.end", serde_json::json!({})));
    let (mut hooks, mut edits) = (Vec::new(), Vec::new());
    loop {
        let ev = rx.recv().await.unwrap();
        match ev.name.as_str() {
            "claude.hook" => hooks.push(ev.payload["event"].clone()),
            "claude.file_edited" => edits.push(ev.payload),
            "custom.end" => break,
            _ => {}
        }
    }
    assert_eq!(hooks, ["PermissionRequest", "PostToolUse"]);
    assert_eq!(edits, [serde_json::json!({ "path": "/x/a.rs", "tool": "Edit" })], "one event per edit");
    // only custom.* can be emitted
    assert!(
        h.core
            .ctl(CtlCommand::Emit {
                name: "session.spawned".into(),
                payload: serde_json::json!({}),
                project: None,
            })
            .await
            .is_err()
    );
    h.core
        .ctl(CtlCommand::Emit {
            name: "custom.deploy".into(),
            payload: serde_json::json!({"ok": 1}),
            project: None,
        })
        .await
        .unwrap();
    assert_eq!(h.core.ctl(CtlCommand::Version).await.unwrap()["version"], kelta_proto::VERSION);
}

#[tokio::test]
async fn osc52_policy() {
    let tmp = tempfile::tempdir().unwrap();
    let mut settings = Settings::defaults();
    settings.terminal.osc52 = Osc52::Write;
    let h = start(tmp.path(), settings, vec![project("shop", tmp.path())]);
    let s = h
        .core
        .session_spawn(SpawnRequest { kind: SessionKind::Shell, program: None, ..claude_req() })
        .await
        .unwrap();
    h.term
        .emit(&s.id, TerminalEvent::ClipboardStore { kind: ClipboardKind::Clipboard, text: "copied".into() });
    settle().await;
    assert_eq!(h.core.clipboard_read(ClipboardKind::Clipboard).await.unwrap(), "copied");
    // write-only: loads are not answered
    h.term.emit(&s.id, TerminalEvent::ClipboardLoad { kind: ClipboardKind::Clipboard });
    settle().await;
    assert!(h.term.written(&s.id).is_empty());
    h.cfg.update(|s| s.terminal.osc52 = Osc52::ReadWrite);
    h.term.emit(&s.id, TerminalEvent::ClipboardLoad { kind: ClipboardKind::Clipboard });
    // The reply goes through the blocking pool (#523).
    for _ in 0..200 {
        if !h.term.written(&s.id).is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    assert_eq!(h.term.written(&s.id), b"\x1b]52;c;Y29waWVk\x07".to_vec());
    h.cfg.update(|s| s.terminal.osc52 = Osc52::Off);
    h.term.emit(&s.id, TerminalEvent::ClipboardStore { kind: ClipboardKind::Clipboard, text: "nope".into() });
    settle().await;
    assert_eq!(h.core.clipboard_read(ClipboardKind::Clipboard).await.unwrap(), "copied");
}

/// Ticket #257: a log full of OSC 9/777 notifies once per 5 s; a repeated title is not a change.
#[tokio::test]
async fn program_notifications_are_rate_limited() {
    let tmp = tempfile::tempdir().unwrap();
    let mut settings = Settings::defaults();
    settings.notifications.quiet_hours = String::new();
    settings.notifications.only_when_unfocused = false;
    let h = start(tmp.path(), settings, vec![project("shop", tmp.path())]);
    let s = h
        .core
        .session_spawn(SpawnRequest { kind: SessionKind::Shell, program: None, ..claude_req() })
        .await
        .unwrap();
    for i in 0..50 {
        h.term.emit(&s.id, TerminalEvent::Notify { title: None, body: format!("n{i}") });
    }
    settle().await;
    assert_eq!(h.ui.notifications().len(), 1);
}

/// Ticket #135: statusline spend lands on the work item at SessionEnd and quit, summed across
/// sessions, `/clear` resets and restarts; a resumed process's restored cost is not counted twice.
#[tokio::test]
async fn claude_cost_rolls_up_to_the_work_item() {
    use kelta_core::store::q;
    use kelta_proto::model::ClaudeUsage;
    let tmp = tempfile::tempdir().unwrap();
    let item = kelta_proto::model::WorkItem { cost_usd: 0.0, ..kelta_proto::samples::work_item() };
    let id = item.id.clone();
    let usage = |cost_usd| ClaudeUsage { cost_usd, ..ClaudeUsage::default() };
    let end = StatusChange { raw_event: "SessionEnd".into(), ..ch(S::Exited) };
    let linked = || SpawnRequest { work_item_id: Some(id.clone()), ..claude_req() };
    let cost = |h: &H| {
        let id = id.clone();
        let store = h.core.store().clone();
        async move { store.call(move |c| q::work_get(c, &id)).await.unwrap().unwrap().cost_usd }
    };
    {
        let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
        let it = item.clone();
        h.core.store().call(move |c| q::work_put(c, &it)).await.unwrap();
        let s = h.core.session_spawn(linked()).await.unwrap();
        for c in [0.0, 1.0, 1.5] {
            h.core.session_set_usage(&s.id, usage(c)).await.unwrap();
        }
        let unsaved = |h: &H| h.core.session_get(&s.id).unwrap().claude.unwrap().usage.unwrap().unsaved_usd;
        assert_eq!(unsaved(&h), 1.5);
        h.core.session_apply_hook(&s.id, end.clone()).await.unwrap();
        assert_eq!((cost(&h).await, unsaved(&h)), (1.5, 0.0));
        // A second SessionEnd adds nothing; `/clear` restarts Claude's counter.
        h.core.session_apply_hook(&s.id, end.clone()).await.unwrap();
        h.core.session_set_usage(&s.id, usage(0.2)).await.unwrap();
        assert_eq!(unsaved(&h), 0.2);
        // Quit saves what SessionEnd did not.
        h.core.shutdown().await.unwrap();
        assert_eq!(cost(&h).await, 1.7);
    }
    // Restart: the resumed Claude reports its restored 0.2 first (baseline), then spends 0.5.
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(linked()).await.unwrap();
    for c in [0.2, 0.7] {
        h.core.session_set_usage(&s.id, usage(c)).await.unwrap();
    }
    h.core.session_apply_hook(&s.id, end).await.unwrap();
    assert!((cost(&h).await - 2.2).abs() < 1e-9);
    // SIGKILL with no SessionEnd: the exit saves the 0.3 spent since.
    h.core.session_set_usage(&s.id, usage(1.0)).await.unwrap();
    h.core.session_kill(&s.id, true).await.unwrap();
    for _ in 0..100 {
        if (cost(&h).await - 2.5).abs() < 1e-9 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("killed session's cost not saved: {}", cost(&h).await);
}

/// #272: hooks drive the live view of a session's Claude `Workflow` run, read from its files.
#[tokio::test]
async fn workflow_runs_follow_hooks_and_files() {
    use kelta_proto::hooks::HookPayload;
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    let sess = tmp.path().join("claude/sess");
    let run_dir = sess.join("subagents/workflows/wf_t1-1");
    std::fs::create_dir_all(sess.join("workflows/scripts")).unwrap();
    std::fs::create_dir_all(&run_dir).unwrap();
    std::fs::write(sess.join("workflows/scripts/demo-wf_t1-1.js"), "").unwrap();
    let hook = |event: &str, tool: Option<&str>, extra: serde_json::Value| {
        let mut p = HookPayload {
            hook_event_name: event.into(),
            transcript_path: Some(tmp.path().join("claude/sess.jsonl")),
            tool_name: tool.map(Into::into),
            ..Default::default()
        };
        if let serde_json::Value::Object(m) = extra {
            p.extra.extend(m);
        }
        h.core.session_claude_runs_hook(&s.id, &p);
    };
    let runs = || -> Vec<(String, Vec<(String, bool)>)> {
        h.ui.events()
            .into_iter()
            .filter_map(|e| match e {
                UiEvent::WorkflowUpdated { run } => Some((
                    run.status,
                    run.phases
                        .iter()
                        .flat_map(|p| p.agents.iter().map(|a| (a.label.clone(), a.done)))
                        .collect(),
                )),
                _ => None,
            })
            .collect()
    };

    hook("PostToolUse", Some("Workflow"), serde_json::json!({"tool_response": {"runId": "wf_t1-1"}}));
    assert_eq!(runs(), [("running".to_owned(), vec![])]);
    let ran = || h.ui.notifications().into_iter().filter(|n| n.run_id.is_some()).collect::<Vec<_>>();
    assert!(ran().is_empty(), "a running run does not notify");
    assert_eq!(h.core.claude_runs_list(&s.id)[0].name.as_deref(), Some("demo"));

    std::fs::write(
        run_dir.join("journal.jsonl"),
        "{\"type\":\"started\",\"agentId\":\"a1\",\"label\":\"implement-#1\",\"phase\":\"Implement\"}\n",
    )
    .unwrap();
    hook("SubagentStart", None, serde_json::json!({"agent_id": "a1"}));
    hook("SubagentStop", None, serde_json::json!({"agent_id": "a1"}));
    let r = runs();
    assert_eq!(r.len(), 3);
    assert_eq!(r[1].1, [("implement-#1".to_owned(), false)]);
    assert_eq!(r[2].1, [("implement-#1".to_owned(), true)]);

    h.cfg.update(|s| {
        s.notifications.claude_done = true;
        s.notifications.only_when_unfocused = false;
    });
    std::fs::write(sess.join("workflows/wf_t1-1.json"), r#"{"status":"completed","totalTokens":9}"#).unwrap();
    hook("Stop", None, serde_json::json!({}));
    hook("Stop", None, serde_json::json!({}));
    let ran = ran();
    assert_eq!(ran.len(), 1, "a run's end notifies once");
    assert_eq!(ran[0].run_id.as_deref(), Some("wf_t1-1"));
    assert_eq!(ran[0].session_id.as_ref(), Some(&s.id));
    assert_eq!(ran[0].title, "demo finished");
    assert_eq!(runs().len(), 4, "a finished run is not read again");
    assert_eq!(h.core.claude_runs_list(&s.id)[0].total_tokens, Some(9));
    // The other ends pick their kind: failed pings as blocked, completed obeys `claude_done`, killed never pings.
    let end = |id: &str, status: &str| {
        hook("PostToolUse", Some("Workflow"), serde_json::json!({"tool_response": {"runId": id}}));
        std::fs::write(sess.join(format!("workflows/{id}.json")), format!(r#"{{"status":"{status}"}}"#))
            .unwrap();
        hook("Stop", None, serde_json::json!({}));
    };
    h.cfg.update(|s| s.notifications.claude_done = false);
    end("wf_t1-2", "failed");
    let run_notes = || h.ui.notifications().into_iter().filter(|n| n.run_id.is_some()).collect::<Vec<_>>();
    let failed = run_notes();
    assert_eq!(failed.len(), 2, "a failed run notifies even with claude_done off");
    assert_eq!(failed[1].title, "wf_t1-2 failed");
    assert_eq!(failed[1].run_id.as_deref(), Some("wf_t1-2"));
    end("wf_t1-3", "completed");
    assert_eq!(run_notes().len(), 2, "claude_done = false silences a completed run");
    h.cfg.update(|s| s.notifications.claude_done = true);
    end("wf_t1-4", "killed");
    assert_eq!(run_notes().len(), 2, "a killed run raises nothing");

    std::fs::write(
        run_dir.join("agent-a1.jsonl"),
        "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"hi\"}]}}\n",
    )
    .unwrap();
    let tail = h.core.claude_run_tail(&s.id, "wf_t1-1", "a1").unwrap();
    assert_eq!(tail[0].text, "hi");
    assert!(h.core.claude_run_tail(&s.id, "wf_t1-1", "../a1").is_err());
    assert!(h.core.claude_run_tail(&s.id, "wf_other", "a1").is_err());
}

#[tokio::test]
async fn pre_tool_use_sets_the_activity_and_stop_clears_it() {
    use kelta_proto::hooks::HookPayload;
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    let activity = || h.core.session_get(&s.id).unwrap().claude.unwrap().activity;
    let pre = HookPayload {
        hook_event_name: "PreToolUse".into(),
        tool_name: Some("Read".into()),
        tool_input: Some(serde_json::json!({ "file_path": "/x/invoices.rs" })),
        ..Default::default()
    };
    h.core.session_claude_runs_hook(&s.id, &pre);
    assert_eq!(activity().as_deref(), Some("Reading invoices.rs"));
    h.core.session_claude_runs_hook(
        &s.id,
        &HookPayload { hook_event_name: "Stop".into(), ..Default::default() },
    );
    assert_eq!(activity(), None);
}

#[tokio::test]
async fn bash_test_hooks_publish_the_test_runs_and_the_first_prompt() {
    use kelta_proto::hooks::HookPayload;
    use kelta_proto::model::ClaudeTestState;
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    let bash = |event: &str| {
        let mut p = HookPayload {
            hook_event_name: event.into(),
            tool_name: Some("Bash".into()),
            tool_input: Some(serde_json::json!({ "command": "cargo test" })),
            ..Default::default()
        };
        p.extra.insert("tool_use_id".into(), "t1".into());
        p
    };
    h.core.session_claude_runs_hook(&s.id, &bash("PreToolUse"));
    h.core.session_claude_runs_hook(&s.id, &bash("PostToolUse"));
    h.core.session_claude_runs_hook(
        &s.id,
        &HookPayload {
            hook_event_name: "UserPromptSubmit".into(),
            prompt: Some("Fix the login".into()),
            ..Default::default()
        },
    );
    let claude =
        h.ui.events()
            .into_iter()
            .filter_map(|e| match e {
                UiEvent::SessionUpdated { session } => session.claude,
                _ => None,
            })
            .next_back()
            .unwrap();
    assert_eq!(claude.tests[0].state, ClaudeTestState::Passed);
    assert_eq!(claude.tests[0].command, "cargo test");
    assert_eq!(claude.first_prompt.as_deref(), Some("Fix the login"));
}

fn first_toast(h: &H) -> Toast {
    h.ui.events()
        .into_iter()
        .find_map(|e| match e {
            UiEvent::Toast { toast } => Some(toast),
            _ => None,
        })
        .expect("a toast")
}

/// Ticket #482: the fallback toast links Settings as `secondary`, so it never takes `run_last`
/// like any other plain toast.
#[tokio::test]
async fn notification_fallback_toast_links_settings_as_secondary() {
    use kelta_proto::events::Notification;
    use kelta_proto::ext::Urgency;
    let tmp = tempfile::tempdir().unwrap();
    let mut settings = Settings::defaults();
    settings.notifications.quiet_hours = String::new();
    settings.notifications.only_when_unfocused = false;
    let h = start(tmp.path(), settings, vec![project("shop", tmp.path())]);
    h.ui.fail_notifications();
    let n = Notification {
        title: "SHOP-1 ready to review".into(),
        body: None,
        urgency: Urgency::Normal,
        project_id: None,
        session_id: None,
        run_id: None,
    };
    h.core.notify(n).await.unwrap();
    let toast = first_toast(&h);
    assert!(toast.action.is_none());
    assert_eq!(
        toast.secondary,
        Some(ToastAction {
            label: "Notification settings".into(),
            command: "settings.open".into(),
            args: Some(serde_json::json!({ "section": "notifications" })),
        })
    );
}

/// Ticket #482: the memory-cap toast opens its setting.
#[tokio::test]
async fn memory_cap_toast_opens_its_setting() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h
        .core
        .session_spawn(SpawnRequest { kind: SessionKind::Shell, program: None, ..claude_req() })
        .await
        .unwrap();
    h.term.emit(&s.id, TerminalEvent::MemoryCapReached { cap_mb: 160 });
    settle().await;
    assert_eq!(
        first_toast(&h).action,
        Some(ToastAction {
            label: "Open setting".into(),
            command: "settings.open".into(),
            args: Some(serde_json::json!({ "key": "terminal.memory_cap_mb" })),
        })
    );
}

#[tokio::test(start_paused = true)]
async fn stop_interrupts_and_reads_stopped_until_the_next_input() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    h.core.session_stop(&s.id).unwrap();
    assert!(h.term.written(&s.id).ends_with(b"\x03"));
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!((info.status, info.stopped), (S::WaitingUser, true));
    // Esc and Ctrl+C keep it; typed text clears it.
    h.core.session_write(&s.id, b"\x1b").await.unwrap();
    h.core.session_write(&s.id, b"\x03").await.unwrap();
    assert!(h.core.session_get(&s.id).unwrap().stopped);
    h.core.session_write(&s.id, b"next").await.unwrap();
    assert!(!h.core.session_get(&s.id).unwrap().stopped);
    h.term.emit(&s.id, TerminalEvent::Exited { code: Some(130), signal: None });
    settle().await;
    assert!(h.core.session_stop(&s.id).is_err());
}

#[tokio::test(start_paused = true)]
async fn a_permission_prompt_after_a_stop_ends_stopped() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let s = h.core.session_spawn(claude_req()).await.unwrap();
    h.core.session_apply_hook(&s.id, ch(S::Working)).await.unwrap();
    h.core.session_stop(&s.id).unwrap();
    // The interrupted turn's trailing tool event keeps it stopped; a background task's new prompt does not.
    h.core
        .session_apply_hook(&s.id, StatusChange { raw_event: "PostToolUse:Bash".into(), ..ch(S::Working) })
        .await
        .unwrap();
    assert!(h.core.session_get(&s.id).unwrap().stopped);
    h.core.session_apply_hook(&s.id, ch(S::NeedsInput)).await.unwrap();
    let info = h.core.session_get(&s.id).unwrap();
    assert_eq!((info.status, info.stopped), (S::NeedsInput, false));
}
