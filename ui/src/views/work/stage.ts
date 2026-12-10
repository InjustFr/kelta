// The stage track (#399): where an item stands on the way from ticket to deploy, and whose move it is.
// Pure; Now draws it on every row, Tickets and Reviews reuse it (#400, #401).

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

/** Whose move: `you` a question for you (Needs you), `turn` Claude's turn ended (Your turn), both amber; a ring while it waits on others, a diamond when something broke, a dot once done. */
export type Mark = 'you' | 'turn' | 'wait' | 'broken' | 'done';

export interface Stage {
  /** Where the item is now (an index of STAGES). */
  at: number;
  /** The furthest stage it reached: an item sent back to Claude after review keeps the line to Review. */
  reached: number;
  mark: Mark;
  /** Only the tracker's word for it (#400): no branch or PR seen, so the line is dotted. */
  unconfirmed?: boolean;
}

/** Phases past Claude; every other phase sits with Claude (asking, working, to review, failed start). */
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

/** The name of the stage the item is at, translated. */
export const stageName = (s: Stage): string => t(STAGES[s.at]!);

/** The line track's place for a six-stage Stage (#650): Ticket → Plan, Claude → Build, PR and Review → Review, Merge and Deploy → Ship; a done mark → Done. */
export const lineOf = (s: Stage): { at: LineStage; state: LineState } => ({
  at: s.mark === 'done' ? 'done' : (['plan', 'build', 'review', 'review', 'ship', 'ship'] as const)[s.at]!,
  state: ({ you: 'needs', turn: 'needs', wait: 'working', broken: 'failed', done: 'merged' } as const)[
    s.mark
  ],
});

export const stateOfStage = (s: Stage): RunState | null =>
  (({ you: 'needs', turn: 'turn', wait: null, broken: 'failed', done: 'finished' }) as const)[s.mark];

/** The decision a row waits on (#762): Claude asking is Needs you, Claude's reply or a diff to review is Your turn; anything else waits, in ink. */
export const decisionMark = (phase: Pick<Phase, 'id' | 'section'>): Mark =>
  phase.id === 'replied' || phase.section === 'to_review'
    ? 'turn'
    : phase.section === 'needs_you'
      ? 'you'
      : 'wait';

/** A work item's stage. `mine`: its row is in the Queue's Yours zone. `deploying`: its ticket waits for a deploy. */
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

/** The work tab header (#428): the item's stage, its mark by Now's zone, and why in one sentence. */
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
