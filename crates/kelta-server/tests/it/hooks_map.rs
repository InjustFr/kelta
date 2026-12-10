//! `hooks::map` over the hook fixtures: every row of ARCHITECTURE §7.6.

use std::path::PathBuf;

use kelta_proto::hooks::HookPayload;
use kelta_proto::model::SessionStatus;
use kelta_proto_testing::fixtures;
use kelta_server::hooks::map;

#[test]
fn table_over_fixtures() {
    let rows: &[(&str, SessionStatus, &str)] = &[
        ("hook_session_start", SessionStatus::Running, "SessionStart"),
        ("hook_user_prompt_submit", SessionStatus::Working, "UserPromptSubmit"),
        ("hook_permission_request", SessionStatus::NeedsInput, "PermissionRequest"),
        ("hook_notification_permission", SessionStatus::NeedsInput, "Notification:permission_prompt"),
        ("hook_notification_idle", SessionStatus::WaitingUser, "Notification:idle_prompt"),
        ("hook_stop", SessionStatus::Done, "Stop"),
        ("hook_stop_failure", SessionStatus::Error, "StopFailure"),
        ("hook_session_end", SessionStatus::Exited, "SessionEnd"),
        ("hook_post_tool_use_edit", SessionStatus::Unknown, "PostToolUse"),
    ];
    // Statusline frames are not hooks: `ingest` routes them to the session usage, `map` ignores them.
    for name in ["hook_statusline", "hook_statusline_api_key"] {
        assert!(map(&fixtures::load::<HookPayload>(name).unwrap()).is_none(), "{name}");
    }
    let all: Vec<String> = fixtures::names()
        .into_iter()
        .filter(|n| n.starts_with("hook_") && !n.starts_with("hook_statusline"))
        .collect();
    assert_eq!(all.len(), rows.len(), "every hook fixture has a row: {all:?}");
    for (name, status, raw) in rows {
        let p: HookPayload = fixtures::load(name).unwrap();
        let c = map(&p).unwrap_or_else(|| panic!("{name} ignored"));
        assert_eq!(c.status, *status, "{name}");
        assert_eq!(c.raw_event, *raw, "{name}");
        match *name {
            "hook_stop" => assert_eq!(c.preview.as_deref(), Some("Done. All tests pass.")),
            "hook_post_tool_use_edit" => assert_eq!(
                c.file_edited,
                Some(PathBuf::from(
                    "/home/ada/.kelta-worktrees/shop/api/SHOP-142-rate-limit-login/src/login.rs"
                ))
            ),
            _ => {
                assert_eq!(c.file_edited, None, "{name}");
            }
        }
    }
}

#[test]
fn other_notifications_and_events_are_ignored() {
    let base: HookPayload = fixtures::load("hook_notification_idle").unwrap();
    for kind in ["elicitation_dialog", "agent_needs_input"] {
        let p = HookPayload { notification_type: Some(kind.into()), ..base.clone() };
        assert_eq!(map(&p).unwrap().status, SessionStatus::NeedsInput, "{kind}");
    }
    let p = HookPayload { notification_type: Some("auth_success".into()), ..base.clone() };
    assert!(map(&p).is_none());

    let edit: HookPayload = fixtures::load("hook_post_tool_use_edit").unwrap();
    for tool in ["Write", "MultiEdit"] {
        let p = HookPayload { tool_name: Some(tool.into()), ..edit.clone() };
        assert!(map(&p).unwrap().file_edited.is_some(), "{tool}");
    }
    // Any tool maps (NeedsInput → Working in core, #278); only edit tools report a file.
    let p = HookPayload { tool_name: Some("Bash".into()), ..edit.clone() };
    let c = map(&p).unwrap();
    assert_eq!((c.status, c.file_edited), (SessionStatus::Unknown, None));
    let failure = HookPayload { hook_event_name: "PostToolUseFailure".into(), ..p.clone() };
    assert!(map(&failure).is_none());
    // A subagent's tool is told apart: it doesn't mean the main thread resumed.
    let mut p = p;
    p.extra.insert("agent_id".into(), "a1".into());
    assert_eq!(map(&p).unwrap().raw_event, "PostToolUse:subagent");

    for ev in ["PreToolUse", "SubagentStop", "PreCompact", "", "Whatever"] {
        let p = HookPayload { hook_event_name: ev.into(), ..Default::default() };
        assert!(map(&p).is_none(), "{ev}");
    }
}

#[test]
fn stop_preview_is_capped() {
    let mut p: HookPayload = fixtures::load("hook_stop").unwrap();
    p.last_assistant_message = Some("x".repeat(1000));
    let pv = map(&p).unwrap().preview.unwrap();
    assert!(pv.chars().count() <= 201);
}
