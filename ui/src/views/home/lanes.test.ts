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
  openOf,
  phrases,
  rowsOf,
  runningIn,
  shownState,
  stateTime,
  statusOf,
  trackOf,
  wordOf,
  type Lane,
} from './lanes';
import { decisions, isIdle, kindOf, sectionOf, type HomeRow } from './rows';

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
const STEPS = ['Triage', 'Code', 'Review', 'Deploy'];
const run = (phase: string, workflow = 'ticket-pass', phases = STEPS): WorkflowRecentRun =>
  ({ workflow, phase, phases }) as unknown as WorkflowRecentRun;
const done = (l: Lane): HomeRow[] => l.done;
const merged = { state: { kind: 'merged', detail: null }, pr_url: 'x' } as WorkItem;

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
  add(3, 'shop', { state: 'finished', at: MIDNIGHT + 60 * MIN, run: run('Deploy') });
  add(3, 'billing', { state: 'finished', at: MIDNIGHT + 90 * MIN, run: run('Deploy') });
  add(3, 'docs', { state: 'finished', at: MIDNIGHT - 60 * MIN, run: run('Deploy') });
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
    const open = (k: string) => openOf(lane(k));
    const shop = open('shop');
    expect(shop.slice(0, 3).map((r) => r.state)).toEqual(['needs', 'needs', 'turn']);
    expect(shop.slice(3, 5).map((r) => r.state)).toEqual(['failed', 'failed']);
    const working = shop.slice(5);
    expect(working.every((r) => r.state === 'working')).toBe(true);
    expect(working.map((r) => r.started)).toEqual([...working.map((r) => r.started)].sort((a, b) => a - b));
    expect(open('ops')[0]!.state).toBe('turn');
    expect(lane('docs').groups[0]!.open[0]!.state).toBe('failed');
  });

  it('an older Your turn row sits below a newer Needs you row', () => {
    const turn = row({ id: 'turn', state: 'turn', since: 1 });
    const needs = row({ id: 'needs', state: 'needs', since: 2 });
    const failed = row({ id: 'failed', state: 'failed', since: 0 });
    expect(ids(openOf(lanes([failed, turn, needs], PROJECTS, NOW)[0]!))).toEqual(['needs', 'turn', 'failed']);
  });

  it('orders decisions by the core time, not by when this window saw the change', () => {
    const early = row({ id: 'early', state: 'turn', since: 1, at: 9 });
    const late = row({ id: 'late', state: 'turn', since: 2, at: 0 });
    expect(ids(openOf(lanes([late, early], PROJECTS, NOW)[0]!))).toEqual(['early', 'late']);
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
      row({ id: 'ops-review', state: 'turn', item: pr, project: 'ops', since: 3, at: 3 }),
      row({ id: 'shop-turn', state: 'turn', project: 'shop', since: 4, at: 4 }),
      row({ id: 'ops-needs', state: 'needs', project: 'ops', since: 9, at: 9 }),
      row({ id: 'shop-review', state: 'turn', item: pr, project: 'shop', since: 1, at: 1 }),
      row({ id: 'shop-needs', state: 'needs', project: 'shop', since: 8, at: 8 }),
      row({ id: 'ops-working', state: 'working', project: 'ops' }),
    ];
    const shown = lanes(mixed, PROJECTS, NOW).flatMap((l) => openOf(l).filter((r) => r.state !== 'working'));
    expect(ids(decisions(mixed, PROJECTS))).toEqual(ids(shown));
    expect(ids(shown)).toEqual([
      'shop-needs',
      'shop-review',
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
    expect(ids(openOf(lanes(tie, PROJECTS, NOW)[0]!))).toEqual(['x', 'y', 'z']);
  });

  it('done today goes to the fold newest first; finished before midnight leaves Home', () => {
    expect(done(lane('shop'))).toHaveLength(3);
    expect(done(lane('billing')).map((r) => r.at)).toEqual(
      done(lane('billing'))
        .map((r) => r.at)
        .sort((a, b) => b - a),
    );
    expect(openOf(lane('shop')).some((r) => r.state === 'finished')).toBe(false);
    expect(ls.flatMap(rowsOf).filter((r) => r.state === 'finished')).toHaveLength(6);
    expect(done(lane('docs'))).toEqual([]);
  });

  it('a project with nothing open has no lane, builtin or not; unknown project last', () => {
    const one = lanes([row({ state: 'working', project: null })], PROJECTS, NOW);
    expect(one.map((l) => l.key)).toEqual(['']);
    expect(lanes([], PROJECTS, NOW)).toEqual([]);
    const home = lanes([row({ state: 'working', project: 'home' })], PROJECTS, NOW);
    expect(home.map((l) => l.key)).toEqual(['home']);
  });

  it('a terminal row is a plain row ordered with the others, never done, never counted', () => {
    const t1 = row({ id: 't1', state: 'finished', terminal: 'nvim', started: NOW - 200 * MIN });
    const t2 = row({ id: 't2', state: 'finished', terminal: 'Terminal', started: NOW - 50 * MIN });
    const w = row({ id: 'w', state: 'working', started: NOW - 100 * MIN });
    const need = row({ id: 'n', state: 'needs', started: NOW - 300 * MIN });
    const [l] = lanes([t2, w, t1, need], PROJECTS, NOW);
    expect(ids(l!.plain)).toEqual(['n', 't1', 'w', 't2']);
    expect(l!.groups).toEqual([]);
    expect(counts([t1, t2])).toEqual(counts([]));
    expect(counts([{ ...t1, state: 'working' }, w]).working).toBe(1);
  });

  it('kindOf is null for a terminal row, so the decisions do not change', () => {
    const t1 = row({ id: 't1', state: 'finished', terminal: 'Terminal' });
    const need = row({ id: 'n', state: 'needs' });
    expect(kindOf(t1)).toBeNull();
    expect(ids(decisions([t1, need], PROJECTS))).toEqual(['n']);
  });

  it('held: a row entering Needs you keeps its place, a finished one stays open, a new row goes last; null releases', () => {
    const a = row({ id: 'a', state: 'working', started: 1 });
    const b = row({ id: 'b', state: 'working', started: 2 });
    const c = row({ id: 'c', state: 'working', started: 3 });
    const held = ids(openOf(lanes([a, b, c], PROJECTS, NOW)[0]!));
    expect(held).toEqual(['a', 'b', 'c']);
    const changed = [
      a,
      { ...b, state: 'finished' as const },
      { ...c, state: 'needs' as const },
      row({ id: 'd', state: 'working', started: 0 }),
    ];
    const kept = lanes(changed, PROJECTS, NOW, held)[0]!;
    expect(ids(kept.plain)).toEqual(['a', 'b', 'c', 'd']);
    const free = lanes(changed, PROJECTS, NOW)[0]!;
    expect(ids(free.plain)).toEqual(['c', 'd', 'a']);
    expect(rowsOf(free).some((r) => r.id === 'b')).toBe(false);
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
    const shown = lanes(make(), PROJECTS, NOW).flatMap(rowsOf);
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
    const shown = lanes(fixture(), PROJECTS, NOW).flatMap(rowsOf);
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
    expect(ids(openOf(l)).sort()).toEqual(['b', 'n']);
    expect(done(l)).toEqual([]);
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
    const stopped = row({
      state: 'finished',
      session: { stopped: true } as HomeRow['session'],
    });
    const completed = row({ state: 'finished', run: { status: 'completed' } as WorkflowRecentRun });
    expect(counts([killed, stopped, completed]).done).toBe(1);
  });

  it('a killed run or a stopped session is not done today', () => {
    const at = MIDNIGHT + MIN;
    const rows = [
      row({ id: 'ok', state: 'finished', at, run: run('Deploy') }),
      row({ id: 'plain', state: 'finished', at }),
      row({ id: 'k', state: 'finished', at, run: { status: 'killed' } as WorkflowRecentRun }),
      row({ id: 's', state: 'finished', at, session: { stopped: true } as HomeRow['session'] }),
    ];
    const l = lanes(rows, PROJECTS, NOW)[0]!;
    expect(ids(done(l))).toEqual(['ok']);
    expect(counts(rowsOf(l)).done).toBe(1);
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
    expect(ids(done(lanes([r], PROJECTS, NOW)[0]!))).toEqual(['r']);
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
  it('has no track for a plain row, whatever its state or work item', () => {
    expect(trackOf({ state: 'needs', run: null, item: null })).toBeNull();
    expect(trackOf({ state: 'working', run: null, item: merged })).toBeNull();
    expect(trackOf({ state: 'finished', run: null, item: merged })).toBeNull();
  });

  it('has no track for a run that declares no phases', () => {
    expect(trackOf({ state: 'working', run: run('Review', 'wf', []), item: null })).toBeNull();
  });

  it('places a run on its own steps, by index', () => {
    expect(trackOf({ state: 'working', run: run('review'), item: null })).toEqual({
      at: 2,
      count: 4,
      state: 'working',
      station: 'Review',
    });
    expect(trackOf({ state: 'failed', run: run('Code'), item: null })).toEqual({
      at: 1,
      count: 4,
      state: 'failed',
      station: 'Code',
    });
    expect(trackOf({ state: 'stalled', run: run('Triage'), item: null })).toMatchObject({
      at: 0,
      state: 'paused',
    });
  });

  it('an unknown phase sits on the first step', () => {
    expect(trackOf({ state: 'working', run: run('Other'), item: null })).toMatchObject({
      at: 0,
      station: 'Triage',
    });
  });

  it('a finished run ends where it stopped; a merged one rings at the last step', () => {
    expect(trackOf({ state: 'finished', run: run('Review'), item: null })).toMatchObject({
      at: 2,
      state: 'ended',
    });
    const done = {
      ...run('Triage'),
      pr: { url: 'https://github.com/a/b/pull/1', state: 'merged' },
    } as unknown as WorkflowRecentRun;
    expect(trackOf({ state: 'finished', run: done, item: null })).toEqual({
      at: 3,
      count: 4,
      state: 'merged',
      station: 'Deploy',
    });
    expect(trackOf({ state: 'working', run: run('Triage'), item: merged })).toMatchObject({
      at: 3,
      state: 'merged',
    });
  });
});

describe('workflow groups', () => {
  const ticket = (id: string, over: Omit<Partial<HomeRow>, 'project'> = {}) =>
    row({ id, state: 'working', run: run('Code'), ...over });
  const other = run('Code', 'deploy-train', ['Build', 'Ship']);
  const v2 = run('Code', 'ticket-pass', ['Triage', 'Code']);

  it('puts plain rows first, then one group per workflow and phases, sorted by name then phases', () => {
    const l = lanes(
      [
        ticket('t1'),
        row({ id: 'p1', state: 'working' }),
        ticket('d1', { run: other }),
        ticket('t2', { run: v2 }),
        ticket('t3'),
        row({ id: 'p2', state: 'needs' }),
      ],
      PROJECTS,
      NOW,
    )[0]!;
    expect(ids(l.plain)).toEqual(['p2', 'p1']);
    expect(l.groups.map((g) => [g.workflow, g.phases])).toEqual([
      ['deploy-train', ['Build', 'Ship']],
      ['ticket-pass', ['Triage', 'Code']],
      ['ticket-pass', STEPS],
    ]);
    expect(ids(l.groups[2]!.open)).toEqual(['t1', 't3']);
    expect(new Set(l.groups.map((g) => g.key)).size).toBe(3);
  });

  it('keeps the in-lane order inside a group and folds the runs finished today in one fold per project', () => {
    const at = MIDNIGHT + MIN;
    const l = lanes(
      [
        ticket('w', { started: 5 }),
        ticket('n', { state: 'needs', started: 9 }),
        ticket('f1', { state: 'finished', at }),
        ticket('f2', { state: 'finished', at: at + 1 }),
        ticket('old', { state: 'finished', at: MIDNIGHT - MIN }),
        ticket('x', { state: 'finished', at, run: other }),
      ],
      PROJECTS,
      NOW,
    )[0]!;
    const g = l.groups.find((x) => x.workflow === 'ticket-pass')!;
    expect(ids(g.open)).toEqual(['n', 'w']);
    expect(ids(l.done)).toEqual(['f2', 'f1', 'x']);
    expect(l.groups.map((x) => x.workflow)).toEqual(['ticket-pass']);
  });

  it('a workflow with only finished runs has no group, so no header; a started run brings it back', () => {
    const f = ticket('f', { state: 'finished', at: MIDNIGHT + MIN });
    const only = lanes([f], PROJECTS, NOW)[0]!;
    expect(only.groups).toEqual([]);
    expect(ids(only.done)).toEqual(['f']);
    const again = lanes([f, ticket('w')], PROJECTS, NOW)[0]!;
    expect(again.groups.map((g) => g.workflow)).toEqual(['ticket-pass']);
    expect(ids(again.done)).toEqual(['f']);
  });

  it('a finished plain row is in no fold, and stays only while held', () => {
    const p = row({ id: 'p', state: 'finished', at: MIDNIGHT + MIN });
    expect(lanes([p], PROJECTS, NOW)).toEqual([]);
    expect(ids(lanes([p], PROJECTS, NOW, ['p'])[0]!.plain)).toEqual(['p']);
  });

  it('held: a launching row whose run is gone stays in its group, and a plain row that gains a run stays plain', () => {
    const a = ticket('a');
    const p = row({ id: 'p', state: 'working' });
    const before = lanes([a, p], PROJECTS, NOW)[0]!;
    const heldIn = new Map(openOf(before).map((r) => [r.id, sectionOf(r)]));
    const after = lanes(
      [
        { ...a, run: null },
        { ...p, run: run('Code') },
      ],
      PROJECTS,
      NOW,
      ['p', 'a'],
      heldIn,
    )[0]!;
    expect(ids(after.plain)).toEqual(['p']);
    expect(after.groups.map((g) => [g.workflow, g.phases, ids(g.open)])).toEqual([
      ['ticket-pass', STEPS, ['a']],
    ]);
  });

  it('a restored (dormant) plain session stays listed and counts nowhere; a closed-by-exit one does not', () => {
    const restored = row({
      id: 'r',
      state: 'finished',
      at: 0,
      session: { lifecycle: 'dormant' } as SessionInfo,
    });
    const exited = row({ id: 'e', state: 'finished', session: { lifecycle: 'exited' } as SessionInfo });
    const autoFinish = row({
      id: 'a',
      state: 'finished',
      at: 0,
      session: { lifecycle: 'dormant' } as SessionInfo,
      item: { auto_finish: true } as HomeRow['item'],
    });
    expect(isIdle(autoFinish)).toBe(true);
    expect(wordOf(autoFinish)).toBe('');
    const l = lanes([restored, exited, autoFinish], PROJECTS, NOW)[0]!;
    expect(ids(l.plain).sort()).toEqual(['a', 'r']);
    expect(Object.values(counts(rowsOf(l))).every((n) => n === 0)).toBe(true);
    expect(wordOf(restored)).toBe('');
  });

  it('counts a plain finished row as nothing and a finished run as done', () => {
    const p = row({ state: 'finished' });
    expect(counts([p]).done).toBe(0);
    expect(counts([p, ticket('f', { state: 'finished' })]).done).toBe(1);
  });

  it('decisions() follows the same order: plain before groups, groups by name', () => {
    const mixed = [
      ticket('t', { state: 'needs', run: v2 }),
      ticket('d', { state: 'needs', run: other }),
      row({ id: 'p', state: 'needs', since: 99 }),
    ];
    const shown = lanes(mixed, PROJECTS, NOW).flatMap(openOf);
    expect(ids(decisions(mixed, PROJECTS))).toEqual(ids(shown));
    expect(ids(shown)).toEqual(['p', 'd', 't']);
  });
});

describe('detailOf', () => {
  const row = (over: Partial<HomeRow>) =>
    ({ id: 'x', state: 'working', run: null, session: null, ...over }) as HomeRow;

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
    const item = {
      auto_finish: true,
      pr_url: null,
      branch: 'b',
      project_id: 'shop',
      state: { kind: 'pr_open' },
    } as WorkItem;
    const session = { claude: { activity: 'Editing src/a.rs' } } as SessionInfo;
    expect(detailOf(row({ state: 'turn', item }))).toBe('Merging when CI passes');
    expect(detailOf(row({ state: 'working', item, session }))).toBe('Merging when CI passes');
  });

  it('the page status drops the state word for the merging clause only', () => {
    const item = {
      auto_finish: true,
      pr_url: null,
      branch: 'b',
      project_id: 'shop',
      state: { kind: 'pr_open' },
    } as WorkItem;
    const merging = detailOf(row({ state: 'turn', item }));
    expect(statusOf('Your turn', merging, item)).toBe('Merging when CI passes');
    expect(statusOf('Needs you', 'Run rm?', item)).toBe('Needs you, Run rm?');
    expect(statusOf('Finished', null, item)).toBe('Finished');
  });

  it('a turn or a finished row says nothing', () => {
    expect(detailOf(row({ state: 'turn' }))).toBeNull();
    expect(detailOf(row({ state: 'finished' }))).toBeNull();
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

describe('a plain Claude session has no status words (#902)', () => {
  const session = {} as SessionInfo;
  const plain = (state: RunState, at = NOW - 10 * MIN) => row({ state, session, at });

  it('only Asks you remains: an idle open session has no word, no decision, no count', () => {
    greenPr = false;
    expect(wordOf(plain('needs'))).toBe('Asks you');
    expect(wordOf(plain('turn'))).toBe('');
    expect(wordOf(plain('finished'))).toBe('');
    expect(wordOf(plain('working'))).toBe('Working');
    expect(kindOf(plain('turn'))).toBeNull();
    expect(kindOf(plain('needs'))).toBe('question');
    const c = counts([plain('needs'), plain('turn'), plain('finished')]);
    expect([c.needs, c.turn, c.done]).toEqual([1, 0, 0]);
    expect(decisions([plain('needs'), plain('turn')], P)).toHaveLength(1);
  });

  it('a workflow run keeps Your turn and Finished', () => {
    const r = row({ state: 'turn', session, run: run('Code') });
    expect(wordOf(r)).toBe('Your turn');
    expect(kindOf(r)).toBe('turn');
    expect(wordOf(row({ state: 'finished', session, run: run('Deploy') }))).toBe('Finished');
  });
});

describe('rows of work waiting for Claude (#944)', () => {
  const waiting = (kind: 'starting' | 'queued') =>
    ({
      id: 'w',
      state: 'working',
      run: null,
      session: null,
      item: { id: 'w', state: kind === 'queued' ? { kind, pos: 0 } : { kind } },
    }) as HomeRow;

  it('say why Claude is not there and count in no bucket', () => {
    expect([wordOf(waiting('queued')), wordOf(waiting('starting'))]).toEqual([
      'Waiting for a Claude slot',
      'Starting',
    ]);
    expect(Object.values(counts([waiting('queued'), waiting('starting')])).every((n) => n === 0)).toBe(true);
  });
});

describe('runs launched by a session, nested under it (#958)', () => {
  const session = (id: string, over: Omit<Partial<HomeRow>, 'project'> & { project?: string | null } = {}) =>
    row({ id, state: 'working', ...over });
  const child = (
    id: string,
    launcher: string,
    over: Omit<Partial<HomeRow>, 'project'> & { project?: string | null } = {},
  ) => row({ id, state: 'working', run: run('Code'), launcher, ...over });

  it('puts the runs right under their launcher in the in-lane order, in no workflow group', () => {
    const l = lanes(
      [
        session('a', { started: NOW - 300 * MIN }),
        session('b', { started: NOW - 200 * MIN }),
        child('r1', 'a', { started: NOW - 50 * MIN }),
        child('r2', 'a', { state: 'failed' }),
        child('r3', 'a', { started: NOW - 90 * MIN }),
      ],
      PROJECTS,
      NOW,
    )[0]!;
    expect(ids(l.plain)).toEqual(['a', 'r2', 'r3', 'r1', 'b']);
    expect(l.groups).toEqual([]);
    expect(l.plain.map((r) => r.launcher)).toEqual([undefined, 'a', 'a', 'a', undefined]);
    expect(phrases(counts(rowsOf(l))).map((p) => p.text)).toEqual(['1 failed', '4 working']);
  });

  it('sits in the launcher lane when the run belongs to another project or to none', () => {
    const ls = lanes(
      [session('a'), child('r1', 'a', { project: 'billing' }), child('r2', 'a', { project: null })],
      PROJECTS,
      NOW,
    );
    expect(ls.map((l) => l.key)).toEqual(['shop']);
    expect(ids(ls[0]!.plain)).toEqual(['a', 'r1', 'r2']);
  });

  it('keeps the runs under a launcher inside a group, whose header does not count them as running', () => {
    const l = lanes(
      [row({ id: 'h', state: 'working', run: run('Code') }), child('r1', 'h'), child('r2', 'h')],
      PROJECTS,
      NOW,
    )[0]!;
    expect(l.groups).toHaveLength(1);
    expect(ids(l.groups[0]!.open)).toEqual(['h', 'r1', 'r2']);
    expect(runningIn(l.groups[0]!)).toBe(1);
  });

  it('is not nested when the launcher is not placed or the run is finished', () => {
    const ended = session('a', { state: 'finished', at: NOW - MIN });
    const l = lanes(
      [ended, child('r1', 'a'), child('r2', 'zzz'), child('r3', 'a', { state: 'finished', at: NOW - MIN })],
      PROJECTS,
      NOW,
    )[0]!;
    expect(ids(l.groups[0]!.open)).toEqual(['r1', 'r2']);
    expect(l.groups[0]!.open.every((r) => !r.launcher)).toBe(true);
    expect(ids(l.done)).toEqual(['r3']);
  });

  it('keeps a held run under its launcher when it finishes or its launcher ends, and puts a new one last', () => {
    const rows = [session('a'), child('r1', 'a'), session('b'), child('r2', 'b')];
    const live = lanes(rows, PROJECTS, NOW)[0]!;
    const held = ids(openOf(live));
    const heldBy = new Map([
      ['r1', 'a'],
      ['r2', 'b'],
    ]);
    const after = [
      session('a', { state: 'finished' }),
      child('r1', 'a', { state: 'finished' }),
      { ...child('r0', 'a'), launcher: 'a' },
      session('b'),
      { ...child('r2', 'b'), launcher: undefined },
    ];
    const l = lanes(after, PROJECTS, NOW, held, new Map(), heldBy)[0]!;
    expect(ids(l.plain)).toEqual(['a', 'r1', 'r0', 'b', 'r2']);
    expect(ids(lanes(after, PROJECTS, NOW)[0]!.plain)).not.toContain('r1');
  });

  it('sends the runs of a dropped launcher back to their group at once', () => {
    const l = lanes(
      [child('r1', 'a', { launcher: undefined })],
      PROJECTS,
      NOW,
      ['a', 'r1'],
      new Map(),
      new Map([['r1', 'a']]),
    )[0]!;
    expect(ids(l.groups[0]!.open)).toEqual(['r1']);
  });

  it('orders the decisions as the lanes show them, a nested one at its launcher', () => {
    const rows = [
      session('a'),
      session('b', { state: 'needs' }),
      child('r1', 'a', { state: 'failed' }),
      child('r2', 'b', { state: 'failed', project: 'billing' }),
    ];
    const screen = openOf(lanes(rows, PROJECTS, NOW)[0]!).filter((r) => kindOf(r));
    expect(ids(decisions(rows, PROJECTS))).toEqual(ids(screen));
    expect(ids(screen)).toEqual(['b', 'r2', 'r1']);
  });
});
