// Store-connected view of a work item: its Claude session, PR, git status and phase.

import type { Review, SessionInfo, WorkItem } from '$lib/gen';
import { reviews, sessions, settings, tickets, work } from '$lib/stores';
import { reviewKey } from '$lib/stores/reducers';
import { ticketKey } from '$lib/stores/tickets.svelte';

import { sessionTitle } from '../../shell/labels';
import { ownsSession, phaseOf, questionOf, workKey, type Phase } from './phase';

const ALL = { kind: 'all' } as const;

export function unfinishedWork(): WorkItem[] {
  return work.all.filter((w) => w.state.kind !== 'finished');
}

/** The item's Claude session (live first). */
export function claudeOf(item: WorkItem): SessionInfo | null {
  const mine = item.session_ids
    .map((id) => sessions.get(id))
    .filter((s): s is SessionInfo => s?.kind.type === 'claude');
  return mine.find((s) => s.lifecycle === 'live') ?? mine[0] ?? null;
}

/** #502: Make this a work item is offered on a live Claude session in no unfinished work item. */
export function canMakeWorkItem(s: SessionInfo): boolean {
  if (s.kind.type !== 'claude' || s.lifecycle !== 'live') return false;
  return !unfinishedWork().some((w) => w.id === s.work_item_id || w.session_ids.includes(s.id));
}

/** The item's PR: by `pr_url`, else by branch (a PR Claude opened itself); review checkouts by ref. */
export function prOf(item: WorkItem): Review | null {
  if (item.review) {
    const r = item.review;
    // Now open and focus refresh it (`CodeHost::get`): fresher than the polled lists.
    const fresh = reviews.details[reviewKey(r)]?.data?.review;
    if (fresh) return fresh;
    const all = [...reviews.items(ALL, 'review_requested'), ...reviews.items(ALL, 'authored')];
    return (
      all.find(
        (it) =>
          it.review.ref.account === r.account &&
          it.review.ref.repo === r.repo &&
          it.review.ref.number === r.number,
      )?.review ?? null
    );
  }
  return (
    reviews
      .items(ALL, 'authored')
      .find(
        (it) =>
          (item.pr_url !== null && it.review.url === item.pr_url) ||
          (it.review.source_branch === item.branch && it.project_ids.includes(item.project_id)),
      )?.review ?? null
  );
}

/** The session asking a question for the item (#356): its own session, a workflow run's included; never a session that only holds its claim (#913). */
export function askerOf(item: WorkItem): SessionInfo | null {
  const ids = [item.run?.session_id, ...item.session_ids];
  return (
    ids.map((id) => (id ? sessions.get(id) : null)).find((s) => ownsSession(item, s) && questionOf(s)) ?? null
  );
}

export function phaseNow(item: WorkItem): Phase {
  return phaseOf(
    item,
    askerOf(item) ?? claudeOf(item),
    prOf(item),
    work.git[item.id] ?? null,
    settings.value(item.project_id)?.work.solo ?? false,
  );
}

/** Title for rows and the palette: the ticket or PR title when a list has it, else the scratch task title or branch. */
export function workTitle(item: WorkItem): string {
  if (item.ticket) {
    const key = ticketKey(item.ticket);
    const detail = tickets.details[key]?.data?.ticket.title;
    if (detail) return detail;
    for (const l of Object.values(tickets.lists))
      for (const it of l.data?.items ?? []) if (ticketKey(it.ticket.ref) === key) return it.ticket.title;
    // Lists loaded but none has it: fetch it once (tracker_get, cached in details). Deferred: callers are reactive reads.
    const ref = item.ticket;
    const listed = Object.values(tickets.lists).some((l) => l.data);
    if (listed && !tickets.details[key])
      queueMicrotask(() => {
        if (!tickets.details[key]) void tickets.loadDetail(ref);
      });
  }
  return prOf(item)?.title ?? item.title ?? item.branch;
}

/** What a session's work is called: the item's ticket, PR or task title, else the session's own title (never the bare branch). */
export function sessionWorkTitle(s: SessionInfo): string {
  const item = s.work_item_id ? work.get(s.work_item_id) : null;
  const title = item ? workTitle(item) : null;
  return title && title !== item?.branch ? title : sessionTitle(s);
}

/** `KEY title`, or the title alone when it already starts with the key (no "SHOP-142 SHOP-142", #660). */
export const keyed = (key: string, title: string): string => {
  const rest = title.slice(key.length);
  // The key must end at a word boundary: "SHOP-12 x" does not carry "SHOP-1".
  return title.startsWith(key) && (rest === '' || /^[^\w-]/.test(rest)) ? title : `${key} ${title}`;
};

/** `KEY`, or `KEY #12` / `KEY feat/x-2` while the ticket has other unfinished items (#456). */
export function siblingKey(item: WorkItem): string {
  const key = workKey(item);
  const t = item.ticket;
  const others = work.all.some(
    (w) =>
      w.id !== item.id &&
      w.state.kind !== 'finished' &&
      w.ticket?.account === t?.account &&
      w.ticket?.key === t?.key,
  );
  if (!t || !others) return key;
  const n = prOf(item)?.ref.number ?? item.pr_url?.match(/(\d+)\/?$/)?.[1];
  return n ? `${key} #${n}` : `${key} ${item.branch}`;
}

/** `KEY claude`, `KEY nvim` for sessions of a work item, so three `claude` rows tell apart. */
export function sessionLabel(s: SessionInfo): string {
  const item = s.work_item_id ? work.get(s.work_item_id) : null;
  const name = sessionTitle(s);
  return item ? keyed(siblingKey(item), name) : name;
}
