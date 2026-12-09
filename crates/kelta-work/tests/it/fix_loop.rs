//! Feedback loop (work_send, feedback, re-request, resolve), own-PR resume/adoption (B2), rebase and
//! push on real temp git repos: never type into a busy Claude, never drop someone else's commits.

use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use crate::common::{Fx, git, has_git, project};
use kelta_proto::api::CoreApi;
use kelta_proto::api::WorkStore;
use kelta_proto::codehost::{MergeMethod, ReviewKind};
use kelta_proto::error::ErrorCode;
use kelta_proto::events::{BusEvent, bus};
use kelta_proto::ids::{AccountId, SessionId};
use kelta_proto::model::{
    Lifecycle, RebaseOnto, RebaseOp, SendFile, SessionKind, SessionStatus, StatusSource, WorkItem, WorkKind,
    WorkSource, WorkState,
};
use kelta_proto::samples;
use kelta_proto_testing::FakeCodeHost;
use kelta_work::WorkService;
use serde_json::json;

macro_rules! need_git {
    () => {
        if !has_git() {
            eprintln!("skipping: git not found");
            return;
        }
    };
}

async fn started(fx: &Fx, key: &str) -> (Arc<WorkService>, WorkItem) {
    let w = fx.service();
    let mut t = samples::ticket_ref();
    t.key = key.into();
    let item = w.start(w.plan(&project(), WorkSource::Ticket { ticket: t }).await.unwrap()).await.unwrap();
    assert_eq!(item.state, WorkState::Active, "{:?}", item.steps);
    (w, item)
}

fn claude(fx: &Fx) -> SessionId {
    fx.spawned_of(|k| *k == SessionKind::Claude)
        .into_iter()
        .find(|s| s.lifecycle == Lifecycle::Live)
        .unwrap()
        .id
}

fn set_status(fx: &Fx, sid: &SessionId, status: SessionStatus, source: StatusSource) {
    let mut s = fx.core.sessions().into_iter().find(|s| &s.id == sid).unwrap();
    (s.status, s.status_source) = (status, source);
    fx.core.insert_session(s);
}

/// The item's private Claude run dir: the parent of the `--settings` file Claude was spawned with.
fn run_dir(fx: &Fx) -> std::path::PathBuf {
    let call = fx
        .core
        .calls()
        .into_iter()
        .find(|c| c.method == "session_spawn" && c.args["kind"]["type"] == "claude");
    let args: Vec<String> = serde_json::from_value(call.unwrap().args["args"].clone()).unwrap();
    let settings = args.windows(2).find(|a| a[0] == "--settings").map(|a| a[1].clone()).unwrap();
    Path::new(&settings).parent().unwrap().to_path_buf()
}

fn brief() -> Vec<SendFile> {
    vec![SendFile { name: "feedback.md".into(), content: "# Review feedback\n".into() }]
}

fn commit(dir: &Path, file: &str, text: &str, msg: &str) {
    std::fs::write(dir.join(file), text).unwrap();
    git(dir, &["add", file]);
    git(dir, &["commit", "-q", "-m", msg]);
}

/// A teammate's clone of the remote.
fn teammate(fx: &Fx) -> std::path::PathBuf {
    let dir = fx.tmp.path().join("teammate");
    if !dir.exists() {
        git(fx.tmp.path(), &["clone", "-q", fx.remote.to_str().unwrap(), "teammate"]);
    }
    git(&dir, &["fetch", "-q", "origin"]);
    dir
}

/// Run the transient push pane the way the terminal would, then report its exit.
async fn run_push_pane(fx: &Fx, wt: &Path) -> Vec<String> {
    let sid = fx.wait_session(|s| s.name == "git push" && s.lifecycle == Lifecycle::Live).await;
    let call = fx
        .core
        .calls()
        .into_iter()
        .rev()
        .find(|c| c.method == "session_spawn" && c.args["name"] == "git push")
        .unwrap();
    let args: Vec<String> = serde_json::from_value(call.args["args"].clone()).unwrap();
    let out =
        Command::new("git").args(&args).current_dir(wt).env("GIT_TERMINAL_PROMPT", "0").output().unwrap();
    fx.core.exit_session(&sid, out.status.code().unwrap_or(1));
    args
}

async fn push(
    fx: &Fx,
    w: &Arc<WorkService>,
    item: &WorkItem,
    force: bool,
) -> (Vec<String>, Result<WorkItem, kelta_proto::error::KeltaError>) {
    let task = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        async move { w.push(&id, force).await }
    });
    let args = run_push_pane(fx, &item.worktree).await;
    (args, task.await.unwrap())
}

fn reason(e: &kelta_proto::error::KeltaError) -> &str {
    e.detail.as_ref().and_then(|d| d["reason"].as_str()).unwrap_or("")
}

// ---- work_send ---------------------------------------------------------------------------------

#[tokio::test]
async fn send_pastes_into_an_idle_claude_and_keeps_the_brief_out_of_the_worktree() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    let sid = claude(&fx);
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    let out =
        w.send(&item.id, "Read {file}\x1b[201~ now", brief(), Some(vec!["T1".into()]), None).await.unwrap();
    assert_eq!(out.sent_threads, vec!["T1"]);

    let run = run_dir(&fx);
    let file = run.join("feedback.md");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "# Review feedback\n");
    assert!(run.join("ticket.md").exists(), "next to ticket.md");
    assert_eq!(fx.core.written_text(&sid), format!("\x1b[200~Read {}[201~ now\x1b[201~\r", file.display()));
    assert_eq!(git(&item.worktree, &["status", "--porcelain"]), "", "worktree untouched");

    // WaitingUser (idle_prompt) is idle too.
    set_status(&fx, &sid, SessionStatus::WaitingUser, StatusSource::Hook);
    w.send(&item.id, "again", vec![], None, None).await.unwrap();
    assert!(fx.core.written_text(&sid).ends_with("\x1b[200~again\x1b[201~\r"));
    assert_eq!(w.list(None).await.unwrap()[0].sent_threads, vec!["T1"], "kept without new threads");
}

#[tokio::test]
async fn send_holds_for_a_busy_claude_until_its_stop() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    let sid = claude(&fx);
    for (status, content) in
        [(SessionStatus::NeedsInput, "# Checks failed\n"), (SessionStatus::Working, "# Threads\n")]
    {
        set_status(&fx, &sid, status, StatusSource::Hook);
        let sent = vec![SendFile { name: "feedback.md".into(), content: content.into() }];
        let out = w.send(&item.id, "Fix {file}", sent, Some(vec!["T1".into()]), None).await.unwrap();
        assert_eq!(out.sent_threads, vec!["T1"], "stored at send time while held");
    }
    assert!(fx.core.writes().is_empty(), "nothing typed mid-turn");
    let held =
        fx.core.toasts().iter().filter(|t| t.text.contains("it gets your message when it stops")).count();
    assert_eq!(held, 2);
    // Each held send owns its brief: the later one never touches the file the first prompt names.
    let (file, file2) = (run_dir(&fx).join("feedback.md"), run_dir(&fx).join("feedback-2.md"));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "# Checks failed\n", "the held brief survives");
    assert_eq!(std::fs::read_to_string(&file2).unwrap(), "# Threads\n");

    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    fx.core.publish(
        BusEvent::new(bus::CLAUDE_HOOK, json!({ "event": "Stop", "payload": { "hook_event_name": "Stop" } }))
            .with_session(sid.clone()),
    );
    for _ in 0..500 {
        if !fx.core.written_text(&sid).is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let (one, two) = (format!("Fix {}", file.display()), format!("Fix {}", file2.display()));
    assert_eq!(fx.core.written_text(&sid), format!("\x1b[200~{one}\n\n{two}\x1b[201~\r"), "both sends, once");
    assert!(file2.exists(), "the delivered turn still reads it");

    // That turn ends with nothing held: the held copies are spent (#319).
    fx.core.publish(
        BusEvent::new(bus::CLAUDE_HOOK, json!({ "event": "Stop", "payload": { "hook_event_name": "Stop" } }))
            .with_session(sid.clone()),
    );
    for _ in 0..500 {
        if !file2.exists() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    assert!(!file2.exists(), "no leftover held brief");
    assert!(file.exists() && run_dir(&fx).join("ticket.md").exists(), "plain names and Kelta's files stay");
}

#[tokio::test]
async fn send_moves_the_feedback_watermark_forward_only() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    let sid = claude(&fx);
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    let at = |v: &str| Some(v.to_owned());
    let out = w.send(&item.id, "fix", vec![], None, at("2026-10-10T09:00:00.500Z")).await.unwrap();
    assert_eq!(out.feedback_at, at("2026-10-10T09:00:00.500Z"));
    // Earlier as an instant (later as a string): an old sheet sent late keeps the newer watermark.
    let out = w.send(&item.id, "fix", vec![], None, at("2026-10-10T10:30:00+02:00")).await.unwrap();
    assert_eq!(out.feedback_at, at("2026-10-10T09:00:00.500Z"));
    let out = w.send(&item.id, "fix", vec![], None, None).await.unwrap();
    assert_eq!(out.feedback_at, at("2026-10-10T09:00:00.500Z"), "a send without feedback keeps it");
    let out = w.send(&item.id, "fix", vec![], None, at("2026-10-10T09:05:00Z")).await.unwrap();
    assert_eq!(w.list(None).await.unwrap()[0].feedback_at, at("2026-10-10T09:05:00Z"));
    assert_eq!(out.feedback_at, at("2026-10-10T09:05:00Z"));
}

#[tokio::test]
async fn send_writes_a_fresh_brief_while_any_prompt_is_held() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    let sid = claude(&fx);
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    let old = vec![SendFile { name: "feedback.md".into(), content: "# Old threads\n".into() }];
    w.send(&item.id, "Fix {file}", old, None, None).await.unwrap();
    set_status(&fx, &sid, SessionStatus::Working, StatusSource::Hook);
    w.send(&item.id, "A review note, no file", vec![], None, None).await.unwrap();
    let new = vec![SendFile { name: "feedback.md".into(), content: "# Checks failed\n".into() }];
    w.send(&item.id, "Fix {file}", new.clone(), None, None).await.unwrap();
    let file = run_dir(&fx).join("feedback-2.md");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "# Checks failed\n", "no stale feedback");
    // Nothing held any more: the plain name is overwritten.
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    fx.core.publish(
        BusEvent::new(bus::CLAUDE_HOOK, json!({ "event": "Stop", "payload": { "hook_event_name": "Stop" } }))
            .with_session(sid.clone()),
    );
    for _ in 0..500 {
        if fx.core.written_text(&sid).contains("A review note") {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    w.send(&item.id, "Fix {file}", new, None, None).await.unwrap();
    assert_eq!(std::fs::read_to_string(run_dir(&fx).join("feedback.md")).unwrap(), "# Checks failed\n");
}

#[tokio::test]
async fn send_copies_the_prompt_when_kelta_cannot_tell_claude_is_idle() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    let sid = claude(&fx);
    for (status, source) in [
        (SessionStatus::Done, StatusSource::Heuristic),
        (SessionStatus::WaitingUser, StatusSource::None),
        (SessionStatus::Working, StatusSource::Heuristic),
        (SessionStatus::Running, StatusSource::Hook),
    ] {
        set_status(&fx, &sid, status, source);
        let out = w.send(&item.id, "fix it", brief(), Some(vec!["T1".into()]), None).await.unwrap();
        assert_eq!(out.sent_threads, vec!["T1"], "{status:?}/{source:?}");
    }
    let copied: Vec<_> = fx.core.calls().into_iter().filter(|c| c.method == "clipboard_copy").collect();
    assert_eq!(copied.len(), 4);
    assert!(copied.iter().all(|c| c.args["text"] == "fix it"));
    assert!(fx.core.writes().is_empty(), "nothing typed");
    assert!(fx.core.toasts().iter().any(|t| t.text
        == "This Claude isn't connected to Kelta: the feedback is copied, paste it when Claude is ready."));
    let e = w
        .send(&item.id, "x", vec![SendFile { name: "../x.md".into(), content: String::new() }], None, None)
        .await;
    assert_eq!(e.unwrap_err().code, ErrorCode::InvalidArgument);
    assert_eq!(
        w.send(&item.id, "  ", vec![], None, None).await.unwrap_err().code,
        ErrorCode::InvalidArgument
    );
}

#[tokio::test]
async fn send_resumes_a_dead_claude_with_the_prompt_and_the_fallback_keeps_it() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    fx.core.exit_session(&claude(&fx), 0);
    w.send(&item.id, "-Fix the review", brief(), None, None).await.unwrap();
    let claude_args = |fx: &Fx| -> Vec<Vec<String>> {
        fx.core
            .calls()
            .into_iter()
            .filter(|c| c.method == "session_spawn" && c.args["kind"]["type"] == "claude")
            .map(|c| serde_json::from_value(c.args["args"].clone()).unwrap())
            .collect()
    };
    let spawns = claude_args(&fx);
    assert_eq!(spawns.len(), 2);
    assert_eq!(spawns[1][..2], ["--resume".to_owned(), item.claude_uuid.clone().unwrap()]);
    assert_eq!(spawns[1][spawns[1].len() - 2..], ["--".to_owned(), "-Fix the review".to_owned()]);

    // `--resume` refused: the fresh-Claude fallback carries the same prompt, with the §6 toast.
    fx.core.exit_session(&claude(&fx), 1);
    for _ in 0..300 {
        if claude_args(&fx).len() == 3 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let spawns = claude_args(&fx);
    assert_eq!(spawns[2][0], "--session-id");
    assert_eq!(spawns[2].last().map(String::as_str), Some("-Fix the review"));
    assert!(fx.core.toasts().iter().any(|t| t.text.contains("started a new Claude")));
}

// ---- feedback, re-request, resolve -----------------------------------------------------------

#[tokio::test]
async fn feedback_rerequest_and_resolve_go_to_the_items_pr() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-142").await;
    assert_eq!(w.feedback(&item.id).await.unwrap_err().code, ErrorCode::InvalidArgument, "no PR yet");
    let mut it = w.list(None).await.unwrap().remove(0);
    it.pr_url = Some("https://github.com/acme/shop-api/pull/90".into());
    it.sent_threads = vec!["T1".into(), "T2".into()];
    fx.store.put_item(&it).await.unwrap();
    assert_eq!(w.feedback(&item.id).await.unwrap(), samples::feedback());
    assert_eq!(w.rerequest_review(&item.id).await.unwrap(), vec!["bob"]);
    let out = w.resolve_sent_threads(&item.id).await.unwrap();
    assert!(out.sent_threads.is_empty());
    let calls = fx.host.calls();
    for c in ["feedback:90", "rerequest_review:90", "resolve_threads:90:T1,T2"] {
        assert!(calls.contains(&c.to_owned()), "{c} in {calls:?}");
    }
    assert_eq!(w.resolve_sent_threads(&item.id).await.unwrap_err().code, ErrorCode::InvalidArgument);
}

// ---- fix_checks trigger action (#252) ---------------------------------------------------------

#[tokio::test]
async fn fix_checks_sends_each_failing_head_once_and_never_over_budget_or_without_hooks() {
    need_git!();
    let fx = Fx::new();
    let (w, _) = started(&fx, "SHOP-142").await;
    let sid = claude(&fx);
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    let mut pr = samples::review();
    pr.url = "https://github.com/acme/shop-api/pull/90".into();
    pr.head_sha = "aaa".into();
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "skipped: no work item owns this PR");
    let mut it = w.list(None).await.unwrap().remove(0);
    it.pr_url = Some(pr.url.clone());
    it.state = WorkState::PrOpen;
    fx.store.put_item(&it).await.unwrap();

    assert_eq!(w.fix_checks(&pr).await.unwrap(), "sent 1 failed check");
    let brief = std::fs::read_to_string(run_dir(&fx).join("feedback.md")).unwrap();
    assert!(brief.contains("### ci / test") && !brief.contains("Unresolved threads"), "{brief}");
    assert!(fx.core.written_text(&sid).contains(&format!("Checks failed on {}", pr.url)));
    // The next poll, same head and failures: nothing more.
    let typed = fx.core.writes().len();
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "skipped: already sent for this head");
    assert_eq!(fx.core.writes().len(), typed);
    pr.head_sha = "bbb".into();
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "sent 1 failed check", "a new failing head");
    assert!(fx.core.writes().len() > typed);

    pr.head_sha = "ccc".into();
    let typed = fx.core.writes().len();
    fx.settings(|s| s.claude.budget_usd = Some(1.0));
    it = w.list(None).await.unwrap().remove(0);
    it.cost_usd = 1.5;
    fx.store.put_item(&it).await.unwrap();
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "skipped: over budget");
    assert!(fx.core.toasts().iter().any(|t| t.text.contains("over its $1.00 budget")));

    fx.settings(|_| {});
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Heuristic);
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "skipped: Claude's status hooks are inactive");
    assert_eq!(fx.core.writes().len(), typed, "nothing typed");
    assert!(!fx.core.calls().iter().any(|c| c.method == "clipboard_copy"), "nothing copied");
}

#[tokio::test]
async fn a_resume_in_flight_keeps_an_armed_merge_and_the_checks_sent_meanwhile() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-142").await;
    let sid = claude(&fx);
    set_status(&fx, &sid, SessionStatus::Done, StatusSource::Hook);
    let mut pr = samples::review();
    pr.url = "https://github.com/acme/shop-api/pull/90".into();
    pr.head_sha = "aaa".into();
    let mut it = w.list(None).await.unwrap().remove(0);
    it.pr_url = Some(pr.url.clone());
    it.state = WorkState::PrOpen;
    fx.store.put_item(&it).await.unwrap();

    // A send resumes the item (item lock held) and blocks typing into Claude...
    let gate = fx.core.hold_writes();
    let send = tokio::spawn({
        let (w, id) = (w.clone(), item.id.clone());
        async move { w.send(&id, "go", vec![], None, None).await }
    });
    let writes = || fx.core.calls().iter().filter(|c| c.method == "session_write").count();
    for _ in 0..500 {
        if writes() > 0 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    assert_eq!(writes(), 1);
    // ...meanwhile the user arms the merge, and Claude's next turn gets the failing checks held.
    assert!(w.arm_merge(&item.id, MergeMethod::Squash, false).await.unwrap().auto_finish);
    set_status(&fx, &sid, SessionStatus::Working, StatusSource::Hook);
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "sent 1 failed check");
    gate.add_permits(1000);
    send.await.unwrap().unwrap();

    assert!(
        fx.store.get_item(&item.id).await.unwrap().unwrap().auto_finish,
        "the resume's save kept it armed"
    );
    assert_eq!(w.fix_checks(&pr).await.unwrap(), "skipped: already sent for this head");
}

// ---- B2: own PRs -----------------------------------------------------------------------------

#[tokio::test]
async fn review_locally_on_my_own_pr_resumes_its_work_item() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-142").await;
    let mut pr = samples::review_ref();
    pr.number = 90; // FakeCodeHost: authored, head feat/SHOP-142-rate-limit-login
    let plan = w.plan(&project(), WorkSource::Review { review: pr }).await.unwrap();
    assert_eq!(plan.existing.as_ref(), Some(&item.id));
    let before = fx.worktree_count();
    let out = w.start(plan).await.unwrap();
    assert_eq!(out.id, item.id);
    assert_eq!(fx.worktree_count(), before, "no kelta/pr-90 worktree");
    assert_eq!(w.list(None).await.unwrap().len(), 1);
}

#[tokio::test]
async fn my_adopted_pr_planned_from_another_project_resumes_there() {
    need_git!();
    let fx = Fx::new();
    let mut other = samples::project_info();
    other.id = kelta_proto::ids::ProjectId::new("other");
    other.repos[0].path = fx.repo.clone();
    fx.core.add_project(other.clone());
    let (w, item) = started(&fx, "SHOP-142").await;
    let mut pr = samples::review_ref();
    pr.number = 90;
    let plan = w.plan(&other.id, WorkSource::Review { review: pr }).await.unwrap();
    assert_eq!(plan.project_id, project());
    assert_eq!(plan.existing.as_ref(), Some(&item.id));
    assert!(plan.adopt_pr.is_none());
}

#[tokio::test]
async fn my_pr_made_outside_kelta_is_adopted_on_its_head_branch() {
    need_git!();
    let fx = Fx::new();
    git(&fx.repo, &["checkout", "-q", "-b", "feat/outside"]);
    commit(&fx.repo, "outside.txt", "x\n", "outside work");
    git(&fx.repo, &["push", "-q", "origin", "feat/outside"]);
    let head = git(&fx.repo, &["rev-parse", "HEAD"]);
    git(&fx.repo, &["checkout", "-q", "main"]);
    git(&fx.repo, &["branch", "-q", "-D", "feat/outside"]);
    let mut r = samples::review();
    r.r#ref.number = 95;
    r.kind = ReviewKind::Authored;
    r.url = "https://github.com/acme/shop-api/pull/95".into();
    r.source_branch = "feat/outside".into();
    fx.core
        .add_code_host(AccountId::new("github-work"), Arc::new(FakeCodeHost::with_reviews(vec![r.clone()])));

    let w = fx.service();
    let plan = w.plan(&project(), WorkSource::Review { review: r.r#ref.clone() }).await.unwrap();
    assert_eq!(plan.source, WorkSource::Branch { name: "feat/outside".into(), task: None, repo: None });
    assert_eq!(plan.adopt_pr.as_deref(), Some(r.url.as_str()));
    let item = w.start(plan).await.unwrap();
    assert_eq!((item.kind, item.state.clone()), (WorkKind::Branch, WorkState::PrOpen), "{:?}", item.steps);
    assert_eq!(item.pr_url.as_deref(), Some(r.url.as_str()));
    assert_eq!(git(&item.worktree, &["rev-parse", "HEAD"]), head, "checked out the PR head");
    assert_eq!(git(&item.worktree, &["rev-parse", "--abbrev-ref", "HEAD"]), "feat/outside");
}

// ---- rebase ----------------------------------------------------------------------------------

/// Item with one own commit, `main` advanced on the remote; `pushed` pushes the branch first.
async fn diverging(fx: &Fx, pushed: bool) -> (Arc<WorkService>, WorkItem) {
    let (w, item) = started(fx, "SHOP-141").await;
    commit(&item.worktree, "mine.txt", "mine\n", "my work");
    if pushed {
        git(&item.worktree, &["push", "-q", "-u", "origin", &item.branch]);
    }
    let mate = teammate(fx);
    commit(&mate, "theirs.txt", "theirs\n", "main moved");
    git(&mate, &["push", "-q", "origin", "main"]);
    set_status(fx, &claude(fx), SessionStatus::Done, StatusSource::Hook);
    (w, item)
}

fn start(onto: RebaseOnto) -> RebaseOp {
    RebaseOp::Start { onto, no_fetch: false }
}

#[tokio::test]
async fn rebase_refuses_while_claude_works_or_the_tree_is_dirty() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, false).await;
    set_status(&fx, &claude(&fx), SessionStatus::Working, StatusSource::Hook);
    let e = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap_err();
    assert_eq!((e.code, reason(&e)), (ErrorCode::Conflict, "claude_busy"));
    assert_eq!(e.message, "Claude is working in this worktree. Rebase when it stops.");
    set_status(&fx, &claude(&fx), SessionStatus::Done, StatusSource::Hook);
    std::fs::write(item.worktree.join("README.md"), "edited\n").unwrap();
    let e = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Dirty);
    assert_eq!(e.message, "1 uncommitted file. Commit or stash them first.");
    assert_eq!(e.detail.unwrap()["files"], serde_json::json!(["README.md"]));
    assert!(w.list(None).await.unwrap()[0].rebase.is_none());
}

#[tokio::test]
async fn clean_rebase_of_a_never_pushed_branch_leaves_no_state() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, false).await;
    let out = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    assert!(out.rebase.is_none());
    git(&item.worktree, &["merge-base", "--is-ancestor", "origin/main", "HEAD"]);
    let st = w.status(&item.id).await.unwrap();
    assert!(!st.diverged && st.remote_new == 0);
}

#[tokio::test]
async fn own_rewrite_force_pushes_with_a_lease_on_the_recorded_tip() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    let tip = git(&item.worktree, &["rev-parse", "HEAD"]);
    let out = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    let st = out.rebase.clone().unwrap();
    assert_eq!((st.pre_head.as_str(), st.remote_sha.as_deref()), (tip.as_str(), Some(tip.as_str())));
    assert_eq!((st.onto.as_str(), st.total), ("origin/main", 0));
    let status = w.status(&item.id).await.unwrap();
    assert!(status.diverged && status.remote_new == 0, "{status:?}");

    // A second rebase before pushing keeps the HEAD that still holds the remote tip.
    let out = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    assert_eq!(out.rebase.unwrap().pre_head, tip);

    let (args, res) = push(&fx, &w, &item, true).await;
    assert_eq!(
        args,
        [
            "push",
            &format!("--force-with-lease={}:{tip}", item.branch),
            "--force-if-includes",
            "origin",
            "--",
            &item.branch
        ]
    );
    assert!(res.unwrap().rebase.is_none());
    assert_eq!(git(&fx.remote, &["rev-parse", &item.branch]), git(&item.worktree, &["rev-parse", "HEAD"]));
}

#[tokio::test]
async fn an_amend_outside_kelta_force_pushes_with_a_lease_on_the_old_tip() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    let tip = git(&item.worktree, &["rev-parse", "HEAD"]);
    std::fs::write(item.worktree.join("mine.txt"), "mine, amended\n").unwrap();
    git(&item.worktree, &["commit", "-q", "-a", "--amend", "--no-edit"]);
    assert!(w.list(None).await.unwrap()[0].rebase.is_none());
    let st = w.status(&item.id).await.unwrap();
    assert!(st.diverged && st.remote_new == 0, "{st:?}");

    let (args, res) = push(&fx, &w, &item, true).await;
    assert_eq!(args[1], format!("--force-with-lease={}:{tip}", item.branch));
    assert!(res.unwrap().rebase.is_none());
    assert_eq!(git(&fx.remote, &["rev-parse", &item.branch]), git(&item.worktree, &["rev-parse", "HEAD"]));
}

#[tokio::test]
async fn an_amend_of_a_commit_whose_message_says_start_is_still_an_own_rewrite() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    git(&item.worktree, &["commit", "-q", "--amend", "-m", "feat: wizard (start) step"]);
    git(&item.worktree, &["push", "-q", "--force", "origin", &item.branch]);
    std::fs::write(item.worktree.join("mine.txt"), "mine, amended again\n").unwrap();
    git(&item.worktree, &["commit", "-q", "-a", "--amend", "--no-edit"]);
    let st = w.status(&item.id).await.unwrap();
    assert!(st.diverged && st.remote_new == 0, "{st:?}");
}

#[tokio::test]
async fn an_aborted_rebase_onto_a_teammates_tip_is_not_an_own_rewrite() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    std::fs::write(item.worktree.join("mine.txt"), "mine, amended\n").unwrap();
    git(&item.worktree, &["commit", "-q", "-a", "--amend", "--no-edit"]);
    let mate = teammate(&fx);
    git(&mate, &["checkout", "-q", &item.branch]);
    commit(&mate, "mine.txt", "theirs, on the branch\n", "teammate pushed");
    git(&mate, &["push", "-q", "origin", &item.branch]);

    // The rebase detaches HEAD onto the teammate's tip, conflicts, and is aborted.
    let out = w.rebase(&item.id, start(RebaseOnto::RemoteBranch)).await.unwrap();
    assert!(out.rebase.is_some_and(|r| r.total > 0), "conflicts expected");
    w.rebase(&item.id, RebaseOp::Abort).await.unwrap();
    let st = w.status(&item.id).await.unwrap();
    assert!(!st.diverged && st.remote_new >= 1, "{st:?}");
    assert_eq!(reason(&w.push(&item.id, true).await.unwrap_err()), "not_diverged");
}

#[tokio::test]
async fn an_aborted_pull_rebase_onto_a_teammates_tip_is_not_an_own_rewrite() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    std::fs::write(item.worktree.join("mine.txt"), "mine, amended\n").unwrap();
    git(&item.worktree, &["commit", "-q", "-a", "--amend", "--no-edit"]);
    let mate = teammate(&fx);
    git(&mate, &["checkout", "-q", &item.branch]);
    commit(&mate, "mine.txt", "theirs, on the branch\n", "teammate pushed");
    git(&mate, &["push", "-q", "origin", &item.branch]);

    // `git pull --rebase` logs `pull --rebase (start)` for the teammate's tip, conflicts, and is aborted.
    let pull = std::process::Command::new("git")
        .args(["-c", "user.name=Kelta Test", "-c", "user.email=test@kelta.dev"])
        .args(["pull", "--rebase", "origin", &item.branch])
        .current_dir(&item.worktree)
        .output()
        .unwrap();
    assert!(!pull.status.success(), "conflicts expected");
    git(&item.worktree, &["rebase", "--abort"]);
    let st = w.status(&item.id).await.unwrap();
    assert!(!st.diverged && st.remote_new >= 1, "{st:?}");
    assert_eq!(reason(&w.push(&item.id, true).await.unwrap_err()), "not_diverged");
}

#[tokio::test]
async fn a_moved_remote_rejects_the_lease_and_never_falls_back_to_force() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    let mate = teammate(&fx);
    git(&mate, &["checkout", "-q", &item.branch]);
    commit(&mate, "theirs2.txt", "late\n", "teammate pushed");
    git(&mate, &["push", "-q", "origin", &item.branch]);
    let theirs = git(&mate, &["rev-parse", "HEAD"]);

    let (_, res) = push(&fx, &w, &item, true).await;
    let e = res.unwrap_err();
    assert_eq!((e.code, reason(&e)), (ErrorCode::Conflict, "lease_rejected"), "{e:?}");
    assert_eq!(
        e.message,
        format!("origin/{} moved since your last fetch. Someone else pushed.", item.branch)
    );
    assert_eq!(git(&fx.remote, &["rev-parse", &item.branch]), theirs, "their commit survives");
    let pushes = fx.core.sessions().into_iter().filter(|s| s.name == "git push").count();
    assert_eq!(pushes, 1, "no retry");
    // After the fetch the item shows Remote has new commits, not Force push.
    let st = w.status(&item.id).await.unwrap();
    assert!(!st.diverged && st.remote_new == 1, "{st:?}");
    let e = w.push(&item.id, true).await.unwrap_err();
    assert_eq!(reason(&e), "not_diverged");
}

#[tokio::test]
async fn suggestion_commits_and_update_branch_are_remote_new_never_force_pushed() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    let mate = teammate(&fx);
    git(&mate, &["checkout", "-q", &item.branch]);
    git(&mate, &["merge", "-q", "--no-edit", "origin/main"]); // Update branch
    commit(&mate, "mine.txt", "mine, as suggested\n", "Apply suggestion"); // Commit suggestion
    git(&mate, &["push", "-q", "origin", &item.branch]);
    git(&fx.repo, &["fetch", "-q", "origin"]);

    let st = w.status(&item.id).await.unwrap();
    assert!(st.remote_new >= 2 && !st.diverged, "{st:?}");
    assert_eq!(reason(&w.push(&item.id, true).await.unwrap_err()), "not_diverged");

    let out = w.rebase(&item.id, start(RebaseOnto::RemoteBranch)).await.unwrap();
    assert!(out.rebase.is_none(), "fast-forward push suffices: {:?}", out.rebase);
    assert_eq!(std::fs::read_to_string(item.worktree.join("mine.txt")).unwrap(), "mine, as suggested\n");
    let st = w.status(&item.id).await.unwrap();
    assert!(st.remote_new == 0 && !st.diverged, "{st:?}");
}

#[tokio::test]
async fn rebase_onto_remote_after_a_rebase_onto_base_never_copies_base_commits() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    // The force push is not done yet: a reviewer commits a suggestion on the remote branch.
    let mate = teammate(&fx);
    git(&mate, &["checkout", "-q", &item.branch]);
    commit(&mate, "mine.txt", "mine, as suggested\n", "Apply suggestion");
    git(&mate, &["push", "-q", "origin", &item.branch]);

    w.rebase(&item.id, start(RebaseOnto::RemoteBranch)).await.unwrap();
    let own = git(&item.worktree, &["log", "--format=%s", &format!("origin/{}..HEAD", item.branch)]);
    assert_eq!(own, "", "main's commits are not replayed onto the branch");
    let out = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    assert!(out.rebase.is_some_and(|r| r.total == 0), "force push pending");
    let log = git(&item.worktree, &["log", "--format=%s", "origin/main..HEAD"]);
    assert_eq!(log, "Apply suggestion\nmy work");
    assert_eq!(std::fs::read_to_string(item.worktree.join("mine.txt")).unwrap(), "mine, as suggested\n");
}

#[tokio::test]
async fn non_fast_forward_push_says_the_remote_has_commits() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, true).await;
    let mate = teammate(&fx);
    git(&mate, &["checkout", "-q", &item.branch]);
    commit(&mate, "theirs2.txt", "x\n", "suggestion");
    git(&mate, &["push", "-q", "origin", &item.branch]);
    commit(&item.worktree, "more.txt", "more\n", "more work");
    let (args, res) = push(&fx, &w, &item, false).await;
    assert_eq!(args, ["push", "-u", "origin", "--", &item.branch]);
    let e = res.unwrap_err();
    assert_eq!((reason(&e), e.message.as_str()), ("non_fast_forward", "origin has commits you do not have."));
}

#[tokio::test]
async fn conflicts_stop_the_rebase_then_continue_or_abort() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    set_status(&fx, &claude(&fx), SessionStatus::Done, StatusSource::Hook);
    commit(&item.worktree, "README.md", "mine\n", "my readme");
    let mate = teammate(&fx);
    commit(&mate, "README.md", "theirs\n", "their readme");
    git(&mate, &["push", "-q", "origin", "main"]);
    let pre = git(&item.worktree, &["rev-parse", "HEAD"]);

    let out = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    let st = out.rebase.unwrap();
    assert_eq!(st.conflicts, vec![std::path::PathBuf::from("README.md")]);
    assert_eq!((st.step, st.total, st.pre_head.as_str()), (1, 1, pre.as_str()));
    assert_eq!(reason(&w.push(&item.id, false).await.unwrap_err()), "");
    // Continue without resolving: still stopped.
    assert_eq!(w.rebase(&item.id, RebaseOp::Continue).await.unwrap().rebase.unwrap().conflicts.len(), 1);
    // Abort: back to the pre-rebase HEAD, no state.
    assert!(w.rebase(&item.id, RebaseOp::Abort).await.unwrap().rebase.is_none());
    assert_eq!(git(&item.worktree, &["rev-parse", "HEAD"]), pre);

    // Again, resolved by hand (or by Claude): Continue finishes; never pushed → no state.
    w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    std::fs::write(item.worktree.join("README.md"), "both\n").unwrap();
    git(&item.worktree, &["add", "README.md"]);
    assert!(w.rebase(&item.id, RebaseOp::Continue).await.unwrap().rebase.is_none());
    git(&item.worktree, &["merge-base", "--is-ancestor", "origin/main", "HEAD"]);
}

#[tokio::test]
async fn a_rebase_finished_outside_kelta_is_reread_on_status() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = started(&fx, "SHOP-141").await;
    set_status(&fx, &claude(&fx), SessionStatus::Done, StatusSource::Hook);
    commit(&item.worktree, "README.md", "mine\n", "my readme");
    let mate = teammate(&fx);
    commit(&mate, "README.md", "theirs\n", "their readme");
    git(&mate, &["push", "-q", "origin", "main"]);
    w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap();
    // Claude resolves and continues in its terminal.
    std::fs::write(item.worktree.join("README.md"), "both\n").unwrap();
    git(&item.worktree, &["add", "README.md"]);
    git(&item.worktree, &["-c", "core.editor=true", "rebase", "--continue"]);
    w.status(&item.id).await.unwrap();
    assert!(w.list(None).await.unwrap()[0].rebase.is_none());
}

#[tokio::test]
async fn a_failed_fetch_offers_the_last_fetched_base() {
    need_git!();
    let fx = Fx::new();
    let (w, item) = diverging(&fx, false).await;
    git(&fx.repo, &["fetch", "-q", "origin"]);
    git(&fx.repo, &["remote", "set-url", "origin", "/nonexistent/remote.git"]);
    let e = w.rebase(&item.id, start(RebaseOnto::Base)).await.unwrap_err();
    assert_eq!((e.code, reason(&e)), (ErrorCode::Network, "fetch_failed"));
    assert_eq!(e.message, "Could not fetch origin/main.");
    let out = w.rebase(&item.id, RebaseOp::Start { onto: RebaseOnto::Base, no_fetch: true }).await.unwrap();
    assert!(out.rebase.is_none());
    git(&item.worktree, &["merge-base", "--is-ancestor", "origin/main", "HEAD"]);
}

// ---- PRs made before their ticket (#453) -----------------------------------------------------

/// My open PR #96 on `feat/outside`, made outside Kelta.
fn outside_pr(fx: &Fx) -> kelta_proto::codehost::Review {
    let mut r = samples::review();
    r.r#ref.number = 96;
    r.kind = ReviewKind::Authored;
    r.url = "https://github.com/acme/shop-api/pull/96".into();
    r.title = "SHOP-141 fix(cart): no crash on an empty cart".into();
    r.source_branch = "feat/outside".into();
    fx.core
        .add_code_host(AccountId::new("github-work"), Arc::new(FakeCodeHost::with_reviews(vec![r.clone()])));
    r
}

/// Commits on `feat/outside` checked out in `dir` and pushes it; its head.
fn push_outside(dir: &Path) -> String {
    commit(dir, "outside.txt", "x\n", "outside work");
    git(dir, &["push", "-q", "origin", "feat/outside"]);
    git(dir, &["rev-parse", "HEAD"])
}

/// Core's ticket detail lists `r` as a PR naming the ticket (`ticket_prs`).
async fn named_by(fx: &Fx, t: &kelta_proto::tracker::TicketRef, r: &kelta_proto::codehost::Review) {
    use kelta_proto::api::Tracker;
    use kelta_proto::codehost::{CiState, PrLink, PrSource, PrState};
    let mut d = fx.tracker.get(t).await.unwrap();
    d.prs = vec![PrLink {
        url: r.url.clone(),
        account: Some(r.r#ref.account.clone()),
        repo: r.r#ref.repo.clone(),
        number: r.r#ref.number,
        title: r.title.clone(),
        branch: r.source_branch.clone(),
        state: PrState::Open,
        draft: false,
        ci: CiState::None,
        review: None,
        source: PrSource::KeyMatch,
    }];
    fx.core.respond("ticket_get", serde_json::to_value(d).unwrap());
}

fn ticket(key: &str) -> kelta_proto::tracker::TicketRef {
    let mut t = samples::ticket_ref();
    t.key = key.into();
    t
}

#[tokio::test]
async fn start_work_on_a_ticket_my_pr_names_plans_on_the_pr_head_branch() {
    need_git!();
    let fx = Fx::new();
    git(&fx.repo, &["checkout", "-q", "-b", "feat/outside"]);
    let head = push_outside(&fx.repo);
    git(&fx.repo, &["checkout", "-q", "main"]);
    git(&fx.repo, &["branch", "-q", "-D", "feat/outside"]);
    let r = outside_pr(&fx);
    let t = ticket("SHOP-141");
    named_by(&fx, &t, &r).await;

    let w = fx.service();
    let plan = w.plan(&project(), WorkSource::Ticket { ticket: t.clone() }).await.unwrap();
    assert_eq!(plan.source, WorkSource::Ticket { ticket: t.clone() });
    assert_eq!(plan.branch, "feat/outside", "not the branch template's");
    assert_eq!(plan.adopt_pr.as_deref(), Some(r.url.as_str()));
    assert_eq!((plan.base.as_str(), plan.branch_exists.as_ref()), (r.target_branch.as_str(), None));
    assert_eq!(plan.pr_choices.len(), 1);
    // The review feed's copy of the PR goes into context.md.
    let mut cached = r.clone();
    cached.draft = true;
    cached.ci = kelta_proto::codehost::CiState::Failure;
    cached.failed_check_names = vec!["lint".into()];
    cached.decision = Some(kelta_proto::codehost::ReviewDecision::ChangesRequested);
    fx.core.respond("cached_review", serde_json::to_value(&cached).unwrap());
    let item = w.start(plan).await.unwrap();
    let md = fx.context_md();
    let line = format!(
        "- Pull request of this work: #96 {} ({}), target {}, draft, checks failure (failed: lint), review changes_requested\n",
        r.title, r.url, r.target_branch
    );
    assert!(md.contains(&line), "{md}");
    assert!(md.contains("outside work"), "the PR's commit is listed: {md}");
    assert_eq!((item.kind, item.state.clone()), (WorkKind::Ticket, WorkState::PrOpen), "{:?}", item.steps);
    assert_eq!(item.pr_url.as_deref(), Some(r.url.as_str()));
    assert_eq!(git(&item.worktree, &["rev-parse", "HEAD"]), head, "checked out the PR head");
}

#[tokio::test]
async fn a_pr_branch_checked_out_in_another_worktree_is_adopted_not_added_again() {
    need_git!();
    let fx = Fx::new();
    let other = fx.tmp.path().join("terminal-wt");
    git(&fx.repo, &["worktree", "add", "-q", "-b", "feat/outside", other.to_str().unwrap()]);
    let head = push_outside(&other);
    let r = outside_pr(&fx);
    let t = ticket("SHOP-141");
    named_by(&fx, &t, &r).await;

    let w = fx.service();
    let before = fx.worktree_count();
    let plan = w.plan(&project(), WorkSource::Ticket { ticket: t }).await.unwrap();
    let item = w.start(plan).await.unwrap();
    assert_eq!(item.state, WorkState::PrOpen, "{:?}", item.steps);
    assert_eq!(item.worktree.canonicalize().unwrap(), other.canonicalize().unwrap());
    assert_eq!(fx.worktree_count(), before, "no second worktree");
    assert_eq!(git(&item.worktree, &["rev-parse", "HEAD"]), head);
}

#[tokio::test]
async fn link_pr_repoints_a_scratch_item_whose_pr_url_names_another_pr() {
    need_git!();
    let fx = Fx::new();
    git(&fx.repo, &["checkout", "-q", "-b", "feat/outside"]);
    push_outside(&fx.repo);
    git(&fx.repo, &["checkout", "-q", "main"]);
    git(&fx.repo, &["branch", "-q", "-D", "feat/outside"]);
    let r = outside_pr(&fx);
    let w = fx.service();
    let plan = w.plan(&project(), WorkSource::Review { review: r.r#ref.clone() }).await.unwrap();
    let scratch = w.start(plan).await.unwrap();
    assert_eq!((scratch.kind, scratch.ticket.clone()), (WorkKind::Branch, None));

    // Found by branch with no ticket, its url names PR #1 (#546): the ticket is attached and the url follows.
    let mut stale = scratch.clone();
    stale.pr_url = Some("https://github.com/acme/shop-api/pull/1".into());
    fx.store.put_item(&stale).await.unwrap();
    let (item, linked) = w.link_ticket_pr(&project(), ticket("SHOP-141"), &r).await.unwrap();
    assert!(linked);
    assert_eq!(item.id, scratch.id);
    assert_eq!(item.ticket.as_ref().map(|x| x.key.as_str()), Some("SHOP-141"));
    assert_eq!(item.pr_url.as_deref(), Some(r.url.as_str()));
    assert_eq!(
        fx.store.get_item(&scratch.id).await.unwrap().unwrap().pr_url.as_deref(),
        Some(r.url.as_str()),
        "persisted"
    );
}

#[tokio::test]
async fn link_pr_links_once_without_claude_and_adds_an_item_to_a_held_ticket() {
    need_git!();
    let fx = Fx::new();
    git(&fx.repo, &["checkout", "-q", "-b", "feat/outside"]);
    let head = push_outside(&fx.repo);
    git(&fx.repo, &["checkout", "-q", "main"]);
    let r = outside_pr(&fx);
    let (w, held) = started(&fx, "SHOP-142").await;
    let claudes = fx.spawned_of(|k| *k == SessionKind::Claude).len();

    // The PR does not name the ticket: linked after the fact.
    let t = ticket("SHOP-141");
    let (item, linked) = w.link_ticket_pr(&project(), t.clone(), &r).await.unwrap();
    assert!(linked);
    assert_eq!(item.ticket.as_ref().map(|x| x.key.as_str()), Some("SHOP-141"));
    assert_eq!((item.kind, item.state.clone()), (WorkKind::Ticket, WorkState::PrOpen), "{:?}", item.steps);
    assert_eq!((item.branch.as_str(), item.pr_url.as_deref()), ("feat/outside", Some(r.url.as_str())));
    assert_eq!(git(&item.worktree, &["rev-parse", "HEAD"]), head);
    assert_eq!(fx.spawned_of(|k| *k == SessionKind::Claude).len(), claudes, "no Claude started");

    let (again, linked) = w.link_ticket_pr(&project(), t.clone(), &r).await.unwrap();
    assert!(!linked, "a second call is a no-op");
    assert_eq!(again.id, item.id);
    assert_eq!(w.list(None).await.unwrap().len(), 2);

    // The PR is SHOP-141's: another ticket cannot take it.
    let e = w.link_ticket_pr(&project(), ticket("SHOP-142"), &r).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Conflict);
    assert!(e.message.contains(item.id.as_str()), "{}", e.message);

    // SHOP-142 is held by `held`: a second PR of it becomes a second item (#456), once.
    git(&fx.repo, &["checkout", "-q", "-b", "feat/outside-2"]);
    commit(&fx.repo, "two.txt", "x\n", "second part");
    git(&fx.repo, &["push", "-q", "origin", "feat/outside-2"]);
    git(&fx.repo, &["checkout", "-q", "main"]);
    let mut r2 = r.clone();
    r2.r#ref.number = 97;
    r2.url = "https://github.com/acme/shop-api/pull/97".into();
    r2.source_branch = "feat/outside-2".into();
    let (second, linked) = w.link_ticket_pr(&project(), ticket("SHOP-142"), &r2).await.unwrap();
    assert!(linked);
    assert_ne!(second.id, held.id);
    assert_eq!(second.ticket, held.ticket);
    assert_eq!((second.branch.as_str(), second.pr_url.as_deref()), ("feat/outside-2", Some(r2.url.as_str())));
    let (again, linked) = w.link_ticket_pr(&project(), ticket("SHOP-142"), &r2).await.unwrap();
    assert!(!linked);
    assert_eq!(again.id, second.id, "the same PR again is a no-op");
    assert_eq!(w.list(None).await.unwrap().len(), 3);

    // The item found by branch carries another PR's url: linking repoints it (#543).
    let mut stale = second.clone();
    stale.pr_url = Some("https://github.com/acme/shop-api/pull/1".into());
    fx.store.put_item(&stale).await.unwrap();
    let (fixed, linked) = w.link_ticket_pr(&project(), ticket("SHOP-142"), &r2).await.unwrap();
    assert!(linked);
    assert_eq!((fixed.id, fixed.pr_url.as_deref()), (second.id.clone(), Some(r2.url.as_str())));

    // The ticket reads Resume work: Resume runs the rest of the start, Claude included.
    let resumed = w.resume(&item.id).await.unwrap();
    assert_eq!(resumed.state, WorkState::PrOpen, "{:?}", resumed.steps);
    assert_eq!(fx.spawned_of(|k| *k == SessionKind::Claude).len(), claudes + 1);

    // #548: an item that already ended with another PR is not repointed, it would keep reading finished.
    let mut ended = fx.store.get_item(&second.id).await.unwrap().unwrap();
    ended.pr_url = Some("https://github.com/acme/shop-api/pull/1".into());
    ended.state = WorkState::Merged { detail: None };
    fx.store.put_item(&ended).await.unwrap();
    let e = w.link_ticket_pr(&project(), ticket("SHOP-142"), &r2).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::Conflict);
    assert!(e.message.contains("start new work"), "{}", e.message);
    assert_eq!(fx.store.get_item(&second.id).await.unwrap().unwrap().pr_url, ended.pr_url, "untouched");
}
