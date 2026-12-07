import { describe, expect, it } from 'vitest';

import type { WorkflowBoard, WorkflowBoardRun } from '$lib/gen';

import { cardKey, groups, outcomeOf, span, stations } from './board';

const run = (over: Partial<WorkflowBoardRun>): WorkflowBoardRun => ({
  run_id: 'wf_e40221e5',
  session_uuid: 's',
  phase: 'Code',
  agent: null,
  started_at_ms: 0,
  last_activity_ms: 0,
  ended_at_ms: null,
  duration_ms: null,
  status: null,
  result_status: null,
  ticket_key: null,
  ticket_number: null,
  title: null,
  project: null,
  project_id: null,
  ticket: null,
  review: null,
  ...over,
});

describe('outcomeOf', () => {
  it.each([
    ['completed', 'merged', 'Merged', 'ok'],
    ['completed', 'not-doable', 'Not doable', 'warn'],
    ['completed', 'needs-decision', 'Needs decision', 'warn'],
    ['completed', 'merge-failed', 'Merge failed', 'danger'],
    ['completed', 'blocked', 'Blocked', 'danger'],
    ['completed', 'deploy-only', 'Deploy only', 'neutral'],
    ['killed', null, 'Stopped', 'neutral'],
    ['failed', null, 'Failed', 'danger'],
    ['completed', null, 'Done', 'ok'],
  ] as const)('%s / %s', (status, result_status, label, tone) => {
    expect(outcomeOf({ status, result_status })).toEqual({ label, tone });
  });

  it('is null while the run goes', () => {
    expect(outcomeOf({ status: null, result_status: null })).toBeNull();
  });
});

const P = (titles: string[], undeclared: string[] = []) => [
  ...titles.map((title) => ({ title, detail: '', declared: true })),
  ...undeclared.map((title) => ({ title, detail: '', declared: false })),
];
const SEVEN = ['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy'];

describe('stations', () => {
  it('a run in the 3rd of 7 phases: two passed, current, four ahead', () => {
    expect(stations(run({ phase: 'Code' }), P(SEVEN))).toEqual([
      'passed',
      'passed',
      'current',
      'ahead',
      'ahead',
      'ahead',
      'ahead',
    ]);
  });

  it('a run in an undeclared phase sits after every declared station', () => {
    expect(stations(run({ phase: 'Fix' }), P(SEVEN, ['Fix']))).toEqual([
      ...Array(7).fill('passed'),
      'current',
    ]);
  });

  it('a failed run stops at the phase it failed in, Finished, state failed', () => {
    const r = run({ phase: 'Review', status: 'failed', ended_at_ms: 1 });
    expect(stations(r, P(SEVEN))).toEqual([
      'passed',
      'passed',
      'passed',
      'current',
      'ahead',
      'ahead',
      'ahead',
    ]);
    const board: WorkflowBoard = {
      workflows: [],
      workflow: 'w',
      description: '',
      declared: true,
      phases: P(SEVEN),
      runs: [r],
    };
    const g = groups(board, [], 10);
    expect(g.progress).toEqual([]);
    expect(g.finished).toEqual([{ run: r, state: 'failed' }]);
  });
});

describe('groups', () => {
  it('In progress oldest start first, Finished newest end first; a stalled run is Finished', () => {
    const now = 10 * 60_000 + 1;
    const board: WorkflowBoard = {
      workflows: [],
      workflow: 'w',
      description: '',
      declared: true,
      phases: P(SEVEN),
      runs: [
        run({ run_id: 'new', started_at_ms: 9, last_activity_ms: now - 1 }),
        run({ run_id: 'old', started_at_ms: 1, last_activity_ms: now - 1 }),
        run({ run_id: 'done-old', status: 'completed', ended_at_ms: 5 }),
        run({ run_id: 'done-new', status: 'completed', ended_at_ms: 8 }),
        run({ run_id: 'stalled', last_activity_ms: 0 }),
      ],
    };
    const g = groups(board, [], now);
    expect(g.progress.map((p) => p.run.run_id)).toEqual(['old', 'new']);
    expect(g.finished.map((p) => p.run.run_id)).toEqual(['done-new', 'done-old', 'stalled']);
  });
});

describe('cardKey and span', () => {
  it('falls back from the number to the key to the run id', () => {
    expect(cardKey(run({ ticket_number: 564, ticket_key: 'a/b#564' }))).toBe('#564');
    expect(cardKey(run({ ticket_key: 'SHOP-1' }))).toBe('SHOP-1');
    expect(cardKey(run({}))).toBe('wf_e40221e5');
  });

  it('counts minutes then hours', () => {
    expect(span(30_000)).toBe('1 min');
    expect(span(35 * 60_000)).toBe('35 min');
    expect(span(2 * 3_600_000)).toBe('2 h');
  });
});
