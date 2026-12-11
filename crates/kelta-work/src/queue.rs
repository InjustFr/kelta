use std::collections::HashSet;
use std::sync::Arc;

use kelta_proto::api::CoreApi;
use kelta_proto::error::KeltaError;
use kelta_proto::ids::WorkItemId;
use kelta_proto::model::{Lifecycle, SessionInfo, SessionKind, WorkItem, WorkState};

use crate::WorkService;

pub(crate) fn may_start(
    live: usize,
    max_live: u32,
    five_hour_pct: Option<f64>,
    hold_pct: Option<f64>,
) -> bool {
    let slot = max_live == 0 || live < max_live as usize;
    let held = matches!((five_hour_pct, hold_pct), (Some(u), Some(h)) if u >= h);
    slot && !held
}

pub fn live_claudes(
    sessions: &[SessionInfo],
    starting: &HashSet<WorkItemId>,
    own: Option<&WorkItemId>,
) -> usize {
    sessions
        .iter()
        .filter(|s| s.kind == SessionKind::Claude && s.lifecycle == Lifecycle::Live)
        .filter(|s| s.work_item_id.as_ref().is_none_or(|w| Some(w) != own && !starting.contains(w)))
        .count()
        + starting.len()
}

pub(crate) fn queue_order(items: &[WorkItem]) -> Vec<WorkItemId> {
    let mut q: Vec<(i32, &str, &WorkItemId)> = items
        .iter()
        .filter_map(|w| match w.state {
            WorkState::Queued { pos } => Some((pos, w.created_at.as_str(), &w.id)),
            _ => None,
        })
        .collect();
    q.sort();
    q.into_iter().map(|(_, _, id)| id.clone()).collect()
}

impl WorkService {
    pub(crate) fn admit(&self, core: &Arc<dyn CoreApi>, id: &WorkItemId) -> bool {
        let settings = core.settings(None);
        let sessions = core.session_list(None);
        let mut starting = self.starting.lock();
        if starting.contains(id) {
            return true;
        }
        let live = live_claudes(&sessions, &starting, Some(id));
        let now = time::OffsetDateTime::now_utc().unix_timestamp();
        let windows: Vec<_> = sessions
            .iter()
            .filter_map(|s| s.claude.as_ref()?.usage.as_ref()?.five_hour.as_ref())
            .filter(|w| w.resets_at > now)
            .collect();
        let five_hour = windows.iter().map(|w| w.used_percentage).reduce(f64::max);
        let hold = settings.claude.queue_hold_pct;
        let ok = may_start(live, settings.claude.max_live, five_hour, hold);
        if ok {
            starting.insert(id.clone());
        } else if let Some(at) =
            windows.iter().filter(|w| hold.is_some_and(|h| w.used_percentage >= h)).map(|w| w.resets_at).min()
        {
            self.wake_at(at - now);
        }
        ok
    }

    fn wake_at(&self, secs: i64) {
        use std::sync::atomic::Ordering::SeqCst;
        let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
        if self.hold_wake.swap(true, SeqCst) {
            return;
        }
        let me = self.me.clone();
        rt.spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(secs.max(0) as u64)).await;
            if let Some(me) = me.upgrade() {
                me.hold_wake.store(false, SeqCst);
                me.kick_queue();
            }
        });
    }

    pub(crate) fn release_slot(&self, id: &WorkItemId) {
        if self.starting.lock().remove(id) {
            self.kick_queue();
        }
    }

    pub(crate) async fn next_queue_pos(&self) -> Result<i32, KeltaError> {
        let items = self.store.list_items(None).await?;
        let max = items.iter().filter_map(|w| match w.state {
            WorkState::Queued { pos } => Some(pos),
            _ => None,
        });
        Ok(max.max().map_or(0, |p| p + 1))
    }

    pub(crate) fn kick_queue(&self) {
        let (Some(me), Ok(rt)) = (self.me.upgrade(), tokio::runtime::Handle::try_current()) else { return };
        rt.spawn(async move {
            if let Err(e) = me.dequeue().await {
                tracing::warn!(error = %e.message, "work queue not drained");
            }
        });
    }

    pub(crate) async fn dequeue(&self) -> Result<(), KeltaError> {
        let core = self.api()?;
        for id in queue_order(&self.store.list_items(None).await?) {
            if self.starting.lock().contains(&id) {
                continue;
            }
            if !self.admit(&core, &id) {
                break;
            }
            let Some(me) = self.me.upgrade() else { return Ok(()) };
            tokio::spawn(async move {
                if let Err(e) = me.run_queued(&id, false).await {
                    tracing::warn!(work_item = %id, error = %e.message, "queued work item did not start");
                }
            });
        }
        Ok(())
    }

    async fn run_queued(&self, id: &WorkItemId, force: bool) -> Result<WorkItem, KeltaError> {
        let lock = self.item_lock(id);
        let _guard = if force { lock.try_lock().map_err(|_| self.busy(id))? } else { lock.lock().await };
        let item = self.load(id).await;
        if !item.as_ref().is_ok_and(|w| matches!(w.state, WorkState::Queued { .. })) {
            self.release_slot(id);
            return match item {
                Ok(_) if force => Err(KeltaError::conflict("work item is not queued")),
                other => other,
            };
        }
        if force {
            self.starting.lock().insert(id.clone());
        }
        self.run_saga_locked(id).await
    }

    pub async fn start_now(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        self.ensure_listener();
        self.run_queued(id, true).await
    }

    pub async fn queue_front(&self, id: &WorkItemId) -> Result<WorkItem, KeltaError> {
        let items = self.store.list_items(None).await?;
        let first = items.iter().filter_map(|w| match w.state {
            WorkState::Queued { pos } => Some(pos),
            _ => None,
        });
        let front = first.min().map_or(0, |p| p - 1);
        let mut queued = false;
        let item = self
            .update(id, |w| {
                queued = matches!(w.state, WorkState::Queued { .. });
                if queued {
                    w.state = WorkState::Queued { pos: front };
                }
                queued
            })
            .await?;
        if !queued {
            return Err(KeltaError::conflict("work item is not queued"));
        }
        Ok(item)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn policy_caps_and_holds() {
        assert!(may_start(1, 2, None, None));
        assert!(!may_start(2, 2, None, None), "cap reached");
        assert!(may_start(9, 0, None, None), "0 = no cap");
        assert!(may_start(0, 2, Some(79.0), Some(80.0)));
        assert!(!may_start(0, 2, Some(80.0), Some(80.0)), "held at the threshold");
        assert!(may_start(0, 2, Some(99.0), None), "no hold configured");
        assert!(may_start(0, 2, None, Some(80.0)), "no usage known");
    }

    #[test]
    fn live_claudes_counts_each_slot_once() {
        let (w, x) = (WorkItemId::new("w"), WorkItemId::new("x"));
        let mut live = kelta_proto::samples::session_info();
        live.kind = SessionKind::Claude;
        live.lifecycle = Lifecycle::Live;
        live.work_item_id = Some(w.clone());
        let mut exited = live.clone();
        exited.lifecycle = Lifecycle::Exited;
        let mut shell = live.clone();
        shell.kind = SessionKind::Shell;
        let s = [live, exited, shell];
        assert_eq!(live_claudes(&s, &HashSet::new(), None), 1);
        assert_eq!(live_claudes(&s, &HashSet::from([w.clone()]), None), 1, "W's Claude is not counted twice");
        assert_eq!(live_claudes(&s, &HashSet::from([w.clone(), x]), None), 2);
        assert_eq!(live_claudes(&s, &HashSet::new(), Some(&w)), 0, "own Claude does not compete");
    }

    #[test]
    fn order_is_pos_then_age() {
        let item = |id: &str, state: WorkState, at: &str| {
            let mut w = kelta_proto::samples::work_item();
            w.id = WorkItemId::new(id);
            w.state = state;
            w.created_at = at.into();
            w
        };
        let items = [
            item("c", WorkState::Queued { pos: 2 }, "2026-01-01T00:00:00Z"),
            item("active", WorkState::Active, "2025-01-01T00:00:00Z"),
            item("b", WorkState::Queued { pos: 1 }, "2026-01-02T00:00:00Z"),
            item("a", WorkState::Queued { pos: 1 }, "2026-01-01T00:00:00Z"),
            item("front", WorkState::Queued { pos: -1 }, "2026-01-03T00:00:00Z"),
        ];
        let ids: Vec<String> = queue_order(&items).iter().map(|i| i.to_string()).collect();
        assert_eq!(ids, ["front", "a", "b", "c"]);
    }
}
