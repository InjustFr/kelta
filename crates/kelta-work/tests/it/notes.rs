//! Review notes (#133): added from Kelta's nvim, sent in one message (held while Claude works and
//! delivered on its `Stop`), then judged touched / untouched on the next `Stop`.

use std::path::Path;
use std::time::Duration;

use crate::common::{Fx, git, has_git, project};
use kelta_proto::api::{CoreApi, WorkStore};
use kelta_proto::error::ErrorCode;
use kelta_proto::events::{BusEvent, bus};
use kelta_proto::ids::SessionId;
use kelta_proto::model::{
    Lifecycle, NoteState, ReviewNote, SessionKind, SessionStatus, StatusSource, WorkItem, WorkSource,
    WorkState,
};
use kelta_proto::samples;
use serde_json::json;

fn stop(fx: &Fx, sid: &SessionId) {
    let mut s = fx.core.sessions().into_iter().find(|s| &s.id == sid).unwrap();
    (s.status, s.status_source) = (SessionStatus::Done, StatusSource::Hook);
    fx.core.insert_session(s);
    let payload = json!({ "hook_event_name": "Stop" });
    fx.core.publish(
        BusEvent::new(bus::CLAUDE_HOOK, json!({ "event": "Stop", "payload": payload }))
            .with_session(sid.clone()),
    );
}

async fn wait_notes(fx: &Fx, item: &WorkItem, pred: impl Fn(&[ReviewNote]) -> bool) -> Vec<ReviewNote> {
    for _ in 0..500 {
        let notes = fx.store.notes(&item.id).await.unwrap();
        if pred(&notes) {
            return notes;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("notes never reached the expected state");
}

#[tokio::test]
async fn notes_go_in_one_message_after_the_busy_turn_and_are_judged_on_the_next_stop() {
    if !has_git() {
        eprintln!("skipping: git not found");
        return;
    }
    let fx = Fx::new();
    let w = fx.service();
    let mut t = samples::ticket_ref();
    t.key = "SHOP-141".into();
    let item = w.start(w.plan(&project(), WorkSource::Ticket { ticket: t }).await.unwrap()).await.unwrap();
    let live = |k: fn(&SessionKind) -> bool| {
        fx.spawned_of(k).into_iter().find(|s| s.lifecycle == Lifecycle::Live).unwrap().id
    };
    let claude = live(|k| *k == SessionKind::Claude);
    let editor = live(|k| matches!(k, SessionKind::Editor { .. }));

    // Kelta's nvim loads the notes plugin; any other nvim never sees it.
    let call = fx
        .core
        .calls()
        .into_iter()
        .find(|c| c.method == "session_spawn" && c.args["kind"]["type"] == "editor");
    let args: Vec<String> = serde_json::from_value(call.unwrap().args["args"].clone()).unwrap();
    assert_eq!(args[0], "--cmd");
    let lua = fx.dirs.data.join("nvim/kelta.lua");
    assert_eq!(args[1], format!("lua dofile([==[{}]==])", lua.display()));
    assert!(std::fs::read_to_string(&lua).unwrap().contains("note_resolve"));

    let wt = &item.worktree;
    let text: String = (1..=40).map(|i| format!("line {i}\n")).collect();
    std::fs::write(wt.join("a.rs"), &text).unwrap();
    git(wt, &["add", "a.rs"]);
    git(wt, &["commit", "-q", "-m", "a"]);
    w.note_add(&editor, &wt.join("a.rs"), (12, 10), " use the backoff helper ").await.unwrap();
    let view = w.note_add(&editor, &wt.join("a.rs"), (35, 35), "rename").await.unwrap();
    assert_eq!(view.notes.len(), 2);
    let e = w.note_add(&editor, Path::new("/etc/hosts"), (1, 1), "x").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidArgument, "outside the worktree");

    // Claude is mid-turn: nothing typed, the message waits for its Stop.
    let mut s = fx.core.session_get(&claude).unwrap();
    (s.status, s.status_source) = (SessionStatus::Working, StatusSource::Hook);
    fx.core.insert_session(s);
    let out = w.notes_send(&item.id).await.unwrap();
    assert!(out.notes.iter().all(|n| n.state == NoteState::Sent && n.sent_at.is_some()));
    assert_eq!(fx.core.written_text(&claude), "");

    stop(&fx, &claude);
    let msg = "Review notes:\n- @a.rs#L10-12 — use the backoff helper\n- @a.rs#L35 — rename\n\
               Address each, then reply with one line per note saying what you changed.";
    for _ in 0..500 {
        if !fx.core.written_text(&claude).is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(fx.core.written_text(&claude), format!("\x1b[200~{msg}\x1b[201~\r"));
    assert!(fx.store.notes(&item.id).await.unwrap().iter().all(|n| n.state == NoteState::Sent));

    // Claude's turn changes line 15 only: the first note is touched, the second is not.
    std::fs::write(wt.join("a.rs"), text.replace("line 15\n", "line fifteen\n")).unwrap();
    stop(&fx, &claude);
    let notes = wait_notes(&fx, &item, |n| n.iter().all(|n| n.state != NoteState::Sent)).await;
    assert_eq!(
        notes.iter().map(|n| (n.line_start, n.state)).collect::<Vec<_>>(),
        [(10, NoteState::Touched), (35, NoteState::Untouched)]
    );
    let since = w.notes(&item.id).await.unwrap().since.unwrap();
    assert_eq!((since.insertions, since.deletions), (1, 1));

    // Resolved notes stay out; the untouched one goes again, pasted now that Claude is idle.
    w.note_resolve_of_session(&editor, notes[0].id).await.unwrap();
    w.notes_send(&item.id).await.unwrap();
    let typed = fx.core.written_text(&claude);
    assert!(typed.ends_with("Review notes:\n- @a.rs#L35 — rename\nAddress each, then reply with one line per note saying what you changed.\x1b[201~\r"), "{typed}");
    let e = w.notes_send(&item.id).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidArgument, "nothing open");
}

#[tokio::test]
async fn a_held_message_that_fails_at_stop_reopens_its_notes() {
    if !has_git() {
        eprintln!("skipping: git not found");
        return;
    }
    let fx = Fx::new();
    let w = fx.service();
    let item = w
        .start(w.plan(&project(), WorkSource::Ticket { ticket: samples::ticket_ref() }).await.unwrap())
        .await
        .unwrap();
    let live = |k: fn(&SessionKind) -> bool| {
        fx.spawned_of(k).into_iter().find(|s| s.lifecycle == Lifecycle::Live).unwrap().id
    };
    let claude = live(|k| *k == SessionKind::Claude);
    let editor = live(|k| matches!(k, SessionKind::Editor { .. }));
    std::fs::write(item.worktree.join("a.rs"), "x\n").unwrap();
    w.note_add(&editor, &item.worktree.join("a.rs"), (1, 1), "why?").await.unwrap();
    let mut s = fx.core.session_get(&claude).unwrap();
    (s.status, s.status_source) = (SessionStatus::Working, StatusSource::Hook);
    fx.core.insert_session(s);
    w.notes_send(&item.id).await.unwrap();

    // The item can no longer be resumed when Claude stops: the message cannot go.
    let set_state = |state| async {
        let mut i = fx.store.get_item(&item.id).await.unwrap().unwrap();
        i.state = state;
        fx.store.put_item(&i).await.unwrap();
    };
    set_state(WorkState::Finished).await;
    stop(&fx, &claude);
    wait_notes(&fx, &item, |n| n.iter().all(|n| n.state == NoteState::Open && n.sent_at.is_none())).await;
    assert!(fx.core.toasts().iter().any(|t| t.text.contains("did not reach Claude")));

    // Not held any more: a later Stop types nothing; sending again pastes the notes once.
    set_state(WorkState::Active).await;
    stop(&fx, &claude);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(fx.core.written_text(&claude), "");
    w.notes_send(&item.id).await.unwrap();
    assert_eq!(fx.core.written_text(&claude).matches("Review notes:").count(), 1);
}

#[tokio::test]
async fn a_held_message_goes_when_claude_idles_without_a_stop() {
    if !has_git() {
        eprintln!("skipping: git not found");
        return;
    }
    let fx = Fx::new();
    let w = fx.service();
    let item = w
        .start(w.plan(&project(), WorkSource::Ticket { ticket: samples::ticket_ref() }).await.unwrap())
        .await
        .unwrap();
    let live = |k: fn(&SessionKind) -> bool| {
        fx.spawned_of(k).into_iter().find(|s| s.lifecycle == Lifecycle::Live).unwrap().id
    };
    let claude = live(|k| *k == SessionKind::Claude);
    let editor = live(|k| matches!(k, SessionKind::Editor { .. }));
    std::fs::write(item.worktree.join("a.rs"), "x\n").unwrap();
    w.note_add(&editor, &item.worktree.join("a.rs"), (1, 1), "why?").await.unwrap();
    let mut s = fx.core.session_get(&claude).unwrap();
    (s.status, s.status_source) = (SessionStatus::Working, StatusSource::Hook);
    fx.core.insert_session(s.clone());
    w.notes_send(&item.id).await.unwrap();
    assert_eq!(fx.core.written_text(&claude), "");

    // Esc: no Stop, only Claude's idle notification.
    s.status = SessionStatus::WaitingUser;
    fx.core.insert_session(s);
    let payload = json!({ "hook_event_name": "Notification", "notification_type": "idle_prompt" });
    fx.core.publish(
        BusEvent::new(bus::CLAUDE_HOOK, json!({ "event": "Notification", "payload": payload }))
            .with_session(claude.clone()),
    );
    for _ in 0..500 {
        if !fx.core.written_text(&claude).is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    // Delivered once: the next Stop judges the notes and types nothing.
    stop(&fx, &claude);
    wait_notes(&fx, &item, |n| n.iter().all(|n| n.state != NoteState::Sent)).await;
    assert_eq!(fx.core.written_text(&claude).matches("Review notes:").count(), 1);
}

#[tokio::test]
async fn a_prompt_held_while_the_stop_delivery_runs_is_not_lost() {
    if !has_git() {
        eprintln!("skipping: git not found");
        return;
    }
    let fx = Fx::new();
    let w = fx.service();
    let item = w
        .start(w.plan(&project(), WorkSource::Ticket { ticket: samples::ticket_ref() }).await.unwrap())
        .await
        .unwrap();
    let live = |k: fn(&SessionKind) -> bool| {
        fx.spawned_of(k).into_iter().find(|s| s.lifecycle == Lifecycle::Live).unwrap().id
    };
    let claude = live(|k| *k == SessionKind::Claude);
    let editor = live(|k| matches!(k, SessionKind::Editor { .. }));
    let working = |on: bool| {
        let mut s = fx.core.session_get(&claude).unwrap();
        (s.status, s.status_source) =
            (if on { SessionStatus::Working } else { SessionStatus::Done }, StatusSource::Hook);
        fx.core.insert_session(s);
    };
    std::fs::write(item.worktree.join("a.rs"), "x\ny\n").unwrap();
    w.note_add(&editor, &item.worktree.join("a.rs"), (1, 1), "first").await.unwrap();
    working(true);
    w.notes_send(&item.id).await.unwrap();

    // The Stop starts delivering the first message and blocks on the terminal write...
    let gate = fx.core.hold_writes();
    let writes = || fx.core.calls().iter().filter(|c| c.method == "session_write").count();
    stop(&fx, &claude);
    for _ in 0..500 {
        if writes() > 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(writes(), 1);
    // ...Claude starts another turn and the user sends a second message: held.
    working(true);
    w.note_add(&editor, &item.worktree.join("a.rs"), (2, 2), "second").await.unwrap();
    w.notes_send(&item.id).await.unwrap();
    gate.add_permits(1000);
    for _ in 0..500 {
        if fx.core.written_text(&claude).contains("first") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }

    // The next Stop still delivers it.
    stop(&fx, &claude);
    for _ in 0..500 {
        if fx.core.written_text(&claude).contains("second") {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("the second message was dropped: {}", fx.core.written_text(&claude));
}

#[tokio::test]
async fn a_message_held_while_a_saga_step_runs_survives_the_step_save() {
    if !has_git() {
        eprintln!("skipping: git not found");
        return;
    }
    let fx = Fx::new();
    fx.settings(|s| s.worktree.setup = vec!["true".into()]);
    let w = fx.service();
    let plan = w.plan(&project(), WorkSource::Ticket { ticket: samples::ticket_ref() }).await.unwrap();
    let start = tokio::spawn({
        let w = w.clone();
        async move { w.start(plan).await }
    });
    let first = fx.wait_session(|s| s.kind == SessionKind::Setup).await;
    fx.core.exit_session(&first, 0);
    let item = start.await.unwrap().unwrap();
    let claude = fx.spawned_of(|k| *k == SessionKind::Claude).into_iter().next().unwrap().id;

    // Setup re-runs and blocks the saga; meanwhile Claude works and a message is held.
    let retry = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        async move { w.retry_step(&id, "setup").await }
    });
    let setup = fx.wait_session(|s| s.kind == SessionKind::Setup && s.id != first).await;
    let mut s = fx.core.session_get(&claude).unwrap();
    (s.status, s.status_source) = (SessionStatus::Working, StatusSource::Hook);
    fx.core.insert_session(s);
    assert!(w.deliver_prompt(&item.id, "held mid-step").await.unwrap());
    fx.core.exit_session(&setup, 0);
    retry.await.unwrap().unwrap();

    stop(&fx, &claude);
    for _ in 0..500 {
        if !fx.core.written_text(&claude).is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(fx.core.written_text(&claude), "\x1b[200~held mid-step\x1b[201~\r");
}

#[tokio::test]
async fn diff_text_returns_each_file_and_its_hunks() {
    if !has_git() {
        eprintln!("skipping: git not found");
        return;
    }
    let fx = Fx::new();
    let w = fx.service();
    let mut t = samples::ticket_ref();
    t.key = "SHOP-141".into();
    let item = w.start(w.plan(&project(), WorkSource::Ticket { ticket: t }).await.unwrap()).await.unwrap();
    let wt = &item.worktree;
    std::fs::write(wt.join("a.rs"), "one\ntwo\n").unwrap();
    std::fs::write(wt.join("b.rs"), "x\n").unwrap();
    git(wt, &["add", "a.rs", "b.rs"]);
    git(wt, &["commit", "-q", "-m", "a"]);
    std::fs::write(wt.join("a.rs"), "one\n2\n").unwrap();
    git(wt, &["commit", "-qam", "edit"]);
    std::fs::write(wt.join("wip.rs"), "wip\n").unwrap();
    let files = w.diff_text(&item.id, None).await.unwrap();
    let rs: Vec<(&str, &str)> = files
        .iter()
        .filter(|f| f.path.ends_with(".rs"))
        .map(|f| (f.path.as_str(), f.text.as_str()))
        .collect();
    assert_eq!(rs, [("a.rs", "@@ -0,0 +1,2 @@\n+one\n+2\n"), ("b.rs", "@@ -0,0 +1 @@\n+x\n")]);
}
