use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use crate::rng::{Rng, every_seed};
use crate::work_fixture::{Fx, git, project};
use kelta_proto::api::WorkStore;
use kelta_proto::error::ErrorCode;
use kelta_proto::model::{FinishOpts, SessionKind, WorkItem, WorkSource, WorkState};
use kelta_proto::samples;
use kelta_work::WorkService;

fn try_git(dir: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git").args(args).current_dir(dir).output().unwrap();
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

async fn started(fx: &Fx) -> (Arc<WorkService>, WorkItem) {
    let w = fx.service();
    let plan = w.plan(&project(), WorkSource::Ticket { ticket: samples::ticket_ref() }).await.unwrap();
    let item = w.start(plan).await.unwrap();
    assert_eq!(item.state, WorkState::Active, "{:?}", item.steps);
    (w, item)
}

fn tips(repo: &Path, wt: &Path, branch: &str) -> BTreeSet<String> {
    let of = |dir: &Path, r: &str| try_git(dir, &["rev-parse", "--verify", "-q", &format!("{r}^{{commit}}")]);
    let locals = git(repo, &["for-each-ref", "--format=%(objectname)", "refs/heads"]);
    let mut out: BTreeSet<String> = locals.lines().map(str::to_owned).collect();
    out.extend(of(repo, &format!("refs/heads/{branch}")));
    out.extend(of(wt, "HEAD"));
    out
}

fn still_has(repo: &Path, wt: &Path, tip: &str) -> bool {
    if wt.exists() && try_git(wt, &["merge-base", "--is-ancestor", tip, "HEAD"]).is_some() {
        return true;
    }
    on_a_ref(repo, tip, &["refs/heads", "refs/remotes"])
}

fn on_a_ref(repo: &Path, tip: &str, refs: &[&str]) -> bool {
    if !git(repo, &[&["for-each-ref", "--contains", tip], refs].concat()).is_empty() {
        return true;
    }
    let Some(from) = try_git(repo, &["merge-base", tip, "origin/main"]) else { return false };
    let changed = git(repo, &["diff", "--name-only", "--no-renames", &from, tip]);
    let file = |c: &str, p: &str| try_git(repo, &["rev-parse", "--verify", "-q", &format!("{c}:{p}")]);
    git(repo, &["rev-list", &format!("{from}..origin/main")])
        .lines()
        .any(|c| changed.lines().all(|p| file(c, p) == file(tip, p)))
}

fn files(wt: &Path) -> BTreeSet<(String, Vec<u8>)> {
    let mut out = BTreeSet::new();
    let mut todo = vec![wt.to_path_buf()];
    while let Some(d) = todo.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() {
                todo.push(p);
            } else if p.file_name().is_some_and(|n| n != ".git") {
                let rel = p.strip_prefix(wt).unwrap().to_string_lossy().into_owned();
                out.insert((rel, std::fs::read(&p).unwrap_or_default()));
            }
        }
    }
    out
}

fn squash_merge(wt: &Path) -> bool {
    let Some(tree) = try_git(wt, &["merge-tree", "--write-tree", "origin/main", "HEAD"]) else {
        return false;
    };
    let c = git(wt, &["commit-tree", tree.lines().next().unwrap(), "-p", "origin/main", "-m", "squash"]);
    git(wt, &["push", "-q", "origin", &format!("{c}:refs/heads/main")]);
    true
}

fn base_moves(fx: &Fx, n: usize) {
    let dir = fx.tmp.path().join("colleague");
    if !dir.exists() {
        git(fx.tmp.path(), &["clone", "-q", fx.remote.to_str().unwrap(), dir.to_str().unwrap()]);
    }
    git(&dir, &["pull", "-q", "--ff-only"]);
    std::fs::write(dir.join(format!("theirs{n}.txt")), format!("{n}\n")).unwrap();
    git(&dir, &["add", "-A"]);
    git(&dir, &["commit", "-q", "-m", "theirs"]);
    git(&dir, &["push", "-q", "origin", "HEAD:main"]);
}

const SIDE_FROM_MAIN: usize = 100;
const EDIT_COPY: usize = 101;

async fn one_case(seed: u64, log: &mut Vec<String>) -> Result<(), String> {
    let mut r = Rng::new(seed);
    let fx = Fx::new();
    std::fs::write(fx.repo.join(".git/info/exclude"), "secret.cfg\n").unwrap();
    std::fs::write(fx.repo.join("secret.cfg"), "x=1\n").unwrap();
    std::fs::write(fx.repo.join("local.cfg"), "y=1\n").unwrap();
    std::fs::write(fx.repo.join(".worktreeinclude"), "secret.cfg\nlocal.cfg\n").unwrap();
    let (w, item) = started(&fx).await;
    let (wt, branch) = (item.worktree.clone(), item.branch.clone());
    let write = |name: &str, text: &str| std::fs::write(wt.join(name), text).unwrap();
    let mut unsaved: Vec<String> = Vec::new();
    let ops: Vec<usize> = match r.below(8) {
        0 => vec![0, SIDE_FROM_MAIN],
        1 => vec![0, 5, EDIT_COPY],
        2 => vec![0, 7, 0],
        3 => vec![0, 5, 10, 0],
        _ => (0..2 + r.below(6)).map(|_| r.below(16)).collect(),
    };
    for (n, op) in ops.into_iter().enumerate() {
        let text = format!("work {seed} {n}\n");
        match op {
            0..=2 => {
                write(&format!("new{n}.txt"), &text);
                git(&wt, &["add", &format!("new{n}.txt")]);
                git(&wt, &["commit", "-q", "-m", "new"]);
                log.push("commit a new file".into());
            }
            3 => {
                let mut t = std::fs::read_to_string(wt.join("README.md")).unwrap_or_default();
                t.push_str(&text);
                write("README.md", &t);
                git(&wt, &["add", "README.md"]);
                git(&wt, &["commit", "-q", "-m", "edit"]);
                unsaved.retain(|u| u != "README.md");
                log.push("commit an edit".into());
            }
            4 => {
                if try_git(&wt, &["rm", "-q", "feature.txt"]).is_some()
                    || try_git(&wt, &["rm", "-q", "-f", "new0.txt"]).is_some()
                {
                    git(&wt, &["commit", "-q", "-m", "delete"]);
                    log.push("commit a deletion".into());
                }
            }
            5 | 6 => {
                if try_git(&wt, &["push", "-q", "-f", "origin", &format!("HEAD:refs/heads/{branch}")])
                    .is_some()
                {
                    log.push("push".into());
                }
            }
            7 => {
                if squash_merge(&wt) {
                    log.push("squash merge on the remote".into());
                }
            }
            8 => {
                base_moves(&fx, n);
                git(&wt, &["fetch", "-q", "origin"]);
                log.push("someone pushes to main".into());
            }
            9 => {
                if try_git(&wt, &["push", "-q", "origin", "--delete", &branch]).is_some() {
                    log.push("the remote branch is deleted".into());
                }
                git(&wt, &["fetch", "-q", "-p", "origin"]);
            }
            10 => {
                git(&wt, &["checkout", "-q", "--detach"]);
                log.push("detach HEAD".into());
            }
            11 | SIDE_FROM_MAIN => {
                let from = if op == 11 { "HEAD" } else { "origin/main" };
                if try_git(&wt, &["checkout", "-q", "-b", &format!("side{n}"), from]).is_some() {
                    log.push(format!("switch to a new branch from {from}"));
                }
            }
            12 => {
                if try_git(&wt, &["checkout", "-q", &branch]).is_some() {
                    log.push("switch back".into());
                }
            }
            13 | EDIT_COPY => {
                let any = *r.pick(&["draft.txt", "README.md", "secret.cfg", "local.cfg"]);
                let name = if op == 13 { any } else { "secret.cfg" };
                write(name, &text);
                unsaved.push(name.into());
                log.push(format!("edit {name}, not committed"));
            }
            14 => {
                write("staged.txt", &text);
                git(&wt, &["add", "staged.txt"]);
                std::fs::remove_file(wt.join("staged.txt")).unwrap();
                unsaved.push("staged.txt".into());
                log.push("stage a file, then delete it from the folder".into());
            }
            _ => {
                if try_git(&wt, &["commit", "-q", "--amend", "-m", "amended"]).is_some() {
                    unsaved.retain(|u| u != "staged.txt");
                    log.push("amend".into());
                }
            }
        }
    }
    unsaved.retain(|u| {
        u != "staged.txt"
            || try_git(&wt, &["diff", "--cached", "--name-only"]).is_some_and(|s| s.contains("staged.txt"))
    });
    let mut it = fx.store.get_item(&item.id).await.unwrap().unwrap();
    if r.one_in(2) {
        it.state = WorkState::Merged { detail: None };
        it.pr_url = Some("https://github.com/acme/shop/pull/1".into());
        fx.store.put_item(&it).await.unwrap();
        log.push("the PR is marked merged".into());
    }
    let opts = FinishOpts {
        remove_worktree: !r.one_in(6),
        delete_branch: !r.one_in(4),
        force: false,
        transition_to: None,
    };
    log.push(format!(
        "Finish (remove worktree {}, delete branch {})",
        opts.remove_worktree, opts.delete_branch
    ));
    let (tips, before) = (tips(&fx.repo, &wt, &branch), files(&wt));
    let checked_out = git(&wt, &["rev-parse", "HEAD"]);
    let refs_before = git(&fx.repo, &["for-each-ref", "refs/heads"]);
    let out = w.finish(&item.id, opts.clone()).await;
    match &out {
        Ok(_) => log.push("=> finished".into()),
        Err(e) => log.push(format!("=> refused: {}", e.message)),
    }
    if let Err(e) = &out {
        if e.code != ErrorCode::Dirty {
            return Err(format!("unexpected error {e:?}"));
        }
        if files(&wt) != before || git(&fx.repo, &["for-each-ref", "refs/heads"]) != refs_before {
            return Err("Finish refused, yet a file or a branch changed".into());
        }
        if fx.core.calls().iter().any(|c| c.method == "session_kill") {
            return Err("Finish refused, yet a session was closed".into());
        }
    }
    if out.is_ok() && !wt.exists() {
        if let Some(u) = unsaved.first() {
            return Err(format!("the worktree is gone with the uncommitted change to {u}"));
        }
        if !on_a_ref(&fx.repo, &checked_out, &["refs/remotes", "refs/heads/main"]) {
            return Err(format!("the worktree is gone, its commit {checked_out} was never pushed"));
        }
        if !opts.remove_worktree {
            return Err("the worktree is gone, the user kept it".into());
        }
    }
    for t in &tips {
        if !still_has(&fx.repo, &wt, t) {
            return Err(format!(
                "commit {t} is on no branch any more: {}",
                git(&fx.repo, &["log", "-1", "--format=%s", t])
            ));
        }
    }
    if out.is_ok()
        && !opts.delete_branch
        && try_git(&fx.repo, &["rev-parse", "--verify", "-q", &branch]).is_none()
    {
        return Err("the branch is gone, the user kept it".into());
    }
    Ok(())
}

fn case(seed: u64) -> Result<(), String> {
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    let mut log = Vec::new();
    let out = rt.block_on(one_case(seed, &mut log));
    if std::env::var_os("VERIFY_TRACE").is_some() {
        println!("seed {seed}: {}", log.join("; "));
    }
    out.map_err(|e| format!("{}\n=> {e}", log.join("\n")))
}

#[test]
fn finish_never_loses_work() {
    every_seed("finish", 80, case);
}

#[tokio::test]
async fn finding_finish_warns_about_the_users_ignored_files() {
    let fx = Fx::new();
    std::fs::write(fx.repo.join(".git/info/exclude"), "notes.local\n").unwrap();
    let (w, item) = started(&fx).await;
    let mine = item.worktree.join("notes.local");
    std::fs::write(&mine, "an hour of work\n").unwrap();
    let opts = FinishOpts { remove_worktree: true, delete_branch: true, force: false, transition_to: None };
    let out = w.finish(&item.id, opts).await;
    assert!(mine.exists() || out.is_err(), "finished without a word, notes.local deleted");
    assert!(fx.spawned_of(|k| *k == SessionKind::Claude).len() == 1);
}
