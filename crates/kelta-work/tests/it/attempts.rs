//! Attempts (#672): 3 worktrees and branches from one start, keep one, undo.

use std::collections::HashSet;
use std::sync::Arc;

use crate::common::{Fx, git, has_git, project};
use kelta_proto::error::ErrorCode;
use kelta_proto::model::{SessionKind, WorkItem, WorkSource, WorkState};
use kelta_proto::samples;
use kelta_work::WorkService;

macro_rules! need_git {
    () => {
        if !has_git() {
            eprintln!("skipping: git not found");
            return;
        }
    };
}

async fn three(fx: &Fx) -> (Arc<WorkService>, Vec<WorkItem>) {
    fx.settings(|s| s.ports.range = "20000-20049".into());
    let w = fx.service();
    let source = WorkSource::Branch { name: String::new(), task: Some("Speed up search".into()), repo: None };
    let plan = w.plan(&project(), source).await.unwrap();
    let items = w.start_attempts(plan, 3).await.unwrap();
    (w, items)
}

fn lines(fx: &Fx, args: &[&str]) -> Vec<String> {
    git(&fx.repo, args).lines().map(str::to_owned).collect()
}

fn archived(fx: &Fx) -> Vec<String> {
    lines(fx, &["for-each-ref", "--format=%(refname)", "refs/kelta/archive/"])
}

fn branches(fx: &Fx) -> Vec<String> {
    lines(fx, &["branch", "--format=%(refname:short)", "--list", "wip/*"])
}

#[tokio::test]
async fn three_attempts_then_keep_two_archives_the_others() {
    need_git!();
    let fx = Fx::new();
    let (w, items) = three(&fx).await;
    assert_eq!(items.len(), 3);
    for i in &items {
        assert_eq!(i.state, WorkState::Active, "{:?}", i.steps);
    }
    assert_eq!(fx.worktree_count(), 4, "main checkout + 3");
    let b = items[0].branch.clone();
    let mut want = vec![b.clone(), format!("{b}-2"), format!("{b}-3")];
    want.sort();
    assert_eq!(branches(&fx), want);
    let ns: Vec<u8> = items.iter().map(|i| i.attempt.as_ref().unwrap().n).collect();
    assert_eq!(ns, [1, 2, 3]);
    assert!(items.iter().all(|i| {
        let a = i.attempt.as_ref().unwrap();
        a.group == items[0].id && a.of == 3
    }));
    let uuids: HashSet<_> = items.iter().map(|i| i.claude_uuid.clone()).collect();
    let ports: HashSet<_> = items.iter().map(|i| i.port_base).collect();
    assert_eq!((uuids.len(), ports.len()), (3, 3));
    assert_eq!(fx.spawned_of(|k| *k == SessionKind::Claude).len(), 3);

    std::fs::write(items[2].worktree.join("three.txt"), "x\n").unwrap(); // a dropped attempt's edits
    git(&fx.repo, &["update-ref", "refs/kelta/archive/1/old", "HEAD"]);
    w.keep_attempt(&items[1].id).await.unwrap();
    assert_eq!(fx.worktree_count(), 4, "nothing is removed before the window ends");

    let kept = w.commit_keep(&items[0].id).await.unwrap();
    assert_eq!(kept.id, items[1].id);
    assert!(kept.attempt.is_none());
    assert_eq!(fx.worktree_count(), 2, "main checkout + the kept one");
    assert_eq!(branches(&fx), [format!("{b}-2")]);
    let refs = archived(&fx);
    assert_eq!(refs.len(), 2, "{refs:?}");
    assert!(refs.iter().any(|r| r.ends_with(&format!("/{b}"))));
    let three_ref = refs.iter().find(|r| r.ends_with(&format!("/{b}-3"))).expect("archive ref of attempt 3");
    assert_eq!(git(&fx.repo, &["show", &format!("{three_ref}:three.txt")]), "x", "edits survive the removal");
    let all = w.attempts(&items[0].id).await.unwrap();
    assert_eq!(all.len(), 2, "the kept item is a plain one now");
    assert!(all.iter().all(|i| i.state == WorkState::Finished));
}

#[tokio::test]
async fn undo_inside_the_window_restores_the_dropped_attempts() {
    need_git!();
    let fx = Fx::new();
    let (w, items) = three(&fx).await;
    let group = &items[0].id;
    let dropped = w.keep_attempt(&items[1].id).await.unwrap();
    assert_eq!(dropped.iter().filter(|i| i.attempt.as_ref().unwrap().dropped).count(), 2);
    let back = w.undo_keep(group).await.unwrap();
    assert!(back.iter().all(|i| !i.attempt.as_ref().unwrap().dropped));
    assert_eq!(fx.worktree_count(), 4);
    assert_eq!(w.commit_keep(group).await.unwrap_err().code, ErrorCode::Conflict);
    assert_eq!(fx.worktree_count(), 4);
    assert!(archived(&fx).is_empty());
    assert_eq!(branches(&fx).len(), 3);
}

#[tokio::test]
async fn attempts_need_a_new_work_task() {
    need_git!();
    let fx = Fx::new();
    let w = fx.service();
    let mut t = samples::ticket_ref();
    t.key = "SHOP-141".into();
    let plan = w.plan(&project(), WorkSource::Ticket { ticket: t }).await.unwrap();
    assert_eq!(w.start_attempts(plan, 3).await.unwrap_err().code, ErrorCode::InvalidArgument);
    let source = WorkSource::Branch { name: String::new(), task: Some("x".into()), repo: None };
    let plan = w.plan(&project(), source).await.unwrap();
    assert_eq!(w.start_attempts(plan, 4).await.unwrap_err().code, ErrorCode::InvalidArgument);
}

#[tokio::test]
async fn attempts_refuse_a_taken_suffix() {
    need_git!();
    let fx = Fx::new();
    fx.settings(|s| s.ports.range = "20000-20049".into());
    let w = fx.service();
    let source = WorkSource::Branch { name: String::new(), task: Some("Speed up search".into()), repo: None };
    let plan = w.plan(&project(), source).await.unwrap();
    git(&fx.repo, &["branch", &format!("{}-2", plan.branch)]);
    assert_eq!(w.start_attempts(plan, 3).await.unwrap_err().code, ErrorCode::Conflict);
    assert_eq!(fx.worktree_count(), 1, "nothing was created");
}

#[tokio::test]
async fn attempts_refuse_an_existing_first_branch() {
    need_git!();
    let fx = Fx::new();
    fx.settings(|s| s.ports.range = "20000-20049".into());
    let w = fx.service();
    let source = WorkSource::Branch { name: String::new(), task: Some("Speed up search".into()), repo: None };
    let plan = w.plan(&project(), source).await.unwrap();
    git(&fx.repo, &["branch", &plan.branch]);
    assert_eq!(w.start_attempts(plan, 3).await.unwrap_err().code, ErrorCode::Conflict);
    assert_eq!(fx.worktree_count(), 1, "nothing was created");
}

#[tokio::test]
async fn diff_text_against_another_attempt_is_per_file_from_theirs_to_ours() {
    need_git!();
    let fx = Fx::new();
    let (w, items) = three(&fx).await;
    let (one, two) = (&items[0], &items[1]);
    std::fs::write(one.worktree.join("one.rs"), "1\n").unwrap();
    git(&one.worktree, &["add", "one.rs"]);
    git(&one.worktree, &["commit", "-q", "-m", "one"]);
    std::fs::write(two.worktree.join("two.rs"), "2\n").unwrap();
    let files = w.diff_text(&one.id, Some(&two.id)).await.unwrap();
    let rs: Vec<(&str, &str)> = files
        .iter()
        .filter(|f| f.path.ends_with(".rs"))
        .map(|f| (f.path.as_str(), f.text.as_str()))
        .collect();
    assert_eq!(rs, [("one.rs", "@@ -0,0 +1 @@\n+1\n"), ("two.rs", "@@ -1 +0,0 @@\n-2\n")]);
    assert!(w.diff_text(&one.id, None).await.unwrap().iter().all(|f| f.path != "two.rs"));
}
