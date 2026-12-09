//! #666: Released is recorded once, with the first tag that contains the merge sha.

use std::path::Path;
use std::process::Command;

use crate::common::*;
use kelta_core::store::q;
use kelta_proto::ids::ProjectId;
use kelta_proto::model::{WorkItem, WorkKind, WorkState, WorkStatus};
use kelta_proto::settings::Settings;

fn git(repo: &Path, args: &[&str]) -> String {
    let o = Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@e.invalid"])
        .args(args)
        .current_dir(repo)
        .output()
        .unwrap();
    assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
    String::from_utf8(o.stdout).unwrap().trim().to_owned()
}

#[tokio::test]
async fn released_is_the_first_tag_containing_the_merge_sha() {
    let tmp = tempfile::tempdir().unwrap();
    let p = project("shop", tmp.path());
    let repo = tmp.path().join("repos/shop");
    std::fs::remove_dir_all(repo.join(".git")).unwrap(); // the fake .git of `project`
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["commit", "-q", "--allow-empty", "-m", "one"]);
    let sha = git(&repo, &["rev-parse", "HEAD"]);
    let h = start(tmp.path(), Settings::defaults(), vec![p]);
    let w = WorkItem {
        repo_id: "main".into(),
        project_id: ProjectId::new("shop"),
        kind: WorkKind::Branch,
        ticket: None,
        state: WorkState::Merged { detail: None },
        session_ids: vec![],
        ..kelta_proto::samples::work_item()
    };
    let (id, pid, s) = (w.id.clone(), w.project_id.clone(), sha.clone());
    h.core
        .store()
        .call(move |c| {
            q::work_put(c, &w)?;
            q::work_event_add(c, &id, &pid, &WorkStatus::Merged { sha: Some(s) })
        })
        .await
        .unwrap();
    h.core.check_work_prs().await.unwrap();
    let words = async || {
        let e = h.core.work_since().await.unwrap().events;
        settle().await;
        e.into_iter().map(|e| e.words).collect::<Vec<_>>()
    };
    assert_eq!(words().await, ["Merged"], "no tag yet");
    git(&repo, &["tag", "v1.21.2"]);
    git(&repo, &["commit", "-q", "--allow-empty", "-m", "two"]);
    git(&repo, &["tag", "v1.22.0"]);
    h.core.check_work_prs().await.unwrap();
    h.core.check_work_prs().await.unwrap();
    assert_eq!(words().await, ["Merged", "Released in v1.21.2"]);
}
