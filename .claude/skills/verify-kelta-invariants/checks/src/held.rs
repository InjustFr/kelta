use std::sync::Arc;

use crate::gate::{Gate, SlowTracker, until};
use crate::rng::{Rng, every_seed};
use crate::work_fixture::{Fx, git, project};
use kelta_proto::api::CoreApi;
use kelta_proto::codehost::PrDraft;
use kelta_proto::events::{BusEvent, bus};
use kelta_proto::ids::{AccountId, SessionId};
use kelta_proto::model::{SessionKind, SessionStatus, ShipOrigin, StatusSource, WorkItem, WorkSource};
use kelta_proto::samples;
use kelta_work::WorkService;
use serde_json::json;

const MSG: &str = "please also fix the footer";

fn set_status(fx: &Fx, claude: &SessionId, status: SessionStatus) {
    let mut s = fx.core.session_get(claude).unwrap();
    (s.status, s.status_source) = (status, StatusSource::Hook);
    fx.core.insert_session(s);
}

fn stop(fx: &Fx, claude: &SessionId) {
    set_status(fx, claude, SessionStatus::Done);
    let payload = json!({ "event": "Stop", "payload": { "hook_event_name": "Stop" } });
    fx.core.publish(BusEvent::new(bus::CLAUDE_HOOK, payload).with_session(claude.clone()));
}

async fn working_claude(fx: &Fx) -> (Arc<WorkService>, WorkItem, SessionId) {
    let w = fx.service();
    let source = WorkSource::Branch { name: String::new(), task: Some("Speed up search".into()), repo: None };
    let item = w.start(w.plan(&project(), source).await.unwrap()).await.unwrap();
    let claude = fx.spawned_of(|k| *k == SessionKind::Claude)[0].id.clone();
    set_status(fx, &claude, SessionStatus::Working);
    (w, item, claude)
}

fn slow_assign(fx: &Fx) -> Arc<Gate> {
    let gate = Gate::new();
    let slow = SlowTracker { inner: fx.tracker.clone(), call: "assign", gate: gate.clone() };
    fx.core.add_tracker(AccountId::new("jira-acme"), Arc::new(slow));
    gate
}

async fn answered(fx: &Fx, claude: &SessionId) {
    let _ = until("an answer", || fx.core.written_text(claude).contains(MSG) || said_failed(fx)).await;
}

async fn pasted(fx: &Fx, claude: &SessionId) -> bool {
    until("the message", || fx.core.written_text(claude).contains(MSG)).await.is_ok()
}

fn said_failed(fx: &Fx) -> bool {
    fx.core.toasts().iter().any(|t| t.text.contains("did not reach Claude"))
}

async fn settle() {
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
}

#[tokio::test]
async fn message_held_while_a_ticket_is_linked_reaches_claude() {
    let fx = Fx::new();
    let (w, item, claude) = working_claude(&fx).await;
    let gate = slow_assign(&fx);
    let link = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        let t = kelta_proto::tracker::TicketRef { key: "SHOP-141".into(), ..samples::ticket_ref() };
        async move { w.link(&id, t, true).await }
    });
    gate.reached().await;
    assert!(w.deliver_prompt(&item.id, MSG).await.unwrap(), "held: Claude is working");
    gate.open();
    link.await.unwrap().unwrap();
    stop(&fx, &claude);
    pasted(&fx, &claude).await;
    let got = fx.core.written_text(&claude);
    let toasts: Vec<String> = fx.core.toasts().iter().map(|t| t.text.clone()).collect();
    assert!(got.contains(MSG), "Claude got {got:?}; toasts {toasts:?}");
}

#[tokio::test]
async fn message_survives_a_stop_while_the_item_is_busy() {
    let fx = Fx::new();
    let (w, item, claude) = working_claude(&fx).await;
    std::fs::write(item.worktree.join("a.txt"), "x\n").unwrap();
    git(&item.worktree, &["add", "a.txt"]);
    git(&item.worktree, &["commit", "-q", "-m", "a"]);
    set_status(&fx, &claude, SessionStatus::Done);
    let pr = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        async move { w.create_pr(&id, PrDraft::default(), ShipOrigin::Ui).await }
    });
    let push = fx.wait_session(|s| s.name == "git push").await;
    set_status(&fx, &claude, SessionStatus::Working);
    assert!(w.deliver_prompt(&item.id, MSG).await.unwrap(), "held: Claude is working");
    stop(&fx, &claude);
    answered(&fx, &claude).await;
    fx.core.exit_session(&push, 0);
    pr.await.unwrap().unwrap();
    set_status(&fx, &claude, SessionStatus::Working);
    stop(&fx, &claude);
    pasted(&fx, &claude).await;
    let got = fx.core.written_text(&claude);
    let toasts: Vec<String> = fx.core.toasts().iter().map(|t| t.text.clone()).collect();
    assert!(got.contains(MSG), "Claude got {got:?}; toasts {toasts:?}");
}

#[tokio::test]
async fn a_message_said_to_have_failed_is_not_pasted_later() {
    let fx = Fx::new();
    let (w, item, claude) = working_claude(&fx).await;
    let gate = slow_assign(&fx);
    assert!(w.deliver_prompt(&item.id, MSG).await.unwrap(), "held: Claude is working");
    let link = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        let t = kelta_proto::tracker::TicketRef { key: "SHOP-141".into(), ..samples::ticket_ref() };
        async move { w.link(&id, t, true).await }
    });
    gate.reached().await;
    stop(&fx, &claude);
    answered(&fx, &claude).await;
    gate.open();
    link.await.unwrap().unwrap();
    set_status(&fx, &claude, SessionStatus::Working);
    stop(&fx, &claude);
    let pasted = pasted(&fx, &claude).await;
    assert!(!(said_failed(&fx) && pasted), "the user was told it failed, then it was pasted");
}

async fn one_chat(seed: u64, log: &mut Vec<String>) -> Result<(), String> {
    let mut r = Rng::new(seed);
    let fx = Fx::new();
    let (w, item, claude) = working_claude(&fx).await;
    let (mut working, mut sent, mut waiting) = (true, 0, 0);
    for step in 0..10 {
        match r.below(5) {
            0..=2 => {
                let text = format!("<m{sent}>");
                let held = loop {
                    match w.deliver_prompt(&item.id, &text).await {
                        Ok(held) => break held,
                        Err(e) if e.message == "work item is busy" => settle().await,
                        Err(e) => return Err(e.message),
                    }
                };
                log.push(format!("send message {sent} (working {working}): held {held}"));
                if held != working {
                    return Err(format!("working {working}, held {held}"));
                }
                sent += 1;
                waiting += usize::from(held);
                if !held {
                    working = true;
                    set_status(&fx, &claude, SessionStatus::Working);
                }
            }
            3 if working => {
                log.push(format!("Claude stops, {waiting} waiting"));
                stop(&fx, &claude);
                if waiting > 0 {
                    let last = format!("<m{}>", sent - 1);
                    until("the held message", || fx.core.written_text(&claude).contains(&last)).await?;
                    set_status(&fx, &claude, SessionStatus::Working);
                }
                working = waiting > 0;
                waiting = 0;
            }
            _ if !working => {
                log.push("the user types a prompt".into());
                set_status(&fx, &claude, SessionStatus::Working);
                working = true;
            }
            _ => log.push(format!("step {step}: nothing")),
        }
    }
    if waiting > 0 {
        stop(&fx, &claude);
        let last = format!("<m{}>", sent - 1);
        until("the last held message", || fx.core.written_text(&claude).contains(&last)).await?;
    }
    settle().await;
    let got = fx.core.written_text(&claude);
    for m in 0..sent {
        let times = got.matches(&format!("<m{m}>")).count();
        if times != 1 {
            return Err(format!("message {m} reached Claude {times} times: {got:?}"));
        }
    }
    Ok(())
}

fn case(seed: u64) -> Result<(), String> {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let mut log = Vec::new();
    let out = rt.block_on(one_chat(seed, &mut log));
    out.map_err(|e| format!("{}\n=> {e}", log.join("\n")))
}

#[test]
fn every_message_reaches_claude_once() {
    every_seed("held", 40, case);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn message_held_while_the_journal_is_being_saved_reaches_claude() {
    use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
    let fx = Fx::new();
    let (w, item, claude) = working_claude(&fx).await;
    let (reached_tx, reached_rx) = std::sync::mpsc::channel::<()>();
    let (go_tx, go_rx) = std::sync::mpsc::channel::<()>();
    let (first, go_rx) = (AtomicBool::new(true), parking_lot::Mutex::new(go_rx));
    let reached_tx = parking_lot::Mutex::new(reached_tx);
    w.set_journal_gap(Some(Arc::new(move || {
        if first.swap(false, SeqCst) {
            reached_tx.lock().send(()).unwrap();
            go_rx.lock().recv().unwrap();
        }
    })));
    let link = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        let t = kelta_proto::tracker::TicketRef { key: "SHOP-141".into(), ..samples::ticket_ref() };
        async move { w.link(&id, t, true).await }
    });
    tokio::task::spawn_blocking(move || reached_rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap())
        .await
        .unwrap();
    let held = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        async move { w.deliver_prompt(&id, MSG).await }
    });
    settle().await;
    go_tx.send(()).unwrap();
    link.await.unwrap().unwrap();
    assert!(held.await.unwrap().unwrap(), "held: Claude is working");
    stop(&fx, &claude);
    pasted(&fx, &claude).await;
    let got = fx.core.written_text(&claude);
    assert!(got.contains(MSG), "Claude got {got:?}");
}
