import { describe, expect, it } from 'vitest';

import type { ClaudeRun, SessionInfo, WorkflowBoard, WorkflowBoardRun, WorkflowRecentRun } from '$lib/gen';
import { STALL_MS } from '$lib/state';

import { cardKey, columns, detailPhases, moveOnBoard, span, stations, titleOf, workflowList } from './board';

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

const recent = (workflow: string, over: Partial<WorkflowBoardRun>): WorkflowRecentRun => ({
  ...run(over),
  workflow,
  phases: [],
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

  it('a failed run stays in its phase column, state failed', () => {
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
    const cols = columns(board, [], 10);
    expect(cols.find((c) => c.title === 'Review')!.cards).toEqual([{ run: r, state: 'failed' }]);
    expect(cols.at(-1)!.cards).toEqual([]);
  });
});

describe('columns', () => {
  const base: WorkflowBoard = {
    workflows: [],
    workflow: 'w',
    description: '',
    declared: true,
    phases: P(SEVEN),
    runs: [],
  };

  it('declared phases in order, then the undeclared, then Finished', () => {
    const cols = columns({ ...base, phases: P(SEVEN, ['Fix']) }, [], 0);
    expect(cols.map((c) => c.title)).toEqual([...SEVEN, 'Fix', 'Finished']);
    expect(cols.find((c) => c.title === 'Fix')!.declared).toBe(false);
    expect(cols.at(-1)!.finished).toBe(true);
  });

  const needs = {
    kind: { type: 'claude' },
    lifecycle: 'live',
    status: 'needs_input',
    exit_code: null,
    seen: false,
    claude: { session_uuid: 'n', question: null },
  } as unknown as SessionInfo;

  it('phase column: Needs you, Failed, Stalled, Working, oldest start first; a completed run is Finished, newest end first', () => {
    const now = 10 * 60_000 + 1;
    const cols = columns(
      {
        ...base,
        runs: [
          run({ run_id: 'new', started_at_ms: 9, last_activity_ms: now - 1 }),
          run({ run_id: 'old', started_at_ms: 1, last_activity_ms: now - 1 }),
          run({ run_id: 'stalled', started_at_ms: 5, last_activity_ms: 0 }),
          run({ run_id: 'failed', started_at_ms: 7, status: 'failed', ended_at_ms: 3 }),
          run({ run_id: 'asks', started_at_ms: 8, session_uuid: 'n', last_activity_ms: now - 1 }),
          run({ run_id: 'done-old', status: 'completed', ended_at_ms: 5 }),
          run({ run_id: 'done-new', status: 'completed', ended_at_ms: 8 }),
        ],
      },
      [needs],
      now,
    );
    const code = cols.find((c) => c.title === 'Code')!.cards;
    expect(code.map((p) => p.run.run_id)).toEqual(['asks', 'failed', 'stalled', 'old', 'new']);
    expect(code.map((p) => p.state)).toEqual(['needs', 'failed', 'stalled', 'working', 'working']);
    expect(cols.at(-1)!.cards.map((p) => p.run.run_id)).toEqual(['done-new', 'done-old']);
  });

  it('Finished: a completed run whose session still needs you sorts first, then newest end first (#638)', () => {
    const now = 10 * 60_000 + 1;
    const cards = columns(
      {
        ...base,
        runs: [
          run({ run_id: 'done-new', status: 'completed', ended_at_ms: 8 }),
          run({ run_id: 'asks-done', status: 'completed', session_uuid: 'n', ended_at_ms: 1 }),
        ],
      },
      [needs],
      now,
    ).at(-1)!.cards;
    expect(cards.map((p) => p.run.run_id)).toEqual(['asks-done', 'done-new']);
    expect(cards[0]!.state).toBe('needs');
  });

  it('no phases and no runs: only Finished', () => {
    expect(columns({ ...base, declared: false, phases: [] }, [], 0).map((c) => c.title)).toEqual([
      'Finished',
    ]);
  });
});

describe('moveOnBoard', () => {
  const sizes = [2, 0, 3, 1];
  it('moves within a column, clamped', () => {
    expect(moveOnBoard(sizes, 0, 0, 0, 1)).toEqual([0, 1]);
    expect(moveOnBoard(sizes, 0, 1, 0, 1)).toBeNull();
    expect(moveOnBoard(sizes, 0, 0, 0, -1)).toBeNull();
  });

  it('moves to the nearest non-empty column at the same index, clamped', () => {
    expect(moveOnBoard(sizes, 0, 1, 1, 0)).toEqual([2, 1]);
    expect(moveOnBoard(sizes, 2, 2, 1, 0)).toEqual([3, 0]);
    expect(moveOnBoard(sizes, 3, 0, 1, 0)).toBeNull();
    expect(moveOnBoard(sizes, 2, 1, -1, 0)).toEqual([0, 1]);
    expect(moveOnBoard(sizes, 0, 0, -1, 0)).toBeNull();
  });
});

describe('cardKey and span', () => {
  it('falls back from the number to the key to the run id', () => {
    expect(cardKey(run({ ticket_number: 564, ticket_key: 'a/b#564' }))).toBe('#564');
    expect(cardKey(run({ ticket_key: 'SHOP-1' }))).toBe('SHOP-1');
    expect(cardKey(run({}))).toBe('wf_e40221e5');
  });

  it('titles a run by its title, else "{name} run"', () => {
    expect(titleOf(run({}), 'w')).toBe('w run');
    expect(titleOf(run({ title: 'T' }), 'w')).toBe('T');
  });

  it('counts minutes then hours', () => {
    expect(span(30_000)).toBe('1 min');
    expect(span(35 * 60_000)).toBe('35 min');
    expect(span(2 * 3_600_000)).toBe('2 h');
  });
});

describe('workflowList', () => {
  it('counts running and failed runs of 24 h, workflows with a run first in core order', () => {
    const NOW = 100 * 60_000;
    const list = workflowList(
      ['idle-one', 'ticket-pass', 'feature-build'],
      [
        recent('ticket-pass', { last_activity_ms: NOW }),
        recent('ticket-pass', { status: 'failed', ended_at_ms: NOW }),
        recent('feature-build', { last_activity_ms: NOW - STALL_MS }),
      ],
      [],
      NOW,
    );
    expect(list).toEqual([
      { name: 'ticket-pass', runs: 2, running: 1, failed: 1 },
      { name: 'feature-build', runs: 1, running: 1, failed: 0 },
      { name: 'idle-one', runs: 0, running: 0, failed: 0 },
    ]);
  });
});

describe('detailPhases', () => {
  it("Claude's phases when the session is in Kelta", () => {
    const phases = [{ title: 'Spec', agents: [{ id: 'a', label: 'spec', done: true }] }];
    expect(detailPhases(run({}), { phases } as ClaudeRun)).toBe(phases);
  });

  it("else the board's phase with its agent, done once the run ended", () => {
    const agent = (done: boolean) => [{ title: 'Code', agents: [{ id: 'code-#1', label: 'code-#1', done }] }];
    expect(detailPhases(run({ phase: 'Code', agent: 'code-#1' }), undefined)).toEqual(agent(false));
    expect(detailPhases(run({ phase: 'Code', agent: 'code-#1', status: 'completed' }), undefined)).toEqual(
      agent(true),
    );
    expect(detailPhases(run({ phase: 'Code' }), undefined)).toEqual([{ title: 'Code', agents: [] }]);
  });
});
