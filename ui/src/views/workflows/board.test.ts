import { describe, expect, it } from 'vitest';

import type { WorkflowBoard, WorkflowBoardRun } from '$lib/gen';

import { cardKey, lanes, outcomeOf, span } from './board';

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

describe('lanes', () => {
  it('lists running runs oldest first, then finished ones newest end first', () => {
    const b: WorkflowBoard = {
      workflows: [],
      workflow: 'w',
      description: '',
      declared: true,
      phases: [
        { title: 'Code', detail: '', declared: true },
        { title: 'Spec', detail: '', declared: true },
      ],
      runs: [
        run({ run_id: 'done-old', status: 'completed', ended_at_ms: 5 }),
        run({ run_id: 'new', started_at_ms: 9 }),
        run({ run_id: 'done-new', status: 'completed', ended_at_ms: 8 }),
        run({ run_id: 'old', started_at_ms: 1 }),
        run({ run_id: 'spec', phase: 'Spec' }),
      ],
    };
    const l = lanes(b);
    expect(l.map((x) => x.runs.map((r) => r.run_id))).toEqual([
      ['old', 'new', 'done-new', 'done-old'],
      ['spec'],
    ]);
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
