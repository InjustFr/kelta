//! Tickets and reviews (ARCHITECTURE §8.4, SPEC §2-3): `Scope::All` aggregation with de-dup,
//! project tagging and the "Other" bucket, `provider_cache` stale-while-revalidate,
//! `seen_reviews` diffing (silent first poll) → `pr.*` bus events, tracker/review command handlers
//! incl. `tracker_move` column → transition resolution, scheduler subscriptions + refresher.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use kelta_proto::api::{CodeHost, Tracker};
use kelta_proto::codehost::{
    CiState, MyReviewState, PrLink, PrSource, PrState, Review, ReviewDecision, ReviewDetail, ReviewItem,
    ReviewKind, ReviewPage, ReviewQuery, ReviewRef,
};
use kelta_proto::error::{ErrorCode, KeltaError};
use kelta_proto::events::{AccountStatus, BusEvent, Notification, UiEvent, bus};
use kelta_proto::ext::Urgency;
use kelta_proto::ids::{AccountId, ProjectId, SessionId, WorkItemId};
use kelta_proto::model::{NextUp, NextUpItem, PaneContent, Scope, WorkItem, WorkState, WorkStatus};
use kelta_proto::settings::{
    AccountKind, BlockedMarker, ColumnSpec, ProjectConfig, Settings, Source, SourceField, TrackerBinding,
    TrackerView,
};
use kelta_proto::store::{ProviderCacheRow, SeenReviewRow};
use kelta_proto::tracker::{
    AccountError, Assignee, Column, Cursor, Page, Person, SourceHit, StatusCategory, Ticket, TicketDetail,
    TicketItem, TicketPage, TicketRef, TrackerCaps, Transition, User, Who, is_blocked_status,
};
use parking_lot::Mutex;
use sha2::{Digest, Sha256};

use crate::Core;
use crate::scheduler::{IntervalPolicy, Refresher, SubKey};
use crate::status::NotifyKind;
use crate::store::q;
use crate::team::{self, Ident};

/// `tracker_transitions` of one ticket: (status id when fetched, fetched at, transitions).
type CachedTransitions = (Option<String>, Instant, Vec<Transition>);

/// Status and error of one account side.
type SideStatus = (AccountStatus, Option<String>);

#[derive(Default)]
pub struct Feeds {
    /// Accounts whose review-requested list was fetched once in this process.
    primed: Mutex<HashSet<AccountId>>,
    /// Last authored reviews per account (baseline for `pr.*` change events).
    authored: Mutex<HashMap<AccountId, HashMap<ReviewRef, Review>>>,
    /// Ticket queries by cache key.
    views: Mutex<HashMap<String, TicketQuery>>,
    /// Background revalidations in flight (cache keys).
    inflight: Mutex<HashSet<String>>,
    /// Status shown per account (last `AccountStatusChanged`).
    status: Mutex<HashMap<AccountId, AccountStatus>>,
    /// Status and error per account side (`false` tracker, `true` code host).
    sides: Mutex<HashMap<(AccountId, bool), SideStatus>>,
    /// Unfinished work items with an open PR → their project (keeps Authored subscribed, B7).
    pr_items: Mutex<HashMap<WorkItemId, ProjectId>>,
    /// PRs whose merge / close was published in this process (live diff and check publish once).
    ended: Mutex<HashSet<ReviewRef>>,
    transitions: Mutex<HashMap<TicketRef, CachedTransitions>>,
    /// Each account's own user per side (`false` tracker, `true` code host), asked once per process.
    mes: Mutex<HashMap<(AccountId, bool), User>>,
    /// Cold-cache list fetches by cache key: concurrent misses share one provider call.
    fetches: Mutex<HashMap<String, Arc<FetchGate>>>,
}

/// Single-flight of one ticket list: `done` counts the fetches made under `lock`.
#[derive(Default)]
struct FetchGate {
    lock: tokio::sync::Mutex<()>,
    done: AtomicU64,
}

/// One tracker list query shared by the sources (and their projects) that use it.
#[derive(Debug, Clone, PartialEq)]
pub struct TicketQuery {
    pub account: AccountId,
    pub view: TrackerView,
    pub projects: Vec<ProjectId>,
    pub sources: Vec<String>,
    pub cache_key: String,
}

fn hash16(s: &str) -> String {
    let d = Sha256::digest(s.as_bytes());
    d.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// The source lists tickets for `scope`: it feeds the project, is the source, or any for All.
fn in_scope(s: &Source, scope: &Scope) -> bool {
    match scope {
        Scope::Project { id } => s.projects.contains(id),
        Scope::Source { id } => &s.id == id,
        Scope::All => true,
    }
}

/// The source's tracker, or one of its views, uses `account`.
pub(crate) fn uses_account(s: &Source, account: &AccountId) -> bool {
    let b = &s.tracker;
    &b.account == account || b.views.iter().any(|v| v.account.as_ref() == Some(account))
}

pub fn tickets_key(account: &AccountId, view: &TrackerView) -> String {
    let v = serde_json::to_string(view).unwrap_or_default();
    format!("tickets:{}", hash16(&format!("{account}\n{v}")))
}

pub fn reviews_key(account: &AccountId, kind: ReviewKind) -> String {
    format!("reviews:{account}:{}", review_kind_str(kind))
}

fn review_kind_str(k: ReviewKind) -> &'static str {
    match k {
        ReviewKind::ReviewRequested => "review_requested",
        ReviewKind::Authored => "authored",
        ReviewKind::Team => "team",
    }
}

/// A PR's reviewers are nudged at most once per this long (`review_nudge`).
const NUDGE_COOLDOWN: Duration = Duration::from_secs(24 * 3600);

/// Seconds since an RFC 3339 timestamp (`u64::MAX`-ish when unparsable).
pub fn age_of(ts: &str) -> Duration {
    use time::format_description::well_known::Rfc3339;
    match time::OffsetDateTime::parse(ts, &Rfc3339) {
        Ok(t) => {
            let d = time::OffsetDateTime::now_utc() - t;
            Duration::from_secs(d.whole_seconds().max(0) as u64)
        }
        Err(_) => Duration::from_secs(u64::from(u32::MAX)),
    }
}

/// PR number from its URL (GitHub `/pull/n`, GitLab `/merge_requests/n`, Gitea, Bitbucket).
pub(crate) fn pr_number(url: &str) -> Option<u64> {
    url.trim_end_matches('/').rsplit('/').next()?.parse().ok()
}

/// A review's `linked_tickets` badge names `key` (UI `sameKey`): case-insensitive; `#12` is
/// `repo#12` on forges and the bare `12` on Redmine.
fn same_key(key: &str, linked: &str, repo: &str) -> bool {
    let (k, l) = (key.to_lowercase(), linked.to_lowercase());
    k == l || (l.starts_with('#') && (k == format!("{}{l}", repo.to_lowercase()) || format!("#{k}") == l))
}

fn pr_link(r: &Review, source: PrSource) -> PrLink {
    PrLink {
        url: r.url.clone(),
        account: Some(r.r#ref.account.clone()),
        repo: r.r#ref.repo.clone(),
        number: r.r#ref.number,
        title: r.title.clone(),
        branch: r.source_branch.clone(),
        // The polled feeds only list open PRs.
        state: PrState::Open,
        draft: r.draft,
        ci: r.ci,
        review: r.decision,
        source,
    }
}

/// A ticket's PRs (TICKETS.md T1), no network: its work item's `pr_url` (enriched from the feed
/// when listed there), then open PRs of the polled feeds naming the ticket; de-duplicated by URL.
/// `bound` is the code-host `(account, repo)` of the work item's repo; `repos` are the code-host
/// repos of the ticket's projects, the only ones a bare-number key (Redmine `12` ~ `#12`) matches in.
pub fn ticket_prs(
    key: &str,
    work: Option<&WorkItem>,
    bound: Option<(AccountId, String)>,
    reviews: &[Review],
    repos: &[String],
) -> Vec<PrLink> {
    let mut out: Vec<PrLink> = Vec::new();
    if let Some(w) = work
        && let Some(url) = &w.pr_url
    {
        let mut link = match reviews.iter().find(|r| &r.url == url) {
            Some(r) => pr_link(r, PrSource::WorkItem),
            None => PrLink {
                url: url.clone(),
                account: bound.as_ref().map(|(a, _)| a.clone()),
                repo: bound.map(|(_, r)| r).unwrap_or_default(),
                number: pr_number(url).unwrap_or(0),
                title: w.title.clone().unwrap_or_default(),
                branch: w.branch.clone(),
                state: PrState::Open,
                draft: false,
                ci: CiState::None,
                review: None,
                source: PrSource::WorkItem,
            },
        };
        link.state = match w.state {
            WorkState::Merged { .. } => PrState::Merged,
            WorkState::PrClosed => PrState::Closed,
            _ => link.state,
        };
        out.push(link);
    }
    let bare = key.bytes().all(|b| b.is_ascii_digit());
    let in_scope = |r: &Review| !bare || repos.iter().any(|x| x.eq_ignore_ascii_case(&r.r#ref.repo));
    for r in reviews
        .iter()
        .filter(|r| in_scope(r) && r.linked_tickets.iter().any(|l| same_key(key, l, &r.r#ref.repo)))
    {
        if !out.iter().any(|l| l.url == r.url) {
            out.push(pr_link(r, PrSource::KeyMatch));
        }
    }
    out
}

/// Appends the items of `from` that `into` lacks, in order.
fn union<T: PartialEq + Clone>(into: &mut Vec<T>, from: &[T]) {
    for x in from {
        if !into.contains(x) {
            into.push(x.clone());
        }
    }
}

/// Open work items by `(account, key)`: a claim by key carries `id == key`, a listed ticket its provider id.
pub type WorkByTicket = HashMap<(AccountId, String), WorkItem>;

fn work_of<'a>(work: &'a WorkByTicket, r: &TicketRef) -> Option<&'a WorkItem> {
    work.get(&(r.account.clone(), r.key.clone()))
}

/// Merge pages from several queries: de-dup by ref, union of project, source and view ids.
pub fn merge_tickets(pages: Vec<(Vec<Ticket>, &TicketQuery)>, work: &WorkByTicket) -> Vec<TicketItem> {
    let mut out: Vec<TicketItem> = Vec::new();
    let mut index: HashMap<TicketRef, usize> = HashMap::new();
    for (tickets, q) in pages {
        for t in tickets {
            match index.get(&t.r#ref) {
                Some(&i) => {
                    union(&mut out[i].project_ids, &q.projects);
                    union(&mut out[i].source_ids, &q.sources);
                    union(&mut out[i].view_ids, std::slice::from_ref(&q.view.id));
                }
                None => {
                    index.insert(t.r#ref.clone(), out.len());
                    let work_item_id = work_of(work, &t.r#ref).map(|w| w.id.clone());
                    out.push(TicketItem {
                        ticket: t,
                        project_ids: q.projects.clone(),
                        work_item_id,
                        view_ids: vec![q.view.id.clone()],
                        source_ids: q.sources.clone(),
                        ..TicketItem::default()
                    });
                }
            }
        }
    }
    out
}

/// A PR of Mine waits on me. Own PR: changes requested on its head, a thread whose last comment
/// is not mine, or failing CI. Assigned PR (those concern its author): its head moved since my review.
fn needs_me(r: &Review) -> bool {
    if r.assigned {
        return r.reviewed_head.as_ref().is_some_and(|h| *h != r.head_sha);
    }
    r.author_to_act || r.last_comment_at.is_some() || matches!(r.ci, CiState::Failure | CiState::Error)
}

/// De-dup reviews by ref and tag them with the projects binding `(account, repo)`; unbound → `[]`.
pub fn merge_reviews(reviews: Vec<Review>, bindings: &[(AccountId, String, ProjectId)]) -> Vec<ReviewItem> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for r in reviews {
        if !seen.insert(r.r#ref.clone()) {
            continue;
        }
        let mut project_ids: Vec<ProjectId> = bindings
            .iter()
            .filter(|(a, repo, _)| a == &r.r#ref.account && repo.eq_ignore_ascii_case(&r.r#ref.repo))
            .map(|(_, _, p)| p.clone())
            .collect();
        project_ids.dedup();
        out.push(ReviewItem { review: r, project_ids, waiting: Vec::new() });
    }
    out
}

/// Column → transition: names first (status or transition name, case-insensitive), else
/// categories. None → `NotFound`; several → `Conflict` with `detail.candidates`.
pub fn resolve_move(
    transitions: &[Transition],
    column: &str,
    categories: &[StatusCategory],
    names: &[String],
) -> Result<Transition, KeltaError> {
    let by_name: Vec<&Transition> = transitions
        .iter()
        .filter(|t| {
            names.iter().any(|n| n.eq_ignore_ascii_case(&t.to.name) || n.eq_ignore_ascii_case(&t.name))
        })
        .collect();
    let candidates: Vec<&Transition> = if by_name.is_empty() {
        transitions.iter().filter(|t| categories.contains(&t.to.category)).collect()
    } else {
        by_name
    };
    match candidates.as_slice() {
        [] => Err(KeltaError::not_found(format!("No transition to {column}"))
            .with_detail(serde_json::json!({ "column": column }))),
        [one] => Ok((*one).clone()),
        many => Err(KeltaError::conflict(format!("Several transitions lead to {column}"))
            .with_detail(serde_json::json!({ "column": column, "candidates": many }))),
    }
}

/// Default board columns by status category.
pub fn default_columns() -> Vec<Column> {
    [
        ("todo", "To do", StatusCategory::Todo),
        ("in_progress", "In progress", StatusCategory::InProgress),
        ("in_review", "In review", StatusCategory::InReview),
        ("done", "Done", StatusCategory::Done),
    ]
    .into_iter()
    .enumerate()
    .map(|(i, (id, name, category))| Column {
        id: id.into(),
        name: name.into(),
        category,
        order: i as u32,
        match_names: vec![],
    })
    .collect()
}

fn spec_column(i: usize, s: &ColumnSpec) -> Column {
    Column {
        id: s.id.clone(),
        name: if s.label.is_empty() { s.id.clone() } else { s.label.clone() },
        category: s.categories.first().copied().unwrap_or_default(),
        order: i as u32,
        match_names: s.names.clone(),
    }
}

fn account_status_of(r: &Result<(), &KeltaError>) -> AccountStatus {
    match r {
        Ok(()) => AccountStatus::Ok,
        Err(e) => match e.code {
            ErrorCode::NeedsAuth => AccountStatus::NeedsAuth,
            ErrorCode::RateLimited => AccountStatus::RateLimited,
            ErrorCode::Network | ErrorCode::Timeout => AccountStatus::Offline,
            _ => AccountStatus::Error,
        },
    }
}

fn globs(patterns: &[String]) -> Option<globset::GlobSet> {
    if patterns.is_empty() {
        return None;
    }
    let mut b = globset::GlobSetBuilder::new();
    for p in patterns {
        if let Ok(g) = globset::Glob::new(p) {
            b.add(g);
        }
    }
    b.build().ok()
}

impl Core {
    fn accounts_settings(&self) -> Arc<Settings> {
        self.cfg.effective(None)
    }

    // =========================================================================================
    // Account status
    // =========================================================================================

    /// `code_host`: which side of the account answered. A failing side keeps the account in its error
    /// until that side recovers, whatever the other side says.
    fn note_account<T>(&self, account: &AccountId, code_host: bool, r: &Result<T, KeltaError>) {
        let mut status = account_status_of(&r.as_ref().map(|_| ()));
        let mut detail = r.as_ref().err().map(|e| e.message.clone());
        let changed = {
            let mut sides = self.feeds.sides.lock();
            sides.insert((account.clone(), code_host), (status, detail.clone()));
            if status == AccountStatus::Ok
                && let Some(other) = sides.get(&(account.clone(), !code_host))
            {
                (status, detail) = other.clone();
            }
            let prev = self.feeds.status.lock().insert(account.clone(), status);
            prev != Some(status) && !(prev.is_none() && status == AccountStatus::Ok)
        };
        if changed {
            self.emit(UiEvent::AccountStatusChanged { account_id: account.clone(), status, detail });
        }
    }

    pub(crate) fn tracker_of(&self, account: &AccountId) -> Result<Arc<dyn Tracker>, KeltaError> {
        let r = self.providers.tracker(account, &self.accounts_settings().accounts);
        if let Err(e) = &r
            && e.code != ErrorCode::NotFound
        {
            self.note_account::<()>(account, false, &Err(e.clone()));
        }
        r
    }

    fn code_host_of(&self, account: &AccountId) -> Result<Arc<dyn CodeHost>, KeltaError> {
        let r = self.providers.code_host(account, &self.accounts_settings().accounts);
        if let Err(e) = &r
            && e.code != ErrorCode::NotFound
        {
            self.note_account::<()>(account, true, &Err(e.clone()));
        }
        r
    }

    // =========================================================================================
    // Cache
    // =========================================================================================

    async fn cache_get<T: serde::de::DeserializeOwned>(&self, key: &str) -> Option<(T, Duration)> {
        let k = key.to_owned();
        let row = self.store.call(move |c| q::cache_get(c, &k)).await.ok().flatten()?;
        let v = serde_json::from_str(&row.body_json).ok()?;
        Some((v, age_of(&row.fetched_at)))
    }

    /// Several cache rows in one store round trip; a missing or unreadable row is skipped.
    async fn cache_get_many<T: serde::de::DeserializeOwned>(&self, keys: Vec<String>) -> Vec<T> {
        let rows = self
            .store
            .call(move |c| {
                Ok(keys.iter().filter_map(|k| q::cache_get(c, k).ok().flatten()).collect::<Vec<_>>())
            })
            .await
            .unwrap_or_default();
        rows.into_iter().filter_map(|r| serde_json::from_str(&r.body_json).ok()).collect()
    }

    fn cache_put<T: serde::Serialize>(&self, key: &str, v: &T) {
        let Ok(body) = serde_json::to_string(v) else { return };
        let row = ProviderCacheRow {
            key: key.to_owned(),
            etag: None,
            body_json: body,
            fetched_at: kelta_proto::now_rfc3339(),
        };
        self.store.exec("cache_put", move |c| q::cache_put(c, &row));
    }

    fn focused_interval(&self) -> Duration {
        let p = &self.accounts_settings().polling;
        Duration::from_secs(u64::from(p.focused_secs.max(p.min_secs).max(30)))
    }

    /// How long `account`'s cached lists stay fresh: its scheduled poll interval for the current
    /// window (+10 % for the scheduler's jitter), so revalidation never polls more often than it.
    fn fresh_for(&self, account: &AccountId) -> Duration {
        let p = self.policy_for(account, &self.accounts_settings());
        // polling off (background 0, window closed): a list someone still loads goes stale at the focused cadence
        p.interval(self.bridge.window_state()).unwrap_or_else(|| p.focused_interval()).mul_f64(1.1)
    }

    // =========================================================================================
    // Tickets
    // =========================================================================================

    /// The ticket sources (config folds the deprecated `[project.tracker]` blocks in, #264).
    pub fn sources(&self) -> Vec<Source> {
        self.cfg.effective(None).sources.clone()
    }

    /// A project's board: its first source's, with that source's routes for it as `repo_rules`.
    // shortcut: a project fed by two sources sees only the first one's binding; slice 5 routes per ticket.
    pub(crate) fn project_binding(&self, project: &ProjectId) -> Option<TrackerBinding> {
        self.sources().iter().find(|s| s.projects.contains(project)).map(|s| s.binding_for(project))
    }

    fn source(&self, id: &str) -> Result<Source, KeltaError> {
        self.sources()
            .into_iter()
            .find(|s| s.id == id)
            .ok_or_else(|| KeltaError::not_found(format!("source {id}")))
    }

    /// What a tickets pane lists (#264: the one narrowing rule; `tracker_list` returns it, the UI
    /// renders it, `resubscribe` polls it): the source `source_id` names when it is in `scope` and
    /// has views, else `scope`; `view_id` when a listed source has that view, else `None` (every
    /// view; also when the asked source is gone, rather than another source's view).
    pub(crate) fn list_scope(
        &self,
        scope: &Scope,
        source_id: Option<&str>,
        view_id: Option<&str>,
    ) -> (Scope, Option<String>) {
        let sources = self.sources();
        let narrowed = source_id.and_then(|id| {
            sources.iter().find(|s| s.id == id && in_scope(s, scope) && !s.tracker.views.is_empty())
        });
        if source_id.is_some() && narrowed.is_none() {
            return (scope.clone(), None);
        }
        let scope = narrowed.map_or_else(|| scope.clone(), |s| Scope::Source { id: s.id.clone() });
        let view = view_id.filter(|v| {
            sources.iter().any(|s| in_scope(s, &scope) && s.tracker.views.iter().any(|x| x.id == *v))
        });
        (scope, view.map(str::to_owned))
    }

    /// `NotFound` for a project or source scope that does not exist.
    fn check_scope(&self, scope: &Scope) -> Result<(), KeltaError> {
        match scope {
            Scope::Project { id } if !self.project_exists(id) => {
                Err(KeltaError::not_found(format!("project {id}")))
            }
            Scope::Source { id } => self.source(id).map(drop),
            _ => Ok(()),
        }
    }

    /// The list queries behind a scope (one per distinct `(account, view)`): the sources listing the
    /// project, that source, or every source. `view_id` None = every view of each source (the
    /// union). `who` overrides `view.who`.
    pub fn ticket_queries(&self, scope: &Scope, view_id: Option<&str>, who: Option<Who>) -> Vec<TicketQuery> {
        let known: HashSet<ProjectId> = self.project_configs().iter().map(|p| p.id.clone()).collect();
        let sources = self.sources().into_iter().filter(|s| in_scope(s, scope));
        let mut out: Vec<TicketQuery> = Vec::new();
        for s in sources {
            let b = &s.tracker;
            // unknown project ids (project removed) are ignored
            let projects: Vec<ProjectId> =
                s.projects.iter().filter(|p| known.contains(*p)).cloned().collect();
            // an unknown view id (source removed or renamed) falls back to the union
            let views: Vec<TrackerView> = match view_id.and_then(|v| b.views.iter().find(|x| x.id == v)) {
                Some(v) => vec![v.clone()],
                None => b.views.clone(),
            };
            for mut view in views {
                if who.is_some() {
                    view.who = who;
                }
                view.fields.clone_from(&s.fields);
                let account = view.account.clone().unwrap_or_else(|| b.account.clone());
                let key = tickets_key(&account, &view);
                match out.iter_mut().find(|q| q.cache_key == key) {
                    Some(q) => {
                        union(&mut q.projects, &projects);
                        union(&mut q.sources, std::slice::from_ref(&s.id));
                    }
                    None => out.push(TicketQuery {
                        account,
                        view,
                        projects: projects.clone(),
                        sources: vec![s.id.clone()],
                        cache_key: key,
                    }),
                }
            }
        }
        let mut views = self.feeds.views.lock();
        for q in &out {
            views.insert(q.cache_key.clone(), q.clone());
        }
        out
    }

    async fn fetch_tickets(
        &self,
        q: &TicketQuery,
        cursor: Option<Cursor>,
    ) -> Result<Page<Ticket>, KeltaError> {
        let tracker = self.tracker_of(&q.account)?;
        let r = tracker.list(&q.view, cursor.clone()).await;
        // `Invalid` is a view the provider cannot answer (e.g. Unassigned without a repo), not account health
        if !matches!(&r, Err(e) if e.code == ErrorCode::InvalidArgument) {
            self.note_account(&q.account, false, &r);
        }
        let mut page = r?;
        if cursor.is_none() {
            // Open-only default lists never return done tickets: add the ones done in the last 7 days (Flow's Done).
            // shortcut: first page of the provider's closed list, page on when 7 days of closures exceed it.
            if q.view.status.is_none() {
                let closed = TrackerView { status: Some("closed".into()), ..q.view.clone() };
                let week = Duration::from_secs(7 * 86_400);
                let done = match tracker.list(&closed, None).await {
                    Ok(p) => p.items,
                    // a failed closed list keeps the Done tickets of the last page instead of emptying Done
                    Err(_) => self
                        .cache_get::<Page<Ticket>>(&q.cache_key)
                        .await
                        .map(|(p, _)| p.items)
                        .unwrap_or_default(),
                };
                let fresh: Vec<Ticket> = done
                    .into_iter()
                    .filter(|t| t.status.category == StatusCategory::Done)
                    .filter(|t| age_of(t.status_since.as_deref().unwrap_or(&t.updated_at)) <= week)
                    .filter(|t| !page.items.iter().any(|o| o.r#ref == t.r#ref))
                    .collect();
                page.items.extend(fresh);
            }
            self.cache_put(&q.cache_key, &page);
        }
        Ok(page)
    }

    fn emit_tickets_changed(&self, projects: &[ProjectId], sources: &[String]) {
        self.emit(UiEvent::TicketsChanged { scope: Scope::All });
        for p in projects {
            self.emit(UiEvent::TicketsChanged { scope: Scope::Project { id: p.clone() } });
        }
        for id in sources {
            self.emit(UiEvent::TicketsChanged { scope: Scope::Source { id: id.clone() } });
        }
    }

    fn revalidate_tickets(&self, q: TicketQuery) {
        if !self.feeds.inflight.lock().insert(q.cache_key.clone()) {
            return;
        }
        let weak = self.me.clone();
        self.rt.spawn(async move {
            let Some(core) = weak.upgrade() else { return };
            let r = core.fetch_tickets(&q, None).await;
            core.feeds.inflight.lock().remove(&q.cache_key);
            if r.is_ok() {
                core.emit_tickets_changed(&q.projects, &q.sources);
            }
        });
    }

    async fn load_ticket_query(
        &self,
        q: &TicketQuery,
        cursor: Option<Cursor>,
        refresh: bool,
    ) -> (Option<Page<Ticket>>, bool, Option<AccountError>) {
        let err = |e: KeltaError| Some(AccountError { account_id: q.account.clone(), error: e });
        if cursor.is_some() {
            return match self.fetch_tickets(q, cursor).await {
                Ok(p) => (Some(p), false, None),
                Err(e) => (None, false, err(e)),
            };
        }
        let gate = self.feeds.fetches.lock().entry(q.cache_key.clone()).or_default().clone();
        let seen = gate.done.load(Ordering::Acquire);
        let cached: Option<(Page<Ticket>, Duration)> = self.cache_get(&q.cache_key).await;
        if !refresh && let Some((page, age)) = &cached {
            let stale = *age > self.fresh_for(&q.account);
            if stale {
                self.revalidate_tickets(q.clone());
            }
            return (Some(page.clone()), stale, None);
        }
        // A fetch that ended after this call began (another caller's) answers it too.
        let _flight = gate.lock.lock().await;
        if gate.done.load(Ordering::Acquire) != seen
            && let Some((page, _)) = self.cache_get::<Page<Ticket>>(&q.cache_key).await
        {
            return (Some(page), false, None);
        }
        match self.fetch_tickets(q, None).await {
            Ok(p) => {
                gate.done.fetch_add(1, Ordering::Release);
                (Some(p), false, None)
            }
            Err(e) => {
                let stale = cached.is_some();
                (cached.map(|(p, _)| p), stale, err(e))
            }
        }
    }

    async fn work_by_ticket(&self) -> WorkByTicket {
        let items = self.store.call(|c| q::work_open(c)).await.unwrap_or_default();
        items.into_iter().filter_map(|w| w.ticket.clone().map(|t| ((t.account, t.key), w))).collect()
    }

    /// Every review list in the provider cache (both kinds, all code-host accounts); never fetches.
    pub(crate) async fn cached_reviews(&self) -> Vec<Review> {
        let keys = self
            .review_accounts(&Scope::All)
            .iter()
            .flat_map(|a| [ReviewKind::Authored, ReviewKind::ReviewRequested].map(|k| reviews_key(a, k)))
            .collect();
        self.cache_get_many::<Vec<Review>>(keys).await.into_iter().flatten().collect()
    }

    /// Core-filled ticket fields: linked PRs and the tracker's caps.
    fn enrich(&self, i: &mut TicketItem, work: &WorkByTicket, reviews: &[Review], people: &[Person]) {
        let w = work_of(work, &i.ticket.r#ref);
        let repos = self.code_repos(&i.project_ids);
        i.prs = ticket_prs(&i.ticket.r#ref.key, w, w.and_then(|w| self.work_binding(w)), reviews, &repos);
        i.caps = self.tracker_of(&i.ticket.r#ref.account).map(|t| t.caps()).unwrap_or_default();
        self.fill_blocked(&mut i.ticket, &mut i.caps, &i.source_ids);
        i.waiting = team::ticket_waiting(i, reviews, people);
    }

    /// Every account's own user (`me()`, once per process) and base URL: the identity merge's inputs.
    async fn team_context(&self) -> (Vec<Ident>, HashMap<AccountId, String>) {
        let accounts = self.accounts_settings().accounts.clone();
        let hosts = accounts
            .iter()
            .filter_map(|(id, a)| {
                Some((id.clone(), a.effective_base_url()?.trim_end_matches('/').to_ascii_lowercase()))
            })
            .collect();
        let mut todo = Vec::new();
        for (id, a) in &accounts {
            for (side, on) in [(false, a.kind.is_tracker()), (true, a.kind.is_code_host())] {
                if on && !self.feeds.mes.lock().contains_key(&(id.clone(), side)) {
                    todo.push((id.clone(), side));
                }
            }
        }
        let got = futures::future::join_all(todo.iter().map(|(a, host)| async move {
            if *host { self.code_host_of(a)?.me().await } else { self.tracker_of(a)?.me().await }
        }))
        .await;
        // a failing account is asked again next time; its lists fail the same way
        for (key, me) in todo.into_iter().zip(got) {
            if let Ok(me) = me {
                self.feeds.mes.lock().insert(key, me);
            }
        }
        let mes = self.feeds.mes.lock();
        let mes = mes
            .iter()
            .filter(|((a, _), _)| accounts.contains_key(a))
            .map(|((a, host), u)| Ident::of(a, u, *host))
            .collect();
        (mes, hosts)
    }

    async fn people_of<'a>(
        &self,
        tickets: impl IntoIterator<Item = &'a Ticket>,
        reviews: &[Review],
    ) -> Vec<Person> {
        let (mes, hosts) = self.team_context().await;
        team::people(team::seen(tickets, reviews), mes, &hosts)
    }

    /// The scope's cached Team ticket lists; no list is fetched.
    async fn cached_tickets(&self, scope: &Scope) -> Vec<Ticket> {
        let keys =
            self.ticket_queries(scope, None, Some(Who::Anyone)).into_iter().map(|q| q.cache_key).collect();
        self.cache_get_many::<Page<Ticket>>(keys).await.into_iter().flat_map(|p| p.items).collect()
    }

    /// The tickets of every list loaded since startup, from the cache; none is fetched.
    pub(crate) async fn listed_tickets(&self) -> Vec<Ticket> {
        let keys = self.feeds.views.lock().keys().cloned().collect();
        self.cache_get_many::<Page<Ticket>>(keys).await.into_iter().flat_map(|p| p.items).collect()
    }

    /// `tracker_list`: `source_id` / `view_id` are the pane's raw picks, resolved by `list_scope`.
    pub async fn tracker_list(
        &self,
        scope: Scope,
        source_id: Option<String>,
        view_id: Option<String>,
        who: Option<Who>,
        cursor: Option<Cursor>,
        refresh: bool,
    ) -> Result<TicketPage, KeltaError> {
        self.rt.capture();
        self.check_scope(&scope)?;
        let (scope, view_id) = self.list_scope(&scope, source_id.as_deref(), view_id.as_deref());
        let queries = self.ticket_queries(&scope, view_id.as_deref(), who);
        if queries.is_empty() {
            return Ok(TicketPage { scope, view_id, ..TicketPage::default() });
        }
        let single = queries.len() == 1;
        // Several queries page together: their cursor is one provider cursor per query (cache key → cursor).
        let cursors: Option<BTreeMap<String, Cursor>> = match cursor.clone().filter(|_| !single) {
            None => None,
            Some(Cursor::Token(t)) => Some(
                serde_json::from_str(&t)
                    .map_err(|_| KeltaError::invalid("tickets cursor of another list"))?,
            ),
            Some(_) => return Err(KeltaError::invalid("tickets cursor of another list")),
        };
        let queries: Vec<TicketQuery> = match &cursors {
            Some(m) => queries.into_iter().filter(|q| m.contains_key(&q.cache_key)).collect(),
            None => queries,
        };
        let results = futures::future::join_all(queries.iter().map(|q| {
            let c = match &cursors {
                Some(m) => m.get(&q.cache_key).cloned(),
                None => cursor.clone().filter(|_| single),
            };
            self.load_ticket_query(q, c, refresh)
        }))
        .await;
        let mut pages = Vec::new();
        let mut stale = false;
        let mut errors = Vec::new();
        let mut nexts = BTreeMap::new();
        for (q, (page, s, e)) in queries.iter().zip(results) {
            stale |= s;
            if let Some(e) = e {
                errors.push(e);
            }
            if let Some(p) = page {
                if let Some(n) = p.next {
                    nexts.insert(q.cache_key.clone(), n);
                }
                pages.push((p.items, q));
            }
        }
        let next = if single || nexts.is_empty() {
            nexts.into_values().next()
        } else {
            Some(Cursor::Token(
                serde_json::to_string(&nexts).map_err(|e| KeltaError::internal(e.to_string()))?,
            ))
        };
        let work = self.work_by_ticket().await;
        let reviews = self.cached_reviews().await;
        let mut items = merge_tickets(pages, &work);
        // The scope's Team list joins in: the page's people feed the pane's person filter too.
        let team = self.cached_tickets(&scope).await;
        let people = self.people_of(items.iter().map(|i| &i.ticket).chain(&team), &reviews).await;
        for i in &mut items {
            self.enrich(i, &work, &reviews, &people);
        }
        Ok(TicketPage { items, next, stale, errors, people, scope, view_id })
    }

    /// The ticket `key` names in the lists' first pages (cached, fetched when cold), with the
    /// projects and sources of every list holding it; no work, PR or people enrichment.
    pub async fn tracker_find(&self, key: &str, account: Option<&AccountId>) -> Option<TicketItem> {
        let mut queries = self.ticket_queries(&Scope::All, None, None);
        queries.retain(|q| account.is_none_or(|a| &q.account == a));
        let results =
            futures::future::join_all(queries.iter().map(|q| self.load_ticket_query(q, None, false))).await;
        let named = |t: &Ticket| t.r#ref.key == key && account.is_none_or(|a| &t.r#ref.account == a);
        let pages = queries
            .iter()
            .zip(results)
            .filter_map(|(q, (page, _, _))| Some((page?.items.into_iter().filter(named).collect(), q)))
            .collect();
        merge_tickets(pages, &HashMap::new()).into_iter().next()
    }

    /// `tracker_search`: each list query of a scope searched by its tracker, plus its cached first page
    /// filtered by key and title (all of it for an empty `text`).
    pub async fn tracker_search(&self, scope: Scope, text: &str) -> Result<Vec<TicketItem>, KeltaError> {
        self.rt.capture();
        self.check_scope(&scope)?;
        let key = text.trim();
        let needle = key.to_lowercase();
        let queries = self.ticket_queries(&scope, None, None);
        let found = futures::future::join_all(queries.iter().map(|q| async {
            let mut items = Vec::new();
            if !key.is_empty()
                && let Ok(t) = self.tracker_of(&q.account)
                && let Ok(found) = t.search(&q.view, key).await
            {
                items = found;
            }
            // the cached page always joins in: provider searches skip keys and recently-Done tickets
            let (page, _, _) = self.load_ticket_query(q, None, false).await;
            let hit = |t: &Ticket| {
                t.r#ref.key.to_lowercase().contains(&needle) || t.title.to_lowercase().contains(&needle)
            };
            items.extend(page.map(|p| p.items).unwrap_or_default().into_iter().filter(hit));
            items
        }))
        .await;
        let pages = found.into_iter().zip(&queries);
        let work = self.work_by_ticket().await;
        let reviews = self.cached_reviews().await;
        let mut hits = merge_tickets(pages.collect(), &work);
        hits.truncate(50);
        let people = self.people_of(hits.iter().map(|i| &i.ticket), &reviews).await;
        for i in &mut hits {
            self.enrich(i, &work, &reviews, &people);
        }
        // a key outside every list (someone else's or nobody's ticket): resolve it by GET on each account
        if hits.iter().any(|h| h.ticket.r#ref.key.eq_ignore_ascii_case(key))
            || !key.contains(|c: char| c.is_ascii_digit())
            || key.contains(char::is_whitespace)
        {
            return Ok(hits);
        }
        let mut tried: Vec<AccountId> = Vec::new();
        for q in queries {
            if tried.contains(&q.account) {
                continue;
            }
            tried.push(q.account.clone());
            let probe = TicketRef { account: q.account, key: key.into(), id: key.into() };
            if let Ok(d) = self.tracker_get(&probe).await {
                hits.insert(
                    0,
                    TicketItem {
                        work_item_id: work_of(&work, &d.ticket.r#ref).map(|w| w.id.clone()),
                        ticket: d.ticket,
                        project_ids: q.projects,
                        source_ids: q.sources,
                        prs: d.prs,
                        caps: d.caps,
                        ..TicketItem::default()
                    },
                );
                break;
            }
        }
        Ok(hits)
    }

    /// `tracker_sources`: ticket sources of an account matching `query`.
    pub async fn tracker_sources(
        &self,
        account: &AccountId,
        query: &str,
    ) -> Result<Vec<SourceHit>, KeltaError> {
        self.rt.capture();
        // the core owns `view.account`: providers leave it None
        let r = self.tracker_of(account)?.sources(query).await.map(|mut hits| {
            for h in &mut hits {
                h.view.account = Some(account.clone());
            }
            hits
        });
        // `Unsupported` says nothing about the account's health
        if !matches!(&r, Err(e) if e.code == ErrorCode::Unsupported) {
            self.note_account(account, false, &r);
        }
        r
    }

    pub async fn tracker_get(&self, t: &TicketRef) -> Result<TicketDetail, KeltaError> {
        self.rt.capture();
        let r = self.tracker_of(&t.account)?.get(t).await;
        // a missing or malformed key says nothing about the account's health
        if !matches!(&r, Err(e) if matches!(e.code, ErrorCode::NotFound | ErrorCode::InvalidArgument)) {
            self.note_account(&t.account, false, &r);
        }
        let mut d = r?;
        let work = self.work_by_ticket().await;
        let w = work_of(&work, &d.ticket.r#ref);
        let projects: Vec<ProjectId> =
            self.project_for_account(&t.account).map(|p| p.id.clone()).into_iter().collect();
        let repos = self.code_repos(&projects);
        let reviews = self.cached_reviews().await;
        d.prs = ticket_prs(&t.key, w, w.and_then(|w| self.work_binding(w)), &reviews, &repos);
        d.caps = self.tracker_of(&t.account)?.caps();
        let (listed, sources) = self.cached_ticket(t, true).await.unzip();
        let sources = sources.unwrap_or_default();
        // `get` has no view: the chosen fields come from the list (#351)
        d.ticket.fields = listed.map(|x| x.fields).unwrap_or_default();
        self.fill_blocked(&mut d.ticket, &mut d.caps, &sources);
        // Sub-tasks: the provider gives each ticket, the rest is ours (like a list row).
        let people = self.people_of(d.children.iter().map(|c| &c.ticket), &reviews).await;
        for c in &mut d.children {
            *c = TicketItem {
                work_item_id: work_of(&work, &c.ticket.r#ref).map(|w| w.id.clone()),
                ticket: std::mem::take(&mut c.ticket),
                project_ids: projects.clone(),
                ..TicketItem::default()
            };
            self.enrich(c, &work, &reviews, &people);
        }
        Ok(d)
    }

    /// A project fed by a source whose binding or one of its views uses a ticket's account (active
    /// first, then open, then any).
    pub(crate) fn project_for_account(&self, account: &AccountId) -> Option<Arc<ProjectConfig>> {
        let sources: Vec<Source> = self.sources().into_iter().filter(|s| uses_account(s, account)).collect();
        let all: Vec<Arc<ProjectConfig>> = self
            .project_configs()
            .into_iter()
            .filter(|p| sources.iter().any(|s| s.projects.contains(&p.id)))
            .collect();
        let active = self.active_project();
        let open = self.open_projects();
        all.iter()
            .find(|p| p.id == active)
            .or_else(|| all.iter().find(|p| open.contains(&p.id)))
            .or(all.first())
            .cloned()
    }

    /// `tracker_columns`: the source's `tracker.columns` override, else the provider's, else by category.
    pub async fn tracker_columns(&self, source: &str) -> Result<Vec<Column>, KeltaError> {
        self.rt.capture();
        self.columns_of(&self.source(source)?.tracker).await
    }

    /// `tracker_fields` (#351): the fields the source's views can show, each id once; `Unsupported`
    /// when no view's tracker lists them (the settings then take a typed id).
    pub async fn tracker_fields(&self, source: &str) -> Result<Vec<SourceField>, KeltaError> {
        self.rt.capture();
        let b = self.source(source)?.tracker;
        let mut out: Vec<SourceField> = Vec::new();
        let mut listed = false;
        for v in &b.views {
            let account = v.account.as_ref().unwrap_or(&b.account);
            match self.tracker_of(account)?.fields(v).await {
                Ok(fs) => {
                    listed = true;
                    for f in fs {
                        if !out.iter().any(|o| o.id == f.id) {
                            out.push(f);
                        }
                    }
                }
                Err(e) if e.code == ErrorCode::Unsupported => {}
                Err(e) => return Err(e),
            }
        }
        if listed { Ok(out) } else { Err(KeltaError::unsupported("this tracker cannot list its fields")) }
    }

    async fn columns_of(&self, b: &TrackerBinding) -> Result<Vec<Column>, KeltaError> {
        if !b.columns.is_empty() {
            return Ok(b.columns.iter().enumerate().map(|(i, s)| spec_column(i, s)).collect());
        }
        match self.tracker_of(&b.account)?.columns(b).await {
            Ok(c) if !c.is_empty() => Ok(c),
            Ok(_) => Ok(default_columns()),
            Err(e) if e.code == ErrorCode::Unsupported => Ok(default_columns()),
            Err(e) => Err(e),
        }
    }

    /// Cached for the focused polling interval. Keyed per ticket + current status, not account + status:
    /// Jira/Redmine/GitLab/Linear workflows differ per project, issue type, team or role at the same status.
    pub async fn tracker_transitions(&self, t: &TicketRef) -> Result<Vec<Transition>, KeltaError> {
        self.rt.capture();
        let status = self.cached_ticket(t, false).await.map(|(x, _)| x.status.id);
        let fresh = self.focused_interval();
        if let Some((s, at, list)) = self.feeds.transitions.lock().get(t)
            && *s == status
            && at.elapsed() < fresh
        {
            return Ok(list.clone());
        }
        let r = self.tracker_of(&t.account)?.transitions(t).await;
        self.note_account(&t.account, false, &r);
        let list = r?;
        let mut cache = self.feeds.transitions.lock();
        cache.retain(|_, (_, at, _)| at.elapsed() < fresh);
        cache.insert(t.clone(), (status, Instant::now(), list.clone()));
        Ok(list)
    }

    pub async fn tracker_transition(
        &self,
        t: &TicketRef,
        transition_id: &str,
        fields: Option<serde_json::Value>,
        session: Option<&SessionId>,
    ) -> Result<kelta_proto::tracker::Ticket, KeltaError> {
        self.rt.capture();
        let tracker = self.tracker_of(&t.account)?;
        let from = self.cached_ticket(t, false).await.map(|(x, _)| x.status);
        let mut ticket = tracker.transition(t, transition_id, fields).await?;
        self.after_ticket_write(&mut ticket).await;
        self.publish_from(
            session,
            BusEvent::new(
                bus::TICKET_TRANSITIONED,
                serde_json::json!({ "ticket": t, "from": from, "to": ticket.status }),
            ),
        );
        Ok(ticket)
    }

    /// `tracker_move`: column → transition (by names, then categories); ambiguous → `Conflict`.
    /// `source` picks the columns; `None` = the board of the project bound to the ticket's account.
    pub async fn tracker_move(
        &self,
        t: &TicketRef,
        column_id: &str,
        source: Option<&str>,
    ) -> Result<kelta_proto::tracker::Ticket, KeltaError> {
        self.rt.capture();
        let binding = match source {
            Some(id) => self.source(id)?.tracker,
            None => {
                let p = self.project_for_account(&t.account).ok_or_else(|| {
                    KeltaError::not_found(format!("no project uses tracker account {}", t.account))
                })?;
                self.project_binding(&p.id).unwrap_or_default()
            }
        };
        let (label, categories, names) = match binding.columns.iter().find(|c| c.id == column_id) {
            Some(s) => (
                if s.label.is_empty() { s.id.clone() } else { s.label.clone() },
                s.categories.clone(),
                s.names.clone(),
            ),
            None => {
                let cols = self.columns_of(&binding).await?;
                let c = cols
                    .into_iter()
                    .find(|c| c.id == column_id)
                    .ok_or_else(|| KeltaError::not_found(format!("column {column_id}")))?;
                (c.name.clone(), vec![c.category], c.match_names.clone())
            }
        };
        let tracker = self.tracker_of(&t.account)?;
        let transitions = tracker.transitions(t).await?;
        let chosen = resolve_move(&transitions, &label, &categories, &names).map_err(|e| {
            if e.code == ErrorCode::NotFound {
                let url = tracker.browser_url(t);
                let mut d = e.detail.clone().unwrap_or_default();
                if let Some(o) = d.as_object_mut() {
                    o.insert("url".into(), serde_json::json!(url));
                }
                e.with_detail(d)
            } else {
                e
            }
        })?;
        self.tracker_transition(t, &chosen.id, None, None).await
    }

    pub async fn tracker_comment(
        &self,
        t: &TicketRef,
        markdown: &str,
        session: Option<&SessionId>,
    ) -> Result<(), KeltaError> {
        self.rt.capture();
        self.tracker_of(&t.account)?.comment(t, markdown).await?;
        self.publish_from(
            session,
            BusEvent::new(bus::TICKET_COMMENTED, serde_json::json!({ "ticket": t, "markdown": markdown })),
        );
        Ok(())
    }

    /// `tracker_append_body`: `markdown` after the ticket's current description.
    pub async fn tracker_append_body(&self, t: &TicketRef, markdown: &str) -> Result<(), KeltaError> {
        self.rt.capture();
        let markdown = markdown.trim();
        if markdown.is_empty() {
            return Err(KeltaError::invalid("nothing to add to the description"));
        }
        let tracker = self.tracker_of(&t.account)?;
        let body = tracker.get(t).await?.body_md;
        tracker.set_body(t, &format!("{}\n\n{markdown}", body.trim_end())).await
    }

    /// `tracker_create` (quick capture, #584): files a ticket in the first view of `project`'s tracker,
    /// like `work_create_ticket` without the link.
    pub async fn tracker_create(
        &self,
        project: &ProjectId,
        title: &str,
        body_md: &str,
    ) -> Result<Ticket, KeltaError> {
        self.rt.capture();
        let title = title.trim();
        if title.is_empty() {
            return Err(KeltaError::invalid("the ticket needs a title"));
        }
        let p =
            self.project_info(project).ok_or_else(|| KeltaError::not_found(format!("project {project}")))?;
        let none =
            || KeltaError::invalid(format!("{} has no tracker. Add one in Settings › Projects.", p.name));
        let binding = p.tracker.as_ref().ok_or_else(none)?;
        let view = binding.views.first().ok_or_else(none)?;
        self.tracker_of(view.account.as_ref().unwrap_or(&binding.account))?.create(view, title, body_md).await
    }

    /// Publish with the acting session (and its project) as event context.
    fn publish_from(&self, session: Option<&SessionId>, mut ev: BusEvent) {
        if let Some(sid) = session {
            ev = ev.with_session(sid.clone());
            if let Some(p) = self.sessions.lock().get(sid).map(|e| e.info.project_id.clone()) {
                ev = ev.with_project(p);
            }
        }
        self.publish_ev(ev);
    }

    pub async fn tracker_assign(
        &self,
        t: &TicketRef,
        who: Assignee,
    ) -> Result<kelta_proto::tracker::Ticket, KeltaError> {
        self.rt.capture();
        let mut ticket = self.tracker_of(&t.account)?.assign(t, who.clone()).await?;
        self.after_ticket_write(&mut ticket).await;
        self.publish_ev(BusEvent::new(
            bus::TICKET_ASSIGNED,
            serde_json::json!({ "ticket": t, "assignee": who }),
        ));
        Ok(ticket)
    }

    /// The assignee picker's users (Tickets T8).
    pub async fn tracker_assignable_users(
        &self,
        t: &TicketRef,
        query: &str,
    ) -> Result<Vec<kelta_proto::tracker::User>, KeltaError> {
        self.rt.capture();
        self.tracker_of(&t.account)?.assignable_users(t, query).await
    }

    /// The priority picker's choices, highest first (Tickets T8).
    pub async fn tracker_priorities(&self, t: &TicketRef) -> Result<Vec<String>, KeltaError> {
        self.rt.capture();
        self.tracker_of(&t.account)?.priorities(t).await
    }

    pub async fn tracker_set_priority(
        &self,
        t: &TicketRef,
        priority: &str,
    ) -> Result<kelta_proto::tracker::Ticket, KeltaError> {
        self.rt.capture();
        let mut ticket = self.tracker_of(&t.account)?.set_priority(t, priority).await?;
        self.after_ticket_write(&mut ticket).await;
        Ok(ticket)
    }

    /// The blocked marker of a ticket (#348): the first of `source_ids` (with none, of the account's
    /// sources) that sets one, else the provider's default.
    fn blocked_marker(
        &self,
        account: &AccountId,
        tracker: &dyn Tracker,
        source_ids: &[String],
    ) -> BlockedMarker {
        let mine = |s: &&Source| {
            if source_ids.is_empty() { uses_account(s, account) } else { source_ids.contains(&s.id) }
        };
        let sources = self.sources();
        sources
            .iter()
            .filter(mine)
            .find_map(|s| s.blocked.clone())
            .unwrap_or_else(|| BlockedMarker::default_for(tracker.kind()))
    }

    /// Core-filled blocked fields: `ticket.blocked` by the source's marker, and `caps.block`.
    fn fill_blocked(&self, ticket: &mut Ticket, caps: &mut TrackerCaps, source_ids: &[String]) {
        let Ok(tracker) = self.tracker_of(&ticket.r#ref.account) else { return };
        let m = self.blocked_marker(&ticket.r#ref.account, tracker.as_ref(), source_ids);
        ticket.blocked = m.on(ticket);
        caps.block = m.writable(tracker.kind());
    }

    /// `tracker_set_blocked` (#348): a status marker moves the ticket (to a blocked status, or back
    /// to in progress, else to do); a flag or label goes through the provider.
    pub async fn tracker_set_blocked(&self, t: &TicketRef, blocked: bool) -> Result<Ticket, KeltaError> {
        self.rt.capture();
        let tracker = self.tracker_of(&t.account)?;
        let sources = self.cached_ticket(t, true).await.map(|(_, s)| s).unwrap_or_default();
        let marker = self.blocked_marker(&t.account, tracker.as_ref(), &sources);
        let ticket = if marker == BlockedMarker::Status {
            let ts = tracker.transitions(t).await?;
            let to = if blocked {
                ts.iter().find(|x| is_blocked_status(&x.to.name))
            } else {
                [StatusCategory::InProgress, StatusCategory::Todo]
                    .iter()
                    .find_map(|c| ts.iter().find(|x| x.to.category == *c && !is_blocked_status(&x.to.name)))
            };
            let to = to.ok_or_else(|| {
                KeltaError::not_found(if blocked {
                    "No transition to a blocked status"
                } else {
                    "No transition out of the blocked status"
                })
            })?;
            self.tracker_transition(t, &to.id, None, None).await?
        } else {
            let mut ticket = tracker.set_blocked(t, &marker, blocked).await?;
            self.after_ticket_write(&mut ticket).await;
            ticket
        };
        Ok(ticket)
    }

    /// MCP `close_ticket`: the provider's close, then the cached rows like any write.
    pub async fn tracker_close(&self, t: &TicketRef) -> Result<Ticket, KeltaError> {
        self.rt.capture();
        let mut ticket = self.tracker_of(&t.account)?.close(t).await?;
        self.after_ticket_write(&mut ticket).await;
        Ok(ticket)
    }

    /// A ticket from the cached view pages (the first found). `sources`: read every view and return
    /// the sources of all that list it (the views are a map: only the union is stable); else stop at
    /// the first hit, its sources only.
    pub(crate) async fn cached_ticket(&self, t: &TicketRef, sources: bool) -> Option<(Ticket, Vec<String>)> {
        let keys: Vec<(String, Vec<String>, bool)> = self
            .feeds
            .views
            .lock()
            .values()
            .filter(|q| q.account == t.account)
            .map(|q| (q.cache_key.clone(), q.sources.clone(), !q.view.fields.is_empty()))
            .collect();
        let mut found: Option<(Ticket, Vec<String>)> = None;
        let mut with_fields = false;
        for (k, ids, chosen) in keys {
            if let Some((page, _)) = self.cache_get::<Page<Ticket>>(&k).await
                && let Some(x) = page.items.into_iter().find(|x| &x.r#ref == t)
            {
                // the copy listed with chosen fields wins, whatever the map's order (#351)
                let e = found.get_or_insert_with(|| (x.clone(), Vec::new()));
                if chosen && !with_fields {
                    with_fields = true;
                    e.0 = x;
                }
                e.1.extend(ids);
                if !sources {
                    break;
                }
            }
        }
        found
    }

    /// After a write, before its bus event: patch cached pages and notify views (the event's
    /// [`Core::on_ticket_written`] refreshes the account; patching first keeps that fetch last).
    async fn after_ticket_write(&self, ticket: &mut Ticket) {
        // the provider's raw `blocked` is not the source's marker (#348)
        let (listed, sources) = self.cached_ticket(&ticket.r#ref, true).await.unzip();
        let sources = sources.unwrap_or_default();
        // a write answers without the chosen fields (no view): keep the listed ones until the refresh (#351)
        if let Some(x) = listed.filter(|_| ticket.fields.is_empty()) {
            ticket.fields = x.fields;
        }
        if let Ok(tracker) = self.tracker_of(&ticket.r#ref.account) {
            ticket.blocked =
                self.blocked_marker(&ticket.r#ref.account, tracker.as_ref(), &sources).on(ticket);
        }
        let ticket = &*ticket;
        self.feeds.transitions.lock().remove(&ticket.r#ref);
        let queries: Vec<TicketQuery> =
            self.feeds.views.lock().values().filter(|q| q.account == ticket.r#ref.account).cloned().collect();
        let (mut projects, mut sources) = (Vec::new(), Vec::new());
        for q in queries {
            if let Some((mut page, _)) = self.cache_get::<Page<Ticket>>(&q.cache_key).await {
                let mut hit = false;
                for x in page.items.iter_mut().filter(|x| x.r#ref == ticket.r#ref) {
                    *x = ticket.clone();
                    hit = true;
                }
                if hit {
                    self.cache_put(&q.cache_key, &page);
                }
            }
            projects.extend(q.projects.clone());
            sources.extend(q.sources.clone());
        }
        self.emit_tickets_changed(&projects, &sources);
    }

    /// `ticket.transitioned` / `ticket.assigned` from anywhere (`tracker_*`, the work saga,
    /// plugins): refresh the account's subscribed lists now instead of at the next poll.
    // shortcut: only subscribed lists refresh, upgrade = patch cached rows like tracker_*
    pub(crate) fn on_ticket_written(&self, payload: &serde_json::Value) {
        // a `TicketRef`, or a whole `Ticket` (plugin actions)
        let t = payload.get("ticket").map(|v| v.get("ref").unwrap_or(v));
        if let Some(Ok(t)) = t.cloned().map(serde_json::from_value::<TicketRef>) {
            self.scheduler.kick(Some(t.account));
        }
    }

    // =========================================================================================
    // Reviews
    // =========================================================================================

    /// Code-host accounts behind a scope: the repo bindings of the project (or of the source's
    /// projects), or every configured one.
    pub fn review_accounts(&self, scope: &Scope) -> Vec<AccountId> {
        let hosts = |id: &ProjectId| -> Vec<AccountId> {
            let p = self.cfg.project(id);
            p.iter()
                .flat_map(|p| &p.repos)
                .filter_map(|r| r.code_host.as_ref().map(|c| c.account.clone()))
                .collect()
        };
        let mut out: Vec<AccountId> = match scope {
            Scope::Project { id } => hosts(id),
            Scope::Source { .. } => {
                self.scope_projects(scope).unwrap_or_default().iter().flat_map(hosts).collect()
            }
            Scope::All => self
                .accounts_settings()
                .accounts
                .iter()
                .filter(|(_, a)| a.kind.is_code_host())
                .map(|(id, _)| id.clone())
                .collect(),
        };
        out.sort();
        out.dedup();
        out
    }

    /// The projects a scope narrows to (`None` = all).
    fn scope_projects(&self, scope: &Scope) -> Option<Vec<ProjectId>> {
        match scope {
            Scope::Project { id } => Some(vec![id.clone()]),
            Scope::Source { id } => Some(self.source(id).map(|s| s.projects).unwrap_or_default()),
            Scope::All => None,
        }
    }

    pub(crate) fn review_bindings(&self) -> Vec<(AccountId, String, ProjectId)> {
        self.project_configs()
            .iter()
            .flat_map(|p| {
                p.repos
                    .iter()
                    .filter_map(|r| {
                        r.code_host.as_ref().map(|c| (c.account.clone(), c.repo.clone(), p.id.clone()))
                    })
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    /// Team's reach: the repo bindings of the projects `scope` narrows to that some ticket source
    /// feeds ("Other projects" never count).
    pub fn team_repos(&self, scope: &Scope) -> Vec<(AccountId, String, ProjectId)> {
        let fed: HashSet<ProjectId> = self.sources().into_iter().flat_map(|s| s.projects).collect();
        let ids = self.scope_projects(scope);
        self.review_bindings()
            .into_iter()
            .filter(|(_, _, p)| fed.contains(p) && ids.as_ref().is_none_or(|ids| ids.contains(p)))
            .collect()
    }

    fn team_accounts(&self, scope: &Scope) -> Vec<AccountId> {
        let mut out: Vec<AccountId> = self.team_repos(scope).into_iter().map(|(a, _, _)| a).collect();
        out.sort();
        out.dedup();
        out
    }

    async fn fetch_reviews(&self, account: &AccountId, kind: ReviewKind) -> Result<Vec<Review>, KeltaError> {
        let host = self.code_host_of(account)?;
        let rs = &self.accounts_settings().reviews;
        // Authored always includes drafts: reviewing on GitHub means a draft PR (B6). Team too: Reviews
        // folds them into Team drafts (#401).
        let include_drafts = matches!(kind, ReviewKind::Authored | ReviewKind::Team) || rs.include_drafts;
        let query = ReviewQuery { kind, include_team: rs.include_team_requests, include_drafts };
        let r = if kind == ReviewKind::Team {
            let mut repos: Vec<String> = self
                .team_repos(&Scope::All)
                .into_iter()
                .filter(|(a, _, _)| a == account)
                .map(|(_, r, _)| r)
                .collect();
            repos.sort();
            repos.dedup();
            host.list_open(&repos, include_drafts).await
        } else {
            host.list_reviews(&query).await
        };
        self.note_account(account, true, &r);
        let mut list = r?;
        if let Ok(re) = regex::Regex::new(&rs.ticket_key_regex) {
            for x in list.iter_mut().filter(|x| x.linked_tickets.is_empty()) {
                let hay = format!("{} {}", x.source_branch, x.title);
                let mut keys: Vec<String> = re.find_iter(&hay).map(|m| m.as_str().to_owned()).collect();
                keys.dedup();
                x.linked_tickets = keys;
            }
        }
        self.cache_put(&reviews_key(account, kind), &list);
        match kind {
            ReviewKind::ReviewRequested => self.diff_requested(account, &list).await?,
            ReviewKind::Authored => {
                // Assigned PRs are Mine rows only: no events, notifications or work-item joins.
                let own: Vec<Review> = list.iter().filter(|r| !r.assigned).cloned().collect();
                for gone in self.diff_authored(account, &own) {
                    self.pr_left_open(&gone).await;
                }
                self.join_work_prs(account, &own).await;
            }
            // Team raises no events: For me and Mine already do for what concerns me.
            ReviewKind::Team => {}
        }
        Ok(list)
    }

    /// `seen_reviews`: the first poll of an account in this process fills silently; afterwards a
    /// new key (or a new head after my review) → `pr.review_requested` + notification.
    async fn diff_requested(&self, account: &AccountId, list: &[Review]) -> Result<(), KeltaError> {
        let primed = self.feeds.primed.lock().contains(account);
        let acc = account.clone();
        let reviews = list.to_vec();
        let fresh: Vec<Review> = self
            .store
            .call(move |c| {
                let rows = q::seen_reviews(c, acc.as_str())?;
                let known: HashMap<(String, u64), String> =
                    rows.into_iter().map(|r| ((r.repo, r.number), r.head_sha)).collect();
                let mut out = Vec::new();
                for r in &reviews {
                    let k = (r.r#ref.repo.clone(), r.r#ref.number);
                    let row = SeenReviewRow {
                        account: acc.to_string(),
                        repo: r.r#ref.repo.clone(),
                        number: r.r#ref.number,
                        head_sha: r.head_sha.clone(),
                        first_seen: kelta_proto::now_rfc3339(),
                    };
                    match known.get(&k) {
                        None => {
                            q::seen_review_put(c, &row)?;
                            if primed {
                                out.push(r.clone());
                            }
                        }
                        Some(head) if head != &r.head_sha => {
                            q::seen_review_put(c, &row)?;
                            let reviewed = matches!(
                                r.my_state,
                                Some(
                                    MyReviewState::Approved
                                        | MyReviewState::ChangesRequested
                                        | MyReviewState::Commented
                                )
                            );
                            if primed && reviewed {
                                out.push(r.clone());
                            }
                        }
                        Some(_) => {}
                    }
                }
                Ok(out)
            })
            .await?;
        self.feeds.primed.lock().insert(account.clone());
        if fresh.is_empty() {
            return Ok(());
        }
        let bindings = self.review_bindings();
        let mut new_keys = Vec::new();
        for r in &fresh {
            new_keys.push(r.r#ref.clone());
            let project = bindings
                .iter()
                .find(|(a, repo, _)| a == account && repo.eq_ignore_ascii_case(&r.r#ref.repo))
                .map(|(_, _, p)| p.clone());
            let mut ev = BusEvent::new(bus::PR_REVIEW_REQUESTED, serde_json::json!({ "review": r }));
            if let Some(p) = &project {
                ev = ev.with_project(p.clone());
            }
            self.publish_ev(ev);
            self.review_notify(NotifyKind::ReviewRequested, "Review requested", r, project);
        }
        self.emit(UiEvent::ReviewsChanged { scope: Scope::All, new_keys: new_keys.clone() });
        let mut projects: Vec<ProjectId> = bindings
            .iter()
            .filter(|(a, repo, _)| {
                a == account && fresh.iter().any(|r| repo.eq_ignore_ascii_case(&r.r#ref.repo))
            })
            .map(|(_, _, p)| p.clone())
            .collect();
        projects.dedup();
        for p in projects {
            self.emit(UiEvent::ReviewsChanged {
                scope: Scope::Project { id: p },
                new_keys: new_keys.clone(),
            });
        }
        Ok(())
    }

    /// Authored PRs: CI / decision / head changes → `pr.*` (silent first poll). Returns the PRs
    /// that left the open list (merged or closed: the caller asks the host which).
    fn diff_authored(&self, account: &AccountId, list: &[Review]) -> Vec<ReviewRef> {
        let prev = {
            let mut m = self.feeds.authored.lock();
            m.insert(account.clone(), list.iter().map(|r| (r.r#ref.clone(), r.clone())).collect())
        };
        let Some(prev) = prev else { return Vec::new() };
        let gone = prev.keys().filter(|k| !list.iter().any(|r| &r.r#ref == *k)).cloned().collect();
        let bindings = self.review_bindings();
        for r in list {
            let Some(p) = prev.get(&r.r#ref) else { continue };
            let project = bindings
                .iter()
                .find(|(a, repo, _)| a == account && repo.eq_ignore_ascii_case(&r.r#ref.repo))
                .map(|(_, _, p)| p.clone());
            let with = |ev: BusEvent| match &project {
                Some(p) => ev.with_project(p.clone()),
                None => ev,
            };
            let mut changes = Vec::new();
            if r.ci != p.ci {
                changes.push("ci");
                self.publish_ev(with(BusEvent::new(
                    bus::PR_CI_CHANGED,
                    serde_json::json!({ "review": r, "state": r.ci, "previous": p.ci }),
                )));
                if matches!(r.ci, CiState::Success | CiState::Failure | CiState::Error) {
                    let failing = r.ci != CiState::Success;
                    let s = WorkStatus::ReviewReady {
                        pr: r.r#ref.number,
                        url: r.url.clone(),
                        ci: Some(r.ci),
                        check: failing.then(|| r.failed_check_names.first().cloned()).flatten(),
                    };
                    let url = r.url.clone();
                    self.store.exec("work ci event", move |c| q::work_event_for_pr(c, &url, &s));
                }
                if matches!(r.ci, CiState::Failure | CiState::Error) {
                    self.review_notify(NotifyKind::CiFailedMine, "CI failed", r, project.clone());
                }
            }
            if r.decision != p.decision {
                changes.push("decision");
                match r.decision {
                    Some(ReviewDecision::Approved) => {
                        self.publish_ev(with(BusEvent::new(
                            bus::PR_APPROVED,
                            serde_json::json!({ "review": r, "linked_tickets": r.linked_tickets }),
                        )));
                        self.review_notify(NotifyKind::PrApproved, "PR approved", r, project.clone());
                    }
                    Some(ReviewDecision::ChangesRequested) => {
                        self.publish_ev(with(BusEvent::new(
                            bus::PR_CHANGES_REQUESTED,
                            serde_json::json!({ "review": r, "linked_tickets": r.linked_tickets }),
                        )));
                        self.review_notify(
                            NotifyKind::PrChangesRequested,
                            "Changes requested",
                            r,
                            project.clone(),
                        );
                    }
                    _ => {}
                }
            }
            if r.draft != p.draft {
                changes.push("draft");
            }
            if r.waiting_on != p.waiting_on {
                changes.push("reviewers");
            }
            if r.head_sha != p.head_sha {
                changes.push("head");
            }
            if !changes.is_empty() {
                self.publish_ev(with(BusEvent::new(
                    bus::PR_UPDATED,
                    serde_json::json!({ "review": r, "changes": changes }),
                )));
            }
        }
        gone
    }

    /// A PR is not in the authored open list: one `get` tells merged / closed, published once
    /// as `pr.merged` / `pr.closed` (kelta-work moves the work item, FLOW §4.6).
    async fn pr_left_open(&self, r: &ReviewRef) {
        if self.feeds.ended.lock().contains(r) {
            return;
        }
        let d = match self.review_get(r).await {
            Ok(d) => d,
            Err(e) => {
                tracing::warn!(pr = %format!("{}#{}", r.repo, r.number), error = %e.message, "PR state check failed");
                return;
            }
        };
        let name = match d.state {
            PrState::Merged => bus::PR_MERGED,
            PrState::Closed => bus::PR_CLOSED,
            PrState::Open => return,
        };
        if !self.feeds.ended.lock().insert(r.clone()) {
            return;
        }
        let mut ev = BusEvent::new(
            name,
            serde_json::json!({ "review": d.review, "linked_tickets": d.review.linked_tickets }),
        );
        if let Some((_, _, p)) = self
            .review_bindings()
            .into_iter()
            .find(|(a, repo, _)| a == &r.account && repo.eq_ignore_ascii_case(&r.repo))
        {
            ev = ev.with_project(p);
        }
        if name == bus::PR_MERGED {
            let (url, s) = (d.review.url.clone(), WorkStatus::Merged { sha: d.merge_sha });
            self.store.exec("work merged event", move |c| q::work_event_for_pr(c, &url, &s));
        }
        self.publish_ev(ev);
    }

    /// The code-host repos of `projects`.
    fn code_repos(&self, projects: &[ProjectId]) -> Vec<String> {
        projects
            .iter()
            .filter_map(|id| self.cfg.project(id))
            .flat_map(|p| {
                p.repos
                    .iter()
                    .filter_map(|r| r.code_host.as_ref().map(|c| c.repo.clone()))
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    /// `(account, repo)` of the code host bound to a work item's repo.
    fn work_binding(&self, w: &WorkItem) -> Option<(AccountId, String)> {
        let p = self.cfg.project(&w.project_id)?;
        let ch = p.repos.iter().find(|r| r.id == w.repo_id)?.code_host.clone()?;
        Some((ch.account, ch.repo))
    }

    /// Branch join (FLOW §3.1): an authored PR whose head is an active item's branch is that
    /// item's PR (Claude ran `gh pr create`, or the web UI): `pr_url` backfill + `on_pr`, once.
    async fn join_work_prs(&self, account: &AccountId, list: &[Review]) {
        let items = self.store.call(|c| q::work_open(c)).await.unwrap_or_default();
        for w in items.iter().filter(|w| w.pr_url.is_none() && w.state == WorkState::Active) {
            let Some((acc, repo)) = self.work_binding(w) else { continue };
            let hit = list.iter().find(|r| {
                &acc == account && r.r#ref.repo.eq_ignore_ascii_case(&repo) && r.source_branch == w.branch
            });
            if let Some(r) = hit
                && let Err(e) = self.work.link_pr(&w.id, r).await
            {
                tracing::warn!(work = %w.id, error = %e.message, "PR not linked to its work item");
            }
        }
    }

    /// Keeps the set of unfinished work items with an open PR, or active and still waiting for theirs
    /// (from `work.updated`); a change of their projects re-subscribes Authored. So the branch join and
    /// the outcomes (#666) run with no pane open and whatever `app.tracker_views` says.
    pub(crate) fn note_work_pr(&self, w: &WorkItem) {
        let open = w.state != WorkState::Finished
            && !w.state.pr_done()
            && (w.pr_url.is_some() || w.state == WorkState::Active);
        let changed = {
            let mut m = self.feeds.pr_items.lock();
            if open {
                m.insert(w.id.clone(), w.project_id.clone()).as_ref() != Some(&w.project_id)
            } else {
                m.remove(&w.id).is_some()
            }
        };
        if changed {
            self.resubscribe();
        }
    }

    /// Startup and Now open (FLOW §3.6): every unfinished work item whose PR is not in its
    /// account's authored open list gets one `get`, so a merge while Kelta was closed is seen;
    /// then Released for merged items whose merge sha a local tag now contains (#666), then claims no
    /// live run will release are finished (#444).
    pub async fn check_work_prs(&self) -> Result<(), KeltaError> {
        self.rt.capture();
        self.work.ensure_listener();
        let items = self.store.call(|c| q::work_open(c)).await?;
        let mut open: HashMap<AccountId, Vec<Review>> = HashMap::new();
        for w in &items {
            self.note_work_pr(w);
        }
        for w in items.iter().filter(|w| !w.state.pr_done()) {
            let (Some(url), Some((account, repo))) = (&w.pr_url, self.work_binding(w)) else { continue };
            if !open.contains_key(&account) {
                match self.fetch_reviews(&account, ReviewKind::Authored).await {
                    Ok(list) => open.insert(account.clone(), list),
                    Err(_) => continue, // account error already noted; the next check retries
                };
            }
            if open.get(&account).is_some_and(|l| l.iter().any(|r| &r.url == url)) {
                continue;
            }
            // shortcut: the PR number is the last URL segment (GitHub /pull/n, GitLab /merge_requests/n).
            let Some(number) = pr_number(url) else { continue };
            self.pr_left_open(&ReviewRef { account, repo, number }).await;
        }
        self.check_releases().await;
        self.work.finish_stale_claims().await
    }

    fn review_notify(&self, kind: NotifyKind, title: &'static str, r: &Review, project: Option<ProjectId>) {
        let settings = self.accounts_settings();
        if !settings.app.tracker_views
            || !crate::notifier::should_notify(
                kind,
                &settings.notifications,
                self.bridge.window_state(),
                false,
                crate::notifier::local_minute_of_day(),
            )
        {
            return;
        }
        self.deliver(Notification {
            title: kelta_proto::i18n::tr(settings.app.language, title).to_owned(),
            body: Some(format!("{}#{} {}", r.r#ref.repo, r.r#ref.number, r.title)),
            urgency: Urgency::Normal,
            project_id: project,
            session_id: None,
            run_id: None,
        });
    }

    fn revalidate_reviews(&self, account: AccountId, kind: ReviewKind) {
        let key = reviews_key(&account, kind);
        if !self.feeds.inflight.lock().insert(key.clone()) {
            return;
        }
        let weak = self.me.clone();
        self.rt.spawn(async move {
            let Some(core) = weak.upgrade() else { return };
            let r = core.fetch_reviews(&account, kind).await;
            core.feeds.inflight.lock().remove(&key);
            if r.is_ok() {
                core.emit_reviews_changed(&account);
            }
        });
    }

    fn emit_reviews_changed(&self, account: &AccountId) {
        self.emit(UiEvent::ReviewsChanged { scope: Scope::All, new_keys: vec![] });
        let mut projects: Vec<ProjectId> =
            self.review_bindings().into_iter().filter(|(a, _, _)| a == account).map(|(_, _, p)| p).collect();
        projects.dedup();
        for p in projects {
            self.emit(UiEvent::ReviewsChanged { scope: Scope::Project { id: p }, new_keys: vec![] });
        }
    }

    async fn load_reviews(
        &self,
        account: &AccountId,
        kind: ReviewKind,
        refresh: bool,
    ) -> (Option<Vec<Review>>, bool, Option<AccountError>) {
        let cached: Option<(Vec<Review>, Duration)> = self.cache_get(&reviews_key(account, kind)).await;
        if !refresh && let Some((list, age)) = &cached {
            let stale = *age > self.fresh_for(account);
            if stale {
                self.revalidate_reviews(account.clone(), kind);
            }
            return (Some(list.clone()), stale, None);
        }
        match self.fetch_reviews(account, kind).await {
            Ok(l) => (Some(l), false, None),
            Err(e) => {
                let stale = cached.is_some();
                (cached.map(|(l, _)| l), stale, Some(AccountError { account_id: account.clone(), error: e }))
            }
        }
    }

    /// `review_list` (page form).
    pub async fn review_page(
        &self,
        scope: Scope,
        kind: ReviewKind,
        refresh: bool,
    ) -> Result<ReviewPage, KeltaError> {
        self.rt.capture();
        self.check_scope(&scope)?;
        let accounts =
            if kind == ReviewKind::Team { self.team_accounts(&scope) } else { self.review_accounts(&scope) };
        let results =
            futures::future::join_all(accounts.iter().map(|a| self.load_reviews(a, kind, refresh))).await;
        let rs = self.accounts_settings().reviews.clone();
        let (allow, deny) = (globs(&rs.repos_allow), globs(&rs.repos_deny));
        let bindings = self.review_bindings();
        let mut all = Vec::new();
        let mut stale = false;
        let mut errors = Vec::new();
        for (list, s, e) in results {
            stale |= s;
            if let Some(e) = e {
                errors.push(e);
            }
            all.extend(list.unwrap_or_default());
        }
        all.retain(|r| {
            allow.as_ref().is_none_or(|g| g.is_match(&r.r#ref.repo))
                && !deny.as_ref().is_some_and(|g| g.is_match(&r.r#ref.repo))
        });
        if kind == ReviewKind::Team {
            let team = self.team_repos(&scope);
            all.retain(|r| {
                team.iter()
                    .any(|(a, repo, _)| a == &r.r#ref.account && repo.eq_ignore_ascii_case(&r.r#ref.repo))
            });
        } else if let Some(ids) = self.scope_projects(&scope) {
            all.retain(|r| {
                bindings.iter().any(|(a, repo, p)| {
                    ids.contains(p) && a == &r.r#ref.account && repo.eq_ignore_ascii_case(&r.r#ref.repo)
                })
            });
        }
        all.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        if kind != ReviewKind::Team {
            let stamps = self.reviewed_stamps().await;
            all.iter_mut().for_each(|r| fill_reviewed_head(r, &stamps));
        }
        if kind == ReviewKind::Authored {
            // Mine: the PRs waiting on me first (stable, so newest first within each half).
            all.sort_by_key(|r| !needs_me(r));
        }
        if kind == ReviewKind::Authored {
            let nudges = self.store.call(|c| q::nudges(c)).await.unwrap_or_default();
            all.iter_mut()
                .for_each(|r| r.nudged_at = nudges.get(&(r.r#ref.repo.clone(), r.r#ref.number)).cloned());
        }
        let tickets = self.cached_tickets(&scope).await;
        let people = self.people_of(&tickets, &all).await;
        let mut items = merge_reviews(all, &bindings);
        let by_key = team::by_key(&tickets);
        for i in &mut items {
            i.waiting = team::review_row_waiting(&i.review, &by_key, &people);
        }
        Ok(ReviewPage { items, stale, errors })
    }

    pub async fn review_get(&self, r: &ReviewRef) -> Result<ReviewDetail, KeltaError> {
        self.rt.capture();
        let mut res = self.code_host_of(&r.account)?.get(r).await;
        self.note_account(&r.account, true, &res);
        if let Ok(d) = &mut res {
            fill_reviewed_head(&mut d.review, &self.reviewed_stamps().await);
        }
        res
    }

    /// Heads Louis approved in Kelta (`seen_reviews.reviewed_sha`).
    async fn reviewed_stamps(&self) -> HashMap<(String, String, u64), String> {
        self.store.call(|c| q::reviewed_shas(c)).await.unwrap_or_default()
    }

    async fn after_review_write(&self, r: &ReviewRef) {
        self.emit_reviews_changed(&r.account);
        self.scheduler.kick(Some(r.account.clone()));
    }

    pub async fn review_approve(&self, r: &ReviewRef, head_sha: &str) -> Result<(), KeltaError> {
        self.rt.capture();
        self.code_host_of(&r.account)?.approve(r, head_sha).await?;
        let (rr, sha) = (r.clone(), head_sha.to_owned());
        if let Err(e) = self.store.call(move |c| q::seen_review_stamp(c, &rr, &sha)).await {
            tracing::warn!(error = %e.message, "reviewed head not stamped");
        }
        self.after_review_write(r).await;
        Ok(())
    }

    pub async fn review_comment(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError> {
        self.rt.capture();
        self.code_host_of(&r.account)?.comment(r, body).await?;
        self.after_review_write(r).await;
        Ok(())
    }

    /// Mark ready for review (`draft` false) or back to draft.
    pub async fn review_set_draft(&self, r: &ReviewRef, draft: bool) -> Result<(), KeltaError> {
        self.rt.capture();
        self.code_host_of(&r.account)?.set_draft(r, draft).await?;
        self.after_review_write(r).await;
        Ok(())
    }

    pub async fn review_request_changes(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError> {
        self.rt.capture();
        self.code_host_of(&r.account)?.request_changes(r, body).await?;
        self.after_review_write(r).await;
        Ok(())
    }

    /// Nudges the reviewers of my PR: re-requests `who` (its `waiting_on`; `comment` `None`) or
    /// posts `comment`. One nudge per PR per 24 h, kept in `nudges` across restarts.
    pub async fn review_nudge(
        &self,
        r: &ReviewRef,
        who: &[String],
        comment: Option<&str>,
    ) -> Result<(), KeltaError> {
        self.rt.capture();
        let key = (r.repo.clone(), r.number);
        let last = self.store.call(|c| q::nudges(c)).await?.remove(&key);
        if last.is_some_and(|at| age_of(&at) < NUDGE_COOLDOWN) {
            return Err(KeltaError::invalid("already nudged in the last 24 h"));
        }
        let host = self.code_host_of(&r.account)?;
        match comment {
            Some(body) => host.post_note(r, body).await?,
            None if who.is_empty() => return Err(KeltaError::invalid("this pull request waits on nobody")),
            None => drop(host.rerequest_review(r, who).await?),
        }
        let rr = r.clone();
        self.store.call(move |c| q::nudge_put(c, &rr, &kelta_proto::now_rfc3339())).await?;
        self.after_review_write(r).await;
        Ok(())
    }

    // ---- Next up (#145): local, no tracker call -------------------------------------------------

    pub async fn next_up_list(&self) -> Result<NextUp, KeltaError> {
        self.store.call(|c| q::next_up(c)).await
    }

    pub async fn next_up_put(&self, item: NextUpItem) -> Result<(), KeltaError> {
        self.store.call(move |c| q::next_up_put(c, &item)).await
    }

    pub async fn next_up_remove(&self, ticket: TicketRef) -> Result<(), KeltaError> {
        self.store.call(move |c| q::next_up_remove(c, &ticket)).await
    }

    pub async fn ticket_seen(&self, tickets: Vec<TicketRef>) -> Result<(), KeltaError> {
        self.store.call(move |c| q::ticket_seen(c, &tickets)).await
    }

    // =========================================================================================
    // Subscriptions
    // =========================================================================================

    fn policy_for(&self, account: &AccountId, s: &Settings) -> IntervalPolicy {
        let acc = s.accounts.get(account);
        // Bitbucket has no change gate and review polling costs ~50 requests (limit ~1000/h).
        let floor = match acc.map(|a| a.kind) {
            Some(AccountKind::Redmine) => 60,
            Some(AccountKind::Bitbucket) => 300,
            _ => 0,
        };
        IntervalPolicy::from_settings(&s.polling, floor, acc.and_then(|a| a.poll_secs))
    }

    /// Recompute subscriptions: visible panes of the active and detached tabs + notification rules.
    /// A global view on screen (the `global` layout's active tab, `None` = a project) is polled like a pane.
    pub(crate) fn resubscribe(&self) {
        let s = self.accounts_settings();
        let active = self.active_project();
        let contents: Vec<PaneContent> = {
            let layouts = self.layouts.lock();
            let global = ProjectId::new(ProjectId::GLOBAL);
            layouts
                .iter()
                .flat_map(|(p, l)| {
                    let shown = *p == active || (*p == global && l.active_tab.is_some());
                    crate::layout::visible_contents(l, shown)
                })
                .collect()
        };
        let mut want: BTreeMap<SubKey, IntervalPolicy> = BTreeMap::new();
        let tickets = |scope: &Scope,
                       view: Option<&str>,
                       who: Option<Who>,
                       want: &mut BTreeMap<SubKey, IntervalPolicy>| {
            for q in self.ticket_queries(scope, view, who) {
                if s.accounts.contains_key(&q.account) {
                    let p = self.policy_for(&q.account, &s);
                    want.insert(SubKey { account: q.account, query: q.cache_key, review: None }, p);
                }
            }
        };
        let reviews =
            |accounts: Vec<AccountId>, kinds: &[ReviewKind], want: &mut BTreeMap<SubKey, IntervalPolicy>| {
                for a in accounts {
                    if !s.accounts.get(&a).is_some_and(|x| x.kind.is_code_host()) {
                        continue;
                    }
                    for k in kinds {
                        want.insert(
                            SubKey { account: a.clone(), query: reviews_key(&a, *k), review: Some(*k) },
                            self.policy_for(&a, &s),
                        );
                    }
                }
            };
        let both = [ReviewKind::ReviewRequested, ReviewKind::Authored];
        for c in &contents {
            match c {
                PaneContent::Tickets { scope, view_id, who, source_id, .. } => {
                    // the queries `tracker_list` loads for this pane
                    let (scope, view) = self.list_scope(scope, source_id.as_deref(), view_id.as_deref());
                    tickets(&scope, view.as_deref(), *who, &mut want)
                }
                PaneContent::Reviews { scope, .. } => {
                    reviews(self.review_accounts(scope), &both, &mut want);
                    // Team only while a Reviews pane shows it (#401: every section is on one list).
                    reviews(self.team_accounts(scope), &[ReviewKind::Team], &mut want);
                }
                PaneContent::Inbox { .. } => {
                    // Now reads `tracker_list(All, None, Mine)`: poll that cache key
                    tickets(&Scope::All, None, Some(Who::Mine), &mut want);
                    reviews(self.review_accounts(&Scope::All), &both, &mut want);
                }
                _ => {}
            }
        }
        // Own work-item PRs stay visible whatever panes are shown (B7).
        let pr_projects: HashSet<ProjectId> = self.feeds.pr_items.lock().values().cloned().collect();
        let pr_accounts =
            self.review_bindings().into_iter().filter(|(_, _, p)| pr_projects.contains(p)).map(|(a, _, _)| a);
        reviews(pr_accounts.collect(), &[ReviewKind::Authored], &mut want);
        let n = &s.notifications;
        if n.enabled {
            let mut kinds = Vec::new();
            if n.review_requested {
                kinds.push(ReviewKind::ReviewRequested);
            }
            if n.ci_failed_mine || n.pr_approved || n.pr_changes_requested {
                kinds.push(ReviewKind::Authored);
            }
            if !kinds.is_empty() {
                // open projects' accounts + accounts bound to no project (§8.4)
                let open = self.open_projects();
                let (mut bound, mut live) = (HashSet::new(), HashSet::new());
                for (a, _, p) in self.review_bindings() {
                    if open.contains(&p) {
                        live.insert(a.clone());
                    }
                    bound.insert(a);
                }
                let accounts = self
                    .review_accounts(&Scope::All)
                    .into_iter()
                    .filter(|a| live.contains(a) || !bound.contains(a))
                    .collect();
                reviews(accounts, &kinds, &mut want);
            }
        }
        self.scheduler.set_subscriptions(want.into_iter().collect());
    }

    async fn refresh_key(&self, key: &SubKey) -> Result<(), KeltaError> {
        let Some(kind) = key.review else {
            let q = self.feeds.views.lock().get(&key.query).cloned();
            let Some(q) = q else { return Ok(()) };
            self.fetch_tickets(&q, None).await?;
            self.emit_tickets_changed(&q.projects, &q.sources);
            return Ok(());
        };
        let host = self.code_host_of(&key.account)?;
        let has_cache = self.cache_get::<Vec<Review>>(&reviews_key(&key.account, kind)).await.is_some();
        // The gate is stateful per account ("changed since the last call"): only the requested
        // feed may consume it, or the authored poll could swallow a new review request.
        // Authored always polls (CI / approvals do not move the notifications ETag anyway).
        if kind == ReviewKind::ReviewRequested
            && has_cache
            && self.feeds.primed.lock().contains(&key.account)
            && matches!(host.changed_since_last().await, Ok(false))
        {
            return Ok(());
        }
        self.fetch_reviews(&key.account, kind).await?;
        self.emit_reviews_changed(&key.account);
        Ok(())
    }
}

#[async_trait]
impl Refresher for Core {
    async fn refresh(&self, key: &SubKey) -> Result<(), KeltaError> {
        self.refresh_key(key).await
    }
}

/// Hosts that report no `reviewed_head` (GitLab, Bitbucket, Gitea) read the head Louis approved in
/// Kelta, so "Updated since your review" works there too.
/// shortcut: a review made on the host's website does not move the stamp; stamp other review kinds
/// (comment, request changes) too if that shows up.
fn fill_reviewed_head(r: &mut Review, stamps: &HashMap<(String, String, u64), String>) {
    if r.reviewed_head.is_none() {
        let k = (r.r#ref.account.as_str().to_owned(), r.r#ref.repo.clone(), r.r#ref.number);
        r.reviewed_head = stamps.get(&k).cloned();
    }
}
