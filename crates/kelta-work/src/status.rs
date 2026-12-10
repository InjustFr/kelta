//! Git status of work items (`work_status`, `work_status_all`) and the review diff (`work_diff`).

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::time::{Duration, Instant};

use kelta_proto::error::KeltaError;
use kelta_proto::ids::{ProjectId, WorkItemId};
use kelta_proto::model::{
    CloseOnExit, GitStatus, RestorePolicy, SessionInfo, SessionKind, SpawnRequest, WorkItem, WorkState,
};

use crate::fixloop::refuse_if_busy;
use crate::saga::{COLS, Env, ROWS};
use crate::template::{Mode, render, shell_quote};
use crate::{WorkService, editor, git, rebase};

/// `work_status_all` fetches a repo at most this often (no polling: it runs on focus and Now open).
const FETCH_FLOOR: Duration = Duration::from_secs(5 * 60);

impl WorkService {
    /// What `ahead`/`behind`/diffstat compare with: `<remote>/<base>`, never the branch's own
    /// upstream (B4); the local base when the remote ref is missing.
    pub(crate) async fn base_ref(env: &Env, item: &WorkItem) -> Result<Option<String>, KeltaError> {
        for r in [format!("{}/{}", env.repo.remote, item.base), item.base.clone()] {
            if git::ref_exists(&item.worktree, &r).await? {
                return Ok(Some(r));
            }
        }
        Ok(None)
    }

    /// Local git state of one item (no fetch). A deleted worktree reads as `missing`.
    pub(crate) async fn git_status(&self, env: &Env, item: &WorkItem) -> Result<GitStatus, KeltaError> {
        if !item.worktree.is_dir() {
            return Ok(GitStatus { missing: true, ..GitStatus::default() });
        }
        let report = self.dirty_report(env, item, &self.load_journal(&item.id)).await?;
        let mut st = GitStatus {
            dirty: !report.files.is_empty(),
            unpushed: report.unpushed > 0,
            ..GitStatus::default()
        };
        if let Some(base) = Self::base_ref(env, item).await? {
            (st.ahead, st.behind) = git::ahead_behind(&item.worktree, &base).await?;
            (st.files, st.insertions, st.deletions) = git::diffstat(&item.worktree, &base).await?;
        }
        let remote_ref = format!("refs/remotes/{}/{}", env.repo.remote, item.branch);
        st.diverged = rebase::diverged(&item.worktree, &remote_ref, item.rebase.as_deref()).await?.is_some();
        // An own rewrite leaves nothing new on the remote, however it was made (no Rebase onto its old self).
        st.remote_new = if st.diverged {
            0
        } else {
            rebase::remote_new(&item.worktree, &remote_ref, item.rebase.as_deref()).await?
        };
        Ok(st)
    }

    /// `work_status_all`: one `git fetch <remote>` per repo (at most every [`FETCH_FLOOR`]), then
    /// the status of every unfinished item. Items whose project or repo is gone are left out.
    pub(crate) async fn status_all_impl(&self) -> Result<BTreeMap<WorkItemId, GitStatus>, KeltaError> {
        let mut repos: HashMap<(ProjectId, String), Vec<WorkItem>> = HashMap::new();
        for w in self.store.list_items(None).await? {
            if w.state != WorkState::Finished {
                repos.entry((w.project_id.clone(), w.repo_id.clone())).or_default().push(w);
            }
        }
        let jobs = repos.into_iter().map(|((project, repo), items)| async move {
            let Ok(env) = self.env(&project, &repo) else { return Vec::new() };
            if self.fetch_due(&env.repo.path) {
                let timeout = Duration::from_secs(u64::from(env.settings.worktree.fetch_timeout_secs.max(1)));
                // The default refspec covers the bases and every PR branch in one fetch.
                if let Err(e) = git::fetch(&env.repo.path, &env.repo.remote, &[], timeout).await {
                    tracing::debug!(repo = %env.repo.path.display(), error = %e.message, "status fetch failed");
                }
                for item in items.iter().filter(|w| w.review.is_some()) {
                    if let Err(e) = self.follow_pr_head(&env, item, timeout).await {
                        tracing::debug!(work_item = %item.id, error = %e.message, "review checkout not updated");
                    }
                }
            }
            let mut out = Vec::new();
            for item in items {
                match self.git_status(&env, &item).await {
                    Ok(s) => out.push((item.id, s)),
                    Err(e) => tracing::debug!(work_item = %item.id, error = %e.message, "work status failed"),
                }
            }
            out
        });
        Ok(futures::future::join_all(jobs).await.into_iter().flatten().collect())
    }

    /// A review checkout follows the PR head (FLOW §4.7): fetch, then fast-forward only on a clean
    /// worktree. Dirty or busy items stay put; Now still shows "Updated since your review".
    async fn follow_pr_head(&self, env: &Env, item: &WorkItem, timeout: Duration) -> Result<(), KeltaError> {
        let Some(r) = &item.review else { return Ok(()) };
        let lock = self.item_lock(&item.id);
        let Ok(_guard) = lock.try_lock() else { return Ok(()) };
        // A reviewing Claude reads files without locking: moving them mid-turn skews its line comments.
        if refuse_if_busy(env, item, &self.load_journal(&item.id), "").is_err() {
            return Ok(());
        }
        if !item.worktree.is_dir() || !git::dirty_files(&item.worktree).await?.is_empty() {
            return Ok(());
        }
        let spec = env.core.code_host_for(&r.account).await?.fetch_refspec(r, &item.branch);
        let head = spec.split(':').next().unwrap_or(&spec);
        // FETCH_HEAD is per worktree, so the fetch runs in the checkout itself.
        git::fetch(&item.worktree, &env.repo.remote, &[head], timeout).await?;
        // shortcut: a force-pushed PR head does not fast-forward and stays put; Start review again to follow it.
        git::run_ok(&item.worktree, &["merge", "--ff-only", "--quiet", "FETCH_HEAD"], timeout)
            .await
            .map(|_| ())
    }

    /// Claims the fetch slot of `repo` when the floor has passed.
    fn fetch_due(&self, repo: &Path) -> bool {
        let mut fetched = self.fetched.lock();
        if fetched.get(repo).is_some_and(|t| t.elapsed() < FETCH_FLOOR) {
            return false;
        }
        fetched.insert(repo.to_path_buf(), Instant::now());
        true
    }

    /// Snapshots both working trees (uncommitted work included) for Compare: `(theirs, ours)` commits.
    pub(crate) async fn compare_snapshots(
        &self,
        item: &WorkItem,
        other: &WorkItemId,
    ) -> Result<(String, String), KeltaError> {
        let other = self.load(other).await?;
        if !other.worktree.is_dir() {
            return Err(KeltaError::not_found(format!("worktree missing at {}", other.worktree.display())));
        }
        let theirs = git::snapshot(&other.worktree, &crate::review::wi_ref(&other.id, "compare")).await?;
        let ours = git::snapshot(&item.worktree, &crate::review::wi_ref(&item.id, "compare")).await?;
        Ok((theirs, ours))
    }

    /// `work_diff`: spawns the review diff of the item in its worktree. Full: merge base to working
    /// tree, so uncommitted work shows. `delta`: `reviewed..last` (what changed since the last look).
    /// `from`: a review item's reviewed PR head to HEAD, or `git range-diff` in a shell when the PR
    /// was force-pushed. The editor with `editor.review_args` (`{range}`) when set, else the git
    /// command typed into a shell. `path`: the same diff narrowed to that file (`-- <path>`).
    /// `against`: another item's working tree to this one's, uncommitted work included (Compare, #673). The UI
    /// places the pane.
    pub(crate) async fn diff_impl(
        &self,
        id: &WorkItemId,
        delta: bool,
        from: Option<&str>,
        path: Option<&str>,
        against: Option<&WorkItemId>,
    ) -> Result<SessionInfo, KeltaError> {
        let item = self.load(id).await?;
        if !item.worktree.is_dir() {
            return Err(KeltaError::not_found(format!("worktree missing at {}", item.worktree.display())));
        }
        let env = self.env(&item.project_id, &item.repo_id)?;
        let mut ctx = self.item_ctx(&env, &item, &self.load_journal(id));
        let wt = &item.worktree;
        // (range for the editor, shell line; None = the shell only).
        let (range, line) = if let Some(other) = against {
            let (theirs, ours) = self.compare_snapshots(&item, other).await?;
            (Some(format!("{theirs}..{ours}")), format!("git diff {theirs} {ours}"))
        } else if let Some(from) = from {
            if git::rev(wt, from).await?.is_none() {
                return Err(KeltaError::not_found(format!("reviewed head {from} is not fetched here")));
            }
            let (f, q) = (from.to_owned(), shell_quote(from));
            if git::is_ancestor(wt, from, "HEAD").await? {
                (Some(format!("{f}..HEAD")), format!("git diff {q} HEAD"))
            } else {
                (None, format!("git range-diff {q}...HEAD"))
            }
        } else if delta {
            let last = crate::review::wi_ref(&item.id, "last");
            let to = match git::rev(wt, &last).await? {
                Some(s) => s,
                None => git::snapshot(wt, &last).await?,
            };
            let from = self.reviewed_base(&env, &item).await?;
            if git::run(wt, &["diff", "--quiet", &from, &to], git::LOCAL_TIMEOUT).await?.ok() {
                return Err(KeltaError::invalid("Nothing new since your last review"));
            }
            (Some(format!("{from}..{to}")), format!("git diff {from} {to}"))
        } else {
            let base = Self::base_ref(&env, &item).await?.unwrap_or_else(|| item.base.clone());
            (None, format!("git diff $(git merge-base {} HEAD)", shell_quote(&base)))
        };
        // shortcut: the path lands in an editor command line, so a file name outside this set (a space,
        // `|`, non-ASCII) opens the whole diff; quote it per editor if that ever bites.
        let path = path.filter(|p| p.chars().all(|c| c.is_ascii_alphanumeric() || "._-/+@".contains(c)));
        let (range, line) = match path {
            Some(p) => (range.map(|r| format!("{r} -- {p}")), format!("{line} -- {}", shell_quote(p))),
            None => (range, line),
        };
        if let Some(r) = &range {
            ctx.set("range", r.clone());
        }
        let review = &env.settings.editor.review_args;
        let preset = editor::preset(&env.settings.editor, None)
            .filter(|p| !p.external && !review.is_empty() && (range.is_some() || from.is_none()));
        let (kind, program, args) = match preset {
            Some(p) => (
                SessionKind::Editor { adapter: p.id.clone() },
                Some(p.command.clone()),
                review.iter().map(|a| render(a, &ctx, Mode::Lenient)).collect::<Result<Vec<_>, _>>()?,
            ),
            None => (SessionKind::Shell, None, Vec::new()),
        };
        let shell = program.is_none();
        let info = env
            .core
            .session_spawn(SpawnRequest {
                id: None,
                project_id: item.project_id.clone(),
                kind,
                name: Some("diff".into()),
                program,
                args,
                cwd: Some(item.worktree.clone()),
                env: BTreeMap::new(),
                cols: COLS,
                rows: ROWS,
                work_item_id: Some(item.id.clone()),
                restore: RestorePolicy::None,
                // Quitting the editor closes the pane and gives the work tab back.
                close_on_exit: if shell { CloseOnExit::Never } else { CloseOnExit::Always },
                template_id: None,
            })
            .await?;
        if shell {
            env.core.session_write(&info.id, format!("{line}\r").as_bytes()).await?;
        }
        Ok(info)
    }
}
