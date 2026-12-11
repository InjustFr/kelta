use kelta_proto::events::{BusEvent, UiEvent, bus};
use kelta_proto::model::WorkItem;

use crate::Core;

pub fn publish(core: &Core, ev: BusEvent) {
    match ev.name.as_str() {
        bus::APP_FOCUS_CHANGED => core.on_window_changed(),
        bus::WORK_UPDATED => match ev.payload.get("work").cloned().map(serde_json::from_value::<WorkItem>) {
            Some(Ok(work)) => {
                core.note_work_pr(&work);
                core.emit(UiEvent::WorkUpdated { work: Box::new(work) });
            }
            _ => tracing::warn!("work.updated without a work item"),
        },
        bus::TICKET_TRANSITIONED | bus::TICKET_ASSIGNED => core.on_ticket_written(&ev.payload),
        _ => {}
    }
    // No receiver = nobody listening; not an error.
    let _ = core.bus.send(ev);
}

impl Core {
    pub(crate) fn publish_ev(&self, ev: BusEvent) {
        publish(self, ev);
    }
}
