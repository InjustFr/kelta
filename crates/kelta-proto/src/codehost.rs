//! Code-host domain types (ARCHITECTURE §8.2). The `CodeHost` trait lives in [`crate::api`].

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ids::{AccountId, ProjectId};
use crate::tracker::{AccountError, User, Waiting};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CodeHostKind {
    Github,
    Gitlab,
    Bitbucket,
    Gitea,
    /// A process (KPP) plugin provider.
    Plugin,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, TS)]
pub struct ReviewRef {
    pub account: AccountId,
    /// `"acme/shop"` | `"grp/sub/proj"`.
    pub repo: String,
    /// PR number / MR iid.
    pub number: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CiState {
    Success,
    Failure,
    Pending,
    Error,
    #[default]
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ReviewDecision {
    Approved,
    ChangesRequested,
    ReviewRequired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum MyReviewState {
    Pending,
    Approved,
    ChangesRequested,
    Commented,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ReviewKind {
    #[default]
    ReviewRequested,
    Authored,
    /// Every open PR on the repos of my ticket sources' projects (`CodeHost::list_open`).
    Team,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Review {
    #[serde(rename = "ref")]
    pub r#ref: ReviewRef,
    pub title: String,
    pub url: String,
    pub author: User,
    pub draft: bool,
    pub head_sha: String,
    pub source_branch: String,
    pub target_branch: String,
    pub ci: CiState,
    /// Failing check names from the head rollup (GitHub; empty on GitLab, whose list has no jobs).
    #[serde(default)]
    pub failed_check_names: Vec<String>,
    #[serde(default)]
    pub decision: Option<ReviewDecision>,
    #[serde(default)]
    pub my_state: Option<MyReviewState>,
    #[serde(default)]
    pub mergeable: Option<bool>,
    /// Commit my last submitted review was left on; with `head_sha` it tells "updated since your review".
    #[serde(default)]
    pub reviewed_head: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    pub kind: ReviewKind,
    pub updated_at: String,
    /// Ticket keys matched by `reviews.ticket_key_regex` over branch + title.
    #[serde(default)]
    pub linked_tickets: Vec<String>,
    #[serde(default)]
    pub additions: Option<u32>,
    #[serde(default)]
    pub deletions: Option<u32>,
    /// Head commit the latest decisive review (changes requested / approved) was left on.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub decision_head: Option<String>,
    /// When my review was requested (review requests only), or since when the PR waits on
    /// `waiting_on` (authored, team); `None`: the UI ages the row by `updated_at`.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub requested_at: Option<String>,
    /// I am the last required reviewer: my approval unblocks the author (review requests only).
    #[serde(default)]
    pub blocking: bool,
    /// Reviewers the PR waits on: asked and not reviewed since, or who requested changes before
    /// the last push.
    #[serde(default)]
    pub waiting_on: Vec<String>,
    /// Changes were requested on the current head, so the author must act.
    #[serde(default)]
    pub author_to_act: bool,
    /// Since when `waiting_on` has been asked (earliest request, or the push after changes were requested).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub waiting_since: Option<String>,
    /// When the changes-requested review on the current head was submitted (`author_to_act`).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub author_since: Option<String>,
    /// My last nudge from Kelta (authored only, `nudges` table; core-filled).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub nudged_at: Option<String>,
    /// A PR of someone else listed in Mine because it is assigned to me (authored only): the
    /// author-side fields (`author_to_act`, CI, threads) concern its author, not me.
    #[serde(default)]
    pub assigned: bool,
    /// Unresolved review threads (authored only; GitHub and GitLab).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub unresolved_threads: Option<u32>,
    /// Newest last comment, not by me, of an unresolved thread (authored only; GitHub and GitLab).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub last_comment_at: Option<String>,
    /// When the PR was opened (RFC 3339).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub created_at: Option<String>,
    /// Files changed, as far as the list returns them (GitHub: the first 100; GitLab: from the diff;
    /// empty elsewhere). `changed_files` is the full count.
    #[serde(default)]
    pub files: Vec<FileChange>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub changed_files: Option<u32>,
    /// Each reviewer's latest review, the author left out (GitHub, GitLab; empty elsewhere). Who is
    /// still asked and has not reviewed is `waiting_on`.
    #[serde(default)]
    pub reviewers: Vec<Reviewer>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ReviewQuery {
    pub kind: ReviewKind,
    pub include_team: bool,
    pub include_drafts: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Reviewer {
    pub user: User,
    #[serde(default)]
    pub state: Option<MyReviewState>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CiCheck {
    pub name: String,
    pub state: CiState,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FileChange {
    pub path: String,
    pub additions: u32,
    pub deletions: u32,
}

/// Host state of a PR / MR.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum PrState {
    #[default]
    Open,
    Merged,
    Closed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ReviewDetail {
    pub review: Review,
    #[serde(default)]
    pub state: PrState,
    /// Sanitized HTML description.
    pub body_html: String,
    pub reviewers: Vec<Reviewer>,
    pub checks: Vec<CiCheck>,
    pub files: Vec<FileChange>,
    /// Line comments waiting in my pending (draft) review; published by approve / comment / request changes.
    #[serde(default)]
    pub pending_comments: u32,
    /// The merge (or squash) commit once merged; None while open or when the host does not say.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub merge_sha: Option<String>,
}

/// How the host merges an armed PR (`work_arm_merge`, `work.pr.merge_method`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum MergeMethod {
    #[default]
    Squash,
    Merge,
    Rebase,
}

/// Create-PR request sent to a `CodeHost`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PrCreate {
    pub repo: String,
    pub head: String,
    pub base: String,
    pub title: String,
    pub body: String,
    pub draft: bool,
}

/// User-editable PR draft (`work_create_pr`); `None` fields fall back to `work.pr.*` templates.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PrDraft {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub draft: Option<bool>,
}

/// Where a ticket's PR link came from (TICKETS.md T1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum PrSource {
    /// The `pr_url` of the ticket's work item.
    WorkItem,
    /// A polled review feed whose `linked_tickets` name the ticket.
    KeyMatch,
}

/// A PR linked to a ticket (`TicketItem.prs`, `TicketDetail.prs`), built from data already polled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PrLink {
    pub url: String,
    /// Code-host account when the repo is bound (opens Kelta's review detail); `None` → browser only.
    pub account: Option<AccountId>,
    pub repo: String,
    pub number: u64,
    /// Empty when the PR is not in a polled feed.
    pub title: String,
    pub branch: String,
    pub state: PrState,
    pub draft: bool,
    pub ci: CiState,
    pub review: Option<ReviewDecision>,
    pub source: PrSource,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ReviewItem {
    pub review: Review,
    pub project_ids: Vec<ProjectId>,
    /// Who the PR waits on (core-computed, merged identities).
    #[serde(default)]
    pub waiting: Vec<Waiting>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ReviewPage {
    pub items: Vec<ReviewItem>,
    pub stale: bool,
    pub errors: Vec<AccountError>,
}

/// Review feedback on a PR for Fix with Claude (FLOW §4.2): unresolved threads, review summaries
/// with a body, failed checks with their log tail.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Feedback {
    pub threads: Vec<FeedbackThread>,
    pub reviews: Vec<FeedbackReview>,
    pub failed_checks: Vec<FailedCheck>,
    /// Logins that reviewed (re-request review targets).
    pub reviewers: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FeedbackThread {
    /// Host id used to resolve the thread (GraphQL node id / GitLab discussion id).
    pub id: String,
    pub author: String,
    pub path: Option<String>,
    pub line: Option<u32>,
    /// The thread's comments, oldest first, as `author: body` Markdown.
    pub body_md: String,
    pub url: String,
    /// When the last comment was left; `None` when it is mine (answered).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub last_comment_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FeedbackReview {
    pub author: String,
    pub state: Option<MyReviewState>,
    pub body_md: String,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub submitted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FailedCheck {
    pub name: String,
    pub url: Option<String>,
    /// Last 80 log lines (cleaned) when the host exposes them.
    pub log_tail: Option<String>,
}

impl Feedback {
    /// Markdown brief for Claude (MCP `get_review_feedback`; the Fix sheet writes the same layout).
    pub fn to_markdown(&self) -> String {
        let mut s = String::from("# Review feedback\n");
        if self.threads.is_empty() && self.reviews.is_empty() && self.failed_checks.is_empty() {
            s.push_str("\nNo unresolved threads, review summaries or failed checks.\n");
        }
        if !self.threads.is_empty() {
            s.push_str("\n## Unresolved threads\n");
            for t in &self.threads {
                let at = match (&t.path, t.line) {
                    (Some(p), Some(l)) => format!(" on `{p}:{l}`"),
                    (Some(p), None) => format!(" on `{p}`"),
                    _ => String::new(),
                };
                s.push_str(&format!("\n### {}{at}\n\n{}\n\n<{}>\n", t.author, t.body_md.trim(), t.url));
            }
        }
        if !self.reviews.is_empty() {
            s.push_str("\n## Reviews\n");
            for r in &self.reviews {
                let state = match r.state {
                    Some(MyReviewState::ChangesRequested) => " (changes requested)",
                    Some(MyReviewState::Approved) => " (approved)",
                    _ => "",
                };
                s.push_str(&format!("\n### {}{state}\n\n{}\n", r.author, r.body_md.trim()));
            }
        }
        if !self.failed_checks.is_empty() {
            s.push_str("\n## Failed checks\n");
            for c in &self.failed_checks {
                s.push_str(&format!("\n### {}\n", c.name));
                if let Some(u) = &c.url {
                    s.push_str(&format!("\n<{u}>\n"));
                }
                if let Some(t) = &c.log_tail {
                    s.push_str(&format!("\n```text\n{}\n```\n", t.trim_end()));
                }
            }
        }
        s
    }
}

#[cfg(test)]
mod feedback_tests {
    use super::*;

    #[test]
    fn markdown_lists_every_part() {
        let f = Feedback {
            threads: vec![FeedbackThread {
                id: "t".into(),
                author: "bob".into(),
                path: Some("src/a.rs".into()),
                line: Some(3),
                body_md: "bob: rename".into(),
                url: "https://h/1".into(),
                last_comment_at: None,
            }],
            reviews: vec![FeedbackReview {
                author: "ann".into(),
                state: Some(MyReviewState::ChangesRequested),
                body_md: "close".into(),
                submitted_at: None,
            }],
            failed_checks: vec![FailedCheck {
                name: "test".into(),
                url: None,
                log_tail: Some("boom".into()),
            }],
            reviewers: vec![],
        };
        let md = f.to_markdown();
        for part in
            ["### bob on `src/a.rs:3`", "### ann (changes requested)", "### test", "```text\nboom\n```"]
        {
            assert!(md.contains(part), "{part} in {md}");
        }
        assert!(Feedback::default().to_markdown().contains("No unresolved"));
    }
}
