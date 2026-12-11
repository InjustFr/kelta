import { formatDate, t, tn } from '$lib/i18n/index.svelte';
import type { KeltaError, TicketRef } from '$lib/gen';
import { outsideJump } from '$lib/ipc/commands';
import { projects, reviews, sessions, tickets, toasts, ui, work } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import { revealSession } from '../../shell/nav';
import { runPrimary } from '../work/actions';
import { batch, claudeSlots, startsNow } from '../work/batch.svelte';
import { phaseNow, unfinishedWork } from '../work/live';
import { goToWork, openFromNow, openReview } from '../work/nav';
import { reviewLocally, startWorkOnTicket } from '../work/startWork';
import { nowSections, waitingCount, zoneCount, type NowRow, type Section } from './groups';
import { inFlightStatuses, loadPool, nextUp, ticketPool, waitingStatuses } from './nextUp.svelte';

const ALL = { kind: 'all' } as const;
const MINE = 'mine' as const;

export function currentSections(): Section[] {
  const mine = tickets.items(ALL, null, MINE);
  const pool = new Map(ticketPool().map((t) => [ticketKey(t.ticket.ref), t]));
  const now = Date.now();
  const keys = (pick: (ref: TicketRef) => boolean): Set<string> =>
    new Set(mine.filter((t) => pick(t.ticket.ref)).map((t) => ticketKey(t.ticket.ref)));
  return nowSections({
    work: unfinishedWork().map((item) => ({ item, phase: phaseNow(item) })),
    sessions: sessions.all,
    outside: sessions.elsewhere,
    requested: reviews.items(ALL, 'review_requested'),
    authored: reviews.items(ALL, 'authored'),
    tickets: mine,
    nextUp: nextUp.ordered(now).flatMap((e) => pool.get(ticketKey(e.ticket)) ?? []),
    parked: keys((ref) => nextUp.parked(ref, now)),
    fresh: keys((ref) => nextUp.isNew(ref)),
    waiting: waitingStatuses(),
    inFlight: inFlightStatuses(),
  });
}

export interface NowSummary {
  sections: Section[];
  yours: number;
  claude: number;
  others: number;
  top: string;
  waiting: number;
}

export function nowSummary(): NowSummary {
  const sections = currentSections();
  const yours = zoneCount(sections, 'yours');
  const claude = zoneCount(sections, 'claude');
  const others = zoneCount(sections, 'waiting');
  return {
    sections,
    yours,
    claude,
    others,
    top: yours
      ? t('{n} yours', { n: yours })
      : claude
        ? tn('{n} working', '{n} working', claude)
        : others
          ? t('{n} waiting on others', { n: others })
          : t('Nothing waiting'),
    waiting: waitingCount(sections),
  };
}

export function asOf(): { at: string; ms: number; error: KeltaError | null } | null {
  const lists = [
    tickets.list(ALL, null, MINE),
    reviews.list(ALL, 'review_requested'),
    reviews.list(ALL, 'authored'),
  ];
  const bad = lists.filter((l) => l.stale || l.error || (l.data?.errors.length ?? 0) > 0);
  if (bad.length === 0 && !work.gitError) return null;
  const times = [...bad.map((l) => l.fetchedAt), work.gitError ? work.gitAt : null].filter(
    (t): t is number => t !== null,
  );
  const ms = times.length ? Math.min(...times) : Date.now();
  const at = formatDate(ms, { hour: '2-digit', minute: '2-digit' });
  return { at, ms, error: bad.find((l) => l.error)?.error ?? null };
}

export async function refreshNow(force = false): Promise<void> {
  await Promise.allSettled([
    loadPool(force),
    reviews.load(ALL, 'review_requested', force),
    reviews.load(ALL, 'authored', force),
    work.refreshStatus(),
    sessions.loadOutside(),
    ...unfinishedWork().flatMap((w) => (w.review ? [reviews.loadDetail(w.review)] : [])),
  ]);
  await nextUp.prune();
}

export function startNextUp(rows: readonly NowRow[]): void {
  const { live, max } = claudeSlots();
  const n = startsNow(rows.length, live, max);
  if (n === 0) {
    toasts.info(t('No free Claude slot ({live}/{max} live)', { live, max }));
    return;
  }
  batch.clear();
  for (const r of rows.slice(0, n))
    if (r.type === 'ticket') batch.toggle(r.ticket.ticket.ref, r.ticket.project_ids[0] ?? null);
  ui.openSheet('start_batch');
}

function rowProject(ids: readonly string[]): string | null {
  return ids[0] ?? projects.activeId;
}

export async function goToRow(row: NowRow): Promise<void> {
  switch (row.type) {
    case 'work':
      await goToWork(row.item);
      return;
    case 'session':
      await revealSession(row.session.id);
      return;
    case 'outside':
      await jumpOutside(row.session.id);
      return;
    case 'review': {
      const pid = rowProject(row.review.project_ids);
      if (pid) await openReview(pid, { kind: 'review_detail', review: row.review.review.ref });
      return;
    }
    case 'ticket': {
      const pid = rowProject(row.ticket.project_ids);
      if (pid) await openFromNow(pid, { kind: 'ticket_detail', ticket: row.ticket.ticket.ref });
    }
  }
}

export async function jumpOutside(id: string): Promise<void> {
  try {
    const place = await outsideJump({ id });
    if (place !== null)
      toasts.info(
        place
          ? t('Kelta cannot bring its window forward: it runs in {place}.', { place })
          : t('Kelta cannot bring its window forward.'),
      );
  } catch (err) {
    toasts.error(err, t('Could not reach that Claude session'));
  }
}

export async function enterRow(row: NowRow): Promise<void> {
  if (row.type === 'work') await runPrimary(row.item);
  else if (row.type === 'ticket')
    await startWorkOnTicket(row.ticket.ticket.ref, null, { source: row.ticket.source_ids[0] ?? null });
  else await goToRow(row);
}

export function reviewRowLocally(row: Extract<NowRow, { type: 'review' }>): void {
  void reviewLocally(row.review.review.ref, row.review.project_ids[0]);
}
