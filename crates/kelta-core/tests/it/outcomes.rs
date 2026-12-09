//! #666: Released is recorded once, with the first tag that contains the merge sha.

use std::path::Path;
use std::process::Command;

use crate::common::*;
use kelta_core::store::q;
use kelta_proto::api::CoreApi;
use kelta_proto::hooks::HookPayload;
use kelta_proto::ids::ProjectId;
use kelta_proto::ids::WorkItemId;
use kelta_proto::model::{
    Placement, RunClaim, RunState, TemplateCtx, WorkItem, WorkKind, WorkState, WorkStatus,
};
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

/// #666: a workflow run seen through Claude's hooks is the work item `run-<id>`: its end records Stopped or
/// Failed (with the error's first line), and a run already held by a ticket item or by a work item of the same
/// session adds none (Kelta's own runs claim as `<workflow>-<sid>`, never as Claude's `wf_...`).
#[tokio::test]
async fn a_claude_run_is_a_work_item_and_records_its_end() {
    let tmp = tempfile::tempdir().unwrap();
    let h = start(tmp.path(), Settings::defaults(), vec![project("shop", tmp.path())]);
    let shop = ProjectId::new("shop");
    let sid = h
        .core
        .session_spawn_template(&shop, "claude", TemplateCtx::default(), Placement::Background)
        .await
        .unwrap()[0]
        .id
        .clone();
    let sess = tmp.path().join("claude/sess");
    std::fs::create_dir_all(sess.join("workflows")).unwrap();
    let hook = |event: &str, extra: serde_json::Value| {
        let mut p = HookPayload {
            hook_event_name: event.into(),
            transcript_path: Some(tmp.path().join("claude/sess.jsonl")),
            tool_name: (event == "PostToolUse").then(|| "Workflow".into()),
            ..Default::default()
        };
        p.extra.extend(extra.as_object().cloned().unwrap_or_default());
        h.core.session_claude_runs_hook(&sid, &p);
    };
    let start_run = |id: &str| hook("PostToolUse", serde_json::json!({"tool_response": {"runId": id}}));
    let end_run = |id: &str, record: serde_json::Value| {
        std::fs::write(sess.join(format!("workflows/{id}.json")), record.to_string()).unwrap();
        hook("Stop", serde_json::json!({}));
    };
    let item =
        async |id: &str| h.core.work_list(None).await.unwrap().into_iter().find(|w| w.id.as_str() == id);

    start_run("wf_a1");
    settle().await;
    let a = item("run-wf_a1").await.expect("the run is a work item");
    assert_eq!((a.kind, a.state.clone()), (WorkKind::Branch, WorkState::Active));
    let claim = a.run.unwrap();
    assert_eq!((claim.run_id.as_deref(), claim.session_id.as_ref()), (Some("wf_a1"), Some(&sid)));
    assert_eq!(claim.state, RunState::Running);
    assert!(h.core.work_since().await.unwrap().events.is_empty(), "a running run has no outcome yet");

    end_run("wf_a1", serde_json::json!({"status": "killed"}));
    start_run("wf_b1");
    end_run(
        "wf_b1",
        serde_json::json!({"status": "failed", "error": "Error: boom\nstack", "phases": [{"title": "gate"}]}),
    );
    settle().await;
    let words: Vec<_> = h.core.work_since().await.unwrap().events.into_iter().map(|e| e.words).collect();
    assert_eq!(words, ["Stopped", "Failed at gate: boom"]);
    assert_eq!(item("run-wf_a1").await.unwrap().state, WorkState::Finished);
    assert!(matches!(item("run-wf_b1").await.unwrap().state, WorkState::Failed { .. }));

    // A ticket item holding the run, or holding the session, makes `run_work` a no-op.
    let held = |id: &str, run_id: Option<&str>, session_ids: Vec<kelta_proto::ids::SessionId>| WorkItem {
        id: WorkItemId::new(id),
        project_id: shop.clone(),
        state: WorkState::Active,
        session_ids,
        run: run_id.map(|r| RunClaim { run_id: Some(r.into()), ..RunClaim::default() }),
        ..kelta_proto::samples::work_item()
    };
    let (by_run, by_session) =
        (held("by-run", Some("wf_c1"), vec![]), held("by-session", None, vec![sid.clone()]));
    h.core
        .store()
        .call(move |c| {
            q::work_put(c, &by_run)?;
            q::work_put(c, &by_session)
        })
        .await
        .unwrap();
    for id in ["wf_c1", "wf_d1"] {
        start_run(id);
        end_run(id, serde_json::json!({"status": "completed"}));
    }
    settle().await;
    assert!(item("run-wf_c1").await.is_none() && item("run-wf_d1").await.is_none());
    assert_eq!(h.core.work_since().await.unwrap().events.len(), 2, "no Finished, no changes for them");
}
