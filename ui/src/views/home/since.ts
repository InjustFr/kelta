import type { WorkEvent, WorkItem, WorkStatus } from '$lib/gen';
import { t, tn } from '$lib/i18n/index.svelte';

import type { HomeRow } from './rows';

export const ciFailing = (s: WorkStatus): boolean =>
  s.kind === 'review_ready' && (s.ci === 'failure' || s.ci === 'error');

export function wordOf(e: WorkEvent): string {
  const s = e.status;
  switch (s.kind) {
    case 'released':
      return t('Released');
    case 'merged':
      return t('Merged');
    case 'review_ready':
      return ciFailing(s) ? t('CI failing') : s.ci === 'success' ? t('CI passing') : t('PR opened');
    case 'finished_no_changes':
      return t('Finished');
    case 'stopped':
      return t('Stopped');
    case 'failed':
      return s.phase ? t('Failed at {phase}', { phase: s.phase }) : t('Failed');
    default:
      return e.words;
  }
}

export function summaryOf(events: WorkEvent[]): string {
  const n = (k: WorkStatus['kind']) => events.filter((e) => e.status.kind === k).length;
  const [r, m, f] = [n('released'), n('merged'), n('failed')];
  const parts = [
    ...(r ? [tn('{n} released', '{n} released', r)] : []),
    ...(m ? [tn('{n} merged', '{n} merged', m)] : []),
    ...(f ? [tn('{n} failed', '{n} failed', f)] : []),
  ];
  return parts.length ? parts.join(', ') : tn('{n} event', '{n} events', events.length);
}

const RESUMABLE: ReadonlySet<WorkItem['state']['kind']> = new Set([
  'active',
  'pr_open',
  'merged',
  'pr_closed',
]);

export const resumable = (item: WorkItem): boolean => RESUMABLE.has(item.state.kind);

export function rowOf<R extends Pick<HomeRow, 'session' | 'run'>>(
  rows: R[],
  workItemId: string,
  item: WorkItem | null | undefined,
): R | undefined {
  return rows.find(
    (r) =>
      r.session?.work_item_id === workItemId ||
      (r.run && (workItemId === `run-${r.run.run_id}` || item?.run?.run_id === r.run.run_id)),
  );
}
