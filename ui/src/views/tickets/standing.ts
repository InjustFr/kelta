import { t } from '$lib/i18n/index.svelte';
import type { Review, TicketItem, WorkItem } from '$lib/gen';
import { sessions, tickets, work } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import { waits, zoneOf } from '../inbox/groups';
import { ticketWork } from '../work/startWork';
import { waitingStatuses } from '../inbox/nextUp.svelte';
import { phaseNow, prOf } from '../work/live';
import { outsidePhase, type Phase } from '../work/phase';
import {
  CLAUDE,
  DEPLOY,
  MERGE,
  PR,
  REVIEW,
  TICKET,
  decisionMark,
  stage,
  workStage,
  type Stage,
} from '../work/stage';
import { mainPr, prLabel } from './prs';

export interface Standing {
  stage: Stage;
  where: string;
}

export function standing(
  item: Pick<TicketItem, 'ticket' | 'prs'>,
  work: { item: WorkItem; phase: Phase; pr: Review | null } | null,
  waiting: boolean,
): Standing {
  const deploy = t('Waiting for a deploy. Nothing for you to do.');
  if (item.ticket.status.category === 'done') return { stage: stage(DEPLOY, 'done'), where: t('Done.') };
  if (work) {
    const { phase } = work;
    const deploying = waiting && phase.section !== 'needs_you' && phase.section !== 'fix';
    const yours = zoneOf(phase.section) === 'yours';
    return {
      stage: workStage(work.item, phase, work.pr, yours, deploying),
      where: deploying
        ? deploy
        : yours
          ? t('{phase}. Next step in the Queue.', { phase: phase.label })
          : t('{phase}.', { phase: phase.label }),
    };
  }
  return byPr(item, waiting, deploy);
}

function byPr(item: Pick<TicketItem, 'prs'>, waiting: boolean, deploy: string): Standing {
  const pr = mainPr(item.prs);
  const live = pr && pr.state !== 'closed' ? pr : null;
  if (waiting) return { stage: { ...stage(DEPLOY, 'wait'), unconfirmed: !live }, where: deploy };
  if (!live) return { stage: stage(TICKET, 'wait'), where: t('Not started in Kelta.') };
  if (live.state === 'merged') return { stage: stage(MERGE, 'wait'), where: t('The PR is merged.') };
  if (live.ci === 'failure' || live.ci === 'error')
    return {
      stage: stage(PR, 'broken', live.review ? REVIEW : PR),
      where: t('A check failed on the PR.'),
    };
  if (live.draft) return { stage: stage(PR, 'wait'), where: t('The PR is still a draft.') };
  if (live.review === 'approved')
    return { stage: stage(MERGE, 'wait'), where: t('Approved, ready to merge.') };
  if (live.review === 'changes_requested')
    return { stage: stage(CLAUDE, 'wait', REVIEW), where: t('Changes requested on the PR.') };
  return { stage: stage(REVIEW, 'wait'), where: t('Waiting on a reviewer.') };
}

export function assignedToMe(item: Pick<TicketItem, 'ticket'>): boolean {
  const a = item.ticket.assignee;
  return (
    !!a &&
    tickets
      .items({ kind: 'all' }, null, 'mine')
      .some((i) => i.ticket.ref.account === item.ticket.ref.account && i.ticket.assignee?.id === a.id)
  );
}

export function standingNow(item: TicketItem): Standing {
  const at = (w: WorkItem): number => workStage(w, phaseNow(w), prOf(w), false).at;
  const lagging = ticketWork(item.ticket.ref).reduce<WorkItem | null>(
    (a, w) => (!a || at(w) < at(a) ? w : a),
    null,
  );
  const w = lagging ?? (item.work_item_id ? work.get(item.work_item_id) : null);
  const live = w && w.state.kind !== 'finished' ? w : null;
  const key = ticketKey(item.ticket.ref);
  const outside = live ? null : sessions.elsewhere.find((o) => o.ticket && ticketKey(o.ticket) === key);
  if (outside && item.ticket.status.category !== 'done') {
    const phase = outsidePhase(outside);
    const yours = zoneOf(phase.section) === 'yours';
    const st = stage(CLAUDE, decisionMark(phase));
    return {
      stage: st,
      where: yours
        ? t('{phase}. Next step in the Queue.', { phase: phase.label })
        : t('{phase}.', { phase: phase.label }),
    };
  }
  return standing(
    item,
    live ? { item: live, phase: phaseNow(live), pr: prOf(live) } : null,
    waits(item, waitingStatuses()),
  );
}

export function prState(item: Pick<TicketItem, 'prs'>): { text: string; bad: boolean } | null {
  const pr = mainPr(item.prs);
  if (!pr) return null;
  const bad = pr.state === 'open' && (pr.ci === 'failure' || pr.ci === 'error');
  const word =
    pr.state === 'merged'
      ? t('merged')
      : pr.state === 'closed'
        ? t('closed')
        : bad
          ? t('checks failed')
          : pr.draft
            ? t('draft')
            : pr.review === 'approved'
              ? t('approved')
              : pr.review === 'changes_requested'
                ? t('changes requested')
                : t('review required');
  return { text: `${prLabel(pr)} ${word}`, bad };
}
