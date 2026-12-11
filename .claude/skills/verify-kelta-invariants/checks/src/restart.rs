use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use crate::core_fixture::{Factory, login_env};
use crate::rng::{Rng, every_seed};
use kelta_core::layout::layout_sessions;
use kelta_core::{Core, CoreDeps};
use kelta_proto::api::{CoreApi, TerminalHost};
use kelta_proto::dirs::{CliArgs, Dirs};
use kelta_proto::ids::{ProjectId, SessionId};
use kelta_proto::model::{
    Lifecycle, OpenPaneRequest, PaneContent, Placement, RestorePolicy, SessionKind, SpawnRequest,
};
use kelta_proto::term::TerminalLimits;
use kelta_proto_testing::{FakeSecrets, FakeUiBridge, RecordingSink};
use kelta_term::PtyTerminalHost;
use kelta_term::daemon::{self, DaemonTerminalHost};

struct App {
    core: Arc<Core>,
    term: Arc<DaemonTerminalHost>,
}

fn start_keltad(root: &Path) -> JoinHandle<()> {
    let sock = Dirs::under(root).keltad_socket();
    let l = daemon::bind(&sock).unwrap();
    let host = PtyTerminalHost::new(TerminalLimits::default());
    std::thread::spawn(move || daemon::serve(l, host, Duration::from_secs(60)))
}

fn open_app(root: &Path) -> App {
    open_app_at(root, &Dirs::under(root).keltad_socket())
}

fn relay(front: &Path, real: &Path) -> Arc<Mutex<Vec<UnixStream>>> {
    let l = daemon::bind(front).unwrap();
    let real = real.to_path_buf();
    let cut = Arc::new(Mutex::new(Vec::new()));
    let keep = cut.clone();
    std::thread::spawn(move || {
        for app in l.incoming().map_while(Result::ok) {
            let keltad = UnixStream::connect(&real).unwrap();
            for (mut from, mut to) in [
                (app.try_clone().unwrap(), keltad.try_clone().unwrap()),
                (keltad.try_clone().unwrap(), app.try_clone().unwrap()),
            ] {
                std::thread::spawn(move || {
                    let _ = std::io::copy(&mut from, &mut to);
                });
            }
            keep.lock().unwrap().extend([app, keltad]);
        }
    });
    cut
}

fn open_app_at(root: &Path, sock: &Path) -> App {
    let term = DaemonTerminalHost::connect(sock).unwrap();
    let mut deps = CoreDeps::new(Dirs::under(root), CliArgs::default(), FakeUiBridge::new());
    deps.terminal = Some(term.clone());
    deps.secrets = Some(FakeSecrets::new());
    deps.trackers = Some(Arc::new(Factory::default()));
    deps.code_hosts = Some(Arc::new(Factory::default()));
    let bin = root.join("bin-slow");
    if !bin.exists() {
        std::fs::create_dir(&bin).unwrap();
        for name in ["claude", "nvim"] {
            std::fs::write(bin.join(name), "#!/bin/sh\nexec sleep 600\n").unwrap();
            std::fs::set_permissions(bin.join(name), std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    let mut env = login_env(root);
    env.vars.insert("PATH".into(), format!("{}:/usr/bin:/bin", bin.display()));
    deps.login_env = Some(env);
    deps.install_ctl = false;
    deps.start_services = false;
    App { core: Core::start_with(deps).unwrap(), term }
}

impl App {
    async fn quit_keeping_sessions(self) {
        self.core.shutdown().await.unwrap();
        self.term.close();
    }

    async fn quit_stopping_sessions(self, keltad: JoinHandle<()>) {
        self.core.stop_sessions_on_quit();
        self.core.shutdown().await.unwrap();
        self.term.close();
        tokio::task::spawn_blocking(move || keltad.join()).await.unwrap().unwrap();
    }

    async fn crash(self) {
        tokio::time::sleep(Duration::from_millis(150)).await;
        std::mem::forget(self.core);
        std::mem::forget(self.term);
    }

    fn lifecycle(&self, id: &SessionId) -> Option<Lifecycle> {
        self.core.session_get(id).map(|s| s.lifecycle)
    }
}

async fn eventually(mut f: impl FnMut() -> bool) -> bool {
    for _ in 0..500 {
        if f() {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    false
}

fn project_file(root: &Path, id: &str) -> PathBuf {
    Dirs::under(root).projects_dir().join(format!("{id}.toml"))
}

fn write_project(root: &Path, id: &str) {
    let repo = root.join("repos").join(id);
    std::fs::create_dir_all(repo.join(".git")).unwrap();
    std::fs::create_dir_all(Dirs::under(root).projects_dir()).unwrap();
    std::fs::write(
        project_file(root, id),
        format!(
            "[project]\nid = \"{id}\"\nname = \"{id}\"\n\n[[project.repos]]\nid = \"main\"\npath = \"{}\"\nprimary = true\n",
            repo.display()
        ),
    )
    .unwrap();
}

fn request(project: &ProjectId, kind: SessionKind) -> SpawnRequest {
    let program = match &kind {
        SessionKind::Claude => Some("claude".to_owned()),
        SessionKind::Editor { adapter } => Some(adapter.clone()),
        _ => None,
    };
    let args = match &kind {
        SessionKind::Claude => vec!["--session-id".into(), SessionId::generate().to_string()],
        _ => vec![],
    };
    SpawnRequest {
        id: None,
        project_id: project.clone(),
        kind,
        name: None,
        program,
        args,
        cwd: None,
        env: Default::default(),
        cols: 80,
        rows: 24,
        work_item_id: None,
        restore: RestorePolicy::None,
        close_on_exit: Default::default(),
        template_id: None,
    }
}

fn pane(id: &SessionId) -> OpenPaneRequest {
    OpenPaneRequest {
        content: PaneContent::Terminal { session_id: id.clone() },
        placement: Placement::NewTab,
        focus: false,
        tab_title: None,
        work_item_id: None,
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Mine {
    project: ProjectId,
    kind: SessionKind,
    name: String,
    in_layout: bool,
    running: bool,
}

fn compare(app: &App, mine: &BTreeMap<SessionId, Mine>) -> Result<(), String> {
    for (id, want) in mine {
        let Some(s) = app.core.session_get(id) else {
            return Err(format!("session {id} ({:?} of {}) is gone", want.kind, want.project));
        };
        if (&s.project_id, &s.kind, &s.name) != (&want.project, &want.kind, &want.name) {
            return Err(format!(
                "session {id} came back as {:?} {:?} {:?}, was {want:?}",
                s.project_id, s.kind, s.name
            ));
        }
        let want_life = if want.running { Lifecycle::Live } else { Lifecycle::Dormant };
        if s.lifecycle != want_life {
            return Err(format!("session {id} is {:?}, expected {want_life:?}", s.lifecycle));
        }
        let shown = app.core.layout_get(&want.project).is_ok_and(|l| layout_sessions(&l).contains(id));
        if shown != want.in_layout {
            return Err(format!("session {id}: pane shown {shown}, expected {}", want.in_layout));
        }
    }
    let extra: Vec<_> =
        app.core.session_list(None).into_iter().filter(|s| !mine.contains_key(&s.id)).collect();
    if let Some(s) = extra.first() {
        return Err(format!("session {} ({:?}) is back although the user closed it", s.id, s.kind));
    }
    Ok(())
}

async fn one_day(seed: u64, log: &mut Vec<String>) -> Result<(), String> {
    let mut r = Rng::new(seed);
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    for id in ["shop", "blog"] {
        write_project(root, id);
    }
    let global = Dirs::under(root).global_config();
    let projects = [ProjectId::new("shop"), ProjectId::new("blog"), ProjectId::home()];
    let kinds = [SessionKind::Shell, SessionKind::Claude, SessionKind::Editor { adapter: "nvim".into() }];
    let mut keltad = start_keltad(root);
    let mut app = open_app(root);
    let mut mine: BTreeMap<SessionId, Mine> = BTreeMap::new();
    let steps = 8 + r.below(8);
    for step in 0..steps {
        let any: Vec<SessionId> = mine.keys().cloned().collect();
        let op = if mine.is_empty() { 0 } else { r.below(10) };
        match op {
            0..=2 => {
                let (p, k) = (r.pick(&projects).clone(), r.pick(&kinds).clone());
                let s = app.core.session_spawn(request(&p, k.clone())).await.map_err(|e| e.message)?;
                let in_layout = !r.one_in(3);
                if in_layout {
                    app.core.layout_open(&p, pane(&s.id)).await.map_err(|e| e.message)?;
                }
                log.push(format!("open a {} in {p} (pane {in_layout})", k.name()));
                let m = Mine { project: p, kind: k, name: s.name, in_layout, running: true };
                mine.insert(s.id, m);
            }
            3 => {
                let id = r.pick(&any).clone();
                log.push(format!("close {id}"));
                app.core.session_kill(&id, true).await.map_err(|e| e.message)?;
                if !eventually(|| app.lifecycle(&id).is_none()).await {
                    return Err(format!("closing {id} never ended"));
                }
                mine.remove(&id);
            }
            4 => {
                let id = r.pick(&any).clone();
                log.push(format!("rename {id}"));
                let name = format!("name {step}");
                app.core.session_rename(&id, &name).map_err(|e| e.message)?;
                mine.get_mut(&id).unwrap().name = name;
            }
            5 => {
                let id = r.pick(&any).clone();
                log.push(format!("look at {id}"));
                app.core
                    .session_attach(&id, 80, 24, Box::new(RecordingSink::new()))
                    .await
                    .map_err(|e| e.message)?;
                mine.get_mut(&id).unwrap().running = true;
            }
            _ => {
                if r.one_in(4) {
                    log.push("break the global settings file".into());
                    std::fs::write(&global, "[terminal\n").unwrap();
                } else if global.exists() {
                    std::fs::remove_file(&global).unwrap();
                }
                let (repo, away) = (root.join("repos/shop"), root.join("repos/away"));
                if r.one_in(4) {
                    log.push("the shop folder is missing (a disk not plugged in)".into());
                    std::fs::rename(&repo, &away).unwrap();
                }
                match r.below(3) {
                    0 => {
                        log.push("quit, sessions kept".into());
                        app.quit_keeping_sessions().await;
                        app = open_app(root);
                    }
                    1 => {
                        log.push("quit, sessions stopped".into());
                        app.quit_stopping_sessions(keltad).await;
                        mine.values_mut().for_each(|m| m.running = false);
                        keltad = start_keltad(root);
                        app = open_app(root);
                    }
                    _ => {
                        log.push("the app crashes".into());
                        app.crash().await;
                        app = open_app(root);
                    }
                }
                compare(&app, &mine)?;
                if away.exists() {
                    std::fs::rename(&away, &repo).unwrap();
                }
            }
        }
    }
    let end = app.core.clone();
    end.stop_sessions_on_quit();
    end.shutdown().await.map_err(|e| e.message)?;
    Ok(())
}

fn case(seed: u64) -> Result<(), String> {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let mut log = Vec::new();
    let out = rt.block_on(one_day(seed, &mut log));
    rt.shutdown_background();
    out.map_err(|e| format!("{}\n=> {e}", log.join("\n")))
}

#[test]
fn restart_keeps_every_session_the_user_left_open() {
    every_seed("restart", 40, case);
}

async fn a_claude(root: &Path) -> (App, SessionId, JoinHandle<()>) {
    write_project(root, "shop");
    let keltad = start_keltad(root);
    let app = open_app(root);
    let s = app.core.session_spawn(request(&ProjectId::new("shop"), SessionKind::Claude)).await.unwrap();
    (app, s.id, keltad)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_broken_project_file_at_start_keeps_the_sessions() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let (app, id, keltad) = a_claude(root).await;
    app.quit_keeping_sessions().await;
    let app = open_app(root);
    assert_eq!(app.lifecycle(&id), Some(Lifecycle::Live), "control: with a good file it is still running");
    app.quit_keeping_sessions().await;

    let file = project_file(root, "shop");
    let good = std::fs::read_to_string(&file).unwrap();
    std::fs::write(&file, format!("{good}oops =\n")).unwrap();
    let app = open_app(root);
    let running = app.term.stats().sessions.len();
    app.quit_keeping_sessions().await;
    std::fs::write(&file, b"\xff").unwrap();
    let app = open_app(root);
    app.quit_keeping_sessions().await;
    std::fs::write(&file, good).unwrap();
    let app = open_app(root);
    let after = app.lifecycle(&id);
    let still = eventually(|| app.term.stats().sessions.is_empty()).await;
    app.quit_stopping_sessions(keltad).await;
    assert_eq!(
        after,
        Some(Lifecycle::Live),
        "file repaired, session gone ({running} in keltad just after the start, process ended: {still})"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_daemon_dying_keeps_the_sessions() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    write_project(root, "shop");
    let keltad = start_keltad(root);
    let real = Dirs::under(root).keltad_socket();
    let front = root.join("relay.sock");
    let cut = relay(&front, &real);
    let app = open_app_at(root, &front);
    let id = app.core.session_spawn(request(&ProjectId::new("shop"), SessionKind::Claude)).await.unwrap().id;
    for s in cut.lock().unwrap().iter() {
        let _ = s.shutdown(std::net::Shutdown::Both);
    }
    DaemonTerminalHost::connect(&real).unwrap().shutdown();
    assert!(eventually(|| app.lifecycle(&id) == Some(Lifecycle::Exited)).await);
    app.quit_keeping_sessions().await;
    tokio::task::spawn_blocking(move || keltad.join()).await.unwrap().unwrap();
    let keltad = start_keltad(root);
    let app = open_app(root);
    let after = app.lifecycle(&id);
    app.quit_stopping_sessions(keltad).await;
    assert_eq!(after, Some(Lifecycle::Dormant), "the Claude session is not offered again");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_removed_project_loses_its_sessions() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let (app, id, keltad) = a_claude(root).await;
    app.quit_keeping_sessions().await;
    std::fs::remove_file(project_file(root, "shop")).unwrap();
    let app = open_app(root);
    let after = app.lifecycle(&id);
    app.quit_stopping_sessions(keltad).await;
    assert_eq!(after, None, "the project is gone, its session is still offered");
}
