import { msg, t } from '$lib/i18n/index.svelte';
import type { Review, WorkItem } from '$lib/gen';
import type { RunState } from '$lib/state';
import type { LineStage, LineState } from '$lib/ui/lineStage';

import { ZONES, zoneOf } from '../inbox/groups';
import type { Phase, PhaseId } from './phase';

export const STAGES = [
  msg('Ticket'),
  msg('Claude'),
  msg('PR'),
  msg('Review'),
  msg('Merge'),
  msg('Deploy'),
] as const;

export const TICKET = 0;
export const CLAUDE = 1;
export const PR = 2;
export const REVIEW = 3;
export const MERGE = 4;
export const DEPLOY = 5;

export type Mark = 'you' | 'turn' | 'wait' | 'broken' | 'done';

export interface Stage {
  at: number;
  reached: number;
  mark: Mark;
  unconfirmed?: boolean;
}

const AT: Partial<Record<PhaseId, number>> = {
  unpushed: PR,
  ready: PR,
  rebased: PR,
  remote_new: PR,
  draft: PR,
  checks_failed: PR,
  in_review: REVIEW,
  changes_requested: REVIEW,
  new_comments: REVIEW,
  reviewing: REVIEW,
  updated: REVIEW,
  reviewed: REVIEW,
  approved: MERGE,
  ready_to_merge: MERGE,
  checks_running: PR,
  conflicts: MERGE,
  merged: MERGE,
  closed: MERGE,
};

export const stage = (at: number, mark: Mark, reached = at): Stage => ({
  at,
  reached: Math.max(at, reached),
  mark,
});

export const stageName = (s: Stage): string => t(STAGES[s.at]!);

export const lineOf = (s: Stage): { at: LineStage; state: LineState } => ({
  at: s.mark === 'done' ? 'done' : (['plan', 'build', 'review', 'review', 'ship', 'ship'] as const)[s.at]!,
  state: ({ you: 'needs', turn: 'needs', wait: 'working', broken: 'failed', done: 'merged' } as const)[
    s.mark
  ],
});

export const stateOfStage = (s: Stage): RunState | null =>
  (({ you: 'needs', turn: 'turn', wait: null, broken: 'failed', done: 'finished' }) as const)[s.mark];

export const decisionMark = (phase: Pick<Phase, 'id' | 'section'>): Mark =>
  phase.id === 'replied' || phase.section === 'to_review'
    ? 'turn'
    : phase.section === 'needs_you'
      ? 'you'
      : 'wait';

export function workStage(
  item: Pick<WorkItem, 'pr_url' | 'review' | 'feedback_at'>,
  phase: Pick<Phase, 'id' | 'lamp' | 'section'>,
  pr: Pick<Review, 'decision'> | null,
  mine: boolean,
  deploying = false,
): Stage {
  const reviewed = !!item.feedback_at || pr?.decision === 'changes_requested' || pr?.decision === 'approved';
  const opened = !!item.pr_url || !!item.review || pr !== null;
  const s = deploying
    ? stage(DEPLOY, 'wait')
    : stage(
        AT[phase.id] ?? CLAUDE,
        phase.lamp === 'error'
          ? 'broken'
          : phase.id === 'merged'
            ? 'done'
            : mine
              ? decisionMark(phase)
              : 'wait',
        reviewed ? REVIEW : opened ? PR : CLAUDE,
      );
  return s;
}

export function workHeader(
  item: Pick<WorkItem, 'pr_url' | 'review' | 'feedback_at'>,
  phase: Pick<Phase, 'id' | 'lamp' | 'label' | 'detail' | 'section'>,
  pr: Pick<Review, 'decision'> | null,
): { stage: Stage; why: string } {
  const zone = zoneOf(phase.section);
  return {
    stage: workStage(item, phase, pr, zone === 'yours', false),
    why: t('{whose}: {what}', {
      whose: t(ZONES.find((z) => z.id === zone)!.label),
      what: phase.detail ? `${phase.label}, ${phase.detail}` : phase.label,
    }),
  };
}
