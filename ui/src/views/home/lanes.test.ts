import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

let greenPr = false;
vi.mock('../work/live', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  prOf: () => (greenPr ? { draft: false, ci: 'success' } : null),
}));

import type { ProjectInfo, SessionInfo, WorkItem, WorkflowRecentRun } from '$lib/gen';
import { projectInfo } from '$lib/gen/fixtures';
import type { RunState } from '$lib/state';

import { setLocale } from '$lib/i18n/index.svelte';
import { STATE_WORD } from '$lib/state';

import {
  BUCKETS,
  bucketOf,
  counts,
  detailOf,
  holdOrder,
  idlePhrase,
  lanes,
  phrases,
  shownState,
  stateTime,
  statusOf,
  trackOf,
  wordOf,
} from './lanes';
import { decisions, type HomeRow } from './rows';

const NOW = new Date(2026, 11, 9, 15).getTime();
const MIDNIGHT = new Date(2026, 11, 9).getTime();
const MIN = 60_000;

const proj = (id: string, builtin = false): ProjectInfo => ({
  ...projectInfo,
  id,
  name: id,
  open: true,
  builtin,
});
const P = ['shop', 'billing', 'ops', 'docs'].map((id) => proj(id));
const PROJECTS = [...P, proj('home', true)];

let n = 0;
function row(
  over: Omit<Partial<HomeRow>, 'project'> & { state: RunState; project?: string | null },
): HomeRow {
  const { project, ...rest } = over;
  const id = rest.id ?? `r${String(++n).padStart(2, '0')}`;
  return {
    id,
    title: id,
    key: null,
    project: project === null ? null : (PROJECTS.find((p) => p.id === (project ?? 'shop')) ?? null),
    started: NOW - 100 * MIN,
    since: NOW - 10 * MIN,
    at: NOW - 10 * MIN,
    session: null,
    outside: null,
    run: null,
    item: null,
    ...rest,
  };
}
const run = (phase: string): WorkflowRecentRun => ({ phase, phases: [] }) as unknown as WorkflowRecentRun;
const merged = { state: { kind: 'merged', detail: null }, pr_url: 'x' } as WorkItem;

// 30 items over 4 projects: 6 decisions, 3 failed, 10 working, 2 stalled, 6 finished today, 3 finished yesterday.
function fixture(): HomeRow[] {
  n = 0;
  const out: HomeRow[] = [];
  const add = (
    count: number,
    project: string,
    over: Omit<Partial<HomeRow>, 'project'> & { state: RunState },
  ) => {
    for (let i = 0; i < count; i++)
      out.push(
        row({
          ...over,
          project,
          started: NOW - (200 - out.length) * MIN,
          at: (over.at ?? NOW - 30 * MIN) + i,
        }),
      );
  };
  add(2, 'shop', { state: 'needs', at: NOW - 50 * MIN });
  add(1, 'shop', { state: 'turn', at: NOW - 80 * MIN });
  add(2, 'billing', { state: 'needs', at: NOW - 20 * MIN });
  add(1, 'ops', { state: 'turn', at: NOW - 5 * MIN });
  add(2, 'shop', { state: 'failed', at: NOW - 40 * MIN });
  add(1, 'docs', { state: 'failed', at: NOW - 40 * MIN, run: run('Code') });
  add(4, 'shop', { state: 'working' });
  add(3, 'billing', { state: 'working' });
  add(2, 'ops', { state: 'working', run: run('Review') });
  add(1, 'docs', { state: 'working', item: merged });
  add(2, 'ops', { state: 'stalled' });
  add(3, 'shop', { state: 'finished', at: MIDNIGHT + 60 * MIN });
  add(3, 'billing', { state: 'finished', at: MIDNIGHT + 90 * MIN });
  add(3, 'docs', { state: 'finished', at: MIDNIGHT - 60 * MIN });
  return out;
}
const ids = (rs: HomeRow[]) => rs.map((r) => r.id);

describe('lanes', () => {
  const rows = fixture();
  const ls = lanes(rows, PROJECTS, NOW);
  const lane = (k: string) => ls.find((l) => l.key === k)!;

  it('has 30 items', () => expect(rows.length).toBe(30));

  it('groups by project in rail order, pins Needs you, then Your turn, then Failed, each oldest first, the rest by start time', () => {
    expect(ls.map((l) => l.key)).toEqual(['shop', 'billing', 'ops', 'docs']);
    const open = (k: string) => lane(k).open;
    const shop = open('shop');
    // the two Needs you (50 min) before the older turn one (80 min), then failed, then working by start
    expect(shop.slice(0, 3).map((r) => r.state)).toEqual(['needs', 'needs', 'turn']);
    expect(shop.slice(3, 5).map((r) => r.state)).toEqual(['failed', 'failed']);
    const working = shop.slice(5);
    expect(working.every((r) => r.state === 'working')).toBe(true);
    expect(working.map((r) => r.started)).toEqual([...working.map((r) => r.started)].sort((a, b) => a - b));
    expect(open('ops')[0]!.state).toBe('turn');
    expect(open('docs')[0]!.state).toBe('failed');
  });

  it('an older Your turn row sits below a newer Needs you row', () => {
    const turn = row({ id: 'turn', state: 'turn', since: 1 });
    const needs = row({ id: 'needs', state: 'needs', since: 2 });
    const failed = row({ id: 'failed', state: 'failed', since: 0 });
    expect(ids(lanes([failed, turn, needs], PROJECTS, NOW)[0]!.open)).toEqual(['needs', 'turn', 'failed']);
  });

  it('orders decisions by the core time, not by when this window saw the change', () => {
    const early = row({ id: 'early', state: 'turn', since: 1, at: 9 });
    const late = row({ id: 'late', state: 'turn', since: 2, at: 0 });
    expect(ids(lanes([late, early], PROJECTS, NOW)[0]!.open)).toEqual(['early', 'late']);
    expect(ids(decisions([late, early], PROJECTS))).toEqual(['early', 'late']);
  });

  it('decisions() steps in the order Home shows the decision rows, lane by lane (#840)', () => {
    greenPr = true;
    onTestFinished(() => {
      greenPr = false;
    });
    const pr = { kind: 'work', state: { kind: 'pr_open' }, auto_finish: false } as unknown as WorkItem;
    const mixed = [
      row({ id: 'ops-failed', state: 'failed', project: 'ops', since: 1, at: 1 }),
      row({ id: 'shop-failed', state: 'failed', project: 'shop', since: 1, at: 1 }),
      row({ id: 'shop-keep', state: 'turn', attempts: 3, project: 'shop', since: 2, at: 2 }),
      row({ id: 'ops-review', state: 'turn', item: pr, project: 'ops', since: 3, at: 3 }),
      row({ id: 'shop-turn', state: 'turn', project: 'shop', since: 4, at: 4 }),
      row({ id: 'ops-needs', state: 'needs', project: 'ops', since: 9, at: 9 }),
      row({ id: 'shop-review', state: 'turn', item: pr, project: 'shop', since: 1, at: 1 }),
      row({ id: 'shop-needs', state: 'needs', project: 'shop', since: 8, at: 8 }),
      row({ id: 'ops-working', state: 'working', project: 'ops' }),
    ];
    const shown = lanes(mixed, PROJECTS, NOW).flatMap((l) => l.open.filter((r) => r.state !== 'working'));
    expect(ids(decisions(mixed, PROJECTS))).toEqual(ids(shown));
    expect(ids(shown)).toEqual([
      'shop-needs',
      'shop-review',
      'shop-keep',
      'shop-turn',
      'shop-failed',
      'ops-needs',
      'ops-review',
      'ops-failed',
    ]);
  });

  it('order is stable: shuffled input, same lanes', () => {
    const shuffled = [...rows].reverse();
    expect(lanes(shuffled, PROJECTS, NOW)).toEqual(ls);
  });

  it('ties break by title, then id', () => {
    const tie = [
      row({ id: 'z', title: 'b', state: 'working', started: 1 }),
      row({ id: 'y', title: 'b', state: 'working', started: 1 }),
      row({ id: 'x', title: 'a', state: 'working', started: 1 }),
    ];
    expect(ids(lanes(tie, PROJECTS, NOW)[0]!.open)).toEqual(['x', 'y', 'z']);
  });

  it('done today goes to the fold newest first; finished before midnight leaves Home', () => {
    expect(lane('shop').done).toHaveLength(3);
    expect(lane('billing').done.map((r) => r.at)).toEqual(
      lane('billing')
        .done.map((r) => r.at)
        .sort((a, b) => b - a),
    );
    expect(lane('shop').open.some((r) => r.state === 'finished')).toBe(false);
    expect(ls.flatMap((l) => [...l.open, ...l.done]).filter((r) => r.state === 'finished')).toHaveLength(6);
    expect(lane('docs').done).toEqual([]);
  });

  it('a project with nothing open keeps an empty lane; builtin only with rows; unknown project last', () => {
    const one = lanes([row({ state: 'working', project: null })], PROJECTS, NOW);
    expect(one.map((l) => l.key)).toEqual(['shop', 'billing', 'ops', 'docs', '']);
    expect(one[0]!.open).toEqual([]);
    const home = lanes([row({ state: 'working', project: 'home' })], PROJECTS, NOW);
    expect(home.map((l) => l.key)).toEqual(['shop', 'billing', 'ops', 'docs', 'home']);
  });

  it('held: a row entering Needs you keeps its place, a finished one stays open, a new row goes last; null releases', () => {
    const a = row({ id: 'a', state: 'working', started: 1 });
    const b = row({ id: 'b', state: 'working', started: 2 });
    const c = row({ id: 'c', state: 'working', started: 3 });
    const held = ids(lanes([a, b, c], PROJECTS, NOW)[0]!.open);
    expect(held).toEqual(['a', 'b', 'c']);
    const changed = [
      a,
      { ...b, state: 'finished' as const },
      { ...c, state: 'needs' as const },
      row({ id: 'd', state: 'working', started: 0 }),
    ];
    const kept = lanes(changed, PROJECTS, NOW, held)[0]!;
    expect(ids(kept.open)).toEqual(['a', 'b', 'c', 'd']);
    expect(kept.done).toEqual([]);
    const free = lanes(changed, PROJECTS, NOW)[0]!;
    expect(ids(free.open)).toEqual(['c', 'd', 'a']);
    expect(ids(free.done)).toEqual(['b']);
  });

  it('holdOrder: held first in their order, the others after', () => {
    const r = (id: string) => ({ id });
    expect(holdOrder([r('x'), r('b'), r('a'), r('y')], ['a', 'b']).map((v) => v.id)).toEqual([
      'a',
      'b',
      'x',
      'y',
    ]);
  });
});

describe.each<[string, () => HomeRow[]]>([
  ['the 30 items', fixture],
  ['nothing', () => []],
  ['only finished', () => fixture().filter((r) => r.state === 'finished')],
  ['only decisions', () => fixture().filter((r) => r.state === 'needs' || r.state === 'turn')],
])('the headline counts equal the rows: %s', (_name, make) => {
  it('sums to the shown rows, bucket by bucket', () => {
    const shown = lanes(make(), PROJECTS, NOW).flatMap((l) => [...l.open, ...l.done]);
    const c = counts(shown);
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(shown.length);
    for (const b of Object.keys(c) as (keyof typeof c)[])
      expect(c[b]).toBe(shown.filter((r) => bucketOf(r) === b).length);
  });
});

describe('phrases', () => {
  const zero = { needs: 0, failed: 0, turn: 0, review: 0, stalled: 0, working: 0, done: 0 };
  const text = (c: Partial<typeof zero>) => phrases({ ...zero, ...c }).map((p) => p.text);

  it('BUCKETS order, plurals, zeros omitted', () => {
    expect(text({ needs: 1, working: 4, stalled: 1, failed: 2, turn: 3, review: 2, done: 2 })).toEqual([
      '1 needs you',
      '2 failed',
      '3 your turn',
      '2 review ready',
      '1 stalled',
      '4 working',
      '2 done today',
    ]);
    expect(text({ needs: 2, failed: 1 })).toEqual(['2 need you', '1 failed']);
  });

  it.each(BUCKETS)('the %s filter shows only rows whose status word matches its phrase', (bucket) => {
    const shown = lanes(fixture(), PROJECTS, NOW).flatMap((l) => [...l.open, ...l.done]);
    const rows = shown.filter((r) => bucketOf(r) === bucket);
    const words = new Set(rows.map((r) => STATE_WORD[r.state]));
    expect(words.size).toBe(rows.length ? 1 : 0);
    expect(counts(shown)[bucket]).toBe(rows.length);
    const word = {
      needs: 'Needs you',
      turn: 'Your turn',
      review: 'Your turn',
      failed: 'Failed',
      stalled: 'Stalled',
      working: 'Working',
      done: 'Finished',
    }[bucket];
    expect([...words]).toEqual(rows.length ? [word] : []);
  });
});

describe('idlePhrase', () => {
  afterEach(() => setLocale('en'));

  it('counts the open projects in the headline form, en/de/fr (#820)', async () => {
    expect(idlePhrase(1)).toBe('1 project, no work yet.');
    expect(idlePhrase(3)).toBe('3 projects, no work yet.');
    await setLocale('de');
    expect(idlePhrase(3)).toBe('3 Projekte, noch keine Arbeit.');
    await setLocale('fr');
    expect(idlePhrase(1)).toBe('1 projet, pas encore de travail.');
  });
});

describe('a completed run that needs you (#707)', () => {
  const at = MIDNIGHT + MIN;
  const blocked = row({
    id: 'b',
    state: 'failed',
    at,
    run: { status: 'completed', outcome: 'failed' } as WorkflowRecentRun,
  });
  const undoable = row({
    id: 'n',
    state: 'turn',
    at,
    run: { status: 'completed', outcome: 'needs_you' } as WorkflowRecentRun,
  });

  it('sits in the open list, not the done fold, and counts as failed or your turn', () => {
    const l = lanes([blocked, undoable], PROJECTS, NOW)[0]!;
    expect(ids(l.open).sort()).toEqual(['b', 'n']);
    expect(l.done).toEqual([]);
    expect(counts([blocked, undoable])).toMatchObject({ failed: 1, turn: 1, done: 0 });
    expect(shownState(undoable)).toBe('turn');
  });
});

describe('an armed merge', () => {
  const armed = { state: { kind: 'pr_open' }, auto_finish: true, pr_url: 'x' } as WorkItem;

  it('reads Working on its row and in the headline, outside the decisions', () => {
    const r = row({ state: 'turn', item: armed });
    expect(bucketOf(r)).toBe('working');
    expect(shownState(r)).toBe('working');
    expect(trackOf(r).state).toBe('working');
    expect(counts([r])).toMatchObject({ turn: 0, working: 1 });
  });
});

describe('stopped rows', () => {
  it('a stopped session that still asks counts as needs', () => {
    const r = row({ state: 'needs', session: { stopped: true } as HomeRow['session'] });
    expect(counts([r])).toMatchObject({ needs: 1, done: 0 });
  });

  it('a killed run or a stopped session is not counted done', () => {
    const killed = row({ state: 'finished', run: { status: 'killed' } as WorkflowRecentRun });
    const stopped = row({ state: 'finished', session: { stopped: true } as HomeRow['session'] });
    expect(counts([killed, stopped, row({ state: 'finished' })]).done).toBe(1);
  });

  it('a killed run or a stopped session is not done today', () => {
    const at = MIDNIGHT + MIN;
    const rows = [
      row({ id: 'ok', state: 'finished', at }),
      row({ id: 'k', state: 'finished', at, run: { status: 'killed' } as WorkflowRecentRun }),
      row({ id: 's', state: 'finished', at, session: { stopped: true } as HomeRow['session'] }),
    ];
    const l = lanes(rows, PROJECTS, NOW)[0]!;
    expect(ids(l.done)).toEqual(['ok']);
    expect(counts([...l.open, ...l.done]).done).toBe(1);
  });

  it('a completed run stays done when its launching session is stopped', () => {
    const run = { status: 'completed' } as WorkflowRecentRun;
    const r = row({
      id: 'r',
      state: 'finished',
      at: MIDNIGHT + MIN,
      run,
      session: { stopped: true } as HomeRow['session'],
    });
    expect(ids(lanes([r], PROJECTS, NOW)[0]!.done)).toEqual(['r']);
  });
});

describe('stateTime', () => {
  it.each([
    [30_000, '<1 min'],
    [4 * MIN, '4 min'],
    [(6 * 60 + 40) * MIN, '6 h 40 min'],
    [6 * 60 * MIN, '6 h'],
    [49 * 60 * MIN, '2 d 1 h'],
    [48 * 60 * MIN, '2 d'],
  ])('%i ms is %s', (ms, text) => expect(stateTime(ms)).toBe(text));
});

describe('trackOf', () => {
  it('places the row on its line', () => {
    expect(trackOf({ state: 'needs', run: null, item: null })).toEqual({
      at: 'build',
      state: 'needs',
      station: 'Build',
    });
    expect(trackOf({ state: 'working', run: run('Review'), item: null })).toEqual({
      at: 'review',
      state: 'working',
      station: 'Review',
    });
    expect(trackOf({ state: 'failed', run: run('Code'), item: null })).toEqual({
      at: 'build',
      state: 'failed',
      station: 'Build',
    });
    expect(trackOf({ state: 'working', run: null, item: merged })).toEqual({
      at: 'done',
      state: 'merged',
      station: 'Done',
    });
    expect(trackOf({ state: 'stalled', run: null, item: null })).toEqual({
      at: 'build',
      state: 'paused',
      station: 'Build',
    });
  });

  it('a finished run ends where it stopped, with no ring; only merged work reaches Done with the ring', () => {
    expect(trackOf({ state: 'finished', run: run('Review'), item: null })).toEqual({
      at: 'review',
      state: 'ended',
      station: 'Review',
    });
    expect(trackOf({ state: 'finished', run: null, item: merged })).toEqual({
      at: 'done',
      state: 'merged',
      station: 'Done',
    });
  });

  it('a run that merged shows the ring at Done, one that did not does not', () => {
    const done = {
      phase: 'Deploy',
      phases: [],
      pr: { url: 'https://github.com/a/b/pull/1', state: 'merged' },
    } as unknown as WorkflowRecentRun;
    expect(trackOf({ state: 'finished', run: done, item: null })).toEqual({
      at: 'done',
      state: 'merged',
      station: 'Done',
    });
    const open = { phase: 'Review', phases: [], pr: null } as unknown as WorkflowRecentRun;
    expect(trackOf({ state: 'finished', run: open, item: null })).toEqual({
      at: 'review',
      state: 'ended',
      station: 'Review',
    });
  });

  it('a run with declared phases is named by its own phase, on its five-slot place', () => {
    const phases = ['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy'];
    const declared = (phase: string) => ({ phase, phases }) as unknown as WorkflowRecentRun;
    expect(trackOf({ state: 'working', run: declared('code'), item: null })).toEqual({
      at: 'build',
      state: 'working',
      station: 'Code',
    });
    expect(trackOf({ state: 'working', run: declared('Other'), item: null })).toMatchObject({
      at: 'build',
      station: 'Triage',
    });
    const short = { phase: 'Merge', phases: ['Triage', 'Code'] } as unknown as WorkflowRecentRun;
    expect(trackOf({ state: 'working', run: short, item: null }).at).toBe('ship');
  });
});

describe('detailOf', () => {
  const row = (over: Partial<HomeRow>) =>
    ({ id: 'x', state: 'working', run: null, session: null, attempts: 1, ...over }) as HomeRow;

  it('several attempts on a turn say keep one', () => {
    expect(detailOf(row({ state: 'turn', attempts: 3 }))).toBe('3 attempts, keep one');
  });

  it('a working row of attempts counts the finished ones (#852)', () => {
    const s = (status: string) =>
      ({ kind: { type: 'claude' }, lifecycle: 'live', status, last_output_ms: null }) as SessionInfo;
    expect(
      detailOf(
        row({ state: 'working', attempts: 3, tries: [s('waiting_user'), s('working'), s('working')] }),
      ),
    ).toBe('3 attempts, 1 finished');
  });

  it('a working row adds what Claude does now, a turn row does not', () => {
    const session = { claude: { activity: 'Editing src/a.rs' } } as SessionInfo;
    expect(detailOf(row({ state: 'working', session }))).toBe('Editing src/a.rs');
    expect(detailOf(row({ state: 'turn', session }))).toBeNull();
  });

  it('an answer not yet written reads Sending… over what Claude does', () => {
    const session = { claude: { activity: 'Editing src/a.rs' } } as SessionInfo;
    expect(detailOf(row({ state: 'working', sending: true, session }))).toBe('Sending…');
    expect(detailOf(row({ state: 'working', sending: false, session }))).toBe('Editing src/a.rs');
  });

  it('an armed item says how it merges, even while Claude works', () => {
    const item = { auto_finish: true, pr_url: null, branch: 'b', project_id: 'shop' } as WorkItem;
    const session = { claude: { activity: 'Editing src/a.rs' } } as SessionInfo;
    expect(detailOf(row({ state: 'turn', item }))).toBe('Merging when CI passes');
    expect(detailOf(row({ state: 'working', item, session }))).toBe('Merging when CI passes');
  });

  it('the page status drops the state word for the merging clause only', () => {
    const item = { auto_finish: true, pr_url: null, branch: 'b', project_id: 'shop' } as WorkItem;
    const merging = detailOf(row({ state: 'turn', item }));
    expect(statusOf('Your turn', merging, item)).toBe('Merging when CI passes');
    expect(statusOf('Needs you', 'Run rm?', item)).toBe('Needs you, Run rm?');
    expect(statusOf('Finished', null, item)).toBe('Finished');
  });

  it('one attempt, or another state, says nothing', () => {
    expect(detailOf(row({ state: 'turn' }))).toBeNull();
    expect(detailOf(row({ state: 'finished', attempts: 3 }))).toBeNull();
  });
});

describe('wordOf', () => {
  const item = (over: Partial<WorkItem>) =>
    ({ kind: 'work', state: { kind: 'pr_open' }, auto_finish: false, ...over }) as WorkItem;

  it('a turn whose PR is green reads Review ready', () => {
    greenPr = true;
    expect(wordOf(row({ state: 'turn', item: item({}) }))).toBe('Review ready');
  });

  it('a turn without a green PR keeps Your turn', () => {
    greenPr = false;
    expect(wordOf(row({ state: 'turn', item: item({}) }))).toBe('Your turn');
  });

  it('an armed row reads Working', () => {
    greenPr = true;
    expect(wordOf(row({ state: 'turn', item: item({ auto_finish: true }) }))).toBe('Working');
  });
});
