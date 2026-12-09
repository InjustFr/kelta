import { describe, expect, it } from 'vitest';

import type { ClaudeRun, WorkflowBoardRun } from '$lib/gen';

import { detailPhases } from './board';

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
