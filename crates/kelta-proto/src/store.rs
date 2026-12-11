use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::ids::{ProjectId, SessionId, WorkItemId};

pub const SCHEMA_VERSION: u32 = 25;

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectOpenRow {
    pub project_id: ProjectId,
    pub ord: u32,
    pub active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LayoutRow {
    pub project_id: ProjectId,
    pub json: String,
    pub rev: u64,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionRow {
    pub id: SessionId,
    pub project_id: ProjectId,
    pub kind_json: String,
    pub spec_json: String,
    pub name: String,
    pub work_item_id: Option<WorkItemId>,
    pub restore_json: String,
    pub cwd: PathBuf,
    pub lifecycle: String,
    pub text_tail: Option<String>,
    #[serde(default)]
    pub tasks_json: Option<String>,
    #[serde(default)]
    pub status_at_ms: Option<u64>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeenReviewRow {
    pub account: String,
    pub repo: String,
    pub number: u64,
    pub head_sha: String,
    pub first_seen: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderCacheRow {
    pub key: String,
    pub etag: Option<String>,
    pub body_json: String,
    pub fetched_at: String,
}
