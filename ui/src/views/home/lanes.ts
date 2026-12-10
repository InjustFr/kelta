// Home's lanes (#658): rows grouped by project, pinned and ordered, the headline counts, a row's place on its track. Pure, no timers.
import type { ProjectInfo, WorkItem } from '$lib/gen';
import { msg, t, tn } from '$lib/i18n/index.svelte';
import { isRunning, reasonOf, reasonOfRun, STATE_WORD, stateOf, type RunState } from '$lib/state';
import { LINE_STAGES, lineStage, type LineStage, type LineState } from '$lib/ui/lineStage';

import { mergingWord, reviewing, shipBlock } from '../session/review.svelte';
import { questionOf } from '../work/phase';
import { DECISION_WORD, inLane, isRunRow, kindOf, type HomeRow } from './rows';

/** The names of the list header's five stations (#650). */
export const STATION_WORD: Record<LineStage, string> = {
  plan: msg('Plan'),
  build: msg('Build'),
  review: msg('Review'),
  ship: msg('Ship'),
  done: msg('Done'),
};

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
  r.state === 'turn' && !kindOf(r) ? 'working' : r.state;

export const wordOf = (r: Pick<HomeRow, 'state' | 'item' | 'attempts'>): string =>
  kindOf(r) === 'review' ? DECISION_WORD.review : STATE_WORD[shownState(r)];

const isMerged = (r: Shape): boolean => r.item?.state.kind === 'merged' || r.run?.result_status === 'merged';

/** The one list of stations an item names everywhere: a run's declared phases, else the five line stations. */
export function stationsOf(r: Shape): { titles: string[]; at: number; slot: LineStage } {
  const merged = isMerged(r);
  const pr = !!r.item?.pr_url;
  const phases = r.run?.phases ?? [];
  if (!phases.length) {
    const slot = merged ? 'done' : lineStage(r.run?.phase, pr);
    return { titles: LINE_STAGES.map((s) => t(STATION_WORD[s])), at: LINE_STAGES.indexOf(slot), slot };
  }
  const phase = r.run?.phase.trim().toLowerCase() ?? '';
  const found = phases.findIndex((p) => p.trim().toLowerCase() === phase);
  const at = merged ? phases.length - 1 : Math.max(0, found);
  const slot = merged ? 'done' : lineStage(found < 0 ? r.run?.phase : phases[found], pr);
  return { titles: phases, at, slot };
}

/** Where the row sits on its LineTrack (#650), and the station's name. */
export function trackOf(r: Shape): { at: LineStage; state: LineState; station: string } {
  const { titles, at, slot } = stationsOf(r);
  return { at: slot, state: isMerged(r) ? 'merged' : STATE_LINE[shownState(r)], station: titles[at]! };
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
  rows: readonly Pick<HomeRow, 'state' | 'item' | 'attempts' | 'run' | 'session'>[],
): Record<Bucket, number> {
  const c = { needs: 0, failed: 0, turn: 0, review: 0, stalled: 0, working: 0, done: 0 };
  for (const r of rows) {
    const b = bucketOf(r);
    if (b !== 'done' || !isStopped(r)) c[b]++;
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

export interface Lane {
  /** Project id; '' is the lane of rows with no known project. */
  key: string;
  project: ProjectInfo | null;
  open: HomeRow[];
  /** Finished today: the fold. */
  done: HomeRow[];
}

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
 */
export function lanes(
  rows: readonly HomeRow[],
  projects: readonly ProjectInfo[],
  now: number,
  held: readonly string[] | null = null,
): Lane[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const keep = held ? new Set(held) : null;
  const known = new Set(projects.map((p) => p.id));
  const laneOf = (r: HomeRow) => (r.project && known.has(r.project.id) ? r.project.id : '');
  const make = (key: string, project: ProjectInfo | null): Lane => {
    const mine = rows.filter((r) => laneOf(r) === key);
    const open = mine.filter((r) => r.state !== 'finished' || keep?.has(r.id)).sort(inLane);
    const done = mine
      .filter((r) => r.state === 'finished' && !isStopped(r) && !keep?.has(r.id) && r.at >= midnight)
      .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
    return { key, project, open: held ? holdOrder(open, held) : open, done };
  };
  const all = [...projects.map((p) => make(p.id, p)), make('', null)];
  return all.filter((l) => l.open.length || l.done.length || (l.project && !l.project.builtin));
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
