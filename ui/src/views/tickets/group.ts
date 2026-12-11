import { msg, t } from '$lib/i18n/index.svelte';
import type {
  Column,
  Status,
  StatusCategory,
  Ticket,
  TicketGroupBy,
  TicketItem,
  TicketSort,
  WorkItem,
} from '$lib/gen';

import { mainPr } from './prs';

export type GroupBy = TicketGroupBy;
export const GROUP_BYS: readonly GroupBy[] = [
  'flow',
  'to_start',
  'status',
  'priority',
  'sprint',
  'assignee',
  'source',
  'parent',
  'none',
];
export const SORTS: readonly TicketSort[] = ['priority', 'updated', 'age', 'key'];

export interface TicketGroup {
  id: string;
  label: string;
  category: StatusCategory | null;
  items: TicketItem[];
}

const GROUP_ORDER: StatusCategory[] = ['in_progress', 'in_review', 'todo', 'unknown', 'done'];
const FLOW_ORDER: StatusCategory[] = ['todo', 'in_progress', 'in_review', 'done', 'unknown'];

export function categoryBar(c: StatusCategory): string {
  return c === 'in_progress'
    ? 'var(--ink-1)'
    : c === 'in_review'
      ? 'var(--ink-3)'
      : c === 'done'
        ? 'var(--ink-2)'
        : 'var(--rule-2)';
}

export function flowOrder(statuses: Status[]): Status[] {
  const seen = new Map<string, Status>();
  for (const s of statuses) if (!seen.has(s.name.toLowerCase())) seen.set(s.name.toLowerCase(), s);
  return [...seen.values()].sort((a, b) => FLOW_ORDER.indexOf(a.category) - FLOW_ORDER.indexOf(b.category));
}

export type Flow = 'doing' | 'waiting' | 'ready' | 'backlog' | 'done';
const FLOWS: readonly Flow[] = ['doing', 'waiting', 'ready', 'backlog', 'done'];
const FLOW_LABELS: Record<Flow, string> = {
  doing: msg('Doing'),
  waiting: msg('Waiting'),
  ready: msg('Ready'),
  backlog: msg('Backlog'),
  done: msg('Done in the last 7 days'),
};
export const FLOW_HINTS: Record<string, string> = {
  doing: msg('In progress, or work under way in Kelta'),
  waiting: msg('Waiting on you, a review, failed checks or a blocker'),
  ready: msg('To do, ready to start'),
  backlog: msg('Not planned yet'),
};
const BLOCKED = /block|on hold|waiting|impediment/i;
const BACKLOG = /backlog|triage|icebox/i;
const DAY = 86_400_000;

export interface FlowSignals {
  work: WorkItem | null;
  needsYou: boolean;
}

export function flowOf(item: TicketItem, s: FlowSignals, now: number): Flow | null {
  const t = item.ticket;
  if (t.status.category === 'done') return now - since(t) <= 7 * DAY ? 'done' : null;
  const pr = mainPr(item.prs);
  const open = pr?.state === 'open';
  if (
    s.needsYou ||
    t.blocked ||
    BLOCKED.test(t.status.name) ||
    (open && (pr.ci === 'failure' || pr.ci === 'error'))
  )
    return 'waiting';
  if (
    s.work?.state.kind === 'active' ||
    s.work?.state.kind === 'starting' ||
    t.status.category === 'in_progress'
  )
    return 'doing';
  if (t.status.category === 'in_review' || (open && !pr.draft && pr.review === 'review_required'))
    return 'waiting';
  if (t.status.category === 'unknown' || BACKLOG.test(t.status.name)) return 'backlog';
  return 'ready';
}

export type ToStart = 'up_next' | 'ready' | 'queue' | 'blocked' | 'backlog' | 'done';
const TO_STARTS: readonly ToStart[] = ['up_next', 'ready', 'queue', 'blocked', 'backlog', 'done'];
const TO_START_LABELS: Record<ToStart, string> = {
  up_next: msg('Up next'),
  ready: msg('Ready to start'),
  queue: msg('Started'),
  blocked: msg('Blocked'),
  backlog: msg('Backlog'),
  done: msg('Done in the last 7 days'),
};
export const TO_START_HINTS: Record<string, string> = {
  up_next: msg('Your order, as the Queue lists it'),
  ready: msg('No work yet, ready to start'),
  queue: msg('The Queue lists its next step'),
  backlog: msg('Not planned yet'),
};

export interface ToStartSignals {
  work: WorkItem | null;
  rank: number | null;
}

export function toStartOf(item: TicketItem, s: ToStartSignals, now: number): ToStart | null {
  const t = item.ticket;
  if (t.status.category === 'done') return now - since(t) <= 7 * DAY ? 'done' : null;
  if (s.work && s.work.state.kind !== 'finished') return 'queue';
  if (t.blocked || BLOCKED.test(t.status.name)) return 'blocked';
  if (s.rank !== null) return 'up_next';
  if (t.status.category === 'unknown' || BACKLOG.test(t.status.name)) return 'backlog';
  return 'ready';
}

function since(t: Ticket): number {
  return Date.parse(t.status_since ?? t.updated_at) || 0;
}

export function ageDays(t: Ticket, now: number): number {
  return Math.max(0, Math.floor((now - since(t)) / DAY));
}

const byKey = (a: TicketItem, b: TicketItem): number =>
  a.ticket.ref.key.localeCompare(b.ticket.ref.key, undefined, { numeric: true });
const byUpdated = (a: TicketItem, b: TicketItem): number =>
  Date.parse(b.ticket.updated_at) - Date.parse(a.ticket.updated_at);
const rank = (i: TicketItem): number => i.ticket.priority_rank ?? 256;

export function sortTickets(items: readonly TicketItem[], sort: TicketSort): TicketItem[] {
  const cmp =
    sort === 'priority'
      ? (a: TicketItem, b: TicketItem) => rank(a) - rank(b) || byUpdated(a, b)
      : sort === 'updated'
        ? byUpdated
        : sort === 'age'
          ? (a: TicketItem, b: TicketItem) => since(a.ticket) - since(b.ticket) || byKey(a, b)
          : byKey;
  return [...items].sort((a, b) => Number(a.ticket.blocked) - Number(b.ticket.blocked) || cmp(a, b));
}

export const OTHER = '__other';

export function groupTickets(
  items: readonly TicketItem[],
  by: GroupBy,
  sources: readonly { id: string; label: string }[] = [],
  flow: (item: TicketItem) => Flow | null = (i) => flowOf(i, { work: null, needsYou: false }, Date.now()),
  columns: readonly Column[] = [],
  toStart: (item: TicketItem) => ToStartSignals = () => ({ work: null, rank: null }),
): TicketGroup[] {
  if (by === 'none') return [{ id: 'all', label: t('All'), category: null, items: [...items] }];
  const groups = new Map<string, TicketGroup & { order: number }>();
  const now = Date.now();
  const ranks = new Map<TicketItem, number>();
  for (const item of items) {
    const tk = item.ticket;
    let g: [string, string, StatusCategory | null, number];
    if (by === 'to_start') {
      const s = toStart(item);
      const f = toStartOf(item, s, now);
      if (!f) continue;
      if (f === 'up_next') ranks.set(item, s.rank!);
      g = [f, t(TO_START_LABELS[f]), f === 'done' ? 'done' : null, TO_STARTS.indexOf(f)];
    } else if (by === 'flow') {
      const f = flow(item);
      if (!f) continue;
      g = [f, t(FLOW_LABELS[f]), f === 'done' ? 'done' : null, FLOWS.indexOf(f)];
    } else if (by === 'status') {
      const lower = tk.status.name.toLowerCase();
      const at = columns.findIndex(
        (c) => c.name.toLowerCase() === lower || c.match_names.some((n) => n.toLowerCase() === lower),
      );
      const order = at >= 0 ? at : columns.length + GROUP_ORDER.indexOf(tk.status.category);
      g = [tk.status.name, tk.status.name, tk.status.category, order];
    } else if (by === 'priority') {
      const r = tk.priority_rank;
      g = [
        r === null ? '' : String(r),
        tk.priority ?? (r === null ? t('No priority') : t('Priority {n}', { n: r })),
        null,
        rank(item),
      ];
    } else if (by === 'sprint') {
      g = [
        tk.sprint ? `${tk.ref.account}:${tk.sprint.id}` : '',
        tk.sprint?.name ?? t('No sprint'),
        null,
        tk.sprint ? (tk.sprint.active ? 0 : 1) : 2,
      ];
    } else if (by === 'assignee') {
      g = [tk.assignee?.id ?? '', tk.assignee?.name ?? t('Unassigned'), null, tk.assignee ? 0 : 1];
    } else if (by === 'parent') {
      // Keyed by URL: keys repeat across trackers. Redmine sends no title: the listed parent's, if any.
      const p = tk.parent;
      const title =
        p &&
        (p.title ||
          items.find((i) => i.ticket.ref.account === tk.ref.account && i.ticket.ref.key === p.key)?.ticket
            .title);
      g = p
        ? [p.url || `${tk.ref.account}:${p.key}`, title ? `${p.key} · ${title}` : p.key, null, 0]
        : ['', t('No parent'), null, 1];
    } else {
      const at = sources.findIndex((s) => s.id === item.source_ids[0]);
      g = [item.source_ids[0] ?? '', sources[at]?.label ?? t('Other'), null, at < 0 ? sources.length : at];
    }
    const [id, label, category, order] = g;
    const group = groups.get(id) ?? { id, label, category, order, items: [] };
    group.items.push(item);
    groups.set(id, group);
  }
  if (by === 'to_start') groups.get('up_next')?.items.sort((a, b) => ranks.get(a)! - ranks.get(b)!);
  return [...groups.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ order: _, ...g }) => g);
}
