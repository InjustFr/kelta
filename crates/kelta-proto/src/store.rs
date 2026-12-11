//! SQLite row types (ARCHITECTURE §10). The schema and migrations live in `kelta-core::store`;
//! these structs mirror one table row each so every lane and the fakes agree on the persisted shape.
//! JSON columns are kept as `String` (serialized with serde_json).

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::ids::{ProjectId, SessionId, WorkItemId};

/// Current schema version (`schema_version(v)`); bumped by L3 migrations.
pub const SCHEMA_VERSION: u32 = 25;

/// Table names.
pub mod tables {
    pub const SCHEMA_VERSION: &str = "schema_version";
    pub const PROJECTS_OPEN: &str = "projects_open";
    pub const LAYOUTS: &str = "layouts";
    pub const SESSIONS: &str = "sessions";
    pub const WORK_ITEMS: &str = "work_items";
    pub const WORK_STEPS: &str = "work_steps";
    pub const SEEN_REVIEWS: &str = "seen_reviews";
    pub const PROVIDER_CACHE: &str = "provider_cache";
    pub const PLUGIN_GRANTS: &str = "plugin_grants";
    pub const PLUGIN_KV: &str = "plugin_kv";
    pub const REPO_TRUST: &str = "repo_trust";
    pub const TRIGGER_LOG: &str = "trigger_log";
    pub const UI_STATE: &str = "ui_state";
    pub const NOTES: &str = "notes";
    pub const NUDGES: &str = "nudges";
    pub const NEXT_UP: &str = "next_up";
    pub const SEEN_TICKETS: &str = "seen_tickets";
    pub const WORK_EVENTS: &str = "work_events";

    pub const ALL: &[&str] = &[
        SCHEMA_VERSION,
        PROJECTS_OPEN,
        LAYOUTS,
        SESSIONS,
        WORK_ITEMS,
        WORK_STEPS,
        SEEN_REVIEWS,
        PROVIDER_CACHE,
        PLUGIN_GRANTS,
        PLUGIN_KV,
        REPO_TRUST,
        TRIGGER_LOG,
        UI_STATE,
        NOTES,
        NUDGES,
        NEXT_UP,
        SEEN_TICKETS,
        WORK_EVENTS,
    ];
}

/// `projects_open(project_id PK, ord, active)` — open set + order; config lives in TOML.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectOpenRow {
    pub project_id: ProjectId,
    pub ord: u32,
    pub active: bool,
}

/// `layouts(project_id PK, json, rev, updated_at)`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LayoutRow {
    pub project_id: ProjectId,
    /// `Layout` JSON.
    pub json: String,
    pub rev: u64,
    pub updated_at: String,
}

/// `sessions(id PK, project_id, kind_json, spec_json, name, work_item_id, restore_json, cwd, lifecycle, text_tail, updated_at, tasks_json, status_at_ms)`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionRow {
    pub id: SessionId,
    pub project_id: ProjectId,
    /// `SessionKind` JSON.
    pub kind_json: String,
    /// `SpawnRequest` JSON (relaunch spec).
    pub spec_json: String,
    pub name: String,
    pub work_item_id: Option<WorkItemId>,
    /// `RestorePolicy` JSON.
    pub restore_json: String,
    pub cwd: PathBuf,
    /// `dormant` | `live` | `exited`.
    pub lifecycle: String,
    /// ≤ 200 lines of plain text.
    pub text_tail: Option<String>,
    /// Claude's task list (`Vec<ClaudeTask>` JSON, #406); `None` when empty.
    #[serde(default)]
    pub tasks_json: Option<String>,
    /// `SessionInfo.status_at_ms`, so a restored session keeps its real last activity.
    #[serde(default)]
    pub status_at_ms: Option<u64>,
    pub updated_at: String,
}

/// `seen_reviews(account, repo, number, head_sha, first_seen, reviewed_sha, PK(account, repo, number))`;
/// `reviewed_sha` (the head Louis approved in Kelta) is written by `seen_review_stamp` only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeenReviewRow {
    pub account: String,
    pub repo: String,
    pub number: u64,
    pub head_sha: String,
    pub first_seen: String,
}

/// `provider_cache(key PK, etag, body_json, fetched_at)`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderCacheRow {
    pub key: String,
    pub etag: Option<String>,
    pub body_json: String,
    pub fetched_at: String,
}
