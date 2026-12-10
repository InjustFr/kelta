import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkItem, WorkflowRecentRun } from '$lib/gen';
import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { sessions } from '$lib/stores';

import DecisionPanel from '../home/DecisionPanel.svelte';
import LaneRow from '../home/LaneRow.svelte';
import type { HomeRow } from '../home/rows';
import FailedCentre from './FailedCentre.svelte';

beforeEach(async () => {
  setTransport(createMockTransport().transport);
  await sessions.load();
});

const run = {
  workflow: 'ticket-pass',
  phases: ['Code', 'Gate', 'Review'],
  run_id: 'wf_gate',
  session_uuid: 'none',
  phase: 'Gate',
  agent: null,
  started_at_ms: 0,
  last_activity_ms: 0,
  ended_at_ms: 0,
  duration_ms: 0,
  status: 'failed',
  result_status: null,
  error: 'e2e checkout.spec.ts:88 timed out after 30s',
  ticket_key: 'SHOP-151',
  ticket_number: 151,
  title: 'Checkout',
  project: null,
  project_id: null,
  ticket: null,
  review: null,
} satisfies WorkflowRecentRun;

const row: HomeRow = {
  id: run.run_id,
  state: 'failed',
  title: 'Checkout',
  key: 'SHOP-151',
  project: null,
  started: 0,
  since: 0,
  at: 0,
  session: null,
  outside: null,
  run,
  item: null,
};

const REASON = 'Gate: e2e checkout.spec.ts:88 timed out after 30s';

describe('FailedCentre', () => {
  it('one failed run reads the same reason on the Home row, the decision panel and the page', () => {
    const home = render(LaneRow, {
      row,
      selected: false,
      time: '1m',
      confirm: null,
      onselect: () => {},
      onopen: () => {},
    });
    expect(home.container.querySelector('.detail')!.textContent).toBe(`, ${REASON}`);

    const panel = render(DecisionPanel, {
      rows: [row],
      now: Date.now(),
      shown: false,
      onleave: () => {},
      oncurrent: () => {},
      onstep: () => {},
    });
    expect(within(panel.container).getByTestId('decision-question').textContent).toBe(REASON);

    const page = render(FailedCentre, { row, keys: false, onreply: vi.fn(), onleave: vi.fn() });
    expect(within(page.container).getByTestId('failed-reason').textContent).toBe(REASON);
  });

  it('a run Kelta did not start on a ticket: Retry is off and says why', () => {
    render(FailedCentre, { row, keys: false, onreply: vi.fn(), onleave: vi.fn() });
    expect((screen.getByTestId('failed-retry') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('failed-retry-blocked').textContent).toBe(
      'Kelta did not start this run on a ticket',
    );
  });

  it('Retry names where a run restarts from, and a failed run can be dropped', () => {
    render(FailedCentre, { row, keys: false, onreply: vi.fn(), onleave: vi.fn() });
    expect(screen.getByTestId('failed-retry').textContent?.trim()).toBe('1Restart from Code');
    expect(screen.getByTestId('failed-drop')).toBeTruthy();
  });

  it('a failed work item: Retry names its step in words', () => {
    const item = { state: { kind: 'failed', step: 'worktree', message: 'no space' } } as WorkItem;
    render(FailedCentre, {
      row: { ...row, run: null, item },
      keys: false,
      onreply: vi.fn(),
      onleave: vi.fn(),
    });
    expect(screen.getByTestId('failed-retry').textContent?.trim()).toBe('1Retry creating the branch folder');
  });

  it('a live Claude session: Retry opens the reply with the failure quoted', async () => {
    const s = sessions.get('0199a6b2-0000-7000-8000-000000000001')!;
    const r: HomeRow = {
      ...row,
      id: s.id,
      run: null,
      session: {
        ...s,
        status: 'error',
        exit_code: null,
        claude: { ...s.claude!, question: null, preview: 'Build broke' },
      },
    };
    const onreply = vi.fn();
    render(FailedCentre, { row: r, keys: false, onreply, onleave: vi.fn() });
    expect(screen.getByTestId('failed-retry').textContent?.trim()).toBe('1Retry');
    await fireEvent.click(screen.getByTestId('failed-retry'));
    expect(onreply).toHaveBeenCalledWith('This failed: “Build broke”. Try again.');
  });

  it('an ended session: Retry restarts it like the decision panel', async () => {
    const s = sessions.get('0199a6b2-0000-7000-8000-000000000001')!;
    const restart = vi.spyOn(sessions, 'restart').mockResolvedValue(s);
    const r: HomeRow = { ...row, id: s.id, run: null, session: { ...s, lifecycle: 'exited' } };
    const onreply = vi.fn();
    render(FailedCentre, { row: r, keys: false, onreply, onleave: vi.fn() });
    expect((screen.getByTestId('failed-retry') as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(screen.getByTestId('failed-retry'));
    expect(restart).toHaveBeenCalledWith(s.id);
    expect(onreply).not.toHaveBeenCalled();
  });
});
