//! SQLite state store (ARCHITECTURE §10): one connection on one dedicated thread, fed by a channel
//! of closures (WAL, migrations at open). Implements `WorkStore`, `GrantStore` and `TrustStore`.
//!
//! Async callers use [`Store::call`]; startup reads (before window creation) use
//! [`Store::call_blocking`]; persistence of in-memory state uses fire-and-forget [`Store::exec`]
//! (ordered by the single queue).

pub mod migrations;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc;

use async_trait::async_trait;
use kelta_proto::api::{GrantStore, PluginGrant, TrustStore, WorkStore};
use kelta_proto::codehost::ReviewRef;
use kelta_proto::error::KeltaError;
use kelta_proto::ids::{PluginId, ProjectId, SessionId, TabId, WorkItemId};
use kelta_proto::model::{
    NextUp, NextUpItem, ReviewNote, StepStatus, WORK_STEPS, WorkEvent, WorkItem, WorkKind, WorkState,
    WorkStatus, WorkStepStatus,
};
use kelta_proto::settings::Source;
use kelta_proto::store::{
    LayoutRow, ProjectOpenRow, ProviderCacheRow, SeenReviewRow, SessionRow, TRIGGER_LOG_CAP, TriggerLogRow,
};
use kelta_proto::tracker::TicketRef;
use rusqlite::{Connection, OptionalExtension, params};

type Job = Box<dyn FnOnce(&mut Connection) + Send>;

/// Map a sqlite error into the crate-boundary error.
pub fn db_err(e: rusqlite::Error) -> KeltaError {
    KeltaError::internal(format!("sqlite: {e}"))
}

pub struct Store {
    tx: mpsc::Sender<Job>,
    path: Option<PathBuf>,
}

impl Store {
    /// Open (or create) `<data>/kelta.db`.
    pub fn open(path: &Path) -> Result<Arc<Self>, KeltaError> {
        Self::open_with_sources(path, Vec::new())
    }

    /// `open`, with the config's ticket sources for the migrations that need them (v17).
    pub fn open_with_sources(path: &Path, sources: Vec<Source>) -> Result<Arc<Self>, KeltaError> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let p = path.to_path_buf();
        Self::start(Some(p.clone()), sources, move || Connection::open(&p))
    }

    /// In-memory database (tests, or fallback when the data dir is unusable).
    pub fn open_in_memory() -> Result<Arc<Self>, KeltaError> {
        Self::start(None, Vec::new(), Connection::open_in_memory)
    }

    fn start<F>(path: Option<PathBuf>, sources: Vec<Source>, open: F) -> Result<Arc<Self>, KeltaError>
    where
        F: FnOnce() -> rusqlite::Result<Connection> + Send + 'static,
    {
        let (tx, rx) = mpsc::channel::<Job>();
        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), KeltaError>>();
        // allowlisted: the single sqlite thread (ARCHITECTURE §2), lives as long as the Store.
        let spawned =
            std::thread::Builder::new().name("kelta-sqlite".into()).stack_size(512 * 1024).spawn(move || {
                let opened = open().and_then(|mut c| {
                    configure(&c)?;
                    migrations::migrate(&mut c, &sources)?;
                    if let Err(e) = q::prune(&c) {
                        tracing::warn!(error = %e, "cannot prune the provider cache, finished work items and seen reviews");
                    }
                    Ok(c)
                });
                let mut conn = match opened {
                    Ok(c) => {
                        let _ = ready_tx.send(Ok(()));
                        c
                    }
                    Err(e) => {
                        let _ = ready_tx.send(Err(db_err(e)));
                        return;
                    }
                };
                while let Ok(job) = rx.recv() {
                    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| job(&mut conn)));
                    if r.is_err() {
                        tracing::error!("store job panicked");
                    }
                }
            });
        spawned.map_err(|e| KeltaError::internal(format!("cannot start sqlite thread: {e}")))?;
        ready_rx.recv().map_err(|_| KeltaError::internal("sqlite thread exited during open"))??;
        Ok(Arc::new(Self { tx, path }))
    }

    pub fn path(&self) -> Option<&Path> {
        self.path.as_deref()
    }

    fn send(&self, job: Job) -> Result<(), KeltaError> {
        self.tx.send(job).map_err(|_| KeltaError::internal("store closed"))
    }

    /// Run `f` on the sqlite thread and await its result.
    pub async fn call<R, F>(&self, f: F) -> Result<R, KeltaError>
    where
        F: FnOnce(&mut Connection) -> Result<R, KeltaError> + Send + 'static,
        R: Send + 'static,
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        self.send(Box::new(move |c| {
            let _ = tx.send(f(c));
        }))?;
        rx.await.map_err(|_| KeltaError::internal("store job dropped"))?
    }

    /// Run `f` on the sqlite thread and block the caller until it returns (sync contexts only).
    pub fn call_blocking<R, F>(&self, f: F) -> Result<R, KeltaError>
    where
        F: FnOnce(&mut Connection) -> Result<R, KeltaError> + Send + 'static,
        R: Send + 'static,
    {
        let (tx, rx) = mpsc::channel();
        self.send(Box::new(move |c| {
            let _ = tx.send(f(c));
        }))?;
        rx.recv().map_err(|_| KeltaError::internal("store job dropped"))?
    }

    /// Fire-and-forget write; failures are logged.
    pub fn exec<F>(&self, what: &'static str, f: F)
    where
        F: FnOnce(&mut Connection) -> Result<(), KeltaError> + Send + 'static,
    {
        let r = self.send(Box::new(move |c| {
            if let Err(e) = f(c) {
                tracing::warn!(error = %e, what, "store write failed");
            }
        }));
        if let Err(e) = r {
            tracing::warn!(error = %e, what, "store write dropped");
        }
    }

    /// Wait until every queued job ran (quit flow).
    pub async fn flush(&self) -> Result<(), KeltaError> {
        self.call(|_| Ok(())).await
    }
}

fn configure(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 2000;",
    )
}

// =============================================================================================
// Typed helpers (sync, run on the sqlite thread)
// =============================================================================================

pub mod q {
    use super::*;

    type R<T> = Result<T, KeltaError>;

    /// Names of the user tables present.
    pub fn tables(c: &Connection) -> R<Vec<String>> {
        let mut st = c
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .map_err(db_err)?;
        let rows = st.query_map([], |r| r.get::<_, String>(0)).map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    // ---- projects_open -------------------------------------------------------------------------

    pub fn projects_open(c: &Connection) -> R<Vec<ProjectOpenRow>> {
        let mut st =
            c.prepare("SELECT project_id, ord, active FROM projects_open ORDER BY ord").map_err(db_err)?;
        let rows = st
            .query_map([], |r| {
                Ok(ProjectOpenRow {
                    project_id: ProjectId::new(r.get::<_, String>(0)?),
                    ord: r.get(1)?,
                    active: r.get::<_, i64>(2)? != 0,
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    pub fn projects_open_replace(c: &mut Connection, rows: &[ProjectOpenRow]) -> R<()> {
        let tx = c.transaction().map_err(db_err)?;
        tx.execute("DELETE FROM projects_open", []).map_err(db_err)?;
        for r in rows {
            tx.execute(
                "INSERT INTO projects_open (project_id, ord, active) VALUES (?1, ?2, ?3)",
                params![r.project_id.as_str(), r.ord, r.active as i64],
            )
            .map_err(db_err)?;
        }
        tx.commit().map_err(db_err)
    }

    // ---- layouts -------------------------------------------------------------------------------

    pub fn layouts(c: &Connection) -> R<Vec<LayoutRow>> {
        let mut st = c.prepare("SELECT project_id, json, rev, updated_at FROM layouts").map_err(db_err)?;
        let rows = st
            .query_map([], |r| {
                Ok(LayoutRow {
                    project_id: ProjectId::new(r.get::<_, String>(0)?),
                    json: r.get(1)?,
                    rev: r.get::<_, i64>(2)? as u64,
                    updated_at: r.get(3)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    pub fn layout_put(c: &Connection, row: &LayoutRow) -> R<()> {
        c.execute(
            "INSERT INTO layouts (project_id, json, rev, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(project_id) DO UPDATE SET json = excluded.json, rev = excluded.rev,
             updated_at = excluded.updated_at",
            params![row.project_id.as_str(), row.json, row.rev as i64, row.updated_at],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    pub fn layout_delete(c: &Connection, project: &ProjectId) -> R<()> {
        c.execute("DELETE FROM layouts WHERE project_id = ?1", [project.as_str()]).map(|_| ()).map_err(db_err)
    }

    // ---- sessions ------------------------------------------------------------------------------

    pub fn sessions(c: &Connection) -> R<Vec<SessionRow>> {
        let mut st = c
            .prepare(
                "SELECT id, project_id, kind_json, spec_json, name, work_item_id, restore_json, cwd,
                 lifecycle, text_tail, updated_at, tasks_json, status_at_ms FROM sessions ORDER BY id",
            )
            .map_err(db_err)?;
        let rows = st
            .query_map([], |r| {
                Ok(SessionRow {
                    id: SessionId::new(r.get::<_, String>(0)?),
                    project_id: ProjectId::new(r.get::<_, String>(1)?),
                    kind_json: r.get(2)?,
                    spec_json: r.get(3)?,
                    name: r.get(4)?,
                    work_item_id: r.get::<_, Option<String>>(5)?.map(WorkItemId::new),
                    restore_json: r.get(6)?,
                    cwd: PathBuf::from(r.get::<_, String>(7)?),
                    lifecycle: r.get(8)?,
                    text_tail: r.get(9)?,
                    updated_at: r.get(10)?,
                    tasks_json: r.get(11)?,
                    status_at_ms: r.get::<_, Option<i64>>(12)?.and_then(|v| u64::try_from(v).ok()),
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    pub fn session_put(c: &Connection, s: &SessionRow) -> R<()> {
        c.execute(
            "INSERT INTO sessions (id, project_id, kind_json, spec_json, name, work_item_id, restore_json,
             cwd, lifecycle, text_tail, updated_at, tasks_json, status_at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, kind_json = excluded.kind_json,
             spec_json = excluded.spec_json, name = excluded.name, work_item_id = excluded.work_item_id,
             restore_json = excluded.restore_json, cwd = excluded.cwd, lifecycle = excluded.lifecycle,
             text_tail = COALESCE(excluded.text_tail, sessions.text_tail), updated_at = excluded.updated_at,
             tasks_json = excluded.tasks_json, status_at_ms = excluded.status_at_ms",
            params![
                s.id.as_str(),
                s.project_id.as_str(),
                s.kind_json,
                s.spec_json,
                s.name,
                s.work_item_id.as_ref().map(|w| w.as_str().to_owned()),
                s.restore_json,
                s.cwd.to_string_lossy(),
                s.lifecycle,
                s.text_tail,
                s.updated_at,
                s.tasks_json,
                s.status_at_ms.and_then(|v| i64::try_from(v).ok()),
            ],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    pub fn session_delete(c: &Connection, id: &SessionId) -> R<()> {
        c.execute("DELETE FROM sessions WHERE id = ?1", [id.as_str()]).map(|_| ()).map_err(db_err)
    }

    pub fn session_set_cwd(c: &Connection, id: &SessionId, cwd: &Path) -> R<()> {
        c.execute(
            "UPDATE sessions SET cwd = ?2, updated_at = ?3 WHERE id = ?1",
            params![id.as_str(), cwd.to_string_lossy(), kelta_proto::now_rfc3339()],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    // ---- seen_reviews --------------------------------------------------------------------------

    pub fn seen_reviews(c: &Connection, account: &str) -> R<Vec<SeenReviewRow>> {
        let mut st = c
            .prepare(
                "SELECT account, repo, number, head_sha, first_seen FROM seen_reviews WHERE account = ?1",
            )
            .map_err(db_err)?;
        let rows = st
            .query_map([account], |r| {
                Ok(SeenReviewRow {
                    account: r.get(0)?,
                    repo: r.get(1)?,
                    number: r.get::<_, i64>(2)? as u64,
                    head_sha: r.get(3)?,
                    first_seen: r.get(4)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    pub fn seen_review_put(c: &Connection, row: &SeenReviewRow) -> R<()> {
        c.execute(
            "INSERT INTO seen_reviews (account, repo, number, head_sha, first_seen) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(account, repo, number) DO UPDATE SET head_sha = excluded.head_sha",
            params![row.account, row.repo, row.number as i64, row.head_sha, row.first_seen],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    /// Louis reviewed `r` at `sha` in Kelta (approve): read back as `reviewed_head` when the host
    /// does not report one.
    pub fn seen_review_stamp(c: &Connection, r: &ReviewRef, sha: &str) -> R<()> {
        c.execute(
            "INSERT INTO seen_reviews (account, repo, number, head_sha, first_seen, reviewed_sha)
             VALUES (?1, ?2, ?3, ?4, ?5, ?4)
             ON CONFLICT(account, repo, number) DO UPDATE SET reviewed_sha = excluded.reviewed_sha",
            params![r.account.as_str(), r.repo, r.number as i64, sha, kelta_proto::now_rfc3339()],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    /// `(account, repo, number) → reviewed_sha` of every stamped PR.
    pub fn reviewed_shas(c: &Connection) -> R<std::collections::HashMap<(String, String, u64), String>> {
        let mut st = c
            .prepare(
                "SELECT account, repo, number, reviewed_sha FROM seen_reviews WHERE reviewed_sha IS NOT NULL",
            )
            .map_err(db_err)?;
        let rows = st
            .query_map([], |r| Ok(((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? as u64), r.get(3)?)))
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<std::collections::HashMap<_, _>>>().map_err(db_err)
    }

    // ---- nudges --------------------------------------------------------------------------------

    /// `(repo, number) → at` of my last nudge per PR.
    pub fn nudges(c: &Connection) -> R<std::collections::HashMap<(String, u64), String>> {
        let mut st = c.prepare("SELECT repo, number, at FROM nudges").map_err(db_err)?;
        let rows =
            st.query_map([], |r| Ok(((r.get(0)?, r.get::<_, i64>(1)? as u64), r.get(2)?))).map_err(db_err)?;
        rows.collect::<rusqlite::Result<std::collections::HashMap<_, _>>>().map_err(db_err)
    }

    pub fn nudge_put(c: &Connection, r: &ReviewRef, at: &str) -> R<()> {
        c.execute(
            "INSERT INTO nudges (repo, number, at) VALUES (?1, ?2, ?3)
             ON CONFLICT(repo, number) DO UPDATE SET at = excluded.at",
            params![r.repo, r.number as i64, at],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    // ---- next_up, seen_tickets (#145) ---------------------------------------------------------

    fn ticket_key(t: &TicketRef) -> String {
        format!("{}:{}", t.account.as_str(), t.key)
    }

    /// The list and snoozes, lowest rank first (snoozed-only rows last).
    pub fn next_up(c: &Connection) -> R<NextUp> {
        let mut st = c
            .prepare(
                "SELECT project, ticket_json, rank, snoozed_until FROM next_up
                 ORDER BY rank IS NULL, rank, ticket_key",
            )
            .map_err(db_err)?;
        let rows = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get(2)?, r.get(3)?)))
            .map_err(db_err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(db_err)?;
        let items = rows
            .into_iter()
            .map(|(project, json, rank, snoozed_until)| {
                Ok(NextUpItem {
                    project_id: ProjectId::from(project),
                    ticket: serde_json::from_str(&json)
                        .map_err(|e| KeltaError::internal(format!("next_up: {e}")))?,
                    rank,
                    snoozed_until,
                })
            })
            .collect::<R<Vec<_>>>()?;
        let mut st = c.prepare("SELECT ticket_key FROM seen_tickets ORDER BY ticket_key").map_err(db_err)?;
        let seen = st
            .query_map([], |r| r.get(0))
            .map_err(db_err)?
            .collect::<rusqlite::Result<Vec<String>>>()
            .map_err(db_err)?;
        Ok(NextUp { items, seen })
    }

    pub fn next_up_put(c: &Connection, it: &NextUpItem) -> R<()> {
        let json =
            serde_json::to_string(&it.ticket).map_err(|e| KeltaError::internal(format!("next_up: {e}")))?;
        c.execute(
            "INSERT INTO next_up (ticket_key, project, ticket_json, rank, snoozed_until) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(ticket_key) DO UPDATE SET project = excluded.project, ticket_json = excluded.ticket_json,
             rank = excluded.rank, snoozed_until = excluded.snoozed_until",
            params![ticket_key(&it.ticket), it.project_id.as_str(), json, it.rank, it.snoozed_until],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    pub fn next_up_remove(c: &Connection, t: &TicketRef) -> R<()> {
        c.execute("DELETE FROM next_up WHERE ticket_key = ?1", [ticket_key(t)]).map(|_| ()).map_err(db_err)
    }

    pub fn ticket_seen(c: &mut Connection, ts: &[TicketRef]) -> R<()> {
        let tx = c.transaction().map_err(db_err)?;
        let at = kelta_proto::now_rfc3339();
        for t in ts {
            tx.execute(
                "INSERT OR IGNORE INTO seen_tickets (ticket_key, at) VALUES (?1, ?2)",
                params![ticket_key(t), at],
            )
            .map_err(db_err)?;
        }
        tx.commit().map_err(db_err)
    }

    // ---- provider_cache ------------------------------------------------------------------------

    /// Startup cleanup of rows nothing reads any more: cache entries not refreshed for 30 days (gone
    /// views and tickets), Finished work items last written 30 days ago (with their steps and notes)
    /// and unstamped seen reviews first seen 90 days ago (a `reviewed_sha` stamp is kept). A pruned PR still open is re-seen
    /// silently: the first poll of a process never notifies.
    pub fn prune(c: &Connection) -> R<()> {
        c.execute_batch(
            "DELETE FROM provider_cache WHERE julianday(fetched_at) < julianday('now', '-30 days');
             DELETE FROM seen_reviews WHERE reviewed_sha IS NULL AND julianday(first_seen) < julianday('now', '-90 days');",
        )
        .map_err(db_err)?;
        // shortcut: fixed 30-day retention of Finished items (their last write); make it a setting if asked.
        let old = "SELECT id FROM work_items WHERE julianday(updated_at) < julianday('now', '-30 days') AND
            (CASE WHEN json_valid(state_json) THEN json_extract(state_json, '$.kind') END) = 'finished'";
        c.execute_batch(&format!(
            "DELETE FROM work_steps WHERE work_item_id IN ({old});
             DELETE FROM work_events WHERE work_item_id IN ({old});
             DELETE FROM notes WHERE work_item IN ({old});
             DELETE FROM work_items WHERE id IN ({old});"
        ))
        .map_err(db_err)
    }

    pub fn cache_get(c: &Connection, key: &str) -> R<Option<ProviderCacheRow>> {
        c.query_row(
            "SELECT key, etag, body_json, fetched_at FROM provider_cache WHERE key = ?1",
            [key],
            |r| {
                Ok(ProviderCacheRow {
                    key: r.get(0)?,
                    etag: r.get(1)?,
                    body_json: r.get(2)?,
                    fetched_at: r.get(3)?,
                })
            },
        )
        .optional()
        .map_err(db_err)
    }

    pub fn cache_put(c: &Connection, row: &ProviderCacheRow) -> R<()> {
        c.execute(
            "INSERT INTO provider_cache (key, etag, body_json, fetched_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(key) DO UPDATE SET etag = excluded.etag, body_json = excluded.body_json,
             fetched_at = excluded.fetched_at",
            params![row.key, row.etag, row.body_json, row.fetched_at],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    // ---- ui_state ------------------------------------------------------------------------------

    pub fn ui_state_get(c: &Connection, key: &str) -> R<Option<String>> {
        c.query_row("SELECT value FROM ui_state WHERE key = ?1", [key], |r| r.get(0))
            .optional()
            .map_err(db_err)
    }

    pub fn ui_state_set(c: &Connection, key: &str, value: &str) -> R<()> {
        c.execute(
            "INSERT INTO ui_state (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    // ---- work_events (#666) ----------------------------------------------------------------------

    const SINCE_KEY: &str = "since_you_looked";

    fn event_kind(s: &WorkStatus) -> &'static str {
        match s {
            WorkStatus::ReviewReady { ci: None, .. } => "pr_opened",
            WorkStatus::ReviewReady { .. } => "ci",
            WorkStatus::Merged { .. } => "merged",
            WorkStatus::Released { .. } => "released",
            WorkStatus::Failed { .. } => "failed",
            WorkStatus::FinishedNoChanges => "finished",
            WorkStatus::Stopped => "stopped",
            _ => "live",
        }
    }

    /// Records an outcome. Everything but CI and failures is recorded once per item and value: their
    /// callers only fire on a change, and the same CI result can come back after a different one.
    pub fn work_event_add(c: &Connection, id: &WorkItemId, project: &ProjectId, s: &WorkStatus) -> R<()> {
        let kind = event_kind(s);
        let json = serde_json::to_string(s)?;
        let once = if matches!(kind, "ci" | "failed") {
            ""
        } else {
            " WHERE NOT EXISTS (SELECT 1 FROM work_events WHERE work_item_id = ?1 AND kind = ?3 AND status_json = ?4)"
        };
        c.execute(
            &format!(
                "INSERT INTO work_events (work_item_id, project_id, kind, status_json, at)
                 SELECT ?1, ?2, ?3, ?4, ?5{once}"
            ),
            params![id.as_str(), project.as_str(), kind, json, kelta_proto::now_rfc3339()],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    /// `work_event_add` for every unfinished item on the PR `url`.
    pub fn work_event_for_pr(c: &Connection, url: &str, s: &WorkStatus) -> R<()> {
        let rows: Vec<(String, String)> = c
            .prepare(
                "SELECT id, project_id FROM work_items WHERE pr_url = ?1 AND
                 (CASE WHEN json_valid(state_json) THEN json_extract(state_json, '$.kind') END) IS NOT 'finished'",
            )
            .map_err(db_err)?
            .query_map([url], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(db_err)?
            .collect::<rusqlite::Result<_>>()
            .map_err(db_err)?;
        for (id, project) in rows {
            work_event_add(c, &WorkItemId::new(id), &ProjectId::new(project), s)?;
        }
        Ok(())
    }

    /// The outcomes after `after`, oldest first.
    pub fn work_events_after(c: &Connection, after: i64, limit: u32) -> R<Vec<WorkEvent>> {
        let mut st = c
            .prepare(
                "SELECT e.seq, e.work_item_id, e.project_id, COALESCE(w.title, json_extract(w.ticket_json, '$.key')),
                        e.at, e.status_json
                 FROM work_events e LEFT JOIN work_items w ON w.id = e.work_item_id
                 WHERE e.seq > ?1 ORDER BY e.seq LIMIT ?2",
            )
            .map_err(db_err)?;
        let rows = st
            .query_map(params![after, limit], |r| {
                Ok((
                    r.get(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get::<_, String>(5)?,
                ))
            })
            .map_err(db_err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(db_err)?;
        Ok(rows
            .into_iter()
            .filter_map(|(seq, id, project, title, at, json)| {
                let status: WorkStatus = serde_json::from_str(&json).ok()?;
                let words = status.words();
                Some(WorkEvent {
                    seq,
                    work_item_id: WorkItemId::new(id),
                    project_id: ProjectId::new(project),
                    title,
                    at,
                    status,
                    words,
                })
            })
            .collect())
    }

    /// Merged outcomes (with a sha) of the last 30 days that have no Released yet: (item, project, repo, sha).
    // shortcut: 30-day window, a repo that never tags stops being asked; make it a setting if asked.
    pub fn work_unreleased(c: &Connection) -> R<Vec<(WorkItemId, ProjectId, String, String)>> {
        c.prepare(
            "SELECT e.work_item_id, e.project_id, w.repo_id, json_extract(e.status_json, '$.sha')
             FROM work_events e JOIN work_items w ON w.id = e.work_item_id
             WHERE e.kind = 'merged' AND json_extract(e.status_json, '$.sha') IS NOT NULL
               AND julianday(e.at) > julianday('now', '-30 days')
               AND NOT EXISTS (SELECT 1 FROM work_events r WHERE r.work_item_id = e.work_item_id AND r.kind = 'released')",
        )
        .map_err(db_err)?
        .query_map([], |r| {
            Ok((WorkItemId::new(r.get::<_, String>(0)?), ProjectId::new(r.get::<_, String>(1)?), r.get(2)?, r.get(3)?))
        })
        .map_err(db_err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(db_err)
    }

    /// The "Since you looked" cursor: the last event seq seen (0 = none).
    pub fn since_cursor(c: &Connection) -> R<i64> {
        Ok(ui_state_get(c, SINCE_KEY)?.and_then(|v| v.parse().ok()).unwrap_or(0))
    }

    /// Moves the cursor forward; never back.
    pub fn since_mark(c: &Connection, seq: i64) -> R<()> {
        ui_state_set(c, SINCE_KEY, &since_cursor(c)?.max(seq).to_string())
    }

    // ---- trigger_log ---------------------------------------------------------------------------

    pub fn trigger_log_append(c: &Connection, row: &TriggerLogRow) -> R<i64> {
        c.execute(
            "INSERT INTO trigger_log (ts, trigger_id, event, ok, detail, depth) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![row.ts, row.trigger_id, row.event, row.ok as i64, row.detail, row.depth as i64],
        )
        .map_err(db_err)?;
        let id = c.last_insert_rowid();
        c.execute(
            "DELETE FROM trigger_log WHERE id <= (SELECT MAX(id) FROM trigger_log) - ?1",
            [TRIGGER_LOG_CAP as i64],
        )
        .map_err(db_err)?;
        Ok(id)
    }

    pub fn trigger_log(c: &Connection, limit: u32) -> R<Vec<TriggerLogRow>> {
        let mut st = c
            .prepare("SELECT id, ts, trigger_id, event, ok, detail, depth FROM trigger_log ORDER BY id DESC LIMIT ?1")
            .map_err(db_err)?;
        let rows = st
            .query_map([limit as i64], |r| {
                Ok(TriggerLogRow {
                    id: r.get(0)?,
                    ts: r.get(1)?,
                    trigger_id: r.get(2)?,
                    event: r.get(3)?,
                    ok: r.get::<_, i64>(4)? != 0,
                    detail: r.get(5)?,
                    depth: r.get::<_, i64>(6)?.clamp(0, 255) as u8,
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    // ---- work items ----------------------------------------------------------------------------

    fn kind_str(k: WorkKind) -> &'static str {
        match k {
            WorkKind::Ticket => "ticket",
            WorkKind::Review => "review",
            WorkKind::Branch => "branch",
        }
    }

    fn kind_parse(s: &str) -> WorkKind {
        match s {
            "review" => WorkKind::Review,
            "branch" => WorkKind::Branch,
            _ => WorkKind::Ticket,
        }
    }

    pub fn step_str(s: StepStatus) -> &'static str {
        match s {
            StepStatus::Pending => "pending",
            StepStatus::Running => "running",
            StepStatus::Done => "done",
            StepStatus::Failed => "failed",
            StepStatus::Skipped => "skipped",
        }
    }

    fn step_parse(s: &str) -> StepStatus {
        match s {
            "running" => StepStatus::Running,
            "done" => StepStatus::Done,
            "failed" => StepStatus::Failed,
            "skipped" => StepStatus::Skipped,
            _ => StepStatus::Pending,
        }
    }

    fn json_opt<T: serde::Serialize>(v: &Option<T>) -> R<Option<String>> {
        v.as_ref().map(serde_json::to_string).transpose().map_err(KeltaError::from)
    }

    pub fn work_put(c: &Connection, w: &WorkItem) -> R<()> {
        c.execute(
            "INSERT INTO work_items (id, project_id, kind, ticket_json, review_json, repo_id, worktree, branch,
             base, claude_uuid, nvim_socket, tab_id, pr_url, state_json, created_at, updated_at, session_ids_json,
             review_due, claude_replied, title, pr_title_needs_key, sent_threads_json, rebase_json, claude_at,
             claude_message, delta_json, next_note, left_at, port_base, cost_usd, auto_finish, parked_at, nvim_kept,
             run_json, ticket_source, feedback_at, attempt_json, deploy_after_merge)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24,
             ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37, ?38)
             ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, kind = excluded.kind,
             ticket_json = excluded.ticket_json, review_json = excluded.review_json, repo_id = excluded.repo_id,
             worktree = excluded.worktree, branch = excluded.branch, base = excluded.base,
             claude_uuid = excluded.claude_uuid, nvim_socket = excluded.nvim_socket, tab_id = excluded.tab_id,
             pr_url = excluded.pr_url, state_json = excluded.state_json, updated_at = excluded.updated_at,
             session_ids_json = excluded.session_ids_json, review_due = excluded.review_due,
             claude_replied = excluded.claude_replied, title = excluded.title,
             pr_title_needs_key = excluded.pr_title_needs_key, sent_threads_json = excluded.sent_threads_json,
             rebase_json = excluded.rebase_json, claude_at = excluded.claude_at,
             claude_message = excluded.claude_message, delta_json = excluded.delta_json,
             next_note = excluded.next_note, left_at = excluded.left_at, port_base = excluded.port_base,
             cost_usd = excluded.cost_usd,
             auto_finish = excluded.auto_finish, parked_at = excluded.parked_at, nvim_kept = excluded.nvim_kept,
             run_json = excluded.run_json,
             ticket_source = excluded.ticket_source, feedback_at = excluded.feedback_at,
             attempt_json = excluded.attempt_json, deploy_after_merge = excluded.deploy_after_merge",
            params![
                w.id.as_str(),
                w.project_id.as_str(),
                kind_str(w.kind),
                json_opt(&w.ticket)?,
                json_opt(&w.review)?,
                w.repo_id,
                w.worktree.to_string_lossy(),
                w.branch,
                w.base,
                w.claude_uuid,
                w.nvim_socket.as_ref().map(|p| p.to_string_lossy().into_owned()),
                w.tab_id.as_ref().map(|t| t.as_str().to_owned()),
                w.pr_url,
                serde_json::to_string(&w.state)?,
                w.created_at,
                kelta_proto::now_rfc3339(),
                serde_json::to_string(&w.session_ids)?,
                w.review_due,
                w.claude_replied,
                w.title,
                w.pr_title_needs_key,
                serde_json::to_string(&w.sent_threads)?,
                json_opt(&w.rebase)?,
                w.claude_at,
                w.claude_message,
                json_opt(&w.delta)?,
                w.next_note,
                w.left_at,
                w.port_base,
                w.cost_usd,
                w.auto_finish,
                w.parked_at,
                w.nvim_kept,
                json_opt(&w.run)?,
                w.ticket_source,
                w.feedback_at,
                json_opt(&w.attempt)?,
                w.deploy_after_merge,
            ],
        )
        .map_err(db_err)?;
        for s in &w.steps {
            c.execute(
                "INSERT INTO work_steps (work_item_id, step, status, detail, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(work_item_id, step) DO UPDATE SET status = excluded.status, detail = excluded.detail,
                 updated_at = excluded.updated_at",
                params![w.id.as_str(), s.step, step_str(s.status), s.detail, s.updated_at],
            )
            .map_err(db_err)?;
        }
        Ok(())
    }

    const WORK_COLS: &str = "id, project_id, kind, ticket_json, review_json, repo_id, worktree, branch, base,
        claude_uuid, nvim_socket, tab_id, pr_url, state_json, created_at, session_ids_json, review_due,
        claude_replied, title, pr_title_needs_key, sent_threads_json, rebase_json, claude_at, claude_message,
        delta_json, next_note, left_at, port_base, cost_usd, auto_finish, parked_at, nvim_kept, run_json, ticket_source,
        feedback_at, attempt_json, deploy_after_merge";

    type WorkRaw = (WorkItem, String, String, String, String, String, Option<String>);

    fn work_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<WorkRaw> {
        let ticket: Option<String> = r.get(3)?;
        let review: Option<String> = r.get(4)?;
        let state: String = r.get(13)?;
        let sessions: String = r.get(15)?;
        let threads: String = r.get(20)?;
        let rebase: Option<String> = r.get(21)?;
        let item = WorkItem {
            id: WorkItemId::new(r.get::<_, String>(0)?),
            project_id: ProjectId::new(r.get::<_, String>(1)?),
            kind: kind_parse(&r.get::<_, String>(2)?),
            ticket: None,
            review: None,
            repo_id: r.get(5)?,
            worktree: PathBuf::from(r.get::<_, String>(6)?),
            branch: r.get(7)?,
            base: r.get(8)?,
            claude_uuid: r.get(9)?,
            nvim_socket: r.get::<_, Option<String>>(10)?.map(PathBuf::from),
            session_ids: Vec::new(),
            tab_id: r.get::<_, Option<String>>(11)?.map(TabId::new),
            pr_url: r.get(12)?,
            state: WorkState::Planned,
            steps: Vec::new(),
            created_at: r.get(14)?,
            review_due: r.get(16)?,
            claude_replied: r.get(17)?,
            claude_at: r.get(22)?,
            title: r.get(18)?,
            pr_title_needs_key: r.get(19)?,
            sent_threads: Vec::new(),
            feedback_at: r.get(34)?,
            attempt: r.get::<_, Option<String>>(35)?.and_then(|d| serde_json::from_str(&d).ok()),
            rebase: None,
            claude_message: r.get(23)?,
            delta: r.get::<_, Option<String>>(24)?.and_then(|d| serde_json::from_str(&d).ok()),
            next_note: r.get(25)?,
            left_at: r.get(26)?,
            port_base: r.get(27)?,
            cost_usd: r.get(28)?,
            auto_finish: r.get(29)?,
            parked_at: r.get(30)?,
            nvim_kept: r.get(31)?,
            run: r.get::<_, Option<String>>(32)?.and_then(|d| serde_json::from_str(&d).ok()),
            ticket_source: r.get(33)?,
            deploy_after_merge: r.get(36)?,
        };
        Ok((item, ticket.unwrap_or_default(), review.unwrap_or_default(), state, sessions, threads, rebase))
    }

    fn finish_work(raw: WorkRaw, steps: Vec<WorkStepStatus>) -> R<WorkItem> {
        let (mut item, ticket, review, state, sessions, threads, rebase) = raw;
        if !ticket.is_empty() {
            item.ticket = Some(serde_json::from_str::<TicketRef>(&ticket)?);
        }
        if !review.is_empty() {
            item.review = Some(serde_json::from_str::<ReviewRef>(&review)?);
        }
        item.state = serde_json::from_str(&state)?;
        item.session_ids = serde_json::from_str(&sessions).unwrap_or_default();
        item.sent_threads = serde_json::from_str(&threads).unwrap_or_default();
        item.rebase = rebase.and_then(|r| serde_json::from_str(&r).ok());
        item.steps = steps;
        Ok(item)
    }

    pub fn work_get(c: &Connection, id: &WorkItemId) -> R<Option<WorkItem>> {
        let raw = c
            .query_row(&format!("SELECT {WORK_COLS} FROM work_items WHERE id = ?1"), [id.as_str()], work_row)
            .optional()
            .map_err(db_err)?;
        let Some(r) = raw else { return Ok(None) };
        Ok(Some(finish_work(r, steps(c, id)?)?))
    }

    pub fn work_list(c: &Connection, project: Option<&ProjectId>) -> R<Vec<WorkItem>> {
        work_select(c, project, false)
    }

    /// Unfinished items only: most readers skip Finished ones (kept 30 days, see `prune`).
    pub fn work_open(c: &Connection) -> R<Vec<WorkItem>> {
        work_select(c, None, true)
    }

    /// The items of `project` (all when `None`), their steps read in one query.
    fn work_select(c: &Connection, project: Option<&ProjectId>, open_only: bool) -> R<Vec<WorkItem>> {
        // CASE, not AND: json_extract errors on malformed JSON and would abort the query; an invalid row
        // passes the filter and is skipped by finish_work below.
        let filter = if open_only {
            "(?1 IS NULL OR project_id = ?1) AND \
             (CASE WHEN json_valid(state_json) THEN json_extract(state_json, '$.kind') END) IS NOT 'finished'"
        } else {
            "(?1 IS NULL OR project_id = ?1)"
        };
        let param = project.map(|p| p.as_str());
        let mut st = c
            .prepare(&format!("SELECT {WORK_COLS} FROM work_items WHERE {filter} ORDER BY created_at, id"))
            .map_err(db_err)?;
        let raws = st
            .query_map([param], work_row)
            .map_err(db_err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(db_err)?;
        let mut steps =
            step_rows(c, &format!("work_item_id IN (SELECT id FROM work_items WHERE {filter})"), param)?;
        // One undecodable row (older/newer build) must not hide every work item.
        Ok(raws
            .into_iter()
            .filter_map(|r| {
                let id = r.0.id.clone();
                finish_work(r, steps.remove(id.as_str()).unwrap_or_default())
                    .inspect_err(
                        |e| tracing::warn!(work_item = %id, error = %e, "skipping unreadable work item"),
                    )
                    .ok()
            })
            .collect())
    }

    /// Rows `work_list` skips because they do not decode (the load toast, #319).
    pub fn work_unreadable(c: &Connection) -> R<usize> {
        let mut st = c.prepare(&format!("SELECT {WORK_COLS} FROM work_items")).map_err(db_err)?;
        let raws = st.query_map([], work_row).map_err(db_err)?.collect::<rusqlite::Result<Vec<_>>>();
        Ok(raws.map_err(db_err)?.into_iter().filter_map(|r| finish_work(r, Vec::new()).err()).count())
    }

    /// `WorkStore::claim_item`: the holder check and the write in one transaction.
    pub fn work_claim(c: &mut Connection, item: &WorkItem) -> R<Result<WorkItem, Box<WorkItem>>> {
        let tx = c.transaction().map_err(db_err)?;
        let held = kelta_proto::api::claim_holder(&work_open(&tx)?, item);
        let r = item.clone().claim_over(held);
        if let Ok(w) = &r {
            work_put(&tx, w)?;
        }
        tx.commit().map_err(db_err)?;
        Ok(r)
    }

    pub fn step_set(
        c: &Connection,
        id: &WorkItemId,
        step: &str,
        status: StepStatus,
        detail: Option<&str>,
    ) -> R<()> {
        c.execute(
            "INSERT INTO work_steps (work_item_id, step, status, detail, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(work_item_id, step) DO UPDATE SET status = excluded.status, detail = excluded.detail,
             updated_at = excluded.updated_at",
            params![id.as_str(), step, step_str(status), detail, kelta_proto::now_rfc3339()],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    pub fn notes(c: &Connection, id: &WorkItemId) -> R<Vec<ReviewNote>> {
        let mut st = c
            .prepare(
                "SELECT id, path, line_start, line_end, body, source, ext_ref, state, sent_at FROM notes
                 WHERE work_item = ?1 ORDER BY path, line_start, id",
            )
            .map_err(db_err)?;
        st.query_map([id.as_str()], |r| {
            Ok(ReviewNote {
                id: r.get(0)?,
                work_item_id: id.clone(),
                path: r.get(1)?,
                line_start: r.get(2)?,
                line_end: r.get(3)?,
                body: r.get(4)?,
                source: r.get(5)?,
                ext_ref: r.get(6)?,
                state: serde_json::from_value(serde_json::Value::String(r.get(7)?)).unwrap_or_default(),
                sent_at: r.get(8)?,
            })
        })
        .map_err(db_err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(db_err)
    }

    /// Insert (`id` 0) or update; returns the id.
    pub fn note_put(c: &Connection, n: &ReviewNote) -> R<i64> {
        let state = serde_json::to_value(n.state)?.as_str().unwrap_or("open").to_owned();
        c.execute(
            "INSERT INTO notes (id, work_item, path, line_start, line_end, body, source, ext_ref, state, sent_at)
             VALUES (NULLIF(?1, 0), ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET path = excluded.path, line_start = excluded.line_start,
             line_end = excluded.line_end, body = excluded.body, ext_ref = excluded.ext_ref,
             state = excluded.state, sent_at = excluded.sent_at",
            params![
                n.id,
                n.work_item_id.as_str(),
                n.path,
                n.line_start,
                n.line_end,
                n.body,
                n.source,
                n.ext_ref,
                state,
                n.sent_at
            ],
        )
        .map_err(db_err)?;
        Ok(if n.id == 0 { c.last_insert_rowid() } else { n.id })
    }

    /// Steps in saga order, then unknown steps by name.
    pub fn steps(c: &Connection, id: &WorkItemId) -> R<Vec<WorkStepStatus>> {
        Ok(step_rows(c, "work_item_id = ?1", Some(id.as_str()))?.remove(id.as_str()).unwrap_or_default())
    }

    /// Steps matching `filter` (binds `?1` to `param`) by work item id, each in saga order.
    fn step_rows(
        c: &Connection,
        filter: &str,
        param: Option<&str>,
    ) -> R<std::collections::HashMap<String, Vec<WorkStepStatus>>> {
        let mut st = c
            .prepare(&format!(
                "SELECT work_item_id, step, status, detail, updated_at FROM work_steps WHERE {filter}"
            ))
            .map_err(db_err)?;
        let rows = st
            .query_map([param], |r| {
                let step = WorkStepStatus {
                    step: r.get(1)?,
                    status: step_parse(&r.get::<_, String>(2)?),
                    detail: r.get(3)?,
                    updated_at: r.get(4)?,
                };
                Ok((r.get::<_, String>(0)?, step))
            })
            .map_err(db_err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(db_err)?;
        let mut by_item = std::collections::HashMap::<String, Vec<WorkStepStatus>>::new();
        for (id, s) in rows {
            by_item.entry(id).or_default().push(s);
        }
        let rank = |s: &str| WORK_STEPS.iter().position(|x| *x == s).unwrap_or(WORK_STEPS.len());
        for all in by_item.values_mut() {
            all.sort_by(|a, b| rank(&a.step).cmp(&rank(&b.step)).then_with(|| a.step.cmp(&b.step)));
        }
        Ok(by_item)
    }

    // ---- grants / trust ------------------------------------------------------------------------

    pub fn grants(c: &Connection, plugin: &PluginId) -> R<Vec<PluginGrant>> {
        let mut st = c
            .prepare(
                "SELECT permission, granted_at, manifest_sha256 FROM plugin_grants WHERE plugin_id = ?1 ORDER BY permission",
            )
            .map_err(db_err)?;
        let rows = st
            .query_map([plugin.as_str()], |r| {
                Ok(PluginGrant { permission: r.get(0)?, granted_at: r.get(1)?, manifest_sha256: r.get(2)? })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    pub fn grant(c: &mut Connection, plugin: &PluginId, permissions: &[String], sha: &str) -> R<()> {
        let tx = c.transaction().map_err(db_err)?;
        let now = kelta_proto::now_rfc3339();
        for p in permissions {
            tx.execute(
                "INSERT INTO plugin_grants (plugin_id, permission, granted_at, manifest_sha256) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(plugin_id, permission) DO NOTHING",
                params![plugin.as_str(), p, now, sha],
            )
            .map_err(db_err)?;
        }
        tx.execute(
            "UPDATE plugin_grants SET manifest_sha256 = ?2 WHERE plugin_id = ?1",
            params![plugin.as_str(), sha],
        )
        .map_err(db_err)?;
        tx.commit().map_err(db_err)
    }

    pub fn revoke_all(c: &Connection, plugin: &PluginId) -> R<()> {
        c.execute("DELETE FROM plugin_grants WHERE plugin_id = ?1", [plugin.as_str()])
            .map(|_| ())
            .map_err(db_err)
    }

    pub fn kv_get(c: &Connection, plugin: &PluginId, key: &str) -> R<Option<String>> {
        c.query_row(
            "SELECT value FROM plugin_kv WHERE plugin_id = ?1 AND key = ?2",
            params![plugin.as_str(), key],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_err)
    }

    /// Quota check and upsert in one transaction (bytes: `CAST AS BLOB`, `length(text)` counts chars).
    pub fn kv_set(c: &mut Connection, plugin: &PluginId, key: &str, value: &str, quota: usize) -> R<()> {
        let tx = c.transaction().map_err(db_err)?;
        let others: i64 = tx
            .query_row(
                "SELECT COALESCE(SUM(length(CAST(key AS BLOB)) + length(CAST(value AS BLOB))), 0)
                 FROM plugin_kv WHERE plugin_id = ?1 AND key <> ?2",
                params![plugin.as_str(), key],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        if others as usize + key.len() + value.len() > quota {
            return Err(kelta_proto::api::kv_quota_error(quota));
        }
        tx.execute(
            "INSERT INTO plugin_kv (plugin_id, key, value) VALUES (?1, ?2, ?3)
             ON CONFLICT(plugin_id, key) DO UPDATE SET value = excluded.value",
            params![plugin.as_str(), key, value],
        )
        .map_err(db_err)?;
        tx.commit().map_err(db_err)
    }

    /// `key: None` deletes every key of the plugin.
    pub fn kv_delete(c: &Connection, plugin: &PluginId, key: Option<&str>) -> R<()> {
        c.execute(
            "DELETE FROM plugin_kv WHERE plugin_id = ?1 AND (?2 IS NULL OR key = ?2)",
            params![plugin.as_str(), key],
        )
        .map(|_| ())
        .map_err(db_err)
    }

    pub fn kv_keys(c: &Connection, plugin: &PluginId) -> R<Vec<String>> {
        let mut st =
            c.prepare("SELECT key FROM plugin_kv WHERE plugin_id = ?1 ORDER BY key").map_err(db_err)?;
        let rows = st.query_map([plugin.as_str()], |r| r.get(0)).map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    pub fn trusted_hash(c: &Connection, path: &Path) -> R<Option<String>> {
        c.query_row("SELECT sha256 FROM repo_trust WHERE path = ?1", [path.to_string_lossy()], |r| r.get(0))
            .optional()
            .map_err(db_err)
    }

    pub fn set_trust(c: &Connection, path: &Path, sha: Option<&str>) -> R<()> {
        match sha {
            Some(h) => c.execute(
                "INSERT INTO repo_trust (path, sha256, trusted_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(path) DO UPDATE SET sha256 = excluded.sha256, trusted_at = excluded.trusted_at",
                params![path.to_string_lossy(), h, kelta_proto::now_rfc3339()],
            ),
            None => c.execute("DELETE FROM repo_trust WHERE path = ?1", [path.to_string_lossy()]),
        }
        .map(|_| ())
        .map_err(db_err)
    }
}

// =============================================================================================
// Trait impls
// =============================================================================================

#[async_trait]
impl WorkStore for Store {
    async fn put_item(&self, item: &WorkItem) -> Result<(), KeltaError> {
        let item = item.clone();
        self.call(move |c| {
            // an unreadable old row only loses the diff, never the write
            let old = q::work_get(c, &item.id).ok().flatten();
            q::work_put(c, &item)?;
            for s in crate::outcomes::outcomes_of(old.as_ref(), &item) {
                q::work_event_add(c, &item.id, &item.project_id, &s)?;
            }
            Ok(())
        })
        .await
    }

    async fn put_item_quiet(&self, item: &WorkItem) -> Result<(), KeltaError> {
        let item = item.clone();
        self.call(move |c| q::work_put(c, &item)).await
    }

    async fn get_item(&self, id: &WorkItemId) -> Result<Option<WorkItem>, KeltaError> {
        let id = id.clone();
        self.call(move |c| q::work_get(c, &id)).await
    }

    async fn list_items(&self, project: Option<&ProjectId>) -> Result<Vec<WorkItem>, KeltaError> {
        let project = project.cloned();
        self.call(move |c| q::work_list(c, project.as_ref())).await
    }

    async fn claim_item(&self, item: &WorkItem) -> Result<Result<WorkItem, Box<WorkItem>>, KeltaError> {
        let item = item.clone();
        self.call(move |c| q::work_claim(c, &item)).await
    }

    async fn set_step(
        &self,
        id: &WorkItemId,
        step: &str,
        status: StepStatus,
        detail: Option<String>,
    ) -> Result<(), KeltaError> {
        let (id, step) = (id.clone(), step.to_owned());
        self.call(move |c| q::step_set(c, &id, &step, status, detail.as_deref())).await
    }

    async fn steps(&self, id: &WorkItemId) -> Result<Vec<WorkStepStatus>, KeltaError> {
        let id = id.clone();
        self.call(move |c| q::steps(c, &id)).await
    }

    async fn notes(&self, id: &WorkItemId) -> Result<Vec<ReviewNote>, KeltaError> {
        let id = id.clone();
        self.call(move |c| q::notes(c, &id)).await
    }

    async fn put_note(&self, note: &ReviewNote) -> Result<i64, KeltaError> {
        let note = note.clone();
        self.call(move |c| q::note_put(c, &note)).await
    }
}

#[async_trait]
impl GrantStore for Store {
    async fn grants(&self, plugin: &PluginId) -> Result<Vec<PluginGrant>, KeltaError> {
        let plugin = plugin.clone();
        self.call(move |c| q::grants(c, &plugin)).await
    }

    async fn grant(
        &self,
        plugin: &PluginId,
        permissions: &[String],
        manifest_sha256: &str,
    ) -> Result<(), KeltaError> {
        let (plugin, perms, sha) = (plugin.clone(), permissions.to_vec(), manifest_sha256.to_owned());
        self.call(move |c| q::grant(c, &plugin, &perms, &sha)).await
    }

    async fn revoke_all(&self, plugin: &PluginId) -> Result<(), KeltaError> {
        let plugin = plugin.clone();
        self.call(move |c| q::revoke_all(c, &plugin)).await
    }

    async fn kv_get(&self, plugin: &PluginId, key: &str) -> Result<Option<String>, KeltaError> {
        let (plugin, key) = (plugin.clone(), key.to_owned());
        self.call(move |c| q::kv_get(c, &plugin, &key)).await
    }

    async fn kv_set(
        &self,
        plugin: &PluginId,
        key: &str,
        value: String,
        quota: usize,
    ) -> Result<(), KeltaError> {
        let (plugin, key) = (plugin.clone(), key.to_owned());
        self.call(move |c| q::kv_set(c, &plugin, &key, &value, quota)).await
    }

    async fn kv_delete(&self, plugin: &PluginId, key: &str) -> Result<(), KeltaError> {
        let (plugin, key) = (plugin.clone(), key.to_owned());
        self.call(move |c| q::kv_delete(c, &plugin, Some(&key))).await
    }

    async fn kv_keys(&self, plugin: &PluginId) -> Result<Vec<String>, KeltaError> {
        let plugin = plugin.clone();
        self.call(move |c| q::kv_keys(c, &plugin)).await
    }

    async fn kv_clear(&self, plugin: &PluginId) -> Result<(), KeltaError> {
        let plugin = plugin.clone();
        self.call(move |c| q::kv_delete(c, &plugin, None)).await
    }
}

#[async_trait]
impl TrustStore for Store {
    async fn trusted_hash(&self, path: &Path) -> Result<Option<String>, KeltaError> {
        let path = path.to_path_buf();
        self.call(move |c| q::trusted_hash(c, &path)).await
    }

    async fn set_trust(&self, path: &Path, sha256: Option<String>) -> Result<(), KeltaError> {
        let path = path.to_path_buf();
        self.call(move |c| q::set_trust(c, &path, sha256.as_deref())).await
    }
}
