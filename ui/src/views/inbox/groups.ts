import { msg } from '$lib/i18n/index.svelte';
import { STATE_WORD } from '$lib/state';
import type { OutsideSession, ReviewItem, SessionInfo, TicketItem, WorkItem } from '$lib/gen';

import { reviewPhase } from '../work/common';
import { siblingKey } from '../work/live';
import { questionOf, type Lamp, type NowSection, type Phase, type PhaseId } from '../work/phase';

export interface WorkEntry {
  item: WorkItem;
  phase: Phase;
}

export type NowRow =
  | { type: 'work'; id: string; item: WorkItem; phase: Phase; blocked?: boolean; status?: string }
  | { type: 'session'; id: string; session: SessionInfo }
  | { type: 'outside'; id: string; session: OutsideSession }
  | { type: 'review'; id: string; review: ReviewItem; mine: boolean; reason: string }
  | { type: 'ticket'; id: string; ticket: TicketItem };

export interface NowInput {
  work: readonly WorkEntry[];
  sessions: readonly SessionInfo[];
  outside?: readonly OutsideSession[];
  requested: readonly ReviewItem[];
  authored: readonly ReviewItem[];
  tickets: readonly TicketItem[];
  nextUp?: readonly TicketItem[];
  parked?: ReadonlySet<string>;
  fresh?: ReadonlySet<string>;
  waiting?: Waiting;
  inFlight?: Waiting;
}

export type Waiting = ReadonlyMap<string, readonly string[]>;

export const waits = (t: TicketItem, waiting?: Waiting): boolean =>
  t.source_ids.some((id) => waiting?.get(id)?.includes(t.ticket.status.name));

export interface Section {
  id: NowSection;
  label: string;
  lamp: Lamp;
  rows: NowRow[];
  more: number;
  folded?: boolean;
}

export const SECTIONS: readonly { id: NowSection; label: string; lamp: Lamp; folded?: boolean }[] = [
  { id: 'needs_you', label: msg('Claude needs you'), lamp: 'needs_input' },
  { id: 'to_review', label: msg('Ready for review'), lamp: 'done' },
  { id: 'next_up', label: msg('Next up'), lamp: 'none' },
  { id: 'new', label: msg('New for you'), lamp: 'none' },
  { id: 'fix', label: msg('Fix'), lamp: 'error' },
  { id: 'requests', label: msg('Review requests'), lamp: 'none' },
  { id: 'ship', label: msg('Ship and clean up'), lamp: 'none' },
  { id: 'claude', label: msg('Claude working'), lamp: 'working' },
  { id: 'in_flight', label: msg('In flight'), lamp: 'working' },
  { id: 'elsewhere', label: msg('Elsewhere'), lamp: 'none' },
  { id: 'blocked', label: msg('Blocked'), lamp: 'none' },
  { id: 'up_next', label: msg('Up next'), lamp: 'none' },
  { id: 'waiting', label: msg('Waiting to deploy'), lamp: 'none', folded: true },
];

export const WAITING: readonly NowSection[] = ['needs_you', 'to_review', 'fix', 'requests'];

export const UP_NEXT_MAX = 10;

const NEEDS_ME = new Set<NowSection>(['needs_you', 'fix', 'to_review']);

const PHASE_ORDER: Partial<Record<PhaseId, number>> = {
  changes_requested: 0,
  new_comments: 0,
  checks_failed: 1,
  remote_new: 2,
  rebase_stopped: 3,
  conflicts: 3,
  failed: 4,
  approved: 0,
  ready_to_merge: 0,
  checks_running: 1,
  unpushed: 1,
  rebased: 1,
  ready: 2,
  merged: 3,
  closed: 3,
  reviewed: 4,
  working: 0,
  starting: 0,
  in_review: 1,
  no_changes: 2,
  missing: 2,
};

const prKey = (r: ReviewItem): string =>
  `${r.review.ref.account}:${r.review.ref.repo}#${r.review.ref.number}`;
const ticketKey = (t: TicketItem): string => `${t.ticket.ref.account}:${t.ticket.ref.key}`;

export const isNextUp = (row: NowRow): row is Extract<NowRow, { type: 'ticket' }> =>
  row.type === 'ticket' && row.id.startsWith('n:');

export function nowSections(input: NowInput): Section[] {
  type Ranked = { row: NowRow; rank: number; at: string; size: number };
  const by = new Map<NowSection, Ranked[]>(SECTIONS.map((s) => [s.id, []]));
  const add = (section: NowSection, row: NowRow, rank: number, at: string, size = 0) =>
    by.get(section)!.push({ row, rank, at, size });

  const away = (t: TicketItem | undefined): 'waiting' | 'in_flight' | null =>
    !t || t.ticket.status.category === 'done'
      ? null
      : waits(t, input.waiting)
        ? 'waiting'
        : waits(t, input.inFlight)
          ? 'in_flight'
          : null;
  const known = new Map([...(input.nextUp ?? []), ...input.tickets].map((t) => [ticketKey(t), t]));

  const itemIds = new Set(input.work.map((w) => w.item.id));
  for (const { item, phase } of input.work) {
    const tk = item.ticket ? known.get(`${item.ticket.account}:${item.ticket.key}`) : undefined;
    const gone = phase.section === 'needs_you' || phase.section === 'fix' ? null : away(tk);
    const held = !gone && !!tk?.ticket.blocked && !NEEDS_ME.has(phase.section);
    const claude = phase.section === 'in_flight' && phase.lamp === 'working';
    add(
      gone ?? (held ? 'blocked' : claude ? 'claude' : phase.section),
      {
        type: 'work',
        id: `w:${item.id}`,
        item,
        phase,
        ...(gone && tk ? { status: tk.ticket.status.name } : held ? { blocked: true } : {}),
      },
      PHASE_ORDER[phase.id] ?? 0,
      item.claude_at ?? item.created_at,
      item.delta ? item.delta.lines + item.delta.generated : 0,
    );
  }

  const runIds = new Set(input.work.flatMap((w) => w.item.session_ids));
  for (const s of input.sessions)
    if (
      !(s.work_item_id && itemIds.has(s.work_item_id)) &&
      (questionOf(s) ? !runIds.has(s.id) : s.status === 'needs_input')
    )
      add('needs_you', { type: 'session', id: `s:${s.id}`, session: s }, 0, s.created_at);
  for (const s of input.outside ?? [])
    add(
      s.status === 'needs_input' ? 'needs_you' : 'elsewhere',
      { type: 'outside', id: `o:${s.id}`, session: s },
      1,
      s.updated_at,
    );

  const ownedPrs = new Set<string>();
  for (const { item } of input.work) {
    if (item.review) ownedPrs.add(`${item.review.account}:${item.review.repo}#${item.review.number}`);
    for (const a of input.authored)
      if (
        a.review.url === item.pr_url ||
        (a.review.source_branch === item.branch && a.project_ids.includes(item.project_id))
      )
        ownedPrs.add(prKey(a));
  }
  for (const r of input.requested) {
    const rp = reviewPhase(r.review);
    if (ownedPrs.has(prKey(r)) || rp === 'reviewed') continue;
    const reason = r.review.blocking
      ? msg("Blocking: you're the last reviewer")
      : rp === 'updated'
        ? msg('Updated since your review')
        : msg('Review requested');
    add(
      'requests',
      { type: 'review', id: `r:${prKey(r)}`, review: r, mine: false, reason },
      r.review.blocking ? 0 : 1,
      r.review.requested_at ?? r.review.updated_at,
    );
  }
  for (const a of input.authored) {
    if (a.review.assigned || ownedPrs.has(prKey(a))) continue;
    const reason =
      a.review.decision === 'changes_requested'
        ? msg('Changes requested')
        : a.review.ci === 'failure' || a.review.ci === 'error'
          ? msg('Checks failed')
          : null;
    if (reason)
      add(
        'fix',
        { type: 'review', id: `p:${prKey(a)}`, review: a, mine: true, reason },
        reason === 'Changes requested' ? 0 : 1,
        a.review.updated_at,
      );
    else
      add(
        'in_flight',
        { type: 'review', id: `p:${prKey(a)}`, review: a, mine: true, reason: msg('In review') },
        1,
        a.review.updated_at,
      );
  }

  const started = new Set(
    input.work.flatMap(({ item }) => (item.ticket ? [`${item.ticket.account}:${item.ticket.key}`] : [])),
  );
  const todo = (t: TicketItem): boolean =>
    t.ticket.status.category !== 'done' && !away(t) && !started.has(ticketKey(t));
  const open = (t: TicketItem): boolean => todo(t) && !t.ticket.blocked;
  const held = new Map<string, TicketItem>();
  for (const t of [...(input.nextUp ?? []), ...input.tickets.filter((t) => !input.parked?.has(ticketKey(t)))])
    if (todo(t) && t.ticket.blocked && !held.has(ticketKey(t))) held.set(ticketKey(t), t);
  [...held.values()].forEach((t, i) =>
    add('blocked', { type: 'ticket', id: `t:${ticketKey(t)}`, ticket: t }, 9, String(i).padStart(6, '0')),
  );
  (input.nextUp ?? [])
    .filter(open)
    .forEach((t, i) =>
      add('next_up', { type: 'ticket', id: `n:${ticketKey(t)}`, ticket: t }, 0, String(i).padStart(6, '0')),
    );
  input.tickets
    .filter((t) => open(t) && !input.parked?.has(ticketKey(t)))
    .forEach((t, i) =>
      add(
        input.fresh?.has(ticketKey(t)) ? 'new' : 'up_next',
        { type: 'ticket', id: `t:${ticketKey(t)}`, ticket: t },
        t.ticket.status.category === 'in_progress' ? 0 : 1,
        String(i).padStart(6, '0'),
      ),
    );
  [...known.values()]
    .filter((t) => !started.has(ticketKey(t)))
    .forEach((t) => {
      const s = away(t);
      if (s) add(s, { type: 'ticket', id: `t:${ticketKey(t)}`, ticket: t }, 9, '');
    });

  const newestFirst = new Set<NowSection>(['claude', 'in_flight']);
  return SECTIONS.flatMap((s) => {
    const ranked = by
      .get(s.id)!
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (newestFirst.has(s.id) ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at)) ||
          a.size - b.size,
      );
    if (ranked.length === 0) return [];
    const cap = s.id === 'up_next' ? UP_NEXT_MAX : Infinity;
    return [{ ...s, rows: ranked.slice(0, cap).map((r) => r.row), more: Math.max(0, ranked.length - cap) }];
  });
}

const count = (sections: readonly Section[], id: NowSection): number => {
  const s = sections.find((x) => x.id === id);
  return s ? s.rows.length + s.more : 0;
};

export function waitingCount(sections: readonly Section[]): number {
  return WAITING.reduce((n, id) => n + count(sections, id), 0);
}

export type Zone = 'yours' | 'claude' | 'waiting';

export const ZONES: readonly { id: Zone; label: string; hint: string }[] = [
  { id: 'yours', label: msg('Yours'), hint: msg('Answer, review, fix, ship or start: it waits on you.') },
  { id: 'claude', label: STATE_WORD.working, hint: msg('Your parallel capacity: back in minutes.') },
  {
    id: 'waiting',
    label: msg('Waiting on others'),
    hint: msg('Reviewers, checks, deploys and blockers: hours or days.'),
  },
];

const OTHERS = new Set<NowSection>(['in_flight', 'elsewhere', 'blocked', 'waiting']);

export const zoneOf = (section: NowSection): Zone =>
  section === 'claude' ? 'claude' : OTHERS.has(section) ? 'waiting' : 'yours';

function rowProjects(row: NowRow): readonly string[] {
  switch (row.type) {
    case 'work':
      return [row.item.project_id];
    case 'session':
      return [row.session.project_id];
    case 'outside':
      return [];
    case 'review':
      return row.review.project_ids;
    case 'ticket':
      return row.ticket.project_ids;
  }
}

export function scopeSections(sections: readonly Section[], project: string | null): readonly Section[] {
  if (!project) return sections;
  return sections.map((s) => ({
    ...s,
    rows: s.rows.filter((r) => rowProjects(r).includes(project)),
    more: 0,
  }));
}

export const zoneCount = (sections: readonly Section[], zone: Zone): number =>
  sections.reduce((n, s) => (zoneOf(s.id) === zone ? n + s.rows.length + s.more : n), 0);

export function rowKey(row: NowRow): string {
  switch (row.type) {
    case 'work':
      return siblingKey(row.item);
    case 'session':
      return row.session.name;
    case 'outside':
      return row.session.title;
    case 'review':
      return `#${row.review.review.ref.number}`;
    case 'ticket':
      return row.ticket.ticket.ref.key;
  }
}
