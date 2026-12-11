//! A view that stops acknowledging output (#936): a page that answers keeps its window and loses the
//! view, a dead one is reloaded at most every 5 minutes, a reload detaches its own window's views.

use std::sync::Arc;
use std::time::Duration;

use crate::common::*;
use kelta_core::Core;
use kelta_proto::api::CoreApi;
use kelta_proto::events::UiEvent;
use kelta_proto::ids::{ProjectId, SessionId};
use kelta_proto::model::{SessionKind, SpawnRequest};
use kelta_proto::settings::Settings;
use kelta_proto::term::TerminalEvent;
use kelta_proto_testing::RecordingSink;

async fn shell(h: &H) -> SessionId {
    let info = h
        .core
        .session_spawn(SpawnRequest {
            id: None,
            project_id: ProjectId::new("shop"),
            kind: SessionKind::Shell,
            name: None,
            program: Some("sh".into()),
            args: vec![],
            cwd: None,
            env: Default::default(),
            cols: 80,
            rows: 24,
            work_item_id: None,
            restore: Default::default(),
            close_on_exit: Default::default(),
            template_id: None,
        })
        .await
        .unwrap();
    h.core.session_attach(&info.id, 80, 24, Box::new(RecordingSink::new())).await.unwrap();
    h.core.note_view_owner(&info.id, "main");
    info.id
}

fn answer_pings(h: &H, window: &'static str) {
    let (core, ui): (Arc<Core>, _) = (h.core.clone(), h.ui.clone());
    tokio::spawn(async move {
        loop {
            for ev in ui.take_events() {
                if let UiEvent::Ping { nonce } = ev {
                    core.ui_pong(nonce, window);
                }
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    });
}

fn generation(h: &H, id: &SessionId) -> u32 {
    h.term.with_session(id, |s| s.generation).unwrap()
}

fn attached(h: &H, id: &SessionId) -> bool {
    h.term.with_session(id, |s| s.attached).unwrap()
}

#[tokio::test(start_paused = true)]
async fn a_live_page_loses_the_view_and_is_not_reloaded() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let id = shell(&h).await;
    answer_pings(&h, "main");

    h.term.emit(&id, TerminalEvent::AckTimeout { generation: generation(&h, &id) });
    tokio::time::sleep(Duration::from_secs(1)).await;

    assert!(!attached(&h, &id));
    assert!(h.ui.reloads().is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_dead_page_is_reloaded_once_per_five_minutes() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let id = shell(&h).await;
    let timeout = |h: &H| h.term.emit(&id, TerminalEvent::AckTimeout { generation: generation(h, &id) });

    timeout(&h);
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(h.ui.reloads(), vec![true]);

    timeout(&h);
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(h.ui.reloads().len(), 1);

    tokio::time::sleep(Duration::from_secs(300)).await;
    timeout(&h);
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(h.ui.reloads().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn another_window_answering_does_not_vouch_for_the_owner() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let id = shell(&h).await;
    answer_pings(&h, "detached-1");

    h.term.emit(&id, TerminalEvent::AckTimeout { generation: generation(&h, &id) });
    tokio::time::sleep(Duration::from_secs(3)).await;

    assert_eq!(h.ui.reloads().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_reload_detaches_the_views_of_its_window_only() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let (mine, theirs) = (shell(&h).await, shell(&h).await);
    h.core.note_view_owner(&theirs, "detached-1");

    h.core.detach_views_of("main");

    assert!(!attached(&h, &mine));
    assert!(attached(&h, &theirs));
}
