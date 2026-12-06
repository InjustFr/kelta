//! The ticket's flow on its work items' events (#461, #565): entering a step of `effective_pipeline`
//! (start, PR opened, merged) runs its `transition_to` and `comment` once per work item, journaled in
//! `effects_done` (`<step>:transition`, `<step>:comment`). Nothing is stored per ticket.

use kelta_proto::codehost::Review;
use kelta_proto::error::ErrorCode;
use kelta_proto::events::{BusEvent, Toast, bus};
use kelta_proto::model::{ProjectInfo, WorkItem};
use kelta_proto::settings::{PipelineEvent, Settings, StepDef, effective_pipeline};

use crate::ops::CHOOSE_DONE;
use crate::saga::{self, Env};
use crate::template::{Mode, render};
use crate::{WorkService, plan};

/// The steps of a ticket from `source`: its pipeline, else the project board's (#460).
pub(crate) fn steps_for(settings: &Settings, project: &ProjectInfo, source: Option<&str>) -> Vec<StepDef> {
    let src = source.and_then(|id| settings.sources.iter().find(|s| s.id == id));
    let binding = src.map(|s| s.tracker.clone()).or_else(|| project.tracker.clone()).unwrap_or_default();
    effective_pipeline(&binding, &settings.work)
}

/// The steps of `item`'s ticket.
pub(crate) fn steps_of(env: &Env, item: &WorkItem) -> Vec<StepDef> {
    steps_for(&env.settings, &env.project, item.ticket_source.as_deref())
}

/// The step `e` enters, if any.
pub(crate) fn step_on(steps: &[StepDef], e: PipelineEvent) -> Option<&StepDef> {
    steps.iter().find(|s| s.on == e)
}

impl WorkService {
    /// Enter the step `e` triggers on `item`'s ticket and run its effects.
    /// Returns why the ticket was not moved (the merge's phase detail).
    pub(crate) async fn signal(
        &self,
        item: &WorkItem,
        e: PipelineEvent,
        review: Option<&Review>,
    ) -> Option<String> {
        let t = item.ticket.as_ref()?;
        let env = match self.env(&item.project_id, &item.repo_id) {
            Ok(e) => e,
            Err(e) => return Some(format!("ticket not moved: {}", e.message)),
        };
        let steps = steps_of(&env, item);
        let step = step_on(&steps, e)?;
        // Per ticket: two signals on one item would both read the journal before either effect is saved.
        let lock = self.step_lock(t);
        let _g = lock.lock().await;
        self.enter_effects(&env, item, step, e, review).await
    }

    /// The transition and comment of `step`, each once per (item, step) through the item's journal.
    async fn enter_effects(
        &self,
        env: &Env,
        item: &WorkItem,
        step: &StepDef,
        e: PipelineEvent,
        review: Option<&Review>,
    ) -> Option<String> {
        let t = item.ticket.as_ref()?;
        let mut j = self.load_journal(&item.id);
        let (tk, ck) = (format!("{}:transition", step.id), format!("{}:comment", step.id));
        let target = step.transition_to.as_ref().filter(|_| !j.effects_done.contains(&tk));
        let mut ctx = self.item_ctx(env, item, &j);
        if let Some(r) = review {
            plan::add_review(&mut ctx, r);
        }
        let comment = step
            .comment
            .as_ref()
            .filter(|_| !j.effects_done.contains(&ck))
            .and_then(|c| render(c, &ctx, Mode::Lenient).ok())
            .filter(|c| !c.trim().is_empty());
        if target.is_none() && comment.is_none() {
            return None;
        }
        let tracker = match env.core.tracker_for(&t.account).await {
            Ok(x) => x,
            Err(e) => return Some(format!("ticket not moved: {}", e.message)),
        };
        let mut why = None;
        if let Some(target) = target {
            // Never guess between Done statuses on merge (FLOW §4.6).
            let strict = e == PipelineEvent::Merged;
            match saga::apply_transition(
                &env.core,
                tracker.as_ref(),
                t,
                target,
                &item.project_id,
                &item.id,
                strict,
            )
            .await
            {
                Ok(_) => {
                    j.effects_done.insert(tk);
                }
                Err(e) if strict && e.code == ErrorCode::Conflict => why = Some(CHOOSE_DONE.into()),
                Err(e) if strict => why = Some(format!("ticket not moved: {}", e.message)),
                Err(e) => {
                    let msg = format!("transition failed — {}", e.message);
                    env.core.toast(Toast::warn(format!("{}: {msg}", t.key)));
                    why = Some(msg);
                }
            }
        }
        if let Some(body) = comment {
            // At most once: journaled before posting, as the Start saga does.
            j.effects_done.insert(ck);
            if let Err(e) = self.save_journal_fresh(&item.id, &mut j) {
                tracing::warn!(error = %e.message, "step comment journal not saved");
            }
            match tracker.comment(t, &body).await {
                Ok(()) => env.core.publish(
                    BusEvent::new(
                        bus::TICKET_COMMENTED,
                        serde_json::json!({ "ticket": t, "markdown": body }),
                    )
                    .with_project(item.project_id.clone())
                    .with_work_item(item.id.clone()),
                ),
                Err(e) => env.core.toast(Toast::warn(format!("{}: comment failed — {}", t.key, e.message))),
            }
        }
        if let Err(e) = self.save_journal_fresh(&item.id, &mut j) {
            tracing::warn!(error = %e.message, "step effects journal not saved");
        }
        why
    }
}

#[cfg(test)]
mod tests {
    use kelta_proto::settings::{TrackerBinding, WorkSettings};

    use super::*;

    #[test]
    fn step_on_finds_the_built_in_steps() {
        let steps = effective_pipeline(&TrackerBinding::default(), &WorkSettings::default());
        assert_eq!(step_on(&steps, PipelineEvent::PrOpened).unwrap().id, "pr");
        assert_eq!(step_on(&steps, PipelineEvent::Merged).unwrap().id, "done");
    }
}
