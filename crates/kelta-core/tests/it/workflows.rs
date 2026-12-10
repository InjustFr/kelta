//! Saved workflows run on a ticket (#233): discovery, the pre-claim, the background Claude session
//! and the workflow taking the claim over through `args.run`. Config workflows (#355): a prompt on a
//! ticket, a PR or with no ticket, and a second run opening the first.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::common::*;
use kelta_proto::ErrorCode;
use kelta_proto::api::{CodeHost, CoreApi, Tracker};
use kelta_proto::ctl::CtlCommand;
use kelta_proto::error::KeltaError;
use kelta_proto::ext::{ActionDef, TriggerDef, WorkflowDef, WorkflowOn};
use kelta_proto::ids::{AccountId, ProjectId, SessionId};
use kelta_proto::model::{
    FinishOpts, Lifecycle, OpenPaneRequest, PaneContent, Placement, RunClaim, RunState, SessionKind,
    SpawnRequest, StartWorkPlan, WorkKind, WorkSource, WorkflowSource,
};
use kelta_proto::samples;
use kelta_proto::settings::{AccountKind, CodeHostBinding, ProjectConfig, Settings};
use kelta_proto::tracker::TicketRef;
use kelta_proto_testing::{FakeTerminalHost, FakeTracker};

fn workflow(dir: &Path, file: &str, meta: &str) {
    std::fs::create_dir_all(dir).unwrap();
    std::fs::write(
        dir.join(file),
        format!("export const meta = {meta};\nexport default async () => {{}};\n"),
    )
    .unwrap();
}

/// Project `shop` (a real git repo, the ticket's project) with repo and home workflows.
fn env(root: &Path) -> (H, PathBuf) {
    let mut s = Settings::defaults();
    s.accounts.insert("jira-acme".into(), account(AccountKind::Jira));
    s.accounts.insert("github-work".into(), account(AccountKind::Github));
    let def = |id: &str, on, prompt: &str| WorkflowDef {
        id: id.into(),
        label: format!("{id} label"),
        prompt: prompt.into(),
        on,
        ..WorkflowDef::default()
    };
    s.workflows = vec![
        def("brief", WorkflowOn::Ticket, "/brief {ticket.key} {ticket.title} from {file}"),
        def(
            "describe",
            WorkflowOn::Pr,
            "/describe-pr {pr.number} {pr.url} {pr.head}..{pr.base} {pr.repo} {ticket.key}",
        ),
        WorkflowDef { cwd: Some("~/x".into()), ..def("describe-at", WorkflowOn::Pr, "x") },
        def("daily", WorkflowOn::Global, "Write the daily report"),
        WorkflowDef { enabled: false, ..def("off", WorkflowOn::Ticket, "x") },
    ];
    s.triggers = vec![TriggerDef {
        id: "morning-prepare".into(),
        on: "custom.morning".into(),
        r#do: vec![ActionDef::RunWorkflow { workflow: "daily".into(), ticket: None }],
        ..TriggerDef::default()
    }];
    let mut shop = project("shop", root);
    shop.tracker = Some(samples::tracker_binding());
    shop.repos[0].code_host =
        Some(CodeHostBinding { account: AccountId::new("github-work"), repo: "acme/shop-api".into() });
    let repo = PathBuf::from(&shop.repos[0].path);
    std::fs::remove_dir_all(repo.join(".git")).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["commit", "-q", "--allow-empty", "-m", "init"]);
    let factory = Arc::new(Factory::default());
    let tracker: Arc<dyn Tracker> = Arc::new(FakeTracker::new());
    factory.trackers.lock().insert(AccountId::new("jira-acme"), tracker);
    let host: Arc<dyn CodeHost> = ListHost::new(vec![samples::review()]);
    factory.hosts.lock().insert(AccountId::new("github-work"), host);
    let h = start_in(root, MemConfig::new(s, vec![shop]), FakeTerminalHost::new(), factory);
    h.core.project_open(&ProjectId::new("shop")).unwrap();
    let home = root.join("home/.claude/workflows");
    workflow(&home, "pass.js", "{ name: 'kelta-ticket-pass', description: 'Implement, review, merge' }");
    workflow(&home, "shared.js", "{ name: 'shared', description: 'from home' }");
    let local = repo.join(".claude/workflows");
    workflow(&local, "shared.js", "{ name: \"shared\", description: \"from the repo\" }");
    workflow(&local, "broken.js", "{ description: 'no name' }");
    std::fs::write(local.join("notes.txt"), "export const meta = { name: 'txt' };").unwrap();
    (h, repo)
}

#[tokio::test]
async fn workflow_run_detail_refuses_unsafe_ids_and_unknown_runs() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, _) = env(tmp.path());
    for (uuid, run) in [("../x", "wf_a"), ("s1", "a/b"), ("", "wf_a"), ("s1", "wf_a.json")] {
        let e = h.core.workflow_run_detail(uuid.into(), run.into()).await.unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidArgument, "{uuid} {run}");
    }
    let e = h.core.workflow_run_detail("no-such-session".into(), "wf_none".into()).await.unwrap_err();
    assert_eq!((e.code, e.message.as_str()), (ErrorCode::NotFound, "workflow run wf_none"));
}

fn run_with_worktree(root: &Path, repo: &Path, id: &str, worktree: serde_json::Value) {
    let slug: String =
        repo.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let sess = root.join("home/.claude/projects").join(slug).join("sess-1");
    std::fs::create_dir_all(sess.join("subagents/workflows").join(id)).unwrap();
    std::fs::write(sess.join("subagents/workflows").join(id).join("journal.jsonl"), "").unwrap();
    std::fs::create_dir_all(sess.join("workflows")).unwrap();
    let fin = serde_json::json!({
        "workflowName": "w",
        "status": "finished",
        "args": {"kelta": {"v": 1, "facts": [worktree]}},
    });
    std::fs::write(sess.join("workflows").join(format!("{id}.json")), fin.to_string()).unwrap();
}

#[tokio::test]
async fn workflow_run_detail_stats_the_worktree_fact_against_the_project_base() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let wt = tmp.path().join("wt");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/x", wt.to_str().unwrap()]);
    std::fs::write(wt.join("a.txt"), "one\ntwo\n").unwrap();
    std::fs::write(wt.join("b.txt"), "three\n").unwrap();
    git(&wt, &["add", "."]);
    git(&wt, &["commit", "-q", "-m", "two files"]);
    let facts = |name: &str, worktree: serde_json::Value| {
        run_with_worktree(tmp.path(), &repo, name, worktree);
    };
    facts("wf_with", serde_json::json!({"kind": "worktree", "path": wt, "branch": "feat/x"}));
    facts("wf_branch", serde_json::json!({"kind": "worktree", "branch": "feat/x"}));
    facts("wf_gone", serde_json::json!({"kind": "worktree", "path": tmp.path().join("nope")}));
    facts("wf_plain", serde_json::json!({"kind": "worktree", "path": tmp.path()}));
    let changed = |id: &str| {
        let core = h.core.clone();
        let id = id.to_owned();
        async move { core.workflow_run_detail("sess-1".into(), id).await.unwrap().changed }
    };
    let got = changed("wf_with").await.unwrap();
    assert_eq!((got.files, got.insertions, got.deletions), (2, 3, 0));
    for id in ["wf_branch", "wf_gone", "wf_plain"] {
        assert_eq!(changed(id).await, None, "{id}");
    }
}

#[tokio::test]
async fn lists_repo_and_home_workflows_and_the_repo_shadows_home() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let list = h.core.workflows_list(&samples::ticket_ref()).await.unwrap();
    let got: Vec<_> =
        list.iter().map(|w| (w.name.as_str(), w.label.as_str(), w.description.as_str(), w.source)).collect();
    assert_eq!(
        got,
        [
            ("shared", "shared", "from the repo", WorkflowSource::Repo),
            ("kelta-ticket-pass", "kelta-ticket-pass", "Implement, review, merge", WorkflowSource::Home),
            ("brief", "brief label", "", WorkflowSource::Config),
        ],
        "PR, global and disabled config workflows are not offered on a ticket"
    );
    assert_eq!(list[0].path, Some(repo.join(".claude/workflows/shared.js")));
    assert_eq!(list[2].path, None);
}

#[tokio::test]
async fn tracker_create_files_in_the_first_view_and_a_workflow_runs_on_it() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, _repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let t = h.core.tracker_create(&shop, "  Add dark mode ", "Follow the system theme").await.unwrap();
    assert_eq!(t.title, "Add dark mode");
    assert_eq!(t.r#ref.account, AccountId::new("jira-acme"));
    assert!(t.r#ref.key.starts_with("SHOP-9"), "{}", t.r#ref.key);
    assert_eq!(h.core.tracker_get(&t.r#ref).await.unwrap().body_md, "Follow the system theme");
    assert_eq!(h.core.workflows_in(&shop), h.core.workflows_list(&samples::ticket_ref()).await.unwrap());
    let run = h.core.workflow_run(t.r#ref.clone(), "kelta-ticket-pass").await.unwrap();
    assert!(!run.running);
}

#[tokio::test]
async fn tracker_create_without_a_tracker_is_invalid_and_names_the_project() {
    let tmp = tempfile::tempdir().unwrap();
    let shop = ProjectConfig { name: "Shop".into(), ..project("shop", tmp.path()) };
    let h = start_in(
        tmp.path(),
        MemConfig::new(Settings::defaults(), vec![shop]),
        FakeTerminalHost::new(),
        Arc::new(Factory::default()),
    );
    let shop = ProjectId::new("shop");
    let e = h.core.tracker_create(&shop, "Add dark mode", "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidArgument);
    assert_eq!(e.message, "Shop has no tracker. Add one in Settings › Projects.");
    let e = h.core.tracker_create(&shop, "  ", "").await.unwrap_err();
    assert_eq!(e.message, "the ticket needs a title");
}

#[tokio::test]
async fn a_run_started_from_capture_stays_in_the_project_the_ticket_was_filed_in() {
    let tmp = tempfile::tempdir().unwrap();
    let mut s = Settings::defaults();
    s.accounts.insert("jira-acme".into(), account(AccountKind::Jira));
    s.workflows = vec![WorkflowDef {
        id: "brief".into(),
        prompt: "/brief {ticket.key}".into(),
        on: WorkflowOn::Ticket,
        ..WorkflowDef::default()
    }];
    // Two projects on one account, `alpha` first: a fresh ticket is in no feed cache, so the rules alone pick it.
    let mut alpha = project("alpha", tmp.path());
    alpha.tracker = Some(samples::tracker_binding());
    let mut shop = project("shop", tmp.path());
    shop.tracker = Some(samples::tracker_binding());
    let shop_repo = PathBuf::from(&shop.repos[0].path);
    std::fs::remove_dir_all(shop_repo.join(".git")).unwrap();
    git(&shop_repo, &["init", "-q", "-b", "main"]);
    git(&shop_repo, &["commit", "-q", "--allow-empty", "-m", "init"]);
    // No repository: cannot host a run.
    let mut bare = project("bare", tmp.path());
    bare.tracker = Some(samples::tracker_binding());
    bare.repos.clear();
    let factory = Arc::new(Factory::default());
    let tracker: Arc<dyn Tracker> = Arc::new(FakeTracker::new());
    factory.trackers.lock().insert(AccountId::new("jira-acme"), tracker);
    let h =
        start_in(tmp.path(), MemConfig::new(s, vec![alpha, shop, bare]), FakeTerminalHost::new(), factory);
    let (alpha, shop, bare) = (ProjectId::new("alpha"), ProjectId::new("shop"), ProjectId::new("bare"));
    for p in [&alpha, &shop, &bare] {
        h.core.project_open(p).unwrap();
    }
    let t = h.core.tracker_create(&shop, "Add dark mode", "").await.unwrap().r#ref;
    let err = h.core.workflow_run_in(Some(&bare), t.clone(), "brief").await.unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidArgument);
    let start = h.core.workflow_run_in(Some(&shop), t, "brief").await.unwrap();
    let cwd = h.term.with_session(&start.session.id, |s| s.spec.cwd.clone()).unwrap();
    assert_eq!(cwd, shop_repo, "the run is in shop, not in alpha (the first source on the account)");
    assert_eq!(h.core.work_list(None).await.unwrap()[0].project_id, shop);
}

#[tokio::test]
async fn run_claims_then_starts_claude_in_a_background_tab() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let t = samples::ticket_ref();
    // The pane Louis is in keeps the focus.
    let shell = h
        .core
        .session_spawn(SpawnRequest {
            id: None,
            project_id: shop.clone(),
            kind: SessionKind::Shell,
            name: None,
            program: None,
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
    let req = |id| OpenPaneRequest {
        content: PaneContent::Terminal { session_id: id },
        placement: Placement::NewTab,
        focus: true,
        tab_title: None,
        work_item_id: None,
    };
    h.core.layout_open(&shop, req(shell.id.clone())).await.unwrap();
    let active = h.core.layout_get(&shop).unwrap().active_tab;

    let start = h.core.workflow_run(t.clone(), "kelta-ticket-pass").await.unwrap();
    assert!(!start.running);
    let info = start.session;
    assert!(matches!(info.kind, SessionKind::Claude));
    let (args, cwd) = h.term.with_session(&info.id, |s| (s.spec.args.clone(), s.spec.cwd.clone())).unwrap();
    assert_eq!(cwd, repo, "the run's cwd is the primary repo");
    let prompt = args.last().unwrap();
    assert!(prompt.contains("\"kelta-ticket-pass\"") && prompt.contains("SHOP-142"), "{prompt}");
    let path = |name: &str| {
        let at = prompt.find(name).unwrap() + name.len();
        PathBuf::from(prompt[..at].rsplit(' ').next().unwrap())
    };
    let json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path("args.json")).unwrap()).unwrap();
    let ticket_md = path("ticket.md");
    assert!(std::fs::read_to_string(&ticket_md).unwrap().starts_with("# SHOP-142: "));
    assert_eq!(json["ticket"]["key"], "SHOP-142");
    assert_eq!(json["ticket"]["file"], ticket_md.to_string_lossy().as_ref());
    assert_eq!(json["kelta"]["v"], 1);
    let facts = json["kelta"]["facts"].as_array().unwrap();
    assert_eq!(facts.len(), 1);
    assert_eq!(facts[0]["kind"], "subject");
    assert_eq!(facts[0]["key"], "SHOP-142");
    assert_eq!(facts[0]["url"], json["ticket"]["url"]);
    assert_eq!(facts[0]["title"], json["ticket"]["title"]);
    assert_eq!(facts[0]["project"], "shop");

    let items = h.core.work_list(None).await.unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].session_ids, vec![info.id.clone()], "the item adopts the run's Claude (#491)");
    assert_eq!(items[0].claude_uuid.as_deref(), info.claude.as_ref().map(|c| c.session_uuid.as_str()));
    let run = items[0].run.clone().unwrap();
    assert_eq!(json["run"], run.run_id.clone().unwrap());
    assert_eq!((run.state, run.phase.as_deref()), (RunState::Running, Some("Starting")));
    assert_eq!((run.name.as_deref(), run.session_id.as_ref()), (Some("kelta-ticket-pass"), Some(&info.id)));
    assert_eq!(items[0].worktree.canonicalize().unwrap(), repo.canonicalize().unwrap());
    assert_eq!(h.core.session_get(&info.id).unwrap().work_item_id, Some(items[0].id.clone()));
    let core: &dyn CoreApi = h.core.as_ref();
    assert_eq!(core.ticket_for_session(&info.id).await, Some(t.clone()), "MCP `get_ticket` resolves");

    let layout = h.core.layout_get(&shop).unwrap();
    assert_eq!(layout.tabs.len(), 2, "a new tab");
    assert_eq!(layout.tabs[1].title, "kelta-ticket-pass · SHOP-142");
    assert_eq!(layout.active_tab, active, "focus stays where it was");

    // Held by a live run: that run is returned, nothing spawned.
    let spawned = h.term.spawned_ids().len();
    let again = h.core.workflow_run(t.clone(), "shared").await.unwrap();
    assert!(again.running);
    assert_eq!(again.session.id, info.id);
    assert_eq!(h.term.spawned_ids().len(), spawned);
    // A blocked run keeps its session and its claim: it still opens.
    core.work_report("SHOP-142", None, RunState::Blocked, Some("question".into()), None, Some(&info.id))
        .await
        .unwrap();
    let blocked = h.core.workflow_run(t.clone(), "shared").await.unwrap();
    assert!(blocked.running);
    assert_eq!(blocked.session.id, info.id);
    let err = h.core.workflow_run(t.clone(), "nope").await.unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);

    // The workflow takes the claim over with `args.run` from its own worktree: same work item.
    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let lane = RunClaim {
        name: Some("kelta-ticket-pass".into()),
        run_id: run.run_id.clone(),
        session_id: Some(SessionId::new("orchestrator")),
        phase: Some("Implement".into()),
        state: RunState::Running,
        note: None,
        sha: None,
    };
    let took = core.work_claim(&shop, t, Some(wt.clone()), None, lane, true).await.unwrap();
    assert_eq!(took.id, items[0].id);
    assert_eq!(took.branch, "feat/ticket-142");
    assert_eq!(took.worktree.canonicalize().unwrap(), wt.canonicalize().unwrap());
    assert_eq!(took.session_ids, vec![info.id.clone()]);

    // Opening the item moves the run's Claude into the item's tab and closes the run's.
    h.core.work().resume(&took.id).await.unwrap();
    let l = h.core.layout_get(&shop).unwrap();
    assert!(l.tabs.iter().all(|t| t.title != "kelta-ticket-pass · SHOP-142"), "the run's tab is gone");
    let tab = l.tabs.iter().find(|t| t.work_item_id.as_ref() == Some(&took.id)).unwrap();
    assert!(kelta_core::layout::sessions_in(&tab.root).contains(&info.id));
}

/// #493/#494: a run has its own `mcp.json` (its MCP calls carry the session); its first MCP claim gives
/// its Claude to the item and links the session back, a second claim only records it.
#[tokio::test]
async fn a_run_that_claims_through_mcp_gives_its_claude_to_the_item_once() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let start = h.core.workflow_run_on(shop.clone(), "daily", None).await.unwrap();
    let sid = start.session.id.clone();
    let (args, env) = h.term.with_session(&sid, |s| (s.spec.args.clone(), s.spec.env.clone())).unwrap();
    let at = args.iter().position(|a| a == "--mcp-config").expect("--mcp-config");
    assert!(at < args.iter().position(|a| a == "--").unwrap());
    assert_eq!(args.last().unwrap(), "Write the daily report");
    let mcp: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&args[at + 1]).unwrap()).unwrap();
    assert!(mcp["mcpServers"]["kelta"]["url"].as_str().unwrap().ends_with(&format!("/mcp/{sid}")), "{mcp}");
    assert!(env.contains_key("KELTA_MCP_TOKEN"));

    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let core: &dyn CoreApi = h.core.as_ref();
    let claim = |session: &SessionId| RunClaim {
        name: Some("daily".into()),
        session_id: Some(session.clone()),
        ..RunClaim::default()
    };
    let w = core
        .work_claim(&shop, samples::ticket_ref(), Some(wt.clone()), None, claim(&sid), true)
        .await
        .unwrap();
    assert_eq!(w.run.as_ref().unwrap().session_id.as_ref(), Some(&sid));
    assert_eq!(w.session_ids, vec![sid.clone()]);
    assert_eq!(h.core.session_get(&sid).unwrap().work_item_id, Some(w.id.clone()), "linked back (#494)");
    assert_eq!(core.ticket_for_session(&sid).await.map(|t| t.key), Some("SHOP-142".into()));
    assert_eq!(w.claude_uuid.as_deref(), start.session.claude.as_ref().map(|c| c.session_uuid.as_str()));
    assert_eq!(
        w.worktree.canonicalize().unwrap(),
        wt.canonicalize().unwrap(),
        "the editor and git use the named worktree"
    );
    assert_eq!(start.session.cwd, repo, "the respawn cwd stays the session's");
    h.core.work().resume(&w.id).await.unwrap();
    let l = h.core.layout_get(&shop).unwrap();
    assert!(l.tabs.iter().all(|t| t.title != "daily label"), "the run's tab is gone");
    let tab = l.tabs.iter().find(|t| t.work_item_id.as_ref() == Some(&w.id)).unwrap();
    assert!(kelta_core::layout::sessions_in(&tab.root).contains(&sid));

    // At most one item per run: the next claim only records the session.
    let next = |key: &str| TicketRef { key: key.into(), id: key.into(), ..samples::ticket_ref() };
    let second = core.work_claim(&shop, next("SHOP-143"), None, None, claim(&sid), true).await.unwrap();
    assert_eq!(second.run.unwrap().session_id, Some(sid.clone()));
    assert!(second.session_ids.is_empty());
    let first = h.core.work_list(None).await.unwrap().into_iter().find(|i| i.id == w.id).unwrap();
    assert!(first.session_ids.contains(&sid), "still the run's");
}

/// #497: `adopt: false` keeps the run's Claude out of the item; a later claim with `adopt` adopts it.
#[tokio::test]
async fn a_global_run_that_claims_with_adopt_false_keeps_its_claude_out() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let sid = h.core.workflow_run_on(shop.clone(), "daily", None).await.unwrap().session.id;
    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let core: &dyn CoreApi = h.core.as_ref();
    let claim = RunClaim { name: Some("daily".into()), session_id: Some(sid.clone()), ..RunClaim::default() };
    let w =
        core.work_claim(&shop, samples::ticket_ref(), Some(wt), None, claim.clone(), false).await.unwrap();
    assert_eq!(w.run.as_ref().unwrap().session_id.as_ref(), Some(&sid));
    assert!(w.session_ids.is_empty() && w.claude_uuid.is_none());
    // A holder's re-claim never adopts (#494), so the lanes of an `adopt: false` orchestrator keep out.
    let again = core.work_claim(&shop, samples::ticket_ref(), None, None, claim.clone(), true).await.unwrap();
    assert_eq!(again.id, w.id);
    assert!(again.session_ids.is_empty(), "a holder's re-claim never adopts");
    // Another ticket's claim with `adopt` gives the run's Claude to that item.
    let next = TicketRef { key: "SHOP-143".into(), id: "SHOP-143".into(), ..samples::ticket_ref() };
    let second = core.work_claim(&shop, next, None, None, claim, true).await.unwrap();
    assert_eq!(second.session_ids, vec![sid]);
}

/// #494: the adoption decision reads the store (so it holds after a restart): a session whose previous item
/// is Finished is adopted by its next claim; the same session re-claiming a ticket gets its item back.
#[tokio::test]
async fn a_session_is_adopted_again_once_its_item_is_finished_and_reclaims_without_conflict() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let sid = h.core.workflow_run_on(shop.clone(), "daily", None).await.unwrap().session.id;
    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let core: &dyn CoreApi = h.core.as_ref();
    let claim = RunClaim { name: Some("daily".into()), session_id: Some(sid.clone()), ..RunClaim::default() };
    let a = core.work_claim(&shop, samples::ticket_ref(), Some(wt), None, claim.clone(), true).await.unwrap();
    assert_eq!(a.session_ids, vec![sid.clone()]);
    let again = core.work_claim(&shop, samples::ticket_ref(), None, None, claim.clone(), true).await.unwrap();
    assert_eq!(again.id, a.id, "same session, same ticket: the same item, no Conflict");
    core.work_release("SHOP-142", None, Some(&sid)).await.unwrap();
    assert_eq!(h.core.session_get(&sid).unwrap().work_item_id, None, "a released item lets go of the Claude");
    let next = TicketRef { key: "SHOP-143".into(), id: "SHOP-143".into(), ..samples::ticket_ref() };
    let b = core.work_claim(&shop, next, None, None, claim, true).await.unwrap();
    assert_eq!(b.session_ids, vec![sid.clone()], "adopted: its previous item is Finished");
    assert_eq!(h.core.session_get(&sid).unwrap().work_item_id, Some(b.id));
}

/// #494: lanes sharing one `/mcp/<sid>` claim at once; the session still lands in one live item.
#[tokio::test]
async fn concurrent_claims_from_one_session_adopt_it_once() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, _) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let sid = h.core.workflow_run_on(shop.clone(), "daily", None).await.unwrap().session.id;
    let core: &dyn CoreApi = h.core.as_ref();
    let claim = RunClaim { name: Some("daily".into()), session_id: Some(sid.clone()), ..RunClaim::default() };
    let t = |k: &str| TicketRef { key: k.into(), id: k.into(), ..samples::ticket_ref() };
    let (x, y) = tokio::join!(
        core.work_claim(&shop, t("SHOP-1"), None, None, claim.clone(), true),
        core.work_claim(&shop, t("SHOP-2"), None, None, claim.clone(), true),
    );
    let adopted = [x.unwrap(), y.unwrap()].iter().filter(|w| w.session_ids.contains(&sid)).count();
    assert_eq!(adopted, 1, "one session, at most one live item");
}

/// A live session in a tab of its own, as `⌘T` makes: a plain Claude when `kind` is, else a shell.
async fn plain_tab(h: &H, kind: SessionKind, cwd: Option<PathBuf>) -> SessionId {
    let shop = ProjectId::new("shop");
    let program = (kind == SessionKind::Claude).then(|| "claude".to_owned());
    let info = h
        .core
        .session_spawn(SpawnRequest {
            id: None,
            project_id: shop.clone(),
            kind,
            name: None,
            program,
            args: vec![],
            cwd,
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
    h.core
        .layout_open(
            &shop,
            OpenPaneRequest {
                content: PaneContent::Terminal { session_id: info.id.clone() },
                placement: Placement::NewTab,
                focus: true,
                tab_title: None,
                work_item_id: None,
            },
        )
        .await
        .unwrap();
    info.id
}

/// #494: a plain Claude tab that claims through MCP becomes the item's Claude, with no run list.
#[tokio::test]
async fn a_plain_claude_that_claims_becomes_the_items_claude() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let plain = plain_tab(&h, SessionKind::Claude, None).await;
    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let core: &dyn CoreApi = h.core.as_ref();
    let claim =
        RunClaim { name: Some("orch".into()), session_id: Some(plain.clone()), ..RunClaim::default() };
    let w = core.work_claim(&shop, samples::ticket_ref(), Some(wt), None, claim, true).await.unwrap();
    assert_eq!(w.run.as_ref().unwrap().session_id.as_ref(), Some(&plain));
    assert_eq!(w.session_ids, vec![plain.clone()]);
    assert_eq!(h.core.session_get(&plain).unwrap().work_item_id, Some(w.id.clone()));
    h.core.work().resume(&w.id).await.unwrap();
    let l = h.core.layout_get(&shop).unwrap();
    let tab = l.tabs.iter().find(|t| t.work_item_id.as_ref() == Some(&w.id)).unwrap();
    assert!(kelta_core::layout::sessions_in(&tab.root).contains(&plain), "the pane moved into the item");
}

/// #502: Make this a work item with a ticket gives the item an MCP `claim_ticket` from the session makes.
#[tokio::test]
async fn session_claim_gives_the_same_item_state_as_an_mcp_claim() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let (wt142, wt143) = (tmp.path().join("runs/ticket-142"), tmp.path().join("runs/ticket-143"));
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt142.to_str().unwrap()]);
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-143", wt143.to_str().unwrap()]);
    let (a, b) = (
        plain_tab(&h, SessionKind::Claude, Some(wt142.clone())).await,
        plain_tab(&h, SessionKind::Claude, Some(wt143.clone())).await,
    );
    let run = |sid: &SessionId| RunClaim { session_id: Some(sid.clone()), ..RunClaim::default() };
    let mcp =
        h.core.work_claim(&shop, samples::ticket_ref(), Some(wt142), None, run(&a), true).await.unwrap();
    let t143 = TicketRef { key: "SHOP-143".into(), ..samples::ticket_ref() };
    let made = h.core.session_claim(&b, Some(t143.clone()), wt143).await.unwrap();
    let state = |w: &kelta_proto::model::WorkItem, sid: &SessionId| {
        let s = h.core.session_get(sid).unwrap();
        (
            w.kind,
            w.run.as_ref().map(|r| (r.state, r.session_id.as_ref() == Some(sid))),
            w.session_ids == vec![sid.clone()],
            w.claude_uuid.is_some() && w.claude_uuid == s.claude.map(|c| c.session_uuid),
            s.work_item_id == Some(w.id.clone()),
        )
    };
    assert_eq!(state(&made, &b), state(&mcp, &a));
    assert_eq!(made.run.as_ref().unwrap().state, RunState::Running);
    let core: &dyn CoreApi = h.core.as_ref();
    assert_eq!(core.ticket_for_session(&b).await.map(|t| t.key), Some("SHOP-143".into()));
    // Opening the item: the session beside the editor on the worktree.
    h.core.work().resume(&made.id).await.unwrap();
    let l = h.core.layout_get(&shop).unwrap();
    let tab = l.tabs.iter().find(|t| t.work_item_id.as_ref() == Some(&made.id)).unwrap();
    let ids = kelta_core::layout::sessions_in(&tab.root);
    assert!(ids.contains(&b), "the pane moved into the item");
    let editor = ids
        .iter()
        .filter_map(|id| h.core.session_get(id))
        .find(|s| matches!(s.kind, SessionKind::Editor { .. }) && s.lifecycle == Lifecycle::Live)
        .expect("a live editor in the item's tab");
    assert_eq!(editor.cwd.canonicalize().unwrap(), made.worktree.canonicalize().unwrap());
    // One session, one item; only a live Claude.
    let again = h.core.session_claim(&b, None, made.worktree.clone()).await.unwrap_err();
    assert_eq!(again.code, ErrorCode::Conflict);
    let shell = plain_tab(&h, SessionKind::Shell, None).await;
    let refused = h.core.session_claim(&shell, None, made.worktree.clone()).await.unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidArgument);
}

/// #502: without a ticket it is a scratch item on the worktree's branch, never the base.
#[tokio::test]
async fn session_claim_without_a_ticket_makes_a_scratch_item_that_adopts_the_session() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let spike = tmp.path().join("runs/spike");
    git(&repo, &["worktree", "add", "-q", "-b", "wip/spike", spike.to_str().unwrap()]);
    let c = plain_tab(&h, SessionKind::Claude, Some(repo.clone())).await;
    let w = h.core.session_claim(&c, None, spike.clone()).await.unwrap();
    assert_eq!((w.kind, w.ticket.as_ref(), w.run.as_ref()), (WorkKind::Branch, None, None));
    assert_eq!((w.branch.as_str(), w.base.as_str()), ("wip/spike", "main"));
    assert_eq!(w.worktree.canonicalize().unwrap(), spike.canonicalize().unwrap());
    assert_eq!(w.session_ids, vec![c.clone()]);
    assert!(w.claude_uuid.is_some());
    assert_eq!(h.core.session_get(&c).unwrap().work_item_id, Some(w.id.clone()));
    // Link to ticket works on it as on any scratch item.
    let linked = h.core.work().link(&w.id, samples::ticket_ref(), false).await.unwrap();
    assert_eq!((linked.kind, linked.branch.as_str()), (WorkKind::Ticket, "wip/spike"));
    // The base branch is refused: Ship would push it.
    let d = plain_tab(&h, SessionKind::Claude, Some(repo.clone())).await;
    let err = h.core.session_claim(&d, None, repo.clone()).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidArgument);
    // Same with a ticket: no claim is made on the base.
    let err = h.core.session_claim(&d, Some(samples::ticket_ref()), repo).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidArgument);
    assert_eq!(h.core.work_list(None).await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_failed_spawn_leaves_no_live_claim() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, _) = env(tmp.path());
    let t = samples::ticket_ref();
    h.term.fail_next_spawn(KeltaError::internal("no pty"));
    assert!(h.core.workflow_run(t.clone(), "kelta-ticket-pass").await.is_err());
    let items = h.core.work_list(None).await.unwrap();
    assert!(items.iter().all(|w| w.run.as_ref().is_some_and(|r| r.state == RunState::Done)), "{items:?}");
    // The ticket is free again.
    h.core.workflow_run(t, "kelta-ticket-pass").await.unwrap();
}

fn spawned(h: &H, info: &kelta_proto::model::SessionInfo) -> (String, PathBuf) {
    h.term.with_session(&info.id, |s| (s.spec.args.last().cloned().unwrap(), s.spec.cwd.clone())).unwrap()
}

#[tokio::test]
async fn a_config_prompt_runs_on_a_ticket_with_its_placeholders() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let t = samples::ticket_ref();
    let start = h.core.workflow_run(t.clone(), "brief").await.unwrap();
    let (prompt, cwd) = spawned(&h, &start.session);
    assert!(prompt.starts_with("/brief SHOP-142 "), "{prompt}");
    assert!(prompt.ends_with("ticket.md"), "{prompt}");
    assert_eq!(cwd, repo);
    let run = h.core.work_list(None).await.unwrap()[0].run.clone().unwrap();
    assert_eq!((run.name.as_deref(), run.phase), (Some("brief"), None));
    assert_eq!(
        h.core.layout_get(&ProjectId::new("shop")).unwrap().tabs.last().unwrap().title,
        "brief label · SHOP-142"
    );
    let err = h.core.workflow_run(t, "off").await.unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound, "a disabled workflow is not offered");
}

#[tokio::test]
async fn a_pr_workflow_runs_in_the_bound_repo_once_per_pr() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let r = samples::review_ref();
    let start = h.core.workflow_run_on(shop.clone(), "describe", Some(r.clone())).await.unwrap();
    assert!(!start.running);
    let (prompt, cwd) = spawned(&h, &start.session);
    assert_eq!(
        prompt,
        "/describe-pr 87 https://github.com/acme/shop-api/pull/87 feat/SHOP-140-cache-prices..main acme/shop-api SHOP-140"
    );
    assert_eq!(cwd, repo, "no work item: the repo bound to acme/shop-api");
    assert!(h.core.work_list(None).await.unwrap().is_empty(), "no ticket claimed");
    assert_eq!(
        h.core.layout_get(&shop).unwrap().tabs.last().unwrap().title,
        "describe label · acme/shop-api#87"
    );

    // A second run on the PR opens the first.
    let n = h.term.spawned_ids().len();
    let again = h.core.workflow_run_on(shop.clone(), "describe", Some(r.clone())).await.unwrap();
    assert!(again.running);
    assert_eq!(again.session.id, start.session.id);
    assert_eq!(h.term.spawned_ids().len(), n);

    // A ticket workflow is not a PR one.
    let err = h.core.workflow_run_on(shop, "brief", Some(r)).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
}

#[tokio::test]
async fn a_global_workflow_runs_with_no_ticket() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let start = h.core.workflow_run_on(ProjectId::new("shop"), "daily", None).await.unwrap();
    let (prompt, cwd) = spawned(&h, &start.session);
    assert_eq!((prompt.as_str(), cwd), ("Write the daily report", repo));
    assert!(h.core.work_list(None).await.unwrap().is_empty());
    let err = h.core.workflow_run_on(ProjectId::new("shop"), "describe", None).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound, "a PR workflow needs its PR");
}

#[tokio::test]
async fn emit_with_project_starts_a_global_run_through_a_trigger() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let emit = |p: &str| CtlCommand::Emit {
        name: "custom.morning".into(),
        payload: serde_json::json!({}),
        project: Some(ProjectId::new(p)),
    };
    let err = h.core.ctl(emit("nope")).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
    // Core's startup task subscribes the trigger engine to the bus with no readiness signal: re-emit until it hears one.
    let mut run = None;
    for i in 0..300 {
        if i % 20 == 0 {
            h.core.ctl(emit("shop")).await.unwrap();
        }
        run = h.core.session_list(None).into_iter().find(|s| s.kind == SessionKind::Claude);
        if run.is_some() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let run = run.expect("the trigger's run_workflow started the global run");
    assert_eq!(spawned(&h, &run), ("Write the daily report".to_owned(), repo));
    assert!(h.core.work_list(None).await.unwrap().is_empty(), "a global run claims nothing");
}

#[tokio::test]
async fn a_pr_workflow_runs_in_its_work_items_worktree_unless_the_def_sets_a_cwd() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let r = samples::review_ref();
    let plan = h
        .core
        .work_plan(Some(shop.clone()), WorkSource::Review { review: r.clone() }, None, false)
        .await
        .unwrap();
    let plan = StartWorkPlan { worktree_path: tmp.path().join("wt/review-87"), ..plan };
    // The saga fetches the PR head from `origin`: the repo is its own remote.
    git(&repo, &["remote", "add", "origin", repo.to_str().unwrap()]);
    git(&repo, &["update-ref", "refs/pull/87/head", "HEAD"]);
    let item = h.core.work_start(plan).await.unwrap();
    assert_eq!(item.review, Some(r.clone()));
    assert_ne!(item.worktree, repo);

    std::fs::create_dir_all(tmp.path().join("home/x")).unwrap();
    // `cwd` in the def beats the work item's worktree; `~` expands to the home dir.
    let at = h.core.workflow_run_on(shop.clone(), "describe-at", Some(r.clone())).await.unwrap();
    assert_eq!(spawned(&h, &at.session).1, tmp.path().join("home/x"));
    h.core.session_kill(&at.session.id, true).await.unwrap();

    let start = h.core.workflow_run_on(shop, "describe", Some(r)).await.unwrap();
    assert!(!start.running);
    assert_eq!(spawned(&h, &start.session).1, item.worktree, "the PR's work item wins over the bound repo");
}

/// #666 over #494: a quick-capture Claude (a scratch item from its task) that then claims a ticket gives its
/// session to the ticket's item, and the scratch item ends: one item, one PR, one set of outcomes.
#[tokio::test]
async fn a_task_session_that_claims_a_ticket_moves_to_the_ticket_item() {
    use kelta_proto::model::{Placement, TemplateCtx, WorkState};
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let shop = ProjectId::new("shop");
    let ctx = TemplateCtx {
        extra: [("task".to_owned(), "work on SHOP-142".to_owned())].into(),
        ..TemplateCtx::default()
    };
    let sid = h.core.session_spawn_template(&shop, "claude", ctx, Placement::Background).await.unwrap()[0]
        .id
        .clone();
    let scratch = h.core.work_for_session(&sid).await.expect("the task is a scratch item");
    assert!(scratch.ticket.is_none());
    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let claim = RunClaim { session_id: Some(sid.clone()), ..RunClaim::default() };
    let w = (&*h.core as &dyn CoreApi)
        .work_claim(&shop, samples::ticket_ref(), Some(wt), None, claim, true)
        .await
        .unwrap();
    assert_eq!(w.session_ids, vec![sid.clone()], "the ticket item has the Claude");
    assert_eq!(h.core.work_for_session(&sid).await.map(|i| i.id), Some(w.id.clone()));
    let items = h.core.work_list(None).await.unwrap();
    let old = items.iter().find(|i| i.id == scratch.id).unwrap();
    assert_eq!(old.state, WorkState::Finished);
    assert!(!old.session_ids.contains(&sid));
    // The handover is not an outcome: no "Finished, no changes" next to the ticket item's own.
    let since = h.core.work_since().await.unwrap();
    assert!(since.events.iter().all(|e| e.work_item_id != scratch.id), "{since:?}");
}

/// #666: only the item `task_item` makes is taken over. A Claude in a #502 scratch item (like a New-work
/// item: it tracks its own branch) that claims a ticket stays in it: the claim does not adopt the session.
#[tokio::test]
async fn a_claim_does_not_end_a_scratch_item_that_tracks_its_own_branch() {
    use kelta_proto::model::WorkState;
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let spike = tmp.path().join("runs/spike");
    git(&repo, &["worktree", "add", "-q", "-b", "wip/spike", spike.to_str().unwrap()]);
    let c = plain_tab(&h, SessionKind::Claude, Some(repo.clone())).await;
    let own = h.core.session_claim(&c, None, spike).await.unwrap();
    let wt = tmp.path().join("runs/ticket-142");
    git(&repo, &["worktree", "add", "-q", "-b", "feat/ticket-142", wt.to_str().unwrap()]);
    let claim = RunClaim { session_id: Some(c.clone()), ..RunClaim::default() };
    (&*h.core as &dyn CoreApi)
        .work_claim(&ProjectId::new("shop"), samples::ticket_ref(), Some(wt), None, claim, true)
        .await
        .unwrap();
    let kept = h.core.work_for_session(&c).await.unwrap();
    assert_eq!((kept.id, kept.state), (own.id, WorkState::Active));
}

/// #925: a session still linked to a finished item (an old adopting claim) is unlinked at startup, and the item lets go of it.
#[tokio::test]
async fn startup_unlinks_a_session_from_a_finished_item() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let spike = tmp.path().join("runs/spike");
    git(&repo, &["worktree", "add", "-q", "-b", "wip/spike", spike.to_str().unwrap()]);
    let c = plain_tab(&h, SessionKind::Claude, Some(repo.clone())).await;
    let w = h.core.session_claim(&c, None, spike).await.unwrap();
    let opts = FinishOpts { remove_worktree: false, delete_branch: false, force: true, transition_to: None };
    h.core.work().finish(&w.id, opts).await.unwrap();
    h.core.session_link(&c, Some(w.id.clone()), None).unwrap();

    h.core.unlink_finished_work().await;

    assert_eq!(h.core.session_get(&c).unwrap().work_item_id, None);
    let item = h.core.work_list(None).await.unwrap().into_iter().find(|i| i.id == w.id).unwrap();
    assert!(item.session_ids.is_empty() && item.claude_uuid.is_none());
}

/// #925: only the session Kelta spawned for a run hosts it; a tab the user opened does not.
#[tokio::test]
async fn a_run_session_hosts_its_run_and_a_plain_claude_does_not() {
    let tmp = tempfile::tempdir().unwrap();
    let (h, repo) = env(tmp.path());
    let run = h.core.workflow_run_on(ProjectId::new("shop"), "daily", None).await.unwrap().session;
    assert!(run.hosts_run);
    let plain = plain_tab(&h, SessionKind::Claude, Some(repo)).await;
    assert!(!h.core.session_get(&plain).unwrap().hosts_run);
}
