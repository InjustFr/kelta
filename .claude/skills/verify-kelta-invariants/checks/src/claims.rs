use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::Arc;

use crate::gate::{Gate, SlowTracker, SlowTriggers};
use crate::rng::{Rng, every_seed};
use crate::work_fixture::{Fx, git, project};
use kelta_proto::api::{Tracker, WorkStore};
use kelta_proto::ids::{AccountId, SessionId};
use kelta_proto::model::{RunClaim, RunState, SessionInfo, WorkItem, WorkState};
use kelta_proto::samples;
use kelta_proto::tracker::{StatusCategory, TicketRef};

fn run(sid: &str) -> RunClaim {
    RunClaim {
        name: Some("ticket-pass".into()),
        run_id: Some(format!("run-{sid}")),
        session_id: Some(SessionId::new(sid)),
        phase: None,
        state: RunState::Running,
        note: None,
        sha: None,
    }
}

fn session(fx: &Fx, sid: &str) {
    fx.core.insert_session(SessionInfo {
        id: SessionId::new(sid),
        name: sid.into(),
        ..samples::session_info()
    });
}

fn worktree(fx: &Fx, branch: &str) -> PathBuf {
    let wt = fx.tmp.path().join("runs").join(branch.replace('/', "-"));
    git(&fx.repo, &["worktree", "add", "-q", "-b", branch, wt.to_str().unwrap()]);
    wt
}

fn ticket(n: u32) -> TicketRef {
    TicketRef { key: format!("SHOP-{n}"), id: format!("10{n}"), ..samples::ticket_ref() }
}

fn still_bobs(w: &WorkItem) -> bool {
    w.state != WorkState::Finished
        && w.run
            .as_ref()
            .is_some_and(|r| r.state == RunState::Running && r.session_id == Some(SessionId::new("bob")))
}

#[tokio::test]
async fn finding_sweep_keeps_the_claim_taken_while_it_waits() {
    let fx = Fx::new();
    for s in ["ann", "bob", "zoe"] {
        session(&fx, s);
    }
    let w = fx.service();
    let other =
        w.claim(&project(), ticket(141), Some(worktree(&fx, "feat/other")), None, run("zoe")).await.unwrap();
    let old = worktree(&fx, "feat/old");
    let anns = w.claim(&project(), ticket(142), Some(old.clone()), None, run("ann")).await.unwrap();
    assert!(other.id < anns.id, "the sweep reads the other ticket first");
    git(&fx.repo, &["worktree", "remove", old.to_str().unwrap()]);
    fx.core.exit_session(&SessionId::new("ann"), 0);
    fx.core.exit_session(&SessionId::new("zoe"), 0);

    let gate = Gate::new();
    let slow = SlowTracker { inner: fx.tracker.clone(), call: "get", gate: gate.clone() };
    fx.core.add_tracker(AccountId::new("jira-acme"), Arc::new(slow));
    let sweep = tokio::spawn({
        let w = w.clone();
        async move { w.finish_stale_claims().await }
    });
    gate.reached().await;
    let bobs =
        w.claim(&project(), ticket(142), Some(worktree(&fx, "feat/new")), None, run("bob")).await.unwrap();
    assert!(still_bobs(&bobs));
    gate.open();
    sweep.await.unwrap().unwrap();

    let now = fx.store.get_item(&bobs.id).await.unwrap().unwrap();
    let report = w
        .report("SHOP-142", Some("Code".into()), RunState::Running, None, None, Some(&SessionId::new("bob")))
        .await;
    assert!(
        still_bobs(&now),
        "Bob's claim was ended: {:?} {:?}; report_progress says {:?}",
        now.state,
        now.run,
        report.err()
    );
}

#[tokio::test]
async fn finding_release_keeps_the_claim_taken_meanwhile() {
    let fx = Fx::new();
    session(&fx, "ann");
    session(&fx, "bob");
    let w = fx.service();
    w.claim(&project(), ticket(142), Some(worktree(&fx, "feat/old")), None, run("ann")).await.unwrap();
    let gate = Gate::new();
    w.set_host(Arc::new(SlowTriggers(gate.clone())));
    let release = tokio::spawn({
        let w = w.clone();
        async move { w.release("SHOP-142", None, Some(&SessionId::new("ann"))).await }
    });
    gate.reached().await;
    let bobs =
        w.claim(&project(), ticket(142), Some(worktree(&fx, "feat/new")), None, run("bob")).await.unwrap();
    assert!(still_bobs(&bobs));
    gate.open();
    release.await.unwrap().unwrap();
    let now = fx.store.get_item(&bobs.id).await.unwrap().unwrap();
    assert!(still_bobs(&now), "Bob's claim was ended: {:?} {:?}", now.state, now.run);
}

const SESSIONS: [&str; 3] = ["ann", "bob", "cyd"];
const TICKETS: [u32; 2] = [141, 142];

#[derive(Default)]
struct Told {
    holder: BTreeMap<u32, &'static str>,
    run_of: BTreeMap<u32, &'static str>,
    ended: BTreeSet<&'static str>,
}

impl Told {
    fn may_claim(&self, t: u32, s: &'static str) -> bool {
        self.may_take(t, s) && (self.holder.get(&t) != Some(&s) || self.run_of.get(&t) == Some(&s))
    }

    fn claimed(&mut self, t: u32, s: &'static str) {
        self.holder.insert(t, s);
        self.run_of.insert(t, s);
    }

    fn may_take(&self, t: u32, s: &str) -> bool {
        self.holder.get(&t).is_none_or(|h| *h == s || self.ended.contains(h))
    }
}

async fn one_day(seed: u64, log: &mut Vec<String>) -> Result<(), String> {
    let mut r = Rng::new(seed);
    let fx = Fx::new();
    SESSIONS.iter().for_each(|s| session(&fx, s));
    let w = fx.service();
    let mut told = Told::default();
    for _ in 0..14 {
        let alive: Vec<&'static str> = SESSIONS.into_iter().filter(|s| !told.ended.contains(s)).collect();
        if alive.is_empty() {
            break;
        }
        let (s, other, t) = (*r.pick(&alive), *r.pick(&alive), *r.pick(&TICKETS));
        let key = format!("SHOP-{t}");
        let project = project();
        let claim = |s: &'static str| w.claim(&project, ticket(t), None, None, run(s));
        match r.below(9) {
            0..=2 if s != other => {
                let (a, b) = tokio::join!(claim(s), claim(other));
                log.push(format!("{s} and {other} claim {key} together: {} {}", a.is_ok(), b.is_ok()));
                if a.is_ok() && b.is_ok() {
                    return Err(format!("both {s} and {other} hold {key}"));
                }
                for (who, got) in [(s, a.is_ok()), (other, b.is_ok())] {
                    if got && !told.may_claim(t, who) {
                        return Err(format!("{who} took {key} from {:?}", told.holder.get(&t)));
                    }
                }
                if (told.may_claim(t, s) || told.may_claim(t, other)) && !a.is_ok() && !b.is_ok() {
                    return Err(format!("{key} was free and neither got it"));
                }
                if a.is_ok() || b.is_ok() {
                    told.claimed(t, if a.is_ok() { s } else { other });
                }
            }
            0..=2 => {
                let got = claim(s).await;
                log.push(format!("{s} claims {key}: {}", got.is_ok()));
                if got.is_ok() != told.may_claim(t, s) {
                    return Err(format!(
                        "{s} claiming {key} got {:?}, holder {:?}",
                        got.err(),
                        told.holder.get(&t)
                    ));
                }
                if got.is_ok() {
                    told.claimed(t, s);
                }
            }
            3 | 4 => {
                let me = SessionId::new(s);
                let got = w.report(&key, None, RunState::Running, None, None, Some(&me)).await;
                log.push(format!("{s} reports on {key}: {}", got.is_ok()));
                if got.is_ok() != (told.holder.contains_key(&t) && told.may_take(t, s)) {
                    return Err(format!(
                        "{s}'s report got {:?}, holder {:?}",
                        got.err(),
                        told.holder.get(&t)
                    ));
                }
                if got.is_ok() {
                    told.holder.insert(t, s);
                }
            }
            5 | 6 => {
                let me = SessionId::new(s);
                let got = w.release(&key, None, Some(&me)).await;
                log.push(format!("{s} releases {key}: {}", got.is_ok()));
                if got.is_ok() != (told.holder.contains_key(&t) && told.may_take(t, s)) {
                    return Err(format!(
                        "{s}'s release got {:?}, holder {:?}",
                        got.err(),
                        told.holder.get(&t)
                    ));
                }
                if got.is_ok() {
                    told.holder.remove(&t);
                }
            }
            7 => {
                fx.core.exit_session(&SessionId::new(s), 0);
                told.ended.insert(s);
                log.push(format!("{s}'s session ends"));
            }
            _ => {
                let closed = r.one_in(2);
                if closed {
                    fx.tracker.close(&ticket(t)).await.map_err(|e| e.message)?;
                }
                w.finish_stale_claims().await.map_err(|e| e.message)?;
                log.push(format!("the stale sweep runs ({key} closed: {closed})"));
                let is_closed = |t: &u32| {
                    fx.tracker.ticket(&format!("SHOP-{t}")).unwrap().ticket.status.category
                        == StatusCategory::Done
                };
                let ended = told.ended.clone();
                told.holder.retain(|t, h| !(ended.contains(h) && is_closed(t)));
            }
        }
        let rows = fx.store.list_items(None).await.unwrap();
        for t in TICKETS {
            let held: Vec<&WorkItem> = rows
                .iter()
                .filter(|w| {
                    w.state != WorkState::Finished
                        && w.ticket.as_ref().is_some_and(|x| x.key == format!("SHOP-{t}"))
                })
                .collect();
            let owner = held.first().and_then(|w| w.run.as_ref()?.session_id.clone());
            if held.len() > 1 || owner != told.holder.get(&t).map(|s| SessionId::new(*s)) {
                return Err(format!(
                    "SHOP-{t} has {} open rows, held by {owner:?}; sessions were told {:?}",
                    held.len(),
                    told.holder.get(&t)
                ));
            }
        }
    }
    Ok(())
}

fn case(seed: u64) -> Result<(), String> {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let mut log = Vec::new();
    let out = rt.block_on(one_day(seed, &mut log));
    out.map_err(|e| format!("{}\n=> {e}", log.join("\n")))
}

#[test]
fn a_ticket_has_one_holder() {
    every_seed("claims", 60, case);
}
