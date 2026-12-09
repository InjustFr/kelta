//! GitLab (gitlab.com and self-managed) code host: merge requests over REST v4.
//!
//! Lists: `reviewer_username=<me>` / `scope=created_by_me`, bounded by `updated_after`, `draft=`
//! on GitLab >= 16 and `wip=` before (`GET /version`). Approve sends the head `sha` (409 →
//! `Conflict`). Request changes is a note (+ unapprove). Gate: pending `review_requested` todos
//! (count + max id).

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use kelta_http::util::{percent_encode, trim_url, url_host};
use kelta_http::{AuthScheme, Authed, HttpCtx, HttpRequest, markdown};
use kelta_proto::api::{CodeHost, SecretResolver};
use kelta_proto::codehost::{
    CiCheck, CiState, CodeHostKind, FailedCheck, Feedback, FeedbackThread, FileChange, MergeMethod,
    MyReviewState, PrCreate, PrState, Review, ReviewDecision, ReviewDetail, ReviewKind, ReviewQuery,
    ReviewRef, Reviewer,
};
use kelta_proto::error::{ErrorCode, KeltaError};
use kelta_proto::ids::AccountId;
use kelta_proto::settings::{AccountConfig, AuthKind};
use kelta_proto::tracker::User;
use parking_lot::Mutex;
use regex::Regex;
use serde_json::{Value, json};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

use crate::common::{
    MAX_LOGS, clean_log_line, draft_title, feedback_error, host_matches, linked_tickets, log_tail,
    parse_remote, s,
};

/// Merge requests untouched for longer than this are not listed.
const STALE_AFTER_DAYS: i64 = 90;
const PER_PAGE: &str = "100";
/// shortcut: at most this many result pages per list (discussions keep the newest), upgrade when
/// someone has more MRs or notes.
const MAX_PAGES: u32 = 5;

/// `(kind, repo, iid, head sha)`.
type DiffKey = (ReviewKind, String, u64, String);
/// My MR's `(repo, iid)` → `((updated_at, user_notes_count), unresolved threads, last comment at)`.
type ThreadCache = HashMap<(String, u64), ((String, u64), u32, Option<String>)>;

/// `(kind, repo, iid)` → `(updated_at, read at, waiting_on, requested_at, author_to_act, reviewers)` from `/reviewers`.
type WaitingCache =
    HashMap<(ReviewKind, String, u64), (String, Instant, Vec<String>, Option<String>, bool, Vec<Reviewer>)>;

/// An approval may not bump the MR's `updated_at`, so a cached `/reviewers` read also expires.
const WAITING_TTL: Duration = Duration::from_secs(300);

#[derive(Default)]
struct TodoGate {
    disabled: bool,
    last: Option<(usize, u64)>,
    /// A change was seen but `list_reviews` has not yet succeeded since.
    pending: bool,
}

pub struct GitlabHost {
    api: String,
    web: String,
    web_host: String,
    auth: Authed,
    me: Mutex<Option<User>>,
    /// Major version from `GET /version` (cached; `None` = not fetched or unknown).
    major: Mutex<Option<u32>>,
    gate: Mutex<TodoGate>,
    /// Listed MRs' changed files by `(kind, repo, iid, head sha)`: a diff only changes with its
    /// head, so `/changes` (the full diff) is fetched once per head, not every poll.
    diff_sizes: Mutex<HashMap<DiffKey, Vec<FileChange>>>,
    /// My MRs' thread state: `/discussions` is fetched again only when the MR's stamp moves.
    threads: Mutex<ThreadCache>,
    /// Who each MR waits on: `/reviewers` is fetched again only when the MR's `updated_at` moves.
    waiting: Mutex<WaitingCache>,
}

impl GitlabHost {
    pub fn new(
        account: &AccountConfig,
        http: HttpCtx,
        secrets: Arc<dyn SecretResolver>,
    ) -> Result<Self, KeltaError> {
        let base = account
            .effective_base_url()
            .map(|u| trim_url(&u))
            .ok_or_else(|| KeltaError::invalid("gitlab account needs a base_url"))?;
        let root = base.strip_suffix("/api/v4").unwrap_or(&base).to_owned();
        let scheme = match account.auth {
            Some(AuthKind::Bearer | AuthKind::Basic | AuthKind::Oauth) => {
                AuthScheme::from_account(account).unwrap_or(AuthScheme::Bearer)
            }
            _ => AuthScheme::Header("PRIVATE-TOKEN".into()),
        };
        let auth = Authed::new(http, secrets, account.effective_secret(), Some(&root), scheme)
            .with_header("Accept", "application/json");
        let web = account.web_url.as_deref().map(trim_url).unwrap_or_else(|| root.clone());
        Ok(Self {
            api: format!("{root}/api/v4"),
            web_host: url_host(&web).unwrap_or_default(),
            web,
            auth,
            me: Mutex::new(None),
            major: Mutex::new(None),
            gate: Mutex::new(TodoGate::default()),
            diff_sizes: Mutex::new(HashMap::new()),
            threads: Mutex::new(HashMap::new()),
            waiting: Mutex::new(HashMap::new()),
        })
    }

    fn account(&self) -> &AccountId {
        self.auth.http().account_id()
    }

    async fn json(&self, req: HttpRequest) -> Result<kelta_http::HttpResponse<Value>, KeltaError> {
        self.auth.send_json::<Value>(req).await
    }

    /// Rows of a paged list, following `x-next-page` up to [`MAX_PAGES`].
    async fn paged(&self, req: HttpRequest) -> Result<Vec<Value>, KeltaError> {
        self.pages(req, false).await
    }

    /// [`Self::paged`] for a list GitLab gives oldest first (discussions): past [`MAX_PAGES`] it
    /// reads the last pages, so the cap drops the oldest rows instead of the newest.
    async fn paged_newest(&self, req: HttpRequest) -> Result<Vec<Value>, KeltaError> {
        self.pages(req, true).await
    }

    async fn pages(&self, req: HttpRequest, newest: bool) -> Result<Vec<Value>, KeltaError> {
        let page_no = |resp: &kelta_http::HttpResponse<Value>, h: &str| {
            resp.headers.get(h).and_then(|p| p.trim().parse::<u32>().ok())
        };
        let mut resp = self.json(req.clone()).await?;
        if newest && let Some(total) = page_no(&resp, "x-total-pages").filter(|t| *t > MAX_PAGES) {
            resp = self.json(req.clone().query("page", (total + 1 - MAX_PAGES).to_string())).await?;
        }
        let mut out = Vec::new();
        for read in 1..=MAX_PAGES {
            out.extend(resp.body.as_array().cloned().unwrap_or_default());
            let Some(next) = page_no(&resp, "x-next-page").filter(|_| read < MAX_PAGES) else { break };
            resp = self.json(req.clone().query("page", next.to_string())).await?;
        }
        Ok(out)
    }

    fn mr_url(&self, repo: &str, tail: &str) -> String {
        format!("{}/projects/{}/merge_requests{tail}", self.api, percent_encode(repo))
    }

    fn user_from(v: &Value) -> User {
        match s(v, "username") {
            Some(l) => {
                let id = v
                    .get("id")
                    .and_then(Value::as_u64)
                    .map(|i| i.to_string())
                    .unwrap_or_else(|| l.to_owned());
                User {
                    id,
                    name: s(v, "name").filter(|n| !n.is_empty()).unwrap_or(l).to_owned(),
                    login: Some(l.to_owned()),
                    avatar_url: s(v, "avatar_url").map(str::to_owned),
                    email: None,
                }
            }
            None => User {
                id: "ghost".into(),
                name: "ghost".into(),
                login: Some("ghost".into()),
                avatar_url: None,
                email: None,
            },
        }
    }

    /// Server major version (cached); a failure means "recent" (`draft=`).
    async fn major_version(&self) -> u32 {
        if let Some(m) = *self.major.lock() {
            return m;
        }
        let major = match self.json(HttpRequest::get(format!("{}/version", self.api))).await {
            Ok(r) => {
                s(&r.body, "version").and_then(|v| v.split('.').next()).and_then(|m| m.parse::<u32>().ok())
            }
            Err(_) => None,
        };
        if let Some(m) = major {
            *self.major.lock() = Some(m);
        }
        major.unwrap_or(16)
    }

    /// `grp/proj` of a merge request (from `references.full` or `web_url`).
    fn repo_of(&self, v: &Value) -> Option<String> {
        if let Some(full) = v.pointer("/references/full").and_then(Value::as_str)
            && let Some((repo, _)) = full.rsplit_once('!')
            && !repo.is_empty()
        {
            return Some(repo.to_owned());
        }
        let url = s(v, "web_url")?;
        let path = url.strip_prefix(&self.web)?.trim_start_matches('/');
        path.split_once("/-/merge_requests").map(|(p, _)| p.to_owned())
    }

    fn review_from(&self, v: &Value, repo_hint: Option<&str>, kind: ReviewKind) -> Option<Review> {
        let number = v.get("iid").and_then(Value::as_u64)?;
        let repo = self.repo_of(v).or_else(|| repo_hint.map(str::to_owned))?;
        let title = s(v, "title").unwrap_or("").to_owned();
        let branch = s(v, "source_branch").unwrap_or("").to_owned();
        let merge_status = s(v, "detailed_merge_status");
        let draft = v
            .get("draft")
            .and_then(Value::as_bool)
            .or_else(|| v.get("work_in_progress").and_then(Value::as_bool))
            .unwrap_or(false);
        let pipeline = v.get("head_pipeline").filter(|p| !p.is_null()).or_else(|| v.get("pipeline"));
        // GitLab has no "changes requested" review state before 17: unresolved blocking threads
        // are the reviewer's way to ask for changes (FLOW §2.2 notes).
        let blocked = v.get("blocking_discussions_resolved").and_then(Value::as_bool) == Some(false)
            || merge_status == Some("discussions_not_resolved");
        let head_sha = s(v, "sha").unwrap_or("").to_owned();
        Some(Review {
            r#ref: ReviewRef { account: self.account().clone(), repo, number },
            url: s(v, "web_url").unwrap_or("").to_owned(),
            author: v.get("author").map(Self::user_from).unwrap_or_else(|| Self::user_from(&Value::Null)),
            draft,
            decision_head: blocked.then(|| head_sha.clone()),
            head_sha,
            source_branch: branch.clone(),
            target_branch: s(v, "target_branch").unwrap_or("").to_owned(),
            ci: ci_from(pipeline.and_then(|p| s(p, "status"))),
            decision: if blocked {
                Some(ReviewDecision::ChangesRequested)
            } else {
                (merge_status == Some("not_approved")).then_some(ReviewDecision::ReviewRequired)
            },
            my_state: (kind == ReviewKind::ReviewRequested).then_some(MyReviewState::Pending),
            // shortcut: GitLab REST keeps no commit per approval, so no "updated since your review"; upgrade via GraphQL reviewer states.
            mergeable: match (merge_status, v.get("has_conflicts").and_then(Value::as_bool)) {
                (_, Some(true)) | (Some("conflict"), _) => Some(false),
                (Some("mergeable"), _) => Some(true),
                _ => None,
            },
            labels: v
                .get("labels")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(|l| l.as_str().map(str::to_owned)).collect())
                .unwrap_or_default(),
            kind,
            updated_at: s(v, "updated_at").unwrap_or("").to_owned(),
            created_at: s(v, "created_at").map(str::to_owned),
            linked_tickets: linked_tickets(&[&branch, &title]),
            title,
            ..Review::default()
        })
    }

    /// Review requests: when I was asked (`/reviewers`) and whether mine is the last approval
    /// missing (`/approvals`: one left and I am an approver). Best effort, like the detail.
    async fn request_state(&self, review: &mut Review, me: &User) {
        let url = self.mr_url(&review.r#ref.repo, &format!("/{}", review.r#ref.number));
        let (reviewers, approvals) = tokio::join!(
            self.json(HttpRequest::get(format!("{url}/reviewers"))),
            self.json(HttpRequest::get(format!("{url}/approvals"))),
        );
        // `approvers` / `approved_by` / `/reviewers` wrap the user, `suggested_approvers` does not.
        let is_me = |x: &Value| {
            x.get("user").unwrap_or(x).get("id").and_then(Value::as_u64).map(|i| i.to_string())
                == Some(me.id.clone())
        };
        let list = |v: &Value, k: &str| v.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
        if let Ok(r) = reviewers {
            review.requested_at = r
                .body
                .as_array()
                .and_then(|a| a.iter().find(|x| is_me(x)))
                .and_then(|x| s(x, "created_at"))
                .map(str::to_owned);
            (review.waiting_on, review.waiting_since) = pending_reviewers(&r.body);
            review.author_to_act = changes_requested(&r.body);
            review.reviewers = reviewer_states(&r.body);
        }
        if let Ok(a) = approvals {
            let a = a.body;
            review.blocking = a.get("approvals_left").and_then(Value::as_u64) == Some(1)
                && !list(&a, "approved_by").iter().any(is_me)
                && (list(&a, "approvers").iter().any(is_me)
                    || list(&a, "suggested_approvers").iter().any(is_me));
        }
    }

    /// The MR's changed files and size (`/changes`, the list has none), once per head. Best effort.
    // shortcut: GitLab truncates huge diffs (`overflow`), so a very large MR reads smaller; upgrade via `/diffs` paging if it matters.
    async fn diff_state(&self, review: &mut Review) {
        let key = (review.kind, review.r#ref.repo.clone(), review.r#ref.number, review.head_sha.clone());
        let cached = self.diff_sizes.lock().get(&key).cloned();
        let files = match cached {
            Some(f) => f,
            None => {
                let url = self.mr_url(&key.1, &format!("/{}/changes", key.2));
                let Ok(c) = self.json(HttpRequest::get(url)).await else { return };
                let f = diff_files(&c.body);
                if !key.3.is_empty() {
                    self.diff_sizes.lock().insert(key, f.clone());
                }
                f
            }
        };
        review.additions = Some(files.iter().map(|f| f.additions).sum());
        review.deletions = Some(files.iter().map(|f| f.deletions).sum());
        review.changed_files = Some(files.len() as u32);
        review.files = files;
    }

    /// Bounded by the current list: closed or re-pushed MRs of `kind` drop out of the diff cache.
    fn retain_diffs<'a>(&self, kind: ReviewKind, list: impl Iterator<Item = &'a Review> + Clone) {
        self.diff_sizes.lock().retain(|(k, repo, n, sha), _| {
            *k != kind
                || list.clone().any(|r| r.r#ref.repo == *repo && r.r#ref.number == *n && r.head_sha == *sha)
        });
    }

    /// My MR: reviewers who have not reviewed yet (`/reviewers` state) and since when they were
    /// asked. Best effort, like `request_state`.
    // shortcut: a `requested_changes` reviewer counts again only once re-requested (GitLab keeps the
    // state across pushes and `/reviewers` has no review time); compare with the push time if it matters.
    async fn waiting_state(&self, review: &mut Review) {
        let key = (review.kind, review.r#ref.repo.clone(), review.r#ref.number);
        let cached = (self.waiting.lock().get(&key))
            .filter(|c| c.0 == review.updated_at && c.1.elapsed() < WAITING_TTL)
            .cloned();
        let (_, _, waiting_on, requested_at, author_to_act, reviewers) = match cached {
            Some(c) => c,
            None => {
                let url = self.mr_url(&key.1, &format!("/{}/reviewers", key.2));
                let Ok(r) = self.json(HttpRequest::get(url)).await else { return };
                let (on, at) = pending_reviewers(&r.body);
                let c = (
                    review.updated_at.clone(),
                    Instant::now(),
                    on,
                    at,
                    changes_requested(&r.body),
                    reviewer_states(&r.body),
                );
                self.waiting.lock().insert(key, c.clone());
                c
            }
        };
        review.waiting_since = requested_at.clone();
        (review.waiting_on, review.requested_at, review.author_to_act, review.reviewers) =
            (waiting_on, requested_at, author_to_act, reviewers);
    }

    /// Bounded by the current list: closed MRs of `kind` drop out of the waiting cache.
    fn retain_waiting<'a>(&self, kind: ReviewKind, list: impl Iterator<Item = &'a Review> + Clone) {
        self.waiting.lock().retain(|(k, repo, n), _| {
            *k != kind || list.clone().any(|r| r.r#ref.repo == *repo && r.r#ref.number == *n)
        });
    }

    /// My MR: unresolved threads and the newest last note not by me among them (`/discussions`,
    /// only when `(updated_at, user_notes_count)` moved since the last poll). Best effort.
    async fn thread_state(&self, review: &mut Review, notes: u64, me: Option<&str>) {
        let key = (review.r#ref.repo.clone(), review.r#ref.number);
        let stamp = (review.updated_at.clone(), notes);
        let cached = self.threads.lock().get(&key).filter(|c| c.0 == stamp).map(|c| (c.1, c.2.clone()));
        let (count, at) = match cached {
            Some(c) => c,
            None => {
                let url = self.mr_url(&key.0, &format!("/{}/discussions", key.1));
                let Ok(discussions) =
                    self.paged_newest(HttpRequest::get(url).query("per_page", PER_PAGE)).await
                else {
                    return;
                };
                let open = open_discussions(&discussions);
                let at = open
                    .iter()
                    .filter_map(|(_, notes)| notes.last())
                    .filter(|n| n.pointer("/author/username").and_then(Value::as_str) != me)
                    .filter_map(|n| s(n, "created_at"))
                    .fold(None, |a, b| kelta_proto::later_rfc3339(a, Some(b.to_owned())));
                let count = open.len() as u32;
                self.threads.lock().insert(key, (stamp, count, at.clone()));
                (count, at)
            }
        };
        (review.unresolved_threads, review.last_comment_at) = (Some(count), at);
    }

    fn project_url(&self, repo: &str, tail: &str) -> String {
        format!("{}/projects/{}{tail}", self.api, percent_encode(repo))
    }

    /// Jobs of the MR's head pipeline (empty without one).
    async fn pipeline_jobs(&self, repo: &str, mr: &Value) -> Vec<Value> {
        let Some(pid) = mr.pointer("/head_pipeline/id").and_then(Value::as_u64) else { return Vec::new() };
        let req = HttpRequest::get(self.project_url(repo, &format!("/pipelines/{pid}/jobs")))
            .query("per_page", PER_PAGE);
        self.json(req).await.ok().and_then(|j| j.body.as_array().cloned()).unwrap_or_default()
    }

    async fn list_query(
        &self,
        kind: ReviewKind,
        include_drafts: bool,
    ) -> Result<Vec<(String, String)>, KeltaError> {
        let mut q: Vec<(String, String)> = vec![("state".into(), "opened".into())];
        match kind {
            ReviewKind::ReviewRequested => {
                let me = self.me().await?;
                q.push(("scope".into(), "all".into()));
                q.push(("reviewer_username".into(), me.login.unwrap_or(me.id)));
            }
            ReviewKind::Authored => q.push(("scope".into(), "created_by_me".into())),
            // per-project list (`list_open`): every MR of the repo
            ReviewKind::Team => {}
        }
        if !include_drafts {
            let key = if self.major_version().await >= 16 { "draft" } else { "wip" };
            q.push((key.into(), "no".into()));
        }
        // Day granularity keeps the URL (and so the ETag entry) stable within a day.
        let cutoff = (OffsetDateTime::now_utc() - time::Duration::days(STALE_AFTER_DAYS))
            .replace_time(time::Time::MIDNIGHT);
        q.push(("updated_after".into(), cutoff.format(&Rfc3339).unwrap_or_default()));
        q.push(("order_by".into(), "updated_at".into()));
        q.push(("sort".into(), "desc".into()));
        q.push(("per_page".into(), PER_PAGE.into()));
        Ok(q)
    }
}

/// Resolvable, unresolved discussions with their non-system notes, oldest first.
fn open_discussions(discussions: &[Value]) -> Vec<(&Value, Vec<&Value>)> {
    discussions
        .iter()
        .filter_map(|d| {
            let notes: Vec<&Value> = d
                .get("notes")
                .and_then(Value::as_array)?
                .iter()
                .filter(|n| n.get("system").and_then(Value::as_bool) != Some(true))
                .collect();
            let resolvable: Vec<&&Value> =
                notes.iter().filter(|n| n.get("resolvable").and_then(Value::as_bool) == Some(true)).collect();
            let resolved =
                resolvable.iter().all(|n| n.get("resolved").and_then(Value::as_bool) == Some(true));
            (!notes.is_empty() && !resolvable.is_empty() && !resolved).then_some((d, notes))
        })
        .collect()
}

/// Tail of a GitLab job trace: no section markers (`section_start:<ts>:<name>[opts]`), ANSI or
/// `\r` progress overwrites.
fn gitlab_log_tail(text: &str) -> String {
    static SECTION: OnceLock<Option<Regex>> = OnceLock::new();
    let section = SECTION
        .get_or_init(|| Regex::new(r"section_(?:start|end):\d+:[^\s\[]*(?:\[[^\]]*\])?").ok())
        .as_ref();
    let lines: Vec<String> =
        text.lines().map(|l| clean_log_line(&section.map_or(l.into(), |re| re.replace_all(l, "")))).collect();
    log_tail(&lines)
}

fn ci_from(status: Option<&str>) -> CiState {
    match status {
        Some("success") => CiState::Success,
        Some("failed") => CiState::Failure,
        Some("canceled" | "canceling") => CiState::Error,
        Some(
            "running"
            | "pending"
            | "created"
            | "waiting_for_resource"
            | "preparing"
            | "scheduled"
            | "manual"
            | "waiting_for_callback",
        ) => CiState::Pending,
        _ => CiState::None,
    }
}

/// `+`/`-` line counts of a unified diff (headers excluded).
/// `/changes` → each file's `+/-` line counts.
fn diff_files(changes: &Value) -> Vec<FileChange> {
    changes
        .get("changes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|c| {
            let (additions, deletions) = diff_counts(s(c, "diff").unwrap_or(""));
            FileChange {
                path: s(c, "new_path").or_else(|| s(c, "old_path")).unwrap_or("").to_owned(),
                additions,
                deletions,
            }
        })
        .collect()
}

fn diff_counts(diff: &str) -> (u32, u32) {
    let (mut a, mut d) = (0, 0);
    for l in diff.lines() {
        if l.starts_with('+') && !l.starts_with("+++") {
            a += 1;
        } else if l.starts_with('-') && !l.starts_with("---") {
            d += 1;
        }
    }
    (a, d)
}

#[async_trait]
impl CodeHost for GitlabHost {
    fn kind(&self) -> CodeHostKind {
        CodeHostKind::Gitlab
    }

    async fn me(&self) -> Result<User, KeltaError> {
        if let Some(u) = self.me.lock().clone() {
            return Ok(u);
        }
        let v = self.json(HttpRequest::get(format!("{}/user", self.api))).await?.body;
        if s(&v, "username").is_none() {
            return Err(KeltaError::upstream("gitlab /user returned no username"));
        }
        let u = Self::user_from(&v);
        *self.me.lock() = Some(u.clone());
        Ok(u)
    }

    async fn changed_since_last(&self) -> Result<bool, KeltaError> {
        if self.gate.lock().disabled {
            return Ok(true);
        }
        let req = HttpRequest::get(format!("{}/todos", self.api))
            .query("state", "pending")
            .query("action", "review_requested")
            .query("per_page", PER_PAGE);
        let resp = match self.json(req).await {
            Ok(r) => r,
            Err(e) if matches!(e.code, ErrorCode::PermissionDenied | ErrorCode::NotFound) => {
                self.gate.lock().disabled = true;
                return Ok(true);
            }
            Err(e) => return Err(e),
        };
        let items = resp.body.as_array().map(Vec::as_slice).unwrap_or(&[]);
        let count = resp.headers.get("x-total").and_then(|v| v.parse::<usize>().ok()).unwrap_or(items.len());
        let max_id = items.iter().filter_map(|t| t.get("id").and_then(Value::as_u64)).max().unwrap_or(0);
        let mut g = self.gate.lock();
        g.pending |= g.last != Some((count, max_id));
        g.last = Some((count, max_id));
        Ok(g.pending)
    }

    async fn list_reviews(&self, q: &ReviewQuery) -> Result<Vec<Review>, KeltaError> {
        let params = self.list_query(q.kind, q.include_drafts).await?;
        // Mine also lists the MRs assigned to me (#374); a self-assigned MR comes back from both.
        let scopes: &[Option<&str>] =
            if q.kind == ReviewKind::Authored { &[None, Some("assigned_to_me")] } else { &[None] };
        let lists = futures::future::try_join_all(scopes.iter().map(|scope| {
            let req =
                params.iter().fold(HttpRequest::get(format!("{}/merge_requests", self.api)), |r, (k, v)| {
                    r.query(
                        k.clone(),
                        scope.filter(|_| k == "scope").map_or_else(|| v.clone(), str::to_owned),
                    )
                });
            self.paged(req.with_etag())
        }))
        .await?;
        let mut rows: Vec<Value> = Vec::new();
        for m in lists.into_iter().flatten() {
            if !rows.iter().any(|r| r.get("id") == m.get("id")) {
                rows.push(m);
            }
        }
        // Only the review-requested list answers what the gate saw change.
        if q.kind == ReviewKind::ReviewRequested {
            self.gate.lock().pending = false;
        }
        let mut list: Vec<(Review, u64)> = rows
            .iter()
            .filter_map(|m| {
                let notes = m.get("user_notes_count").and_then(Value::as_u64).unwrap_or(0);
                Some((self.review_from(m, None, q.kind)?, notes))
            })
            .filter(|(r, _)| q.include_drafts || !r.draft)
            .collect();
        if q.kind == ReviewKind::ReviewRequested {
            let me = self.me().await?;
            futures::future::join_all(list.iter_mut().map(|(r, _)| async {
                self.request_state(r, &me).await;
                self.diff_state(r).await;
            }))
            .await;
        } else {
            let me = self.me().await.ok().and_then(|u| u.login);
            futures::future::join_all(list.iter_mut().map(|(r, n)| async {
                self.waiting_state(r).await;
                self.thread_state(r, *n, me.as_deref()).await;
                self.diff_state(r).await;
                r.assigned = me.is_some() && r.author.login != me;
            }))
            .await;
            self.threads.lock().retain(|(repo, n), _| {
                list.iter().any(|(r, _)| r.r#ref.repo == *repo && r.r#ref.number == *n)
            });
            self.retain_waiting(ReviewKind::Authored, list.iter().map(|(r, _)| r));
        }
        self.retain_diffs(q.kind, list.iter().map(|(r, _)| r));
        Ok(list.into_iter().map(|(r, _)| r).collect())
    }

    async fn list_open(&self, repos: &[String], include_drafts: bool) -> Result<Vec<Review>, KeltaError> {
        let q = self.list_query(ReviewKind::Team, include_drafts).await?;
        let lists = futures::future::try_join_all(repos.iter().map(|repo| {
            let req =
                q.iter().fold(HttpRequest::get(self.project_url(repo, "/merge_requests")), |r, (k, v)| {
                    r.query(k.clone(), v.clone())
                });
            async move {
                let rows = self.paged(req.with_etag()).await?;
                Ok::<_, KeltaError>(
                    rows.iter()
                        .filter_map(|m| self.review_from(m, Some(repo), ReviewKind::Team))
                        .collect::<Vec<_>>(),
                )
            }
        }))
        .await?;
        let mut list: Vec<Review> =
            lists.into_iter().flatten().filter(|r| include_drafts || !r.draft).collect();
        futures::future::join_all(list.iter_mut().map(|r| async {
            self.waiting_state(r).await;
            self.diff_state(r).await;
        }))
        .await;
        self.retain_waiting(ReviewKind::Team, list.iter());
        self.retain_diffs(ReviewKind::Team, list.iter());
        Ok(list)
    }

    async fn get(&self, r: &ReviewRef) -> Result<ReviewDetail, KeltaError> {
        let url = self.mr_url(&r.repo, &format!("/{}", r.number));
        let me = self.me().await?;
        let (mr, approvals, changes, states, drafts) = tokio::join!(
            self.json(HttpRequest::get(&url)),
            self.json(HttpRequest::get(format!("{url}/approvals"))),
            self.json(HttpRequest::get(format!("{url}/changes"))),
            self.json(HttpRequest::get(format!("{url}/reviewers"))),
            self.draft_count(r),
        );
        let mr = mr?.body;
        // Approvals, changes and reviewer states are best effort (rules / tiers / versions differ).
        let approvals = approvals.map(|a| a.body).unwrap_or(Value::Null);
        let changes = changes.map(|c| c.body).unwrap_or(Value::Null);
        // GitLab 17+: `{user, state: "requested_changes" | "reviewed" | "unreviewed" | …}`.
        let requested_changes: Vec<String> = states
            .ok()
            .and_then(|r| r.body.as_array().cloned())
            .unwrap_or_default()
            .iter()
            .filter(|x| s(x, "state") == Some("requested_changes"))
            .filter_map(|x| x.pointer("/user/id").and_then(Value::as_u64).map(|i| i.to_string()))
            .collect();
        let mine =
            mr.pointer("/author/id").and_then(Value::as_u64).map(|i| i.to_string()) == Some(me.id.clone());
        let kind = if mine { ReviewKind::Authored } else { ReviewKind::ReviewRequested };
        let mut review = self
            .review_from(&mr, Some(&r.repo), kind)
            .ok_or_else(|| KeltaError::upstream("merge request response without iid"))?;
        review.r#ref = r.clone();

        let approved_by: Vec<String> = approvals
            .get("approved_by")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.pointer("/user/id").and_then(Value::as_u64).map(|i| i.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        if !requested_changes.is_empty() {
            review.decision = Some(ReviewDecision::ChangesRequested);
            review.decision_head = Some(review.head_sha.clone());
        } else if approvals.is_object() && review.decision != Some(ReviewDecision::ChangesRequested) {
            review.decision = Some(if approvals.get("approved").and_then(Value::as_bool) == Some(true) {
                ReviewDecision::Approved
            } else {
                ReviewDecision::ReviewRequired
            });
        }
        let reviewers: Vec<Reviewer> = mr
            .get("reviewers")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .map(|u| {
                        let user = Self::user_from(u);
                        let st = if requested_changes.contains(&user.id) {
                            MyReviewState::ChangesRequested
                        } else if approved_by.contains(&user.id) {
                            MyReviewState::Approved
                        } else {
                            MyReviewState::Pending
                        };
                        Reviewer { user, state: Some(st) }
                    })
                    .collect()
            })
            .unwrap_or_default();
        review.my_state = match kind {
            ReviewKind::Authored | ReviewKind::Team => None,
            ReviewKind::ReviewRequested => Some(if approved_by.contains(&me.id) {
                MyReviewState::Approved
            } else {
                MyReviewState::Pending
            }),
        };

        let files = diff_files(&changes);
        let total_add: u32 = files.iter().map(|f| f.additions).sum();
        let total_del: u32 = files.iter().map(|f| f.deletions).sum();
        if changes.is_object() {
            review.additions = Some(total_add);
            review.deletions = Some(total_del);
        }

        let checks: Vec<CiCheck> = self
            .pipeline_jobs(&r.repo, &mr)
            .await
            .iter()
            .map(|j| CiCheck {
                name: s(j, "name").unwrap_or("").to_owned(),
                state: ci_from(s(j, "status")),
                url: s(j, "web_url").map(str::to_owned),
            })
            .collect();
        let state = match s(&mr, "state") {
            Some("merged") => PrState::Merged,
            Some("closed") => PrState::Closed,
            _ => PrState::Open,
        };
        Ok(ReviewDetail {
            body_html: markdown::to_html(s(&mr, "description").unwrap_or("")),
            review,
            state,
            reviewers,
            checks,
            files,
            pending_comments: drafts.unwrap_or(0),
            // a fast-forward merge has neither commit field: the head sha is then the merged one
            merge_sha: s(&mr, "squash_commit_sha")
                .or(s(&mr, "merge_commit_sha"))
                .or(s(&mr, "sha"))
                .filter(|_| state == PrState::Merged)
                .map(str::to_owned),
        })
    }

    async fn approve(&self, r: &ReviewRef, head_sha: &str) -> Result<(), KeltaError> {
        self.publish_drafts(r).await?;
        let url = self.mr_url(&r.repo, &format!("/{}/approve", r.number));
        // 409 (head moved: sha mismatch) maps to `Conflict` in the shared status mapping.
        self.auth.send_text(HttpRequest::post(url).json(json!({"sha": head_sha}))).await?;
        Ok(())
    }

    async fn comment(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError> {
        let published = self.publish_drafts(r).await?;
        if published > 0 && body.trim().is_empty() {
            return Ok(());
        }
        self.post_note(r, body).await
    }

    async fn post_note(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError> {
        let url = self.mr_url(&r.repo, &format!("/{}/notes", r.number));
        self.auth.send_text(HttpRequest::post(url).json(json!({"body": body}))).await?;
        Ok(())
    }

    async fn request_changes(&self, r: &ReviewRef, body: &str) -> Result<(), KeltaError> {
        // GitLab REST has no "request changes" state: leave a note and withdraw our approval.
        self.comment(r, body).await?;
        let url = self.mr_url(&r.repo, &format!("/{}/unapprove", r.number));
        if let Err(e) = self.auth.send_text(HttpRequest::post(url)).await {
            if e.code == ErrorCode::NeedsAuth {
                return Err(e);
            }
            tracing::debug!(code = %e.code, "unapprove after request-changes note failed (nothing to withdraw?)");
        }
        Ok(())
    }

    async fn add_pending_comment(
        &self,
        r: &ReviewRef,
        path: &str,
        line: u32,
        body: &str,
    ) -> Result<(), KeltaError> {
        let refs = self.json(HttpRequest::get(self.mr_url(&r.repo, &format!("/{}", r.number)))).await?.body;
        let refs = refs.get("diff_refs").filter(|d| d.is_object()).ok_or_else(|| {
            KeltaError::upstream("merge request has no diff_refs yet (still being created?)")
        })?;
        // shortcut: old_path = new_path, so a comment on a renamed file is rejected by GitLab; pass the old path when needed.
        let position = json!({
            "position_type": "text", "base_sha": refs["base_sha"], "start_sha": refs["start_sha"],
            "head_sha": refs["head_sha"], "new_path": path, "old_path": path, "new_line": line,
        });
        let url = self.mr_url(&r.repo, &format!("/{}/draft_notes", r.number));
        self.auth.send_text(HttpRequest::post(url).json(json!({"note": body, "position": position}))).await?;
        Ok(())
    }

    async fn create(&self, d: &PrCreate) -> Result<Review, KeltaError> {
        let title = if d.draft && !d.title.to_ascii_lowercase().starts_with("draft:") {
            format!("Draft: {}", d.title)
        } else {
            d.title.clone()
        };
        let body =
            json!({"source_branch": d.head, "target_branch": d.base, "title": title, "description": d.body});
        let v = self.json(HttpRequest::post(self.mr_url(&d.repo, "")).json(body)).await?.body;
        self.review_from(&v, Some(&d.repo), ReviewKind::Authored)
            .ok_or_else(|| KeltaError::upstream("create merge request response without iid"))
    }

    async fn update_title(&self, r: &ReviewRef, title: &str) -> Result<(), KeltaError> {
        let url = self.mr_url(&r.repo, &format!("/{}", r.number));
        self.auth.send_text(HttpRequest::put(url).json(json!({ "title": title }))).await.map(|_| ())
    }

    /// The update API has no draft flag: GitLab reads it from the title.
    async fn set_draft(&self, r: &ReviewRef, draft: bool) -> Result<(), KeltaError> {
        let mr = self.json(HttpRequest::get(self.mr_url(&r.repo, &format!("/{}", r.number)))).await?.body;
        self.update_title(r, &draft_title(s(&mr, "title").unwrap_or_default(), draft, "Draft:")).await
    }

    async fn find_for_branch(&self, repo: &str, branch: &str) -> Result<Option<Review>, KeltaError> {
        let v = self
            .json(
                HttpRequest::get(self.mr_url(repo, ""))
                    .query("source_branch", branch)
                    .query("state", "opened")
                    .query("per_page", "1"),
            )
            .await?
            .body;
        let me = self.me().await.ok();
        Ok(v.get(0).and_then(|m| {
            let mine =
                m.pointer("/author/id").and_then(Value::as_u64).map(|i| i.to_string()) == me.map(|u| u.id);
            self.review_from(
                m,
                Some(repo),
                if mine { ReviewKind::Authored } else { ReviewKind::ReviewRequested },
            )
        }))
    }

    fn fetch_refspec(&self, r: &ReviewRef, local_branch: &str) -> String {
        format!("merge-requests/{}/head:{local_branch}", r.number)
    }

    async fn feedback(&self, r: &ReviewRef) -> Result<Feedback, KeltaError> {
        let refused = feedback_error("GitLab", "review discussions", "read_api");
        let url = self.mr_url(&r.repo, &format!("/{}", r.number));
        let (mr, discussions) = tokio::join!(
            self.json(HttpRequest::get(&url)),
            self.paged_newest(HttpRequest::get(format!("{url}/discussions")).query("per_page", PER_PAGE)),
        );
        let mr = mr.map_err(&refused)?.body;
        let discussions = discussions.map_err(&refused)?;
        let web = s(&mr, "web_url").unwrap_or("").to_owned();
        let me = self.me().await.ok().and_then(|u| u.login);
        let username =
            |n: &Value| n.pointer("/author/username").and_then(Value::as_str).unwrap_or("ghost").to_owned();
        let threads = open_discussions(&discussions)
            .into_iter()
            .filter_map(|(d, notes)| {
                let first = *notes.first()?;
                let last = *notes.last()?;
                let pos = first.get("position").filter(|p| !p.is_null());
                let line = pos
                    .and_then(|p| p.get("new_line").filter(|l| !l.is_null()).or_else(|| p.get("old_line")));
                Some(FeedbackThread {
                    id: s(d, "id")?.to_owned(),
                    author: username(first),
                    path: pos.and_then(|p| s(p, "new_path").or_else(|| s(p, "old_path"))).map(str::to_owned),
                    line: line.and_then(Value::as_u64).map(|l| l as u32),
                    body_md: notes
                        .iter()
                        .map(|n| format!("{}: {}", username(n), s(n, "body").unwrap_or("").trim()))
                        .collect::<Vec<_>>()
                        .join("\n\n"),
                    url: first
                        .get("id")
                        .and_then(Value::as_u64)
                        .map(|id| format!("{web}#note_{id}"))
                        .unwrap_or(web.clone()),
                    last_comment_at: (me.as_deref() != Some(username(last).as_str()))
                        .then(|| s(last, "created_at").map(str::to_owned))
                        .flatten(),
                })
            })
            .collect();
        let reviewers = mr
            .get("reviewers")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|u| s(u, "username").map(str::to_owned))
            .filter(|u| Some(u) != me.as_ref())
            .collect();
        let failed: Vec<Value> = self
            .pipeline_jobs(&r.repo, &mr)
            .await
            .into_iter()
            .filter(|j| s(j, "status") == Some("failed"))
            .collect();
        let mut failed_checks = Vec::new();
        for (i, j) in failed.iter().enumerate() {
            let log_tail = match j.get("id").and_then(Value::as_u64) {
                Some(id) if i < MAX_LOGS => {
                    let req = HttpRequest::get(self.project_url(&r.repo, &format!("/jobs/{id}/trace")));
                    self.auth.send_text(req).await.ok().map(|t| gitlab_log_tail(&t.body))
                }
                _ => None,
            };
            failed_checks.push(FailedCheck {
                name: s(j, "name").unwrap_or("").to_owned(),
                url: s(j, "web_url").map(str::to_owned),
                log_tail,
            });
        }
        // GitLab review summaries are plain notes: the unresolved threads carry the feedback.
        Ok(Feedback { threads, reviews: Vec::new(), failed_checks, reviewers })
    }

    async fn rerequest_review(&self, r: &ReviewRef, who: &[String]) -> Result<Vec<String>, KeltaError> {
        let logins: Vec<String> = if !who.is_empty() {
            who.to_vec()
        } else {
            let mr = self.json(HttpRequest::get(self.mr_url(&r.repo, &format!("/{}", r.number)))).await?.body;
            let me = self.me().await?;
            mr.get("reviewers")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|u| s(u, "username").map(str::to_owned))
                .filter(|u| Some(u) != me.login.as_ref())
                .collect()
        };
        if logins.is_empty() {
            return Err(KeltaError::invalid("this merge request has no reviewers"));
        }
        // shortcut: the `/request_review` quick action needs GitLab 17; older servers post it as a
        // plain comment. Upgrade if a REST re-request endpoint appears.
        let body = format!(
            "/request_review {}",
            logins.iter().map(|l| format!("@{l}")).collect::<Vec<_>>().join(" ")
        );
        // Not `comment`: that would also publish my pending draft notes.
        let url = self.mr_url(&r.repo, &format!("/{}/notes", r.number));
        self.auth.send_text(HttpRequest::post(url).json(json!({"body": body}))).await?;
        Ok(logins)
    }

    async fn arm_auto_merge(&self, r: &ReviewRef, method: MergeMethod) -> Result<(), KeltaError> {
        // The merge commit vs fast-forward choice is a project setting on GitLab; only squash is per MR.
        if method == MergeMethod::Rebase {
            return Err(KeltaError::invalid(
                "GitLab sets rebase merges in the project settings: choose squash or merge",
            ));
        }
        let url = self.mr_url(&r.repo, &format!("/{}/merge", r.number));
        let req = HttpRequest::put(url)
            .query("merge_when_pipeline_succeeds", "true")
            .query("squash", if method == MergeMethod::Squash { "true" } else { "false" });
        self.auth.send_text(req).await.map(|_| ())
    }

    async fn disarm_auto_merge(&self, r: &ReviewRef) -> Result<(), KeltaError> {
        let url = self.mr_url(&r.repo, &format!("/{}/cancel_merge_when_pipeline_succeeds", r.number));
        self.auth.send_text(HttpRequest::post(url)).await.map(|_| ())
    }

    async fn resolve_threads(&self, r: &ReviewRef, ids: &[String]) -> Result<(), KeltaError> {
        for id in ids {
            let url = self.mr_url(&r.repo, &format!("/{}/discussions/{}", r.number, percent_encode(id)));
            self.auth.send_text(HttpRequest::put(url).query("resolved", "true")).await?;
        }
        Ok(())
    }

    fn repo_from_remote(&self, url: &str) -> Option<String> {
        let (host, path) = parse_remote(url)?;
        if !host_matches(&host, &self.web_host) {
            return None;
        }
        // Self-managed instances may live under a relative URL root; the project path is the tail
        // that has at least a namespace and a project.
        (path.split('/').filter(|p| !p.is_empty()).count() >= 2).then_some(path)
    }
}

impl GitlabHost {
    async fn draft_count(&self, r: &ReviewRef) -> Result<u32, KeltaError> {
        let url = self.mr_url(&r.repo, &format!("/{}/draft_notes", r.number));
        Ok(self.paged(HttpRequest::get(url).query("per_page", PER_PAGE)).await?.len() as u32)
    }

    /// Publishes my draft notes (GitLab's pending review); returns how many went out.
    async fn publish_drafts(&self, r: &ReviewRef) -> Result<u32, KeltaError> {
        let n = self.draft_count(r).await?;
        if n > 0 {
            let url = self.mr_url(&r.repo, &format!("/{}/draft_notes/bulk_publish", r.number));
            self.auth.send_text(HttpRequest::post(url)).await?;
        }
        Ok(n)
    }

    /// Browser base URL.
    pub fn web_url(&self) -> &str {
        &self.web
    }
}

/// Reviewers who have not reviewed yet (`/reviewers` states) and the earliest time they were asked.
fn pending_reviewers(body: &Value) -> (Vec<String>, Option<String>) {
    let pending: Vec<(String, Option<String>)> = body
        .as_array()
        .into_iter()
        .flatten()
        .filter(|x| !matches!(s(x, "state"), Some("reviewed" | "requested_changes" | "approved")))
        .filter_map(|x| {
            Some((x.pointer("/user/username")?.as_str()?.to_owned(), s(x, "created_at").map(str::to_owned)))
        })
        .collect();
    let since = pending.iter().filter_map(|(_, t)| t.clone()).min();
    (pending.into_iter().map(|(u, _)| u).collect(), since)
}

/// `/reviewers` → those who reviewed and how (GitLab 17+ states; pending ones are `waiting_on`).
fn reviewer_states(body: &Value) -> Vec<Reviewer> {
    body.as_array()
        .into_iter()
        .flatten()
        .filter_map(|x| {
            let state = match s(x, "state")? {
                "approved" => MyReviewState::Approved,
                "requested_changes" => MyReviewState::ChangesRequested,
                "reviewed" => MyReviewState::Commented,
                _ => return None,
            };
            Some(Reviewer { user: GitlabHost::user_from(x.get("user")?), state: Some(state) })
        })
        .collect()
}

// shortcut: `/reviewers` has no review time, so `author_since` stays None on GitLab;
// GitLab ties no review state to a commit, so any `requested_changes` reviewer makes the
// author act, even after a newer push; compare with the push time if it misleads.
fn changes_requested(body: &Value) -> bool {
    body.as_array().into_iter().flatten().any(|x| s(x, "state") == Some("requested_changes"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skipped_pipeline_is_not_a_failure() {
        assert_eq!(ci_from(Some("skipped")), CiState::None);
        assert_eq!(ci_from(Some("canceled")), CiState::Error);
    }

    #[test]
    fn traces_lose_sections_ansi_and_progress() {
        let trace = "\x1b[0Ksection_start:1560896352:build_script[collapsed=true]\r\x1b[0K\x1b[32;1mRunning\x1b[0;m\n\
                     \x1b]8;;https://x.test\x07link\x1b]8;;\x07\n\
                     10%\r50%\r100%\n\
                     \x1b[0Ksection_end:1560896353:build_script\r\x1b[0K\n\
                     ##[error] stays: not GitHub\nlast";
        assert_eq!(gitlab_log_tail(trace), "Running\nlink\n100%\n\n##[error] stays: not GitHub\nlast");
    }
}
