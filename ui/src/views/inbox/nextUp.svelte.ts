import { t } from '$lib/i18n/index.svelte';
import type { NextUpItem, ProjectId, TicketItem, TicketRef } from '$lib/gen';
import { nextUpList, nextUpPut, nextUpRemove, ticketSeen } from '$lib/ipc/commands';
import { projects, settings, tickets, toasts, work } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import { waits, type Waiting } from './groups';

const ALL = { kind: 'all' } as const;
const DAY_MS = 24 * 3600 * 1000;
export const SNOOZE_DAYS = 7;

export function rankBetween(a: number | null, b: number | null): number {
  if (a === null) return b === null ? 0 : b - 1;
  return b === null ? a + 1 : (a + b) / 2;
}

export function droppedRank(ranks: readonly number[], from: number, to: number): number | null {
  if (from < 0 || to < 0 || from >= ranks.length || to >= ranks.length || from === to) return null;
  const rest = ranks.filter((_, i) => i !== from);
  return rankBetween(rest[to - 1] ?? null, rest[to] ?? null);
}

export const isSnoozed = (it: NextUpItem | undefined, now: number): boolean =>
  !!it?.snoozed_until && Date.parse(it.snoozed_until) > now;

const isOpen = (t: TicketItem, waiting?: Waiting): boolean =>
  t.ticket.status.category !== 'done' && !waits(t, waiting);

export const waitingStatuses = (): Waiting =>
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt per call, not state
  new Map((settings.value()?.sources ?? []).map((s) => [s.id, s.waiting_statuses ?? []]));

export const inFlightStatuses = (): Waiting =>
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt per call, not state
  new Map((settings.value()?.sources ?? []).map((s) => [s.id, s.in_flight_statuses ?? []]));

export function groomQueue(
  pool: readonly TicketItem[],
  entries: Readonly<Record<string, NextUpItem>>,
  isNew: (key: string) => boolean,
  started: (t: TicketItem) => boolean,
  waiting: Waiting,
  now: number,
): TicketItem[] {
  const open = pool.filter((t) => {
    const e = entries[ticketKey(t.ticket.ref)];
    return isOpen(t, waiting) && !started(t) && e?.rank == null && !isSnoozed(e, now);
  });
  const fresh = open.filter((t) => isNew(ticketKey(t.ticket.ref)));
  return [...fresh, ...open.filter((t) => !fresh.includes(t))];
}

export function ticketPool(): TicketItem[] {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local dedupe, not state
  const out = new Map<string, TicketItem>();
  for (const who of ['mine', 'unassigned'] as const)
    for (const t of tickets.items(ALL, null, who))
      if (!out.has(ticketKey(t.ticket.ref))) out.set(ticketKey(t.ticket.ref), t);
  return [...out.values()];
}

export async function loadPool(force = false): Promise<void> {
  await Promise.allSettled([
    tickets.load(ALL, null, force, 'mine'),
    tickets.load(ALL, null, force, 'unassigned'),
    nextUp.load(),
  ]);
  await nextUp.baseline();
}

const started = (t: TicketItem): boolean => work.forTicket(t.ticket.ref) !== null;

class NextUpStore {
  entries = $state<Record<string, NextUpItem>>({});
  seen = $state<Record<string, true>>({});
  loaded = $state(false);

  async load(): Promise<void> {
    try {
      const r = await nextUpList({});
      this.entries = Object.fromEntries(r.items.map((i) => [ticketKey(i.ticket), i]));
      this.seen = Object.fromEntries(r.seen.map((k) => [k, true]));
      this.loaded = true;
    } catch (err) {
      toasts.error(err, t('Loading Next up'));
    }
  }

  isNewKey(key: string): boolean {
    return (
      this.loaded &&
      !(key in this.seen) &&
      tickets.items(ALL, null, 'mine').some((t) => ticketKey(t.ticket.ref) === key)
    );
  }

  isNew(ref: TicketRef): boolean {
    return this.isNewKey(ticketKey(ref));
  }

  parked(ref: TicketRef, now = Date.now()): boolean {
    const e = this.entries[ticketKey(ref)];
    return e !== undefined && (e.rank !== null || isSnoozed(e, now));
  }

  ordered(now = Date.now()): NextUpItem[] {
    return Object.values(this.entries)
      .filter((e) => e.rank !== null && !isSnoozed(e, now))
      .sort((a, b) => a.rank! - b.rank!);
  }

  add(ref: TicketRef, projectId: ProjectId | null, top: boolean): Promise<void> {
    const key = ticketKey(ref);
    const ranks = Object.values(this.entries).flatMap((e) =>
      e.rank === null || ticketKey(e.ticket) === key ? [] : [e.rank],
    );
    const rank = ranks.length === 0 ? 0 : top ? Math.min(...ranks) - 1 : Math.max(...ranks) + 1;
    this.markSeen(ref);
    return this.#put({ project_id: projectId ?? '', ticket: ref, rank, snoozed_until: null });
  }

  snooze(ref: TicketRef, projectId: ProjectId | null, days = SNOOZE_DAYS): Promise<void> {
    const until = new Date(Date.now() + days * DAY_MS).toISOString();
    this.markSeen(ref);
    return this.#put({
      project_id: projectId ?? '',
      ticket: ref,
      rank: this.entries[ticketKey(ref)]?.rank ?? null,
      snoozed_until: until,
    });
  }

  move(ref: TicketRef, delta: 1 | -1, shown: readonly TicketRef[]): Promise<void> {
    const from = shown.findIndex((r) => ticketKey(r) === ticketKey(ref));
    return this.moveTo(ref, from + delta, shown);
  }

  moveTo(ref: TicketRef, to: number, shown: readonly TicketRef[]): Promise<void> {
    const ranks = shown.map((r) => this.entries[ticketKey(r)]?.rank ?? 0);
    const from = shown.findIndex((r) => ticketKey(r) === ticketKey(ref));
    const rank = from < 0 ? null : droppedRank(ranks, from, to);
    const e = this.entries[ticketKey(ref)];
    return rank === null || !e ? Promise.resolve() : this.#put({ ...e, rank });
  }

  async remove(ref: TicketRef): Promise<void> {
    const { [ticketKey(ref)]: gone, ...rest } = this.entries;
    if (!gone) return;
    this.entries = rest;
    await nextUpRemove({ ticket: ref }).catch((err) =>
      toasts.error(err, t('Removing {key} from Next up', { key: ref.key })),
    );
  }

  markSeen(ref: TicketRef): void {
    const key = ticketKey(ref);
    if (key in this.seen) return;
    this.seen = { ...this.seen, [key]: true };
    ticketSeen({ tickets: [ref] }).catch((err) =>
      toasts.error(err, t('Marking {key} seen', { key: ref.key })),
    );
  }

  async baseline(): Promise<void> {
    const mine = tickets.list(ALL, null, 'mine');
    if (!this.loaded || Object.keys(this.seen).length || !mine.data || mine.error) return;
    const refs = mine.data.items.map((t) => t.ticket.ref);
    if (!refs.length) return;
    this.seen = Object.fromEntries(refs.map((r) => [ticketKey(r), true]));
    await ticketSeen({ tickets: refs }).catch((err) => toasts.error(err, t('Marking tickets seen')));
  }

  async prune(): Promise<void> {
    const lists = (['mine', 'unassigned'] as const).map((w) => tickets.list(ALL, null, w));
    const whole = lists.every((l) => l.data && !l.error && !l.stale && !l.data.next && !l.data.errors.length);
    const pool = new Map(ticketPool().map((t) => [ticketKey(t.ticket.ref), t]));
    for (const [key, e] of Object.entries(this.entries)) {
      if (e.rank === null) continue;
      const t = pool.get(key);
      if (t ? !isOpen(t) || started(t) : whole && projects.openProjects.some((p) => p.id === e.project_id))
        await this.remove(e.ticket);
    }
  }

  async #put(item: NextUpItem): Promise<void> {
    this.entries = { ...this.entries, [ticketKey(item.ticket)]: item };
    try {
      await nextUpPut({ item });
    } catch (err) {
      toasts.error(err, t('Saving {key} in Next up', { key: item.ticket.key }));
      await this.load();
    }
  }
}

export const nextUp = new NextUpStore();
