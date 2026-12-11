use kelta_proto::error::KeltaError;
use kelta_proto::events::Notification;
use kelta_proto::ext::Urgency;
use kelta_proto::hooks::{HookPayload, names};
use kelta_proto::ids::{SessionId, WorkItemId};
use kelta_proto::model::{SessionKind, WorkItem, WorkKind, WorkState};

use crate::WorkService;
use crate::git;

pub(crate) fn item_key(item: &WorkItem) -> String {
    match (&item.ticket, &item.review) {
        (Some(t), _) => t.key.clone(),
        (None, Some(r)) => format!("#{}", r.number),
        _ => item.branch.clone(),
    }
}

impl WorkService {
    pub(crate) async fn on_claude_hook(&self, sid: &SessionId, hook: HookPayload) -> Result<(), KeltaError> {
        let event = hook.hook_event_name.as_str();
        let asks = event == names::PERMISSION_REQUEST
            || (event == names::NOTIFICATION
                && matches!(
                    hook.notification_type.as_deref(),
                    Some("permission_prompt" | "elicitation_dialog" | "agent_needs_input")
                ));
        // A new session id comes with SessionStart (/clear, in-Claude /resume); tool hooks are noise.
        if !asks && ![names::SESSION_START, names::USER_PROMPT_SUBMIT, names::STOP].contains(&event) {
            return Ok(());
        }
        let core = self.api()?;
        if core.session_get(sid).is_none_or(|s| s.kind != SessionKind::Claude) {
            return Ok(());
        }
        let Some(item) = self.for_session(sid).await else { return Ok(()) };
        if item.state == WorkState::Finished {
            return Ok(());
        }
        let own = item.kind != WorkKind::Review;
        let mut branch = None;
        let delta = match event {
            names::STOP if own => {
                let env = self.env(&item.project_id, &item.repo_id)?;
                if item.kind == WorkKind::Branch && item.pr_url.is_none() {
                    branch = git::worktree_at(&env.repo.path, &item.worktree)
                        .await
                        .ok()
                        .flatten()
                        .and_then(|w| w.branch);
                }
                Some(self.stop_delta(&env, &item).await?)
            }
            _ => None,
        };
        let uuid = hook.session_id.filter(|u| !u.is_empty());
        let message = hook.last_assistant_message;
        let item = self
            .update(&item.id, |w| {
                let before = (w.review_due, w.claude_replied, w.claude_uuid.clone());
                if uuid.is_some() {
                    w.claude_uuid.clone_from(&uuid);
                }
                let moved = branch.as_ref().is_some_and(|b| *b != w.branch);
                if let Some(b) = &branch {
                    w.branch.clone_from(b);
                }
                if asks || event == names::STOP {
                    w.claude_at = Some(kelta_proto::now_rfc3339());
                }
                if event == names::STOP {
                    w.claude_message.clone_from(&message);
                }
                match (event, delta) {
                    (names::USER_PROMPT_SUBMIT, _) => (w.review_due, w.claude_replied) = (false, false),
                    (names::STOP, Some(d)) => {
                        (w.review_due, w.claude_replied, w.delta) = (d.is_some(), d.is_none(), d);
                    }
                    _ => {}
                }
                asks || event == names::STOP
                    || moved
                    || before != (w.review_due, w.claude_replied, w.claude_uuid.clone())
            })
            .await?;
        let settings = core.settings(Some(&item.project_id));
        let ns = &settings.notifications;
        let (en, on, urgency) = match delta {
            Some(Some(_)) => ("{} ready to review", ns.claude_done, Urgency::Normal),
            Some(None) => ("{}: Claude replied", ns.claude_blocked, Urgency::Critical),
            None => ("{}: Claude finished", ns.claude_done, Urgency::Normal),
        };
        if event == names::STOP && on {
            let key = item_key(&item);
            let title = kelta_proto::i18n::tr(core.settings(None).app.language, en).replace("{}", &key);
            let body = message.map(|m| m.chars().take(200).collect());
            core.notify(Notification {
                title,
                body,
                urgency,
                project_id: Some(item.project_id.clone()),
                session_id: Some(sid.clone()),
                run_id: None,
            })
            .await?;
        }
        Ok(())
    }

    pub async fn mark_reviewed(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        let item = self.load(id).await?;
        if item.kind != WorkKind::Review
            && item.worktree.is_dir()
            && let Err(e) = self.stamp_reviewed(&item).await
        {
            tracing::warn!(work_item = %id, error = %e.message, "reviewed ref not stamped");
        }
        self.update(id, |w| {
            let changed = w.review_due || w.delta.is_some();
            (w.review_due, w.delta) = (false, None);
            changed
        })
        .await
    }

    pub async fn seen(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.update(id, |w| std::mem::take(&mut w.claude_replied)).await
    }
}
