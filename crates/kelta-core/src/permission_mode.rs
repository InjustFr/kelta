use kelta_proto::error::KeltaError;
use kelta_proto::hooks::HookPayload;
use kelta_proto::ids::SessionId;
use kelta_proto::settings::PermissionMode;

use crate::Core;
use crate::store::q;

const KEY: &str = "claude.permission_mode";

fn remembered(m: &PermissionMode) -> bool {
    !matches!(m, PermissionMode::DontAsk | PermissionMode::BypassPermissions)
}

fn parse(s: &str) -> Option<PermissionMode> {
    serde_json::from_value(serde_json::Value::String(s.to_owned())).ok()
}

pub(crate) fn launched_with(args: &[String]) -> Option<PermissionMode> {
    args.windows(2).find(|w| w[0] == "--permission-mode").and_then(|w| parse(&w[1]))
}

impl Core {
    pub(crate) fn load_permission_mode(&self) -> Result<(), KeltaError> {
        let v = self.store.call_blocking(|c| q::ui_state_get(c, KEY))?;
        *self.claude_mode.lock() = v.as_deref().and_then(parse).filter(remembered);
        Ok(())
    }

    pub(crate) fn remember_permission_mode(&self, sid: &SessionId, p: &HookPayload) {
        let Some(mode) = p.extra.get("permission_mode").and_then(|v| v.as_str()).and_then(parse) else {
            return;
        };
        {
            let mut s = self.sessions.lock();
            let Some(e) = s.get_mut(sid) else { return };
            if e.permission_mode == Some(mode) {
                return;
            }
            e.permission_mode = Some(mode);
        }
        if !remembered(&mode) {
            return;
        }
        let mut cur = self.claude_mode.lock();
        if *cur != Some(mode) {
            *cur = Some(mode);
            let v = kelta_work::claude::enum_str(&mode);
            self.store.exec("permission_mode", move |c| q::ui_state_set(c, KEY, &v));
        }
    }
}
