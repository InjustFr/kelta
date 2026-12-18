use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::KeltaError;
use crate::hooks::HookPayload;
use crate::ids::{ProjectId, SessionId, WorkItemId};
use crate::tracker::TicketRef;

pub const CTL_PROTOCOL_VERSION: u32 = 1;
pub const CTL_MAX_LINE: usize = 1024 * 1024 + 4096;
pub const CTL_SOCKET_NAME: &str = "ctl.sock";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum CtlCommand {
    Hook {
        session: SessionId,
        token: String,
        payload: Box<HookPayload>,
    },
    OutsideHook {
        payload: Box<HookPayload>,
        #[serde(default)]
        pid: Option<u32>,
    },
    Toggle,
    Palette,
    Next,
    Back,
    Open {
        path: PathBuf,
    },
    FocusProject {
        id: ProjectId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        work_item_id: Option<WorkItemId>,
    },
    Start {
        ticket: String,
        #[serde(default)]
        project: Option<ProjectId>,
        #[serde(default)]
        resolved: Option<TicketRef>,
    },
    StartTask {
        task: String,
        #[serde(default)]
        project: Option<ProjectId>,
    },
    New {
        template: String,
        #[serde(default)]
        cwd: Option<PathBuf>,
        #[serde(default)]
        project: Option<ProjectId>,
    },
    Emit {
        name: String,
        payload: serde_json::Value,
        #[serde(default)]
        project: Option<ProjectId>,
    },
    Trust {
        repo: PathBuf,
        sha256: String,
    },
    EditorOpen {
        file: PathBuf,
        #[serde(default)]
        line: Option<u32>,
    },
    PluginInstall {
        source: String,
    },
    NoteAdd {
        session: SessionId,
        path: PathBuf,
        line_start: u32,
        line_end: u32,
        body: String,
    },
    NoteList {
        session: SessionId,
    },
    NoteSend {
        session: SessionId,
    },
    NoteResolve {
        session: SessionId,
        note: i64,
    },
    Version,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct CtlRequest {
    pub v: u32,
    #[serde(flatten)]
    pub command: CtlCommand,
}

impl CtlRequest {
    pub fn new(command: CtlCommand) -> Self {
        Self { v: CTL_PROTOCOL_VERSION, command }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct CtlResponse {
    pub ok: bool,
    #[serde(default)]
    pub result: Option<serde_json::Value>,
    #[serde(default)]
    pub error: Option<KeltaError>,
}

impl CtlResponse {
    pub fn ok(result: serde_json::Value) -> Self {
        Self { ok: true, result: Some(result), error: None }
    }

    pub fn err(error: KeltaError) -> Self {
        Self { ok: false, result: None, error: Some(error) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hook_line_shape() {
        let line = r#"{"v":1,"cmd":"hook","session":"s1","token":"t","payload":{"hook_event_name":"Stop","last_assistant_message":"done","extra_field":1}}"#;
        let req: CtlRequest = serde_json::from_str(line).unwrap();
        match &req.command {
            CtlCommand::Hook { session, payload, .. } => {
                assert_eq!(session.as_str(), "s1");
                assert_eq!(payload.hook_event_name, "Stop");
                assert!(payload.extra.contains_key("extra_field"));
            }
            other => panic!("unexpected {other:?}"),
        }
        let toggle: CtlRequest = serde_json::from_str(r#"{"v":1,"cmd":"toggle"}"#).unwrap();
        assert_eq!(toggle.command, CtlCommand::Toggle);
    }
}
