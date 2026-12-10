// Home's lanes (#658): rows grouped by project, pinned and ordered, the headline counts, a row's place on its track. Pure, no timers.
import type { ProjectInfo, WorkItem } from '$lib/gen';
import { msg, t, tn } from '$lib/i18n/index.svelte';
import { isRunning, reasonOf, reasonOfRun, STATE_WORD, stateOf, type RunState } from '$lib/state';
import type { LineState } from '$lib/ui/lineStage';

import { mergingWord, reviewing, shipBlock } from '../session/review.svelte';
import { questionOf } from '../work/phase';
import { DECISION_WORD, inLane, isIdle, isPlain, isRunRow, kindOf, sectionOf, type HomeRow } from './rows';

const STATE_LINE: Record<RunState, LineState> = {
  needs: 'needs',
  turn: 'needs',
  working: 'working',
  stalled: 'paused',
  failed: 'failed',
  finished: 'ended',
};

type Shape = Pick<HomeRow, 'state' | 'run' | 'item'>;

export const shownState = (r: Pick<HomeRow, 'state' | 'item'>): RunState =>
  r.state === 'turn' && r.item?.auto_finish ? 'working' : r.state;

/** A plain session says "Asks you" or nothing; a run and a row of attempts keep the six words. An idle or closed one has none, so ''. */
export const wordOf = (
  r: Pick<HomeRow, 'state' | 'item' | 'attempts' | 'session' | 'run' | 'terminal'>,
): string => {
  if (kindOf(r) === 'review') return DECISION_WORD.review;
  if (isIdle(r)) return '';
  return isPlain(r) && r.state === 'needs' ? msg('Asks you') : STATE_WORD[shownState(r)];
};

const isMerged = (r: Shape): boolean => r.item?.state.kind === 'merged' || r.run?.pr?.state === 'merged';

/** A run's declared phases are its stations; a row with none has no track. */
export function stationsOf(r: Shape): { titles: string[]; at: number } {
  const phases = r.run?.phases ?? [];
  const phase = r.run?.phase.trim().toLowerCase() ?? '';
  const found = phases.findIndex((p) => p.trim().toLowerCase() === phase);
  return { titles: phases, at: isMerged(r) ? phases.length - 1 : Math.max(0, found) };
}

/** Where a workflow row sits on its LineTrack (#650), and the station's name; null for a row without steps. */
export function trackOf(r: Shape): { at: number; count: number; state: LineState; station: string } | null {
  const { titles, at } = stationsOf(r);
  if (!titles.length) return null;
  return {
    at,
    count: titles.length,
    state: isMerged(r) ? 'merged' : STATE_LINE[shownState(r)],
    station: titles[at]!,
  };
}

export function statusOf(word: string, detail: string | null, item?: WorkItem | null): string {
  return item?.auto_finish && detail === mergingWord(item)
    ? detail
    : [word, detail].filter(Boolean).join(', ');
}

export function detailOf(
  r: Pick<HomeRow, 'id' | 'state' | 'run' | 'session' | 'attempts' | 'tries' | 'item' | 'sending'>,
): string | null {
  if (r.sending) return t('Sending…');
  if (r.item?.auto_finish && (r.state === 'turn' || r.state === 'working')) return mergingWord(r.item);
  if ((r.state === 'working' || r.state === 'stalled') && (r.attempts ?? 1) > 1) {
    const n = (r.tries ?? []).filter((s) => !isRunning(stateOf(s))).length;
    return tn('{total} attempts, {n} finished', '{total} attempts, {n} finished', n, {
      total: r.attempts ?? 1,
    });
  }
  if (r.state === 'working') return r.session?.claude?.activity ?? null;
  if (r.state === 'needs' && r.session) return questionOf(r.session)?.question ?? null;
  if (r.state === 'turn' && (r.attempts ?? 1) > 1) return t('{n} attempts, keep one', { n: r.attempts ?? 1 });
  if (r.state === 'turn' && r.item && reviewing(r.item, 'turn')) return shipBlock(r.item);
  if (r.state !== 'failed' && r.state !== 'finished') return null;
  if (r.run && isRunRow(r)) return reasonOfRun(r.run);
  return r.session ? reasonOf(r.session) : null;
}

/** The headline's phrases, in this order: one per status word a row shows. */
export const BUCKETS = ['needs', 'failed', 'turn', 'review', 'stalled', 'working', 'done'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const bucketOf = (r: Pick<HomeRow, 'state' | 'item' | 'attempts'>): Bucket => {
  if (kindOf(r) === 'review') return 'review';
  const s = shownState(r);
  return s === 'finished' ? 'done' : s;
};

export const isStopped = (r: Pick<HomeRow, 'run' | 'session'>): boolean =>
  r.run ? r.run.status === 'killed' : !!r.session?.stopped;

/** The one count behind the headline and every lane header: they cannot disagree with the rows. */
export function counts(
  rows: readonly Pick<HomeRow, 'state' | 'item' | 'attempts' | 'run' | 'session' | 'terminal'>[],
): Record<Bucket, number> {
  const c = { needs: 0, failed: 0, turn: 0, review: 0, stalled: 0, working: 0, done: 0 };
  for (const r of rows) {
    if (r.terminal != null || isIdle(r)) continue;
    const b = bucketOf(r);
    if (b !== 'done' || (r.run && !isStopped(r))) c[b]++;
  }
  return c;
}

export function phrases(c: Record<Bucket, number>): { bucket: Bucket; text: string }[] {
  const text: Record<Bucket, (n: number) => string> = {
    needs: (n) => tn('{n} needs you', '{n} need you', n),
    failed: (n) => tn('{n} failed', '{n} failed', n),
    turn: (n) => tn('{n} your turn', '{n} your turn', n),
    review: (n) => tn('{n} review ready', '{n} review ready', n),
    stalled: (n) => tn('{n} stalled', '{n} stalled', n),
    working: (n) => tn('{n} working', '{n} working', n),
    done: (n) => tn('{n} done today', '{n} done today', n),
  };
  return BUCKETS.filter((b) => c[b] > 0).map((bucket) => ({ bucket, text: text[bucket](c[bucket]) }));
}

export const idlePhrase = (projects: number): string =>
  tn('{n} project, no work yet.', '{n} projects, no work yet.', projects);

export interface Group {
  /** Unique across lanes: expanded folds are keyed by it. */
  key: string;
  workflow: string;
  phases: string[];
  open: HomeRow[];
}

export interface Lane {
  /** Project id; '' is the lane of rows with no known project. */
  key: string;
  project: ProjectInfo | null;
  /** Rows with no run: they have no state of their own and never count as done. */
  plain: HomeRow[];
  /** Only groups with an open run: a workflow with nothing running has no header. */
  groups: Group[];
  /** Runs finished today, of every workflow: the project's one fold. */
  done: HomeRow[];
}

export const openOf = (l: Pick<Lane, 'plain' | 'groups'>): HomeRow[] => [
  ...l.plain,
  ...l.groups.flatMap((g) => g.open),
];
export const rowsOf = (l: Pick<Lane, 'plain' | 'groups' | 'done'>): HomeRow[] => [
  ...l.plain,
  ...l.groups.flatMap((g) => g.open),
  ...l.done,
];

/** Rows already in `held` keep that order; the others follow in their incoming order. */
export function holdOrder<T extends { id: string }>(rows: readonly T[], held: readonly string[]): T[] {
  const at = new Map(held.map((id, i) => [id, i]));
  return rows
    .map((r, i) => ({ r, i: at.get(r.id) ?? held.length + i }))
    .sort((a, b) => a.i - b.i)
    .map((x) => x.r);
}

/**
 * Lanes in `projects` order. Open rows: Needs you, then the other decisions (Your turn, Review ready, keep-one), then Failed, each oldest first, then the rest by start time; ties by title, id.
 * `held`: the order of the open rows while the list has focus, and the rows that finished since stay open.
 * `heldIn`: the section each held row had when the hold began, so a row whose run came or went keeps its place.
 */
export function lanes(
  rows: readonly HomeRow[],
  projects: readonly ProjectInfo[],
  now: number,
  held: readonly string[] | null = null,
  heldIn: ReadonlyMap<string, string> = new Map(),
): Lane[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const keep = held ? new Set(held) : null;
  const known = new Set(projects.map((p) => p.id));
  const laneOf = (r: HomeRow) => (r.project && known.has(r.project.id) ? r.project.id : '');
  const make = (key: string, project: ProjectInfo | null): Lane => {
    const mine = rows.filter((r) => laneOf(r) === key);
    const isOpen = (r: HomeRow) => r.state !== 'finished' || r.terminal != null || keep?.has(r.id);
    const ordered = (open: HomeRow[]) => (held ? holdOrder(open.sort(inLane), held) : open.sort(inLane));
    const sectionIn = (r: HomeRow) => heldIn.get(r.id) ?? sectionOf(r);
    const restored = (r: HomeRow) => r.session?.lifecycle === 'dormant';
    const plain = ordered(mine.filter((r) => !sectionIn(r) && (isOpen(r) || restored(r))));
    const byKey = new Map<string, Group>();
    const finished: HomeRow[] = [];
    for (const r of mine.filter((x) => sectionIn(x))) {
      const section = sectionIn(r);
      const [, workflow = '', ...phases] = section.split('\n');
      const g = byKey.get(section) ?? { key: `${key}\n${section}`, workflow, phases, open: [] };
      byKey.set(section, g);
      if (isOpen(r)) g.open.push(r);
      else if (r.state === 'finished' && !isStopped(r) && r.at >= midnight) finished.push(r);
    }
    const groups = [...byKey.entries()]
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
      .map(([, g]) => g)
      .map((g) => ({ ...g, open: ordered(g.open) }))
      .filter((g) => g.open.length);
    const done = finished.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
    return { key, project, plain, groups, done };
  };
  const all = [...projects.map((p) => make(p.id, p)), make('', null)];
  return all.filter((l) => rowsOf(l).length);
}

/** A row's time in its state: "<1 min", "4 min", "6 h 40 min", "2 d 1 h". Always with units. */
export function stateTime(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (m < 1) return t('<1 min');
  if (m < 60) return t('{n} min', { n: m });
  if (h < 24) return m % 60 ? t('{h} h {m} min', { h, m: m % 60 }) : t('{h} h', { h });
  return h % 24 ? t('{d} d {h} h', { d, h: h % 24 }) : t('{d} d', { d });
}
