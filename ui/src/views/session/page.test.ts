import { afterEach, describe, expect, it } from 'vitest';

import type { WorkflowRecentRun } from '$lib/gen';
import { ui, workflowRuns } from '$lib/stores';

import { openPage, runOf, stations } from './page';

const run = (over: Partial<WorkflowRecentRun>) =>
  ({ phases: [], status: null, ...over }) as WorkflowRecentRun;
const states = (s: ReturnType<typeof stations>) => s.map((x) => x.state);

afterEach(() => {
  ui.page = null;
  workflowRuns.list = [];
});

const sessionOf = (uuid: string) =>
  ({ claude: { session_uuid: uuid } }) as NonNullable<Parameters<typeof runOf>[0]['session']>;

describe('stations', () => {
  it('a ticket-pass run: its 9 phases, the ones before it passed, it now, the rest ahead', () => {
    const phases = ['Triage', 'Spec', 'Plan', 'Code', 'Gate', 'Review', 'PR and CI', 'Merge', 'Deploy'];
    const s = stations({ state: 'needs', run: run({ phases, phase: 'PR and CI' }), item: null });
    expect(s.map((x) => x.title)).toEqual(phases);
    expect(states(s)).toEqual([...Array(6).fill('passed'), 'now', 'ahead', 'ahead']);
  });

  it('a plain session: the five line stations, at Build', () => {
    const s = stations({ state: 'working', run: null, item: null });
    expect(s.map((x) => x.title)).toEqual(['Plan', 'Build', 'Review', 'Ship', 'Done']);
    expect(states(s)).toEqual(['passed', 'now', 'ahead', 'ahead', 'ahead']);
  });

  it('a failed run ends at its phase', () => {
    const phases = ['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy'];
    const s = stations({
      state: 'failed',
      run: run({ phases, phase: 'Code', status: 'failed' }),
      item: null,
    });
    expect(states(s)).toEqual(['passed', 'passed', 'failed', 'ahead', 'ahead', 'ahead', 'ahead']);
  });

  it('a run that declares no phases falls back to detailPhases', () => {
    const s = stations({ state: 'working', run: run({ phase: 'Code', agent: null }), item: null });
    expect(s).toEqual([{ title: 'Code', state: 'now' }]);
  });
});

describe('openPage', () => {
  it('keys the page by row id with key and title', () => {
    openPage({ id: 'x', key: 'SHOP-142', title: 'Rate-limit login' });
    expect(ui.page).toEqual({ id: 'x', title: 'SHOP-142 Rate-limit login' });
  });
});

describe('runOf', () => {
  const live = run({ run_id: 'live', session_uuid: 'u1', status: null });

  it("a row's own run wins", () => {
    const own = run({ run_id: 'own' });
    workflowRuns.list = [live];
    expect(runOf({ run: own, session: sessionOf('u1') })).toEqual(own);
  });

  it('a session picks the running run carrying its Claude session uuid', () => {
    workflowRuns.list = [run({ run_id: 'other', session_uuid: 'u2' }), live];
    expect(runOf({ run: null, session: sessionOf('u1') })).toEqual(live);
  });

  it('ignores a matching run that has a status', () => {
    workflowRuns.list = [run({ run_id: 'done', session_uuid: 'u1', status: 'completed' })];
    expect(runOf({ run: null, session: sessionOf('u1') })).toBeNull();
  });

  it('no match gives null', () => {
    workflowRuns.list = [live];
    expect(runOf({ run: null, session: sessionOf('nope') })).toBeNull();
    expect(runOf({ run: null, session: null })).toBeNull();
  });
});
